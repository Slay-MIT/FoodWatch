"""Follow-on job, run detached: after the overnight queue ends, make the phone builds and write results.

1. Waits for the queue driver to exit (or for the VLM's result.json).
2. Classifier v2 ONNX export (fp32 + int8), unless already done.
3. Best VLM (runs/vlm_256m_vision/best_model) -> GGUF: language model f16 -> Q8_0 and Q4_K_M,
   vision part (mmproj) f16 and Q8_0. Then re-tests Q8 and Q4 with llama.cpp on the test sets.
4. Writes OVERNIGHT_RESULTS.md.
5. Copies scripts/notes (no data, no models) into the FoodWatch repo worktree, commits and pushes
   branch ml-training-scripts.
Each step logs to runs/post_queue.log and the next step runs even if one fails.
"""
import datetime as dt
import json
import shutil
import subprocess
import sys
import time
import traceback
from pathlib import Path

import psutil

from common import keep_awake

ROOT = Path(__file__).resolve().parent.parent
PY = str(ROOT / ".venv" / "Scripts" / "python.exe")
LLAMA = ROOT / "tools" / "llama.cpp"
SRC = next((LLAMA / "src").glob("llama.cpp-*"))
VLM = ROOT / "runs" / "vlm_256m_vision"
CLS = ROOT / "runs" / "food101_efficientnet_v2_s_288"
G = VLM / "gguf"
REPO = Path(r"D:\Coding\Projects\FoodWatch-ml")
LOG = ROOT / "runs" / "post_queue.log"
STATUS = ROOT / "runs" / "queue_status.txt"


def log(msg):
    line = f"[{dt.datetime.now():%H:%M:%S}] {msg}"
    print(line, flush=True)
    with open(LOG, "a", encoding="utf-8") as f:
        f.write(line + "\n")
    with open(STATUS, "a", encoding="utf-8") as f:
        f.write(f"post-queue: {line}\n")


def run(cmd, cwd=None):
    log("run: " + " ".join(str(c) for c in cmd))
    with open(LOG, "a", encoding="utf-8") as f:
        rc = subprocess.run([str(c) for c in cmd], cwd=cwd or ROOT / "scripts", stdout=f,
                            stderr=subprocess.STDOUT).returncode
    if rc:
        raise RuntimeError(f"exit {rc}")


def step(name, fn):
    log(f"== {name}")
    try:
        fn()
        log(f"   {name}: ok")
    except Exception as e:
        log(f"   {name}: FAILED ({e})")
        with open(LOG, "a", encoding="utf-8") as f:
            traceback.print_exc(file=f)


def wait_for_queue(pid):
    while psutil.pid_exists(pid) and not (VLM / "result.json").exists():
        time.sleep(60)
    if psutil.pid_exists(pid):  # VLM finished; give the driver a moment to run the (skipped) 500M job and exit
        try:
            psutil.Process(pid).wait(timeout=600)
        except psutil.TimeoutExpired:
            log("queue driver still running 10 min after the VLM finished; continuing anyway")


def export_classifier():
    if not (CLS / "export_result.json").exists():
        run([PY, "-u", "export_classifier_v2.py"])


def gguf():
    G.mkdir(exist_ok=True)
    conv = SRC / "convert_hf_to_gguf.py"
    src = VLM / "best_model"
    run([PY, conv, src, "--outtype", "f16", "--outfile", G / "foodwatch-vlm-f16.gguf"])
    run([PY, conv, src, "--outtype", "f16", "--mmproj", "--outfile", G / "mmproj-foodwatch-vlm-f16.gguf"])
    run([PY, conv, src, "--outtype", "q8_0", "--mmproj", "--outfile", G / "mmproj-foodwatch-vlm-q8_0.gguf"])
    q = LLAMA / "bin" / "llama-quantize.exe"
    run([q, G / "foodwatch-vlm-f16.gguf", G / "foodwatch-vlm-q8_0.gguf", "Q8_0"])
    run([q, G / "foodwatch-vlm-f16.gguf", G / "foodwatch-vlm-q4_k_m.gguf", "Q4_K_M"])


def eval_q8():
    run([PY, "-u", "eval_gguf.py", "--model", G / "foodwatch-vlm-q8_0.gguf",
         "--mmproj", G / "mmproj-foodwatch-vlm-f16.gguf", "--tag", "q8"])


def eval_q4():
    run([PY, "-u", "eval_gguf.py", "--model", G / "foodwatch-vlm-q4_k_m.gguf",
         "--mmproj", G / "mmproj-foodwatch-vlm-q8_0.gguf", "--tag", "q4"])


