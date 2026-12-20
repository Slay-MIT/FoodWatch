"""Angled plate photos from Nutrition5k side-angle videos (they look more like a phone photo
than the straight-down overhead shot).

For each chosen dish: download ONE camera's raw .h264 video (~35-45 MB), keep 3 frames
(10% / 50% / 90% through; the plate turns, so these show different sides), save them as 512 px JPEG,
then delete the video. Peak extra disk use is a single video.

Dish choice keeps the official split: train dishes -> side_train.jsonl, test dishes -> side_test.jsonl.
Train dishes that have NO overhead photo come first, because they add plates the model has never seen.

Budget guards: stops at --max-gb downloaded, or if D: free space drops below --min-free-gb.
"""
import argparse
import json
import random
import shutil
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

import cv2

from prep_nutrition5k import BASE, ROOT, parse_metadata

TMP = ROOT.parent.parent / "tmp"
IMG = ROOT / "images_side"


def frames_from(video: Path, out_stem: str) -> list[str]:
    # Raw .h264 streams carry no frame count, so count first (grab() skips the pixel copy),
    # then re-read keeping only 3 frames: holding all ~300 1080p frames would need ~1.8 GB of RAM.
    cap = cv2.VideoCapture(str(video))
    total = 0
    while cap.grab():
        total += 1
    cap.release()
    if total < 10:
        return []
    want = {int(total * q): k for k, q in enumerate((0.1, 0.5, 0.9))}
    picked = {}
    cap = cv2.VideoCapture(str(video))
    i = 0
    while cap.grab():
        if i in want:
            ok, f = cap.retrieve()
            if ok:
                picked[want[i]] = f
        i += 1
    cap.release()
    names = []
    for k in sorted(picked):
        f = picked[k]
        h, w = f.shape[:2]
        s = 512 / max(h, w)
        f = cv2.resize(f, (round(w * s), round(h * s)), interpolation=cv2.INTER_AREA)
        name = f"{out_stem}_{k}.jpg"
        cv2.imwrite(str(IMG / name), f, [cv2.IMWRITE_JPEG_QUALITY, 92])
        names.append(f"images_side/{name}")
    return names


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--max-gb", type=float, default=20.0)
    p.add_argument("--min-free-gb", type=float, default=30.0)
    p.add_argument("--test-dishes", type=int, default=120)
    p.add_argument("--seed", type=int, default=0)
    p.add_argument("--threads", type=int, default=6)
    args = p.parse_args()
    IMG.mkdir(parents=True, exist_ok=True); TMP.mkdir(parents=True, exist_ok=True)
    rng = random.Random(args.seed)
    dishes = parse_metadata()
    have_overhead = {json.loads(l)["dish_id"] for s in ("train", "test") for l in open(ROOT / f"{s}.jsonl")}

    def ids(split):
        out = [l.strip() for l in open(ROOT / "meta" / f"rgb_{split}_ids.txt") if l.strip()]
        return [d for d in out if d in dishes and dishes[d]["total_g"] > 0 and dishes[d]["items"]]

    tr = ids("train"); rng.shuffle(tr)
    tr.sort(key=lambda d: d in have_overhead)  # new dishes first (stable sort keeps the shuffle within groups)
    te = ids("test"); rng.shuffle(te); te = te[:args.test_dishes]
    plan = [("test", d) for d in te] + [("train", d) for d in tr]

    done = {"train": [], "test": []}
    for split in done:  # resume: keep what an earlier run already extracted
        f = ROOT / f"side_{split}.jsonl"
        if f.exists():
            done[split] = [json.loads(l) for l in open(f)]
    finished = {r["dish_id"] for rows in done.values() for r in rows}

    # Several downloads at once: a single connection to the bucket only gives ~2 MB/s.
    import threading
    from concurrent.futures import ThreadPoolExecutor
    lock = threading.Lock()
    stats = {"bytes": 0, "n": 0, "stop": False}
    t0 = time.time()

    def work(job):
        split, d = job
        if d in finished or stats["stop"]:
            return
        with lock:
            if stats["bytes"] / 1e9 >= args.max_gb or shutil.disk_usage(ROOT).free / 1e9 < args.min_free_gb:
                if not stats["stop"]:
                    print(f"stopping: budget {stats['bytes']/1e9:.1f} GB or low disk", flush=True)
                stats["stop"] = True
                return
        cam = random.Random(d).choice("ABCD")
        vid = TMP / f"{d}.h264"
        names = []
        for c in [cam] + [x for x in "ABCD" if x != cam]:
            try:
                with urllib.request.urlopen(f"{BASE}/imagery/side_angles/{d}/camera_{c}.h264", timeout=120) as r, \
                        open(vid, "wb") as f:
                    shutil.copyfileobj(r, f, 8 << 20)
            except urllib.error.HTTPError:
                continue
            except Exception as e:  # network hiccup: skip this dish
                print(f"skip {d}: {e}", flush=True)
                break
            size = vid.stat().st_size
            names = frames_from(vid, f"{d}_{c}")
            vid.unlink()
            with lock:
                stats["bytes"] += size
            break
        with lock:
            stats["n"] += 1
            if names:
                row = {"dish_id": d, "images": names, **dishes[d]}
                done[split].append(row)
                with open(ROOT / f"side_{split}.jsonl", "a") as f:
                    f.write(json.dumps(row) + "\n")
            if stats["n"] % 20 == 0:
                el = time.time() - t0
                print(f"{stats['n']} dishes tried | train {len(done['train'])} test {len(done['test'])} | "
                      f"{stats['bytes']/1e9:.1f} GB | {stats['bytes']/1e6/max(1, el):.1f} MB/s", flush=True)

    with ThreadPoolExecutor(args.threads) as ex:
        list(ex.map(work, plan))
    got_bytes = stats["bytes"]
    print(f"DONE: train {len(done['train'])} dishes, test {len(done['test'])} dishes, "
          f"{got_bytes/1e9:.1f} GB downloaded this run", flush=True)


if __name__ == "__main__":
    sys.exit(main())
