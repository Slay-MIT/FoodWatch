"""A second, fresh real-world test set: photos never used for training or for the first test.

Wikimedia Commons category pages, newest uploads first (CC0 / PD / CC BY / CC BY-SA). Commons search
kept answering "too busy" for the deep result pages, and Openverse allows 10 anonymous searches a day.
- 4 photos for each Indian dish with a Commons category (24 of the 27 v3 dishes), 6 for each of 8 Western
  Food-101 dishes not in the first test.
- Skips every Commons title already used (data/wild, data/indian_commons) and any photo whose dHash
  is within 8 bits of a training-pool photo (data/indian_pool.jsonl) or a first-test photo.
Output: data/fresh/<dish>/NN.jpg (500 px) + data/fresh/fresh.csv with source URL, license, author.
"""
import csv
import json
import re
import time
from pathlib import Path

from build_indian_pool import TEST_DIST, dhash, near
from collect_wild import OK_LICENSE, fetch, get, strip_html

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
OUT = DATA / "fresh"
PER_INDIAN = 4

# dish -> Commons categories. Category pages are browsed newest-first (no search engine involved:
# Commons search kept answering "too busy", and Openverse allows 10 anonymous searches a day).
INDIAN_CATS = {
    "dal": ["Dal", "Dal makhani"], "roti": ["Roti", "Chapati"], "paratha": ["Paratha", "Parotta"], "naan": ["Naan"],
    "biryani": ["Biryani"], "pulao": ["Pulao"], "poha": ["Poha"], "upma": ["Upma"], "idli": ["Idli"], "dosa": ["Dosa"],
    "chole": ["Chana masala"], "chole bhature": ["Chole bhature"], "rajma": ["Rajma"],
    "palak paneer": ["Palak paneer", "Saag paneer"], "paneer tikka": ["Paneer tikka"],
    "paneer butter masala": ["Shahi paneer"], "bhindi masala": ["Bhindi masala"], "dabeli": ["Dabeli"],
    "dhokla": ["Dhokla"], "jalebi": ["Jalebi"], "kofta": ["Malai kofta"], "pakora": ["Pakora"],
    "pav bhaji": ["Pav bhaji"], "vada pav": ["Vada pav"],
}
WESTERN_CATS = {  # dish -> (food101 label, categories)
    "tacos": ("tacos", ["Tacos"]), "ramen": ("ramen", ["Ramen"]), "chicken wings": ("chicken_wings", ["Chicken wings"]),
    "cheesecake": ("cheesecake", ["Cheesecakes"]), "donuts": ("donuts", ["Doughnuts"]),
    "greek salad": ("greek_salad", ["Greek salad"]), "nachos": ("nachos", ["Nachos"]),
    "grilled salmon": ("grilled_salmon", ["Grilled salmon"]),
}
PER_WESTERN = 6


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    pool_dishes = {json.loads(l)["dish"] for l in open(DATA / "indian_pool.jsonl", encoding="utf-8")}
    used = {r["title"] for r in csv.DictReader(open(DATA / "wild" / "wild.csv", encoding="utf-8"))}
    used |= {json.loads(l)["title"] for l in open(DATA / "indian_commons" / "rows.jsonl", encoding="utf-8")}
    used |= {r["source_url"] for r in csv.DictReader(open(DATA / "wild" / "wild.csv", encoding="utf-8"))}
    used |= {json.loads(l)["source_url"] for l in open(DATA / "indian_commons" / "rows.jsonl", encoding="utf-8")}
    print("hashing training pool + first test...", flush=True)
    seen_h = [dhash(DATA / json.loads(l)["file"]) for l in open(DATA / "indian_pool.jsonl", encoding="utf-8")]
    seen_h += [dhash(f) for f in (DATA / "wild").rglob("*.jpg")]
    jobs = [(d, "indian", d.replace(" ", "_"), c, PER_INDIAN) for d, c in INDIAN_CATS.items() if d in pool_dishes]
    jobs += [(d, "western", lab, c, PER_WESTERN) for d, (lab, c) in WESTERN_CATS.items()]
    rows = []
    for dish, group, label, cats, want in jobs:
        d = OUT / re.sub(r"[^a-z0-9]+", "_", dish)
        d.mkdir(exist_ok=True)
        got = 0
        for cat in cats:
            cont = {}
            while got < want:
                res = get({"action": "query", "generator": "categorymembers", "gcmtitle": f"Category:{cat}",
                           "gcmtype": "file", "gcmlimit": 50, "gcmsort": "timestamp", "gcmdir": "desc",
                           "prop": "imageinfo", "iiprop": "url|size|mime|extmetadata", "iiurlwidth": 500, **cont})
                time.sleep(1)
                pages = list((res or {}).get("query", {}).get("pages", {}).values())
                for p in pages:
                    if got >= want:
                        break
                    title = p["title"]
                    ii = (p.get("imageinfo") or [{}])[0]
                    if title in used or ii.get("descriptionurl") in used:
                        continue
                    if ii.get("mime") != "image/jpeg" or min(ii.get("width", 0), ii.get("height", 0)) < 400:
                        continue
                    meta = ii.get("extmetadata", {})
                    lic = strip_html(meta.get("LicenseShortName", {}).get("value"))
                    if not OK_LICENSE.match(lic):
                        continue
                    path = d / f"{got:02d}.jpg"
                    try:
                        path.write_bytes(fetch(ii["thumburl"]))
                        h = dhash(path)
                    except Exception as e:
                        print("skip", title, e, flush=True)
                        continue
                    used.add(title)
                    if near(h, seen_h, TEST_DIST):
                        path.unlink()
                        continue
                    seen_h.append(h)
                    rows.append({"file": f"{d.name}/{path.name}", "dish": dish, "group": group,
                                 "food101_label": label, "source_url": ii.get("descriptionurl", ""), "license": lic,
                                 "author": strip_html(meta.get("Artist", {}).get("value"))[:120], "title": title})
                    got += 1
                    time.sleep(0.5)
                if "continue" not in (res or {}) or not pages:
                    break
                cont = res["continue"]
            if got >= want:
                break
        print(f"{dish}: {got}", flush=True)
    with open(OUT / "fresh.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)
    print(f"DONE {len(rows)}", flush=True)


if __name__ == "__main__":
    main()
