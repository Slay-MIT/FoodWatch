"""Detached job: grams-only VLM (v5), a classifier without the scraped set, and the split pipeline.

1. VLM v5: from v2, Nutrition5k only (overhead + angled, original multi-item targets), no Food-101,
   no Indian, no single-dish answers. Goal: beat v2's plate-weight error (28% overhead, 46% angled
   in the phone pipeline). -> GGUF Q4_K_M + mmproj Q8_0.
2. Classifier v4-noHF: same recipe as v4 but from v2 and with only per-file licensed Commons photos
   (no Hugging Face set), so a shareable version exists. -> ONNX fp16.
3. Split pipeline in the PC harness (classifier names the dish, VLM v5 gives items + grams, the app's
   merge code combines them), on the standard + first real-world + fresh sets, for:
     A = classifier v4 + VLM v5, B = classifier v4-noHF + VLM v5.
4. runs/V5_RESULTS.md.
Core ML conversion is not here: coremltools has no Windows build (macOS/Linux only).
"""
import json
import os

import run_fresh_v4 as f
import run_v3_job as j
from common import keep_awake

ROOT, RUNS = j.ROOT, j.ROOT / "runs"
V2 = RUNS / "vlm_256m_vision" / "best_model"
V5 = RUNS / "vlm_256m_v5_grams"
CNH = RUNS / "classifier_v4_nohf"
V4C = RUNS / "classifier_v4_indian"
j.LOG = RUNS / "v5_job.log"


def vlm():
    j.run([j.PY, "-u", "train_vlm_v2.py", "--run", V5.name, "--init-from", V2, "--train-vision", "--grad-ckpt",
           "--epochs", "3", "--lr", "3e-5", "--food101-per-class", "0", "--n5k-repeat", "2", "--workers", "2"], "v5_vlm")
    g = V5 / "gguf"
    g.mkdir(parents=True, exist_ok=True)
    conv, src = j.SRC / "convert_hf_to_gguf.py", V5 / "best_model"
    j.run([j.PY, conv, src, "--outtype", "f16", "--outfile", g / "foodwatch-vlm-f16.gguf"], "v5_gguf")
    j.run([j.PY, conv, src, "--outtype", "q8_0", "--mmproj", "--outfile", g / "mmproj-foodwatch-vlm-q8_0.gguf"], "v5_gguf")
    j.run([j.LLAMA / "bin" / "llama-quantize.exe", g / "foodwatch-vlm-f16.gguf", g / "foodwatch-vlm-q4_k_m.gguf",
           "Q4_K_M"], "v5_gguf")
    (g / "foodwatch-vlm-f16.gguf").unlink()


def classifier_nohf():
    j.run([j.PY, "-u", "build_indian_pool.py", "--no-hf", "--out", "indian_pool_nohf.jsonl"], "v5_pool")
    os.environ["INDIAN_POOL"] = "indian_pool_nohf.jsonl"  # inherited by the trainer
    try:
        j.run([j.PY, "-u", "train_classifier_v3.py", "--run", CNH.name, "--epochs", "10", "--indian-per-dish", "400",
               "--food101-per-class", "450"], "v5_classifier")
    finally:
        os.environ.pop("INDIAN_POOL", None)
    j.run([j.PY, "-u", "export_classifier_v2.py", "--run", CNH.name, "--per-class", "10"], "v5_export")


def tests():
    f.harness(V4C, V5 / "gguf", RUNS / "e2e_split_v4_v5", sets="all")
    f.harness(CNH, V5 / "gguf", RUNS / "e2e_split_nohf_v5", sets="all")


def results():
    md = ["# v5: grams-only VLM + split pipeline", ""]
    rows = []
    for tag, d in (("v2 release (classifier v2 + VLM v2)", RUNS / "e2e"), ("v3", RUNS / "e2e_v3"),
                   ("v4 (classifier v4 + VLM v4)", RUNS / "e2e_fresh_v4"),
                   ("A: classifier v4 + VLM v5 (split)", RUNS / "e2e_split_v4_v5"),
                   ("B: classifier v4-noHF + VLM v5 (split)", RUNS / "e2e_split_nohf_v5")):
        if (d / "score.md").exists():
            rows.append((tag, d))
    md += ["## Plate weights and ingredients (Nutrition5k test plates, phone pipeline)", ""]
    for tag, d in rows:
        lines = (d / "score.md").read_text(encoding="utf-8").splitlines()
        head = next(l for l in lines if l.startswith("| Set"))
        md += [f"### {tag}", "", head, "|" + "---|" * (head.count("|") - 1)] + \
              [l for l in lines if l.startswith("| n5k")] + [""]
    md += ["## Dish recognition (fresh + first real-world sets)", ""]
    for tag, d in rows:
        if any(l.startswith(('{"set": "fresh', '{"set": "wild')) for l in open(d / "raw.jsonl", encoding="utf-8")):
            g, p = f.metrics(d)
            md += f.table(g, p if "split" in d.name else {}, tag) + [""]
            if "fresh_indian" in g and "fresh_western" in g:
                ok, v = f.verdict(g)
                md += [f"Bar {json.dumps(f.BAR)} -> {json.dumps({k: round(x, 3) for k, x in v.items()})}: "
                       f"**{'meets' if ok else 'misses'}**", ""]
    for tag, p in (("VLM v5 (PyTorch, standard test sets)", V5 / "result.json"),
                   ("Classifier v4-noHF", CNH / "result.json")):
        if p.exists():
            md += [f"## {tag}", "", "```json", p.read_text(), "```", ""]
    (RUNS / "V5_RESULTS.md").write_text("\n".join(md), encoding="utf-8")


def main():
    keep_awake()
    j.log("v5 job started")
    j.step("vlm", vlm)
    j.step("classifier_nohf", classifier_nohf)
    j.step("tests", tests, needs=("vlm",))
    j.step("results", results)
    j.log("DONE " + json.dumps(j.ok))


if __name__ == "__main__":
    main()
