"""Download Nutrition5k overhead RGB photos (official rgb train/test split) and build JSONL labels.

Nutrition5k (Google, CC BY 4.0): ~5k real cafeteria plates, each weighed ingredient by ingredient.
We only take the single overhead photo per dish (skip side-angle videos and depth maps: ~180 GB).
Photos are downscaled to 512 px JPEG on the fly (~60 KB instead of ~410 KB PNG).

Output: data/nutrition5k/images/<dish_id>.jpg, data/nutrition5k/{train,test}.jsonl
Each JSONL row: {"dish_id", "image", "total_g", "items": [{"name", "g"}]}
"""
import csv
import io
import json
import sys
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image

BASE = "https://storage.googleapis.com/nutrition5k_dataset/nutrition5k_dataset"
ROOT = Path(__file__).resolve().parent.parent / "data" / "nutrition5k"
IMG = ROOT / "images"
MIN_GRAMS = 2.0      # drop trace ingredients (salt, a pinch of pepper): not visible, just noise for a photo model
MAX_ITEMS = 8        # keep the 8 heaviest ingredients; long tails are invisible seasonings


def parse_metadata():
    dishes = {}
    for name in ("dish_metadata_cafe1.csv", "dish_metadata_cafe2.csv"):
        with open(ROOT / "meta" / name, newline="") as f:
            for row in csv.reader(f):
                dish_id, total_mass = row[0], float(row[2])
                ingr = row[6:]
                items = []
                for i in range(0, len(ingr) - 6, 7):
                    nm, g = ingr[i + 1].strip(), float(ingr[i + 2])
                    if g >= MIN_GRAMS:
                        items.append({"name": nm, "g": round(g)})
                items.sort(key=lambda x: -x["g"])
                dishes[dish_id] = {"total_g": round(total_mass), "items": items[:MAX_ITEMS]}
    return dishes


def fetch(dish_id: str) -> bool:
    out = IMG / f"{dish_id}.jpg"
    if out.exists():
        return True
    url = f"{BASE}/imagery/realsense_overhead/{dish_id}/rgb.png"
    try:
        data = urllib.request.urlopen(url, timeout=60).read()
    except urllib.error.HTTPError:
        return False
    im = Image.open(io.BytesIO(data)).convert("RGB")
    im.thumbnail((512, 512))
    im.save(out, "JPEG", quality=92)
    return True


def main():
    IMG.mkdir(parents=True, exist_ok=True)
    dishes = parse_metadata()
    for split in ("train", "test"):
        ids = [l.strip() for l in open(ROOT / "meta" / f"rgb_{split}_ids.txt") if l.strip()]
        ids = [d for d in ids if d in dishes and dishes[d]["total_g"] > 0 and dishes[d]["items"]]
        with ThreadPoolExecutor(16) as ex:
            ok = list(ex.map(fetch, ids))
        rows = [{"dish_id": d, "image": f"images/{d}.jpg", **dishes[d]} for d, good in zip(ids, ok) if good]
        with open(ROOT / f"{split}.jsonl", "w") as f:
            for r in rows:
                f.write(json.dumps(r) + "\n")
        print(f"{split}: {len(rows)} dishes with photos (of {len(ids)} listed)", flush=True)
    size = sum(p.stat().st_size for p in IMG.glob("*.jpg"))
    print(f"images on disk: {size/1e6:.0f} MB")


if __name__ == "__main__":
    sys.exit(main())