def rj(p):
    try:
        return json.loads(Path(p).read_text())
    except Exception:
        return None


def fmt(v, pct=False):
    if v is None:
        return "n/a"
    return f"{100*v:.1f}%" if pct else f"{v:.2f}"


def write_results():
    v1 = {"n5k/json_valid": 1.0, "n5k/mass_mae_g": 50.02, "n5k/mass_pct_err": 0.334, "n5k/ingredient_f1_strict": 0.471,
          "food101/top1": 0.832}
    v2 = (rj(VLM / "result.json") or {}).get("test", {})
    q8 = (rj(G / "eval_q8.json") or {}).get("test", {})
    q4 = (rj(G / "eval_q4.json") or {}).get("test", {})
    q8s = (rj(G / "eval_q8.json") or {}).get("size_mb", {})
    q4s = (rj(G / "eval_q4.json") or {}).get("size_mb", {})
    c2 = rj(CLS / "result.json") or {}
    ce = rj(CLS / "export_result.json") or {}

    def row(name, m, size):
        return (f"| {name} | {fmt(m.get('n5k/json_valid'), True)} | {fmt(m.get('n5k/mass_mae_g'))} g / "
                f"{fmt(m.get('n5k/mass_pct_err'), True)} | {fmt(m.get('n5k/ingredient_f1_strict'))} / "
                f"{fmt(m.get('n5k/ingredient_f1_lenient'))} | {fmt(m.get('n5k_side/mass_pct_err'), True)} | "
                f"{fmt(m.get('food101/top1'), True)} | {size} |")

    md = f"""# Overnight training results ({dt.date.today()})

All numbers are on held-out **test** photos the models never trained on:
Nutrition5k test plates (506 overhead photos, and 113 angled photos from the side cameras)
and Food-101 test photos.

## Dish classifier (photo -> one of 101 dishes)

| Model | Test top-1 | Test top-5 | File | Size |
|---|---|---|---|---|
| v1 EfficientNet-B0 @224 | 88.66% | 98.06% | `runs/food101_effb0/food101_effb0.onnx` | 16.5 MB |
| **v2 EfficientNetV2-S @288** (best epoch chosen on validation) | **{fmt(c2.get('test_top1'), True)}** | **{fmt(c2.get('test_top5'), True)}** | `runs/food101_efficientnet_v2_s_288/dish_classifier_fp32.onnx` | {fmt(ce.get('size_mb', {}).get('fp32'))} MB |
| **v2 fp16 (recommended for the app)** | {fmt(ce.get('onnx_fp16', {}).get('top1'), True)}* | {fmt(ce.get('onnx_fp16', {}).get('top5'), True)}* | `.../dish_classifier_fp16.onnx` | {fmt(ce.get('size_mb', {}).get('fp16'))} MB |

\\*Scored on 2,020 test photos (20 per dish). On the same photos fp32 ONNX scored
{fmt(ce.get('onnx_fp32', {}).get('top1'), True)} top-1, so fp16 loses nothing. fp32 ONNX vs PyTorch parity: {ce.get('parity_fp32_vs_torch')}.
int8 (static, calibrated) collapsed to {fmt(ce.get('onnx_int8', {}).get('top1'), True)} top-1 even with only Conv/Gemm quantized.
EfficientNet's depthwise convs and SiLU are known to be hard to quantize without quantization-aware training, so I
deleted that file. fp16 is the phone build: it's half the size of fp32, and the iPhone's Neural Engine runs fp16 natively.

## Vision-language model (photo -> foods + grams, or dish name)

| Model | Valid JSON | Plate weight error (MAE / %) | Ingredient F1 strict / lenient | Angled-photo weight error | Dish top-1 | Size |
|---|---|---|---|---|---|---|
{row('v1 256M, image encoder frozen (3 epochs)', v1, '979 MB fp32')}
{row('**v2 256M, image encoder trained, + angled photos (4 epochs)**', v2, '979 MB fp32')}
{row('v2 GGUF Q8_0 (llama.cpp)', q8, f"{fmt(q8s.get('model'))} + {fmt(q8s.get('mmproj'))} MB")}
{row('v2 GGUF Q4_K_M (llama.cpp)', q4, f"{fmt(q4s.get('model'))} + {fmt(q4s.get('mmproj'))} MB")}

v1 had no angled test set, and its lenient F1 wasn't measured. SmolVLM-500M was skipped, by your choice.

## Recommended files for the app

- **Dish name:** the v2 classifier, `dish_classifier_fp16.onnx` (41 MB, same accuracy as fp32).
  Show the top 3 guesses and let the user tap to confirm.
- **Foods + grams:** the v2 VLM as **GGUF Q4_K_M + mmproj Q8_0** (llama.cpp; on iOS via its
  xcframework or the `llama.rn` React Native binding). Use Q8_0 if Q4 is noticeably worse in the table above.
- Files are in `D:\\Coding\\foodwatch-ml\\runs\\vlm_256m_vision\\gguf\\`.

## How the app must call them

**Classifier:** RGB photo, resize the short side to 329 px, center-crop 288x288, scale to 0..1, normalize with
mean [0.485, 0.456, 0.406] and std [0.229, 0.224, 0.225], NCHW float32 input `image`. Softmax over
`logits` (101), then names from `classes.json`.

**VLM (llama.cpp chat, temperature 0):** one image (downscaled so the long side is 512 px) followed by exactly one of these
texts:
- Dish: `What dish is this? Answer with just the dish name.` (max 16 tokens)
- Foods + grams: `List the foods on this plate with their weight in grams as JSON: {{"items":[{{"name":...,"g":...}}],"total_g":...}}`
  (max 160 tokens). Parse the JSON between the first `{{` and the last `}}`. Look up nutrition in USDA
  FoodData Central from the name and grams, and let the user edit the grams before saving.

## Caveats

- Nutrition5k plates come from one cafeteria, so home-cooked meals will look different. Expect larger errors there.
- A single photo has no sense of scale. Large single items (a bowl of rice) are where the grams are least accurate.
- Overnight the GPU slowed sharply (classifier epochs went from about 5 to about 30 minutes), probably laptop power or heat
  throttling once the screen was off. Keep it plugged in with the screen on for future runs.
"""
    (ROOT / "OVERNIGHT_RESULTS.md").write_text(md, encoding="utf-8")


