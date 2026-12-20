"""Overnight queue: runs the training jobs one after another, unattended.

- Each job's output goes to runs/queue_logs/<job>.log. A job that fails is retried once, then
  skipped, and the queue moves on.
- runs/queue_status.txt always shows: which job is running, its own progress line, and the
  overall ETA.
- Keeps Windows awake while running (no power-settings change; the request ends with the process).
- Waits for the angled-photo download (prep_n5k_side.py, started separately) before the VLM jobs.

    python scripts/queue_overnight.py
"""
import datetime as dt
import json
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path

from common import keep_awake

ROOT = Path(__file__).resolve().parent.parent
PY = str(ROOT / ".venv" / "Scripts" / "python.exe")
LOGS = ROOT / "runs" / "queue_logs"
STATUS = ROOT / "runs" / "queue_status.txt"

# (name, args, run folder holding progress.txt, estimated minutes, needs side photos)
JOBS = [
    ("classifier_v2", ["scripts/train_food101_v2.py", "--arch", "efficientnet_v2_s", "--img-size", "288",
                       "--epochs", "15", "--workers", "3"], "food101_efficientnet_v2_s_288", 80, False),
    ("vlm_256m_vision", ["scripts/train_vlm_v2.py", "--model", "256m", "--train-vision", "--grad-ckpt",
                         "--epochs", "4", "--food101-per-class", "150", "--workers", "2"], "vlm_256m_vision", 110, True),
    ("vlm_500m_lora", ["scripts/train_vlm_v2.py", "--model", "500m", "--lora", "--grad-ckpt",
                       "--epochs", "3", "--food101-per-class", "150", "--workers", "2"], "vlm_500m_lora", 120, True),
]

state = {"job": "starting", "i": 0, "t_job": time.time(), "results": []}


def side_download_done() -> bool:
    log = ROOT / "runs" / "prep_side.log"
    return log.exists() and "DONE:" in log.read_text(errors="ignore")


def write_status():
    while True:
        i, name = state["i"], state["job"]
        lines = [f"Updated {dt.datetime.now():%H:%M:%S}", ""]
        for k, (jn, _, run, est, _) in enumerate(JOBS):
            mark = "done" if k < i else ("RUNNING" if k == i else "waiting")
            res = next((r for r in state["results"] if r["job"] == jn), None)
            if res:
                mark = res["status"]
            lines.append(f"[{mark:>8}] {jn} (~{est} min)")
        remaining = 0.0
        if i < len(JOBS):
            _, _, run, est, _ = JOBS[i]
            prog = ROOT / "runs" / run / "progress.txt"
            cur = prog.read_text().strip() if prog.exists() else "(starting...)"
            el = (time.time() - state["t_job"]) / 60
            remaining = max(est - el, 5) + sum(j[3] for j in JOBS[i + 1:])
            lines += ["", f"Current: {name}  (running {el:.0f} min)", f"  {cur}"]
        eta = dt.datetime.now() + dt.timedelta(minutes=remaining)
        lines += ["", f"Overall: about {remaining:.0f} min left -> done around {eta:%H:%M}"
                  if i < len(JOBS) else "Overall: queue finished"]
        lines.append(f"D: free {shutil.disk_usage(ROOT).free/1e9:.1f} GB")
        STATUS.write_text("\n".join(lines) + "\n")
        if i >= len(JOBS):
            return
        time.sleep(30)


def main():
    keep_awake()
    LOGS.mkdir(parents=True, exist_ok=True)
    threading.Thread(target=write_status, daemon=True).start()
    for i, (name, args, run, est, needs_side) in enumerate(JOBS):
        state.update(i=i, job=name, t_job=time.time())
        if needs_side:
            while not side_download_done():
                state["job"] = f"{name} (waiting for angled-photo download)"
                time.sleep(60)
            state["job"] = name
        status = "FAILED"
        for attempt in (1, 2):
            if shutil.disk_usage(ROOT).free / 1e9 < 30:
                status = "SKIPPED (D: below 30 GB free)"; break
            with open(LOGS / f"{name}.log", "a") as log:
                log.write(f"\n===== attempt {attempt} at {dt.datetime.now():%H:%M:%S} =====\n"); log.flush()
                rc = subprocess.run([PY, "-u", *args], cwd=ROOT, stdout=log, stderr=subprocess.STDOUT).returncode
            if rc == 0:
                status = "done"; break
            status = f"FAILED (exit {rc})"
            time.sleep(30)
        state["results"].append({"job": name, "status": status, "minutes": round((time.time() - state["t_job"]) / 60)})
        (ROOT / "runs" / "queue_results.json").write_text(json.dumps(state["results"], indent=2))
    state.update(i=len(JOBS), job="finished")
    time.sleep(1)
    write_status()


if __name__ == "__main__":
    sys.exit(main())
