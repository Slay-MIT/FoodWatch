"""Detached improvement run (v3): Indian dishes + single-dish answers. Each step logs to runs/v3_job.log.

1. Waits for collect_indian_train.py to finish, and until START_UTC.
2. Smoke tests (classifier + VLM, a few minutes) so a crash shows up before the long runs.
3. Classifier v3 (Food-101 + Indian, ~125 classes; from v2) -> ONNX fp16 for the PC test.
4. VLM v3 (from v2 best_model): Indian dish names + single-dish portion answers.
5. VLM v3 -> GGUF (Q4_K_M + mmproj Q8_0), the same formats the app bundles.
6. The same end-to-end harness on the new models -> runs/e2e_v3, scored with the app's TS code.
7. runs/V3_RESULTS.md: before/after table.
A failed step is logged; later steps that need its output are skipped.
"""
import datetime as dt
import json
import os
import subprocess
import time
import traceback
from pathlib import Path

import psutil

from common import keep_awake

ROOT = Path(__file__).resolve().parent.parent
PY = str(ROOT / ".venv" / "Scripts" / "python.exe")
LLAMA = ROOT / "tools" / "llama.cpp"
SRC = next((LLAMA / "src").glob("llama.cpp-*"))
CLS = ROOT / "runs" / "classifier_v3_indian"
VLM = ROOT / "runs" / "vlm_256m_v3_indian"
G = VLM / "gguf"
E2E = ROOT / "runs" / "e2e_v3"
APP = Path(r"D:\Coding\Projects\FoodWatch-models")
LOG = ROOT / "runs" / "v3_job.log"
START_UTC = dt.datetime(2026, 12, 20, 8, 30, tzinfo=dt.timezone.utc)
COLLECT_DEADLINE = dt.datetime(2026, 12, 20, 9, 40, tzinfo=dt.timezone.utc)
ok = {}


def log(msg):
    line = f"[{dt.datetime.now(dt.timezone.utc):%H:%M:%S} UTC] {msg}"
    print(line, flush=True)
    with open(LOG, "a", encoding="utf-8") as f:
        f.write(line + "\n")


def run(cmd, logname, cwd=None, env=None, shell=False):
    with open(ROOT / "runs" / f"v3_{logname}.log", "a", encoding="utf-8") as f:
        rc = subprocess.run(cmd if shell else [str(c) for c in cmd], cwd=cwd or ROOT / "scripts", stdout=f,
                            stderr=subprocess.STDOUT, env=env, shell=shell).returncode
    if rc:
        raise RuntimeError(f"{logname} exited {rc}")


def step(name, fn, needs=()):
    if any(not ok.get(n) for n in needs):
        log(f"SKIP {name} (needs {', '.join(needs)})")
        return
    log(f"START {name}")
    t = time.time()
    try:
        fn()
        ok[name] = True
        log(f"OK {name} ({(time.time()-t)/60:.0f} min)")
    except Exception:
        ok[name] = False
        log(f"FAIL {name}\n{traceback.format_exc()}")


def wait():
    # Wait for the Commons download, but no later than COLLECT_DEADLINE: then stop it (it resumes
    # later if re-run) and train with what is there, so the run still ends the same afternoon.
    while True:
        procs = [p for p in psutil.process_iter(["cmdline"])
                 if "collect_indian_train.py" in " ".join(p.info["cmdline"] or [])]
        if not procs:
            break
        if dt.datetime.now(dt.timezone.utc) >= COLLECT_DEADLINE:
            for p in procs:
                p.terminate()
            log("collector stopped at the deadline")
            break
        time.sleep(60)
    n = sum(1 for _ in open(ROOT / "data" / "indian_commons" / "rows.jsonl", encoding="utf-8"))
    log(f"collector done: {n} Indian photos")
    while dt.datetime.now(dt.timezone.utc) < START_UTC:
        time.sleep(30)


def pool():
    run([PY, "-u", "build_indian_pool.py"], "pool")


def smoke():
    run([PY, "-u", "train_classifier_v3.py", "--smoke", "--run", "classifier_v3_smoke"], "smoke")
    run([PY, "-u", "train_vlm_v2.py", "--smoke", "--run", "vlm_v3_smoke", "--init-from",
         ROOT / "runs" / "vlm_256m_vision" / "best_model", "--train-vision", "--grad-ckpt",
         "--indian", "--dish-items", "--workers", "1"], "smoke")


def classifier():
    run([PY, "-u", "train_classifier_v3.py", "--run", CLS.name, "--epochs", "8"], "classifier")


def export():
    run([PY, "-u", "export_classifier_v2.py", "--run", CLS.name, "--per-class", "10"], "export")


