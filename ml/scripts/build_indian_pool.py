"""Merge the Indian training sources into data/indian_pool.jsonl, with near-duplicates removed.

Sources: Wikimedia Commons (data/indian_commons, per-file licensed) and the Hugging Face set
(data/indian_hf, provenance caveat in its PROVENANCE.md; pass --no-hf to leave it out).

Dedupe uses a 64-bit difference hash (dHash) of each photo:
- anything within Hamming distance 8 (of 64 bits) of a test photo (data/wild) is dropped, so the real-world test
  stays unseen (same photo re-uploaded, resized or recompressed still matches);
- between/within sources (distance <= 5), the first copy of a near-duplicate is kept.
Rows: {"file": path relative to data/, "dish", "source"}.
"""
import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
TEST_DIST = 8  # strict: anything close to a test photo goes
DUP_DIST = 5   # training near-duplicates: only clear re-uploads/resizes


def dhash(path):
    im = Image.open(path).convert("L").resize((9, 8), Image.Resampling.LANCZOS)
    a = np.asarray(im, dtype=np.int16)
    bits = (a[:, 1:] > a[:, :-1]).flatten()
    return int("".join("1" if b else "0" for b in bits), 2)


def near(h, hashes, dist):
    if not hashes:
        return False
    x = np.bitwise_xor(np.array(hashes, dtype=np.uint64), np.uint64(h))
    return bool((np.unpackbits(x.view(np.uint8).reshape(-1, 8), axis=1).sum(1) <= dist).any())


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--no-hf", action="store_true")
    p.add_argument("--out", default="indian_pool.jsonl", help="file name under data/")
    args = p.parse_args()
    test = [dhash(f) for t in ("wild", "fresh") if (DATA / t).exists() for f in (DATA / t).rglob("*.jpg")]
    sources = [("commons", DATA / "indian_commons")] + ([] if args.no_hf else [("hf", DATA / "indian_hf")])
    kept, seen, drop_test, drop_dup = [], [], 0, 0
    for name, d in sources:
        f = d / "rows.jsonl"
        if not f.exists():
            continue
        for l in open(f, encoding="utf-8"):
            r = json.loads(l)
            path = d / r["file"]
            try:
                h = dhash(path)
            except Exception:
                continue
            if near(h, test, TEST_DIST):
                drop_test += 1
                continue
            if near(h, seen, DUP_DIST):
                drop_dup += 1
                continue
            seen.append(h)
            kept.append({"file": path.relative_to(DATA).as_posix(), "dish": r["dish"], "source": name})
    with open(DATA / args.out, "w", encoding="utf-8") as fh:
        for r in kept:
            fh.write(json.dumps(r) + "\n")
    per = {}
    for r in kept:
        per[r["dish"]] = per.get(r["dish"], 0) + 1
    print(json.dumps(dict(sorted(per.items())), indent=1))
    print(f"kept {len(kept)} | dropped {drop_test} matching the test set, {drop_dup} near-duplicates", flush=True)


if __name__ == "__main__":
    main()
