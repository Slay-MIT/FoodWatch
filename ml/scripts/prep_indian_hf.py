"""Hugging Face `bharat-raghunathan/indian-foods-dataset` -> data/indian_hf/<dish>/NNNN.jpg (long side 512).

PROVENANCE (important): the dataset is tagged CC0-1.0 on Hugging Face, but its card says it mirrors a
Kaggle collection of photos scraped from the web, so the photos' own rights are unclear. Models trained
with it are for local testing; retrain without it (drop source "hf" in build_indian_pool.py) before the
app or weights are shared publicly. Written to data/indian_hf/PROVENANCE.md too.

The raw parquet files (~690 MB) are deleted after conversion.
"""
import io
import json
import re
import shutil
from pathlib import Path

import pyarrow.parquet as pq
from huggingface_hub import snapshot_download
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
REPO = "bharat-raghunathan/indian-foods-dataset"
RAW = ROOT / "data" / "raw" / "indian_hf"
OUT = ROOT / "data" / "indian_hf"

# dataset label -> our label (same names as collect_indian_train.py where the dish overlaps)
LABELS = {
    "biryani": "biryani", "cholebhature": "chole bhature", "dabeli": "dabeli", "dal": "dal", "dhokla": "dhokla",
    "dosa": "dosa", "jalebi": "jalebi", "kathiroll": "kathi roll", "kofta": "kofta", "naan": "naan",
    "pakora": "pakora", "paneer": "paneer butter masala", "panipuri": "pani puri", "pavbhaji": "pav bhaji",
    "vadapav": "vada pav",
}


def main():
    free = shutil.disk_usage(ROOT).free / 1e9
    assert free > 32, f"only {free:.0f} GB free on D:"
    snapshot_download(REPO, repo_type="dataset", local_dir=RAW, allow_patterns=["data/*.parquet", "README.md"])
    OUT.mkdir(parents=True, exist_ok=True)
    shutil.copy(RAW / "README.md", OUT / "dataset_card.md")
    (OUT / "PROVENANCE.md").write_text(
        f"Source: https://huggingface.co/datasets/{REPO} (tagged cc0-1.0).\n\n"
        "Caveat: the dataset card says the photos are mirrored from a Kaggle collection scraped from the web, "
        "so the CC0 tag probably does not cover the photos' own copyright. Used, at the owner's choice, only "
        "for local training/testing. Retrain without this source before sharing the app or the weights "
        "publicly.\n", encoding="utf-8")
    rows, n = [], {}
    for f in sorted((RAW / "data").glob("*.parquet")):
        t = pq.read_table(f)
        names = t.schema.field("label").type  # ClassLabel stored as int; names come from the card metadata
        meta = json.loads(t.schema.metadata[b"huggingface"])
        classes = meta["info"]["features"]["label"]["names"]
        for img, lab in zip(t.column("image").to_pylist(), t.column("label").to_pylist()):
            dish = LABELS[classes[lab]]
            d = OUT / re.sub(r"[^a-z0-9]+", "_", dish)
            d.mkdir(exist_ok=True)
            try:
                im = Image.open(io.BytesIO(img["bytes"])).convert("RGB")
            except Exception:
                continue
            if min(im.size) < 160:
                continue
            im.thumbnail((512, 512))
            i = n[dish] = n.get(dish, 0) + 1
            name = f"{i:04d}.jpg"
            im.save(d / name, quality=92)
            rows.append({"file": f"{d.name}/{name}", "dish": dish, "split": f.name.split("-")[0]})
    with open(OUT / "rows.jsonl", "w", encoding="utf-8") as fh:
        for r in rows:
            fh.write(json.dumps(r) + "\n")
    shutil.rmtree(RAW)  # raw archives no longer needed
    print(json.dumps(n, indent=1), f"\nDONE {len(rows)} photos", flush=True)


if __name__ == "__main__":
    main()
