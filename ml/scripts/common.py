"""Small helpers shared by the training scripts."""
import ctypes
import os
import sys
import time
from pathlib import Path

ES_CONTINUOUS, ES_SYSTEM_REQUIRED = 0x80000000, 0x00000001


def keep_awake() -> None:
    """Stop Windows from sleeping while this process runs. It is not a power-settings change:
    the request ends when the process exits."""
    if sys.platform == "win32":
        ctypes.windll.kernel32.SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED)


def cap_threads() -> None:
    """Windows spawns each DataLoader worker as a full process. Math libraries default to a
    thread pool per CPU thread, each reserving memory, so cap them at 1 (set before importing numpy/torch)."""
    for v in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS"):
        os.environ.setdefault(v, "1")


class Progress:
    """Writes one always-current line to <run>/progress.txt and mirrors it to TensorBoard."""

    def __init__(self, out: Path, total_steps: int, tb=None, note: str = ""):
        self.out, self.total, self.tb, self.note, self.t0 = out, total_steps, tb, note, time.time()

    def update(self, step: int, phase: str, extra: str = "") -> str:
        el = time.time() - self.t0
        frac = min(1.0, step / max(1, self.total))
        eta = el / frac * (1 - frac) if frac > 0 else float("nan")
        line = (f"{phase} | step {step}/{self.total} ({100*frac:.1f}%) | elapsed {el/60:.1f} min | "
                f"ETA {eta/60:.1f} min{self.note} {extra}").rstrip()
        (self.out / "progress.txt").write_text(line + "\n")
        if self.tb is not None:
            self.tb.add_scalar("progress/percent_done", 100 * frac, step)
            if frac > 0:
                self.tb.add_scalar("progress/eta_minutes", eta / 60, step)
        return line