def push():
    dst = REPO / "ml"
    (dst / "scripts").mkdir(parents=True, exist_ok=True)
    for f in (ROOT / "scripts").glob("*.py"):
        shutil.copy2(f, dst / "scripts" / f.name)
    for f in ("TRAINING_NOTES_VLM.md",):
        shutil.copy2(ROOT / "scripts" / f, dst / "scripts" / f)
    shutil.copy2(ROOT / "OVERNIGHT_RESULTS.md", dst / "OVERNIGHT_RESULTS.md")
    shutil.copy2(ROOT / "activate-env.ps1", dst / "activate-env.ps1")
    git = ["git", "-C", str(REPO)]
    run(git + ["add", "ml/scripts", "ml/OVERNIGHT_RESULTS.md", "ml/activate-env.ps1"], cwd=REPO)
    staged = subprocess.run(git + ["diff", "--cached", "--name-only"], capture_output=True, text=True).stdout.split()
    bad = [s for s in staged if s.endswith((".pt", ".onnx", ".gguf", ".safetensors", ".h264", ".jpg", ".png"))]
    diff = subprocess.run(git + ["diff", "--cached"], capture_output=True, text=True, encoding="utf-8",
                          errors="ignore").stdout
    import re  # match real token shapes, not the bare prefixes (which also appear in this very line)
    secrets = re.findall(r"ghp_[A-Za-z0-9]{20,}|github_pat_\w{20,}|sk-[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}"
                         r"|-----BEGIN [A-Z ]*KEY|password=[^\s\"',)]+", diff)
    if bad or secrets:
        run(git + ["reset", "-q"], cwd=REPO)
        raise RuntimeError(f"refusing to commit: binaries {bad} secrets {secrets}")
    if not staged:
        log("nothing new to commit"); return
    msg = ("feat(ml): classifier v2, VLM v2, GGUF export and overnight results\n\n"
           "EfficientNetV2-S dish classifier with ONNX fp32/int8 export; SmolVLM-256M v2 recipe (image encoder\n"
           "trained, angled Nutrition5k frames, validation selection, lenient ingredient metric); llama.cpp GGUF\n"
           "evaluation; overnight queue driver; results write-up.\n\n"
           "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>")
    run(git + ["commit", "-q", "-m", msg], cwd=REPO)
    run(git + ["push", "origin", "ml-training-scripts"], cwd=REPO)


def main():
    keep_awake()
    pid = int(sys.argv[1]) if len(sys.argv) > 1 else 0
    log(f"post-queue started; waiting for queue driver pid {pid}")
    if pid:
        wait_for_queue(pid)
    step("classifier ONNX export", export_classifier)
    step("GGUF conversion", gguf)
    step("GGUF Q8 test", eval_q8)
    step("GGUF Q4 test", eval_q4)
    step("write OVERNIGHT_RESULTS.md", write_results)
    step("commit + push scripts", push)
    log("ALL DONE")


if __name__ == "__main__":
    main()