def vlm():
    run([PY, "-u", "train_vlm_v2.py", "--run", VLM.name, "--init-from", ROOT / "runs" / "vlm_256m_vision" / "best_model",
         "--train-vision", "--grad-ckpt", "--epochs", "2", "--lr", "3e-5", "--food101-per-class", "80",
         "--indian", "--indian-per-dish", "250", "--dish-items", "--dish-items-every", "2", "--workers", "2"], "vlm")


def gguf():
    G.mkdir(parents=True, exist_ok=True)
    conv, src = SRC / "convert_hf_to_gguf.py", VLM / "best_model"
    run([PY, conv, src, "--outtype", "f16", "--outfile", G / "foodwatch-vlm-f16.gguf"], "gguf")
    run([PY, conv, src, "--outtype", "q8_0", "--mmproj", "--outfile", G / "mmproj-foodwatch-vlm-q8_0.gguf"], "gguf")
    run([LLAMA / "bin" / "llama-quantize.exe", G / "foodwatch-vlm-f16.gguf", G / "foodwatch-vlm-q4_k_m.gguf",
         "Q4_K_M"], "gguf")
    (G / "foodwatch-vlm-f16.gguf").unlink()  # 0.5 GB, only an intermediate


def harness():
    run([PY, "-u", "e2e_harness.py", "--classifier", CLS / "dish_classifier_fp16.onnx", "--classes",
         CLS / "classes.json", "--vlm", G / "foodwatch-vlm-q4_k_m.gguf", "--mmproj",
         G / "mmproj-foodwatch-vlm-q8_0.gguf", "--out", E2E], "harness")


def score():
    env = dict(os.environ, E2E_RUN=str(E2E).replace("\\", "/"),
               npm_config_cache=str(ROOT / "cache" / "npm"), TEMP=str(ROOT / "tmp"), TMP=str(ROOT / "tmp"))
    run(f'npx tsx "{ROOT / "scripts" / "e2e_score.ts"}"', "score", cwd=APP, env=env, shell=True)


PAD = {"wheat berry", "chard", "olive oil", "honeydew melons", "cantaloupe", "arugula", "bulgur", "spinach (raw)"}


def padding(run_dir):
    out = {}
    for l in open(run_dir / "raw.jsonl", encoding="utf-8"):
        r = json.loads(l)
        t = r["vlm_items_text"]
        try:
            names = [i["name"] for i in json.loads(t[t.index("{"):t.rindex("}") + 1])["items"]]
        except Exception:
            names = []
        a = out.setdefault(r["set"], [0, 0, 0])
        a[0] += 1; a[1] += any(n in PAD for n in names); a[2] += len(names)
    return out


def results():
    old, new = padding(ROOT / "runs" / "e2e"), padding(E2E)
    md = ["# v3 (Indian dishes + single-dish answers): before / after", "",
          f"Written {dt.datetime.now(dt.timezone.utc):%Y-%m-%d %H:%M} UTC by run_v3_job.py.", "",
          "## Made-up filler items (wheat berry, chard, olive oil, melon...) and list length", "",
          "| Set | v2: lists with filler | v3: lists with filler | v2 avg items | v3 avg items |", "|---|---|---|---|---|"]
    for k in old:
        o, n = old[k], new.get(k, [1, 0, 0])
        md.append(f"| {k} | {o[1]/o[0]:.0%} | {n[1]/n[0]:.0%} | {o[2]/o[0]:.1f} | {n[2]/n[0]:.1f} |")
    for tag, d in (("v2 (current release)", ROOT / "runs" / "e2e"), ("v3", E2E)):
        md += ["", f"## {tag}", "", (d / "score.md").read_text(encoding="utf-8")]
    for tag, f in (("Classifier v3", CLS / "result.json"), ("Classifier v3 ONNX", CLS / "export_result.json"),
                   ("VLM v3 (PyTorch, standard test sets)", VLM / "result.json")):
        if f.exists():
            md += ["", f"## {tag}", "", "```json", f.read_text(), "```"]
    (ROOT / "runs" / "V3_RESULTS.md").write_text("\n".join(md), encoding="utf-8")


def main():
    keep_awake()
    log("job started")
    step("wait", wait)
    step("pool", pool, needs=("wait",))
    step("smoke", smoke, needs=("pool",))
    step("classifier", classifier, needs=("smoke",))
    step("export", export, needs=("classifier",))
    step("vlm", vlm, needs=("smoke",))
    step("gguf", gguf, needs=("vlm",))
    step("harness", harness, needs=("gguf", "export"))
    step("score", score, needs=("harness",))
    step("results", results, needs=("score",))
    log("DONE " + json.dumps(ok))


if __name__ == "__main__":
    main()
