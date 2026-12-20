"""End-to-end test of the phone's food scanner, run on the PC.

Does what src/lib/ml/runner.ts does on the iPhone, with the same files from the models-v1 release:
- classifier: short side 329, center crop 288, best-quality JPEG round trip, ImageNet normalization,
  dish_classifier_fp16.onnx via onnxruntime -> 101 logits
- VLM: long side 512 JPEG, the exact training prompt, foodwatch-vlm-q4_k_m.gguf + mmproj-q8_0 via
  llama.cpp (llama-server, the same engine llama.rn wraps), temperature 0, max 160 tokens
It also asks the VLM's dish question (the app only does that when the classifier is missing); here
it is a diagnostic for dishes outside the classifier's 101 classes.

Writes raw outputs to runs/e2e/raw.jsonl. Scoring uses the app's own TypeScript parsing and merge
code (scripts/e2e_score.ts), so this tests the real app logic on real model output.

Sets: Food-101 test (2 per class), Nutrition5k overhead test (100 plates), Nutrition5k angled
test (60 plates, middle frame), and the in-the-wild photos in data/wild (wild.csv).
"""
from common import cap_threads

cap_threads()

import argparse
import base64
import csv
import io
import json
import random
import subprocess
import time
import urllib.request
from pathlib import Path

import numpy as np
import onnxruntime as ort
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
REL = ROOT / "release" / "models-v1"
BIN = ROOT / "tools" / "llama.cpp" / "bin"
OUT = ROOT / "runs" / "e2e"
PORT = 8093
ITEMS_Q = 'List the foods on this plate with their weight in grams as JSON: {"items":[{"name":...,"g":...}],"total_g":...}'
DISH_Q = "What dish is this? Answer with just the dish name."
MEAN = np.array([0.485, 0.456, 0.406], np.float32)
STD = np.array([0.229, 0.224, 0.225], np.float32)


def classifier_input(im):
    w, h = im.size
    s = 329 / min(w, h)
    rw, rh = max(288, round(w * s)), max(288, round(h * s))
    im = im.resize((rw, rh), Image.BILINEAR)
    x0, y0 = (rw - 288) // 2, (rh - 288) // 2
    im = im.crop((x0, y0, x0 + 288, y0 + 288))
    buf = io.BytesIO(); im.save(buf, "JPEG", quality=100)  # the app's compress: 1 round trip
    a = np.asarray(Image.open(buf).convert("RGB"), np.float32) / 255
    return ((a - MEAN) / STD).transpose(2, 0, 1)[None].astype(np.float32)


def vlm_jpeg(im):
    im = im.copy()
    if max(im.size) > 512:
        im.thumbnail((512, 512), Image.BILINEAR)
    buf = io.BytesIO(); im.save(buf, "JPEG", quality=92)
    return base64.b64encode(buf.getvalue()).decode()


