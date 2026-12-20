"""Score a GGUF (llama.cpp) build of the VLM on the same test sets as train_vlm_v2.py.

Starts llama-server (Vulkan build, GPU) with the model + its mmproj (vision part), sends each test
photo with the same question used in training, and computes the same metrics. That shows how much
accuracy 8-bit / 4-bit compression costs, on the actual runtime the phone would use (llama.cpp).

    python scripts/eval_gguf.py --model runs/x/model-q4_k_m.gguf --mmproj runs/x/mmproj-q8_0.gguf --tag q4
"""
from common import cap_threads

cap_threads()

import argparse
import base64
import io
import json
import statistics
import subprocess
import time
import urllib.request
from pathlib import Path

from PIL import Image

from train_vlm import ROOT, norm_name, parse_items
from train_vlm_v2 import build_sets, f1

BIN = ROOT / "tools" / "llama.cpp" / "bin"


def ask(port, image_path, question, max_tokens):
    im = Image.open(image_path).convert("RGB")
    im.thumbnail((512, 512))
    buf = io.BytesIO(); im.save(buf, "JPEG", quality=92)
    body = {"messages": [{"role": "user", "content": [
        {"type": "image_url", "image_url": {"url": "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()}},
        {"type": "text", "text": question}]}],
        "temperature": 0, "max_tokens": max_tokens}
    req = urllib.request.Request(f"http://127.0.0.1:{port}/v1/chat/completions", json.dumps(body).encode(),
                                 {"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.loads(r.read())["choices"][0]["message"]["content"].strip()


def score(outs):
    by = {}
    for s, t in outs:
        by.setdefault(s["set"], []).append((s, t))
    m = {}
    for name, rows in by.items():
        if rows[0][0]["kind"] == "dish":
            m[f"{name}/top1"] = sum(norm_name(t) == norm_name(s["meta"]["dish"]) for s, t in rows) / len(rows)
            continue
        valid, pct, ae, c = 0, [], [], {"strict": [0, 0, 0], "lenient": [0, 0, 0]}
        for s, t in rows:
            truth = [norm_name(i["name"]) for i in s["meta"]["items"]]
            p = parse_items(t)
            if p is None:
                for k in c:
                    c[k][2] += len(truth)
                continue
            valid += 1
            items, total = p
            gt = s["meta"]["total_g"]
            ae.append(abs(total - gt)); pct.append(abs(total - gt) / gt)
            for k in c:
                tp, fp, fn = f1([n for n, _ in items], truth, k == "lenient")
                c[k][0] += tp; c[k][1] += fp; c[k][2] += fn
        m[f"{name}/json_valid"] = valid / len(rows)
        m[f"{name}/mass_mae_g"] = sum(ae) / max(1, len(ae))
        m[f"{name}/mass_pct_err"] = sum(pct) / max(1, len(pct))
        m[f"{name}/mass_pct_err_median"] = statistics.median(pct) if pct else 1.0
        for k, (tp, fp, fn) in c.items():
            pr, rc = tp / max(1, tp + fp), tp / max(1, tp + fn)
            m[f"{name}/ingredient_f1_{k}"] = 2 * pr * rc / max(1e-9, pr + rc)
    return m


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--model", type=Path, required=True)
    p.add_argument("--mmproj", type=Path, required=True)
    p.add_argument("--tag", required=True)
    p.add_argument("--port", type=int, default=8091)
    p.add_argument("--limit", type=int, default=0, help="only the first N test photos per set (quick check)")
    args = p.parse_args()
    # same split logic and seed as training, so the test photos are identical
    ns = argparse.Namespace(seed=0, val_dishes=150, n5k_repeat=2, food101_per_class=150, food101_val_per_class=3)
    _, _, test = build_sets(ns)
    if args.limit:
        keep, seen = [], {}
        for s in test:
            seen[s["set"]] = seen.get(s["set"], 0) + 1
            if seen[s["set"]] <= args.limit:
                keep.append(s)
        test = keep

    srv = subprocess.Popen([str(BIN / "llama-server.exe"), "-m", str(args.model), "--mmproj", str(args.mmproj),
                            "--port", str(args.port), "-ngl", "99", "-c", "4096", "--no-webui"],
                           stdout=subprocess.DEVNULL, stderr=open(args.model.parent / f"server_{args.tag}.log", "w"))
    try:
        for _ in range(120):
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{args.port}/health", timeout=2) as r:
                    if r.status == 200:
                        break
            except Exception:
                time.sleep(1)
        t0, outs = time.time(), []
        for i, s in enumerate(test):
            try:
                t = ask(args.port, s["image"], s["q"], 160 if s["kind"] == "items" else 16)
            except Exception as e:
                t = f"ERROR {e}"
            outs.append((s, t))
            if i % 100 == 0:
                print(f"{args.tag}: {i}/{len(test)} ({time.time()-t0:.0f}s)", flush=True)
        m = score(outs)
        m["sec_per_photo"] = (time.time() - t0) / len(test)
        res = {"tag": args.tag, "model": str(args.model), "mmproj": str(args.mmproj),
               "size_mb": {"model": args.model.stat().st_size / 1e6, "mmproj": args.mmproj.stat().st_size / 1e6},
               "test": m, "samples": [{"set": s["set"], "truth": s["a"], "pred": t} for s, t in outs[:3] + outs[-3:]]}
        (args.model.parent / f"eval_{args.tag}.json").write_text(json.dumps(res, indent=2))
        print(json.dumps(res["test"], indent=2), flush=True)
    finally:
        srv.terminate()


if __name__ == "__main__":
    main()