def ask(b64, q, max_tokens):
    body = {"messages": [{"role": "user", "content": [
        {"type": "image_url", "image_url": {"url": "data:image/jpeg;base64," + b64}},
        {"type": "text", "text": q}]}], "temperature": 0, "max_tokens": max_tokens}
    req = urllib.request.Request(f"http://127.0.0.1:{PORT}/v1/chat/completions", json.dumps(body).encode(),
                                 {"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.loads(r.read())["choices"][0]["message"]["content"]


def build_fresh():
    """The second real-world test (collect_fresh_test.py), minus photos excluded by eye."""
    d = ROOT / "data" / "fresh"
    ex = d / "excluded.csv"
    excluded = {r["file"] for r in csv.DictReader(open(ex, encoding="utf-8"))} if ex.exists() else set()
    return [{"set": f"fresh_{r['group']}", "path": str(d / r["file"]), "dish": r["dish"],
             "food101_label": r["food101_label"], "source_url": r["source_url"], "license": r["license"]}
            for r in csv.DictReader(open(d / "fresh.csv", encoding="utf-8")) if r["file"] not in excluded]


def build():
    rng = random.Random(0)
    rows = []
    f101 = ROOT / "data" / "food-101"
    by = {}
    for line in open(f101 / "meta" / "test.txt"):
        by.setdefault(line.split("/")[0], []).append(line.strip())
    for c in sorted(by):
        for q in rng.sample(by[c], 2):
            rows.append({"set": "food101", "path": str(f101 / "images" / f"{q}.jpg"), "dish": c.replace("_", " "),
                         "food101_label": c})
    n5 = ROOT / "data" / "nutrition5k"
    over = [json.loads(l) for l in open(n5 / "test.jsonl")]
    for r in rng.sample(over, 100):
        rows.append({"set": "n5k_overhead", "path": str(n5 / r["image"]), "items": r["items"], "total_g": r["total_g"]})
    side = [json.loads(l) for l in open(n5 / "side_test.jsonl")]
    for r in rng.sample(side, min(60, len(side))):
        rows.append({"set": "n5k_angled", "path": str(n5 / r["images"][len(r["images"]) // 2]), "items": r["items"],
                     "total_g": r["total_g"]})
    wild = ROOT / "data" / "wild"
    # Photos checked by eye that don't show the labelled dish (see excluded.csv for reasons).
    excluded = {r["file"] for r in csv.DictReader(open(wild / "excluded.csv", encoding="utf-8"))}
    for r in csv.DictReader(open(wild / "wild.csv", encoding="utf-8")):
        if r["file"] in excluded:
            continue
        rows.append({"set": f"wild_{r['group']}", "path": str(wild / r["file"]), "dish": r["dish"],
                     "food101_label": r["food101_label"], "source_url": r["source_url"], "license": r["license"]})
    return rows


def main():
    global OUT
    p = argparse.ArgumentParser()
    p.add_argument("--classifier", type=Path, default=REL / "dish_classifier_fp16.onnx")
    p.add_argument("--classes", type=Path, default=REL / "classes.json")
    p.add_argument("--vlm", type=Path, default=REL / "foodwatch-vlm-q4_k_m.gguf")
    p.add_argument("--mmproj", type=Path, default=REL / "mmproj-foodwatch-vlm-q8_0.gguf")
    p.add_argument("--out", type=Path, default=OUT)
    p.add_argument("--sets", choices=["standard", "fresh", "all"], default="standard")
    args = p.parse_args()
    OUT = args.out
    OUT.mkdir(parents=True, exist_ok=True)
    rows = (build() if args.sets != "fresh" else []) + (build_fresh() if args.sets != "standard" else [])
    labels = json.loads(args.classes.read_text())
    sess = ort.InferenceSession(str(args.classifier), providers=["CPUExecutionProvider"])
    srv = subprocess.Popen([str(BIN / "llama-server.exe"), "-m", str(args.vlm),
                            "--mmproj", str(args.mmproj), "--port", str(PORT),
                            "-ngl", "99", "-c", "4096", "--no-webui"],
                           stdout=subprocess.DEVNULL, stderr=open(OUT / "server.log", "w"))
    try:
        for _ in range(120):
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/health", timeout=2) as r:
                    if r.status == 200:
                        break
            except Exception:
                time.sleep(1)
        with open(OUT / "raw.jsonl", "w", encoding="utf-8") as f:
            for i, r in enumerate(rows):
                im = Image.open(r["path"]).convert("RGB")
                t0 = time.perf_counter()
                logits = sess.run(None, {"image": classifier_input(im)})[0][0]
                t1 = time.perf_counter()
                b64 = vlm_jpeg(im)
                try:
                    items_text = ask(b64, ITEMS_Q, 160)
                except Exception as e:
                    items_text = f"ERROR {e}"
                t2 = time.perf_counter()
                try:
                    dish_text = ask(b64, DISH_Q, 16)
                except Exception as e:
                    dish_text = f"ERROR {e}"
                t3 = time.perf_counter()
                f.write(json.dumps({**r, "logits": [round(float(v), 4) for v in logits], "labels": None if i else labels,
                                    "vlm_items_text": items_text, "vlm_dish_text": dish_text,
                                    "ms": {"classifier": round((t1 - t0) * 1000), "vlm_items": round((t2 - t1) * 1000),
                                           "vlm_dish": round((t3 - t2) * 1000)}}) + "\n")
                if i % 50 == 0:
                    print(f"{i}/{len(rows)}", flush=True)
        print(f"DONE {len(rows)}", flush=True)
    finally:
        srv.terminate()


if __name__ == "__main__":
    main()
