"""Training photos for everyday Indian dishes from Wikimedia Commons (openly licensed only).

Same rules as collect_wild.py (CC0 / public domain / CC BY / CC BY-SA, JPEG, >= 400 px, the dish name
in the file title) and every file in the test set (data/wild/wild.csv) is skipped, so the real-world
test stays unseen. Saves 500 px images (a standard Commons thumbnail size, served from cache; odd sizes are rendered on demand and throttled) to data/indian_commons/<dish>/ and attribution rows to
data/indian_commons/rows.jsonl (resumable).

Labels use USDA-friendly names, so a logged item can be looked up in FoodData Central.
"""
import csv
import json
import re
import time
from pathlib import Path

from collect_wild import OK_LICENSE, fetch, get, strip_html

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "indian_commons"
import os
MAX_PER_DISH = int(os.environ.get("MAX_PER_DISH", 150))

# label (USDA-friendly), queries, title keywords
DISHES = [
    ("dal", ["dal tadka", "dal fry", "masoor dal", "toor dal", "dal makhani", "dhal"], ["dal", "dhal", "daal"]),
    ("roti", ["chapati", "roti", "phulka"], ["chapati", "chapatti", "roti", "phulka"]),
    ("paratha", ["paratha", "aloo paratha"], ["paratha", "parotta", "porotta"]),
    ("naan", ["naan", "butter naan"], ["naan"]),
    ("biryani", ["biryani", "biriyani", "hyderabadi biryani"], ["biryani", "biriyani"]),
    ("pulao", ["pulao", "veg pulao", "jeera rice"], ["pulao", "pilaf", "jeera rice"]),
    ("poha", ["poha", "kanda poha", "aval upma"], ["poha", "kanda"]),
    ("upma", ["upma", "rava upma"], ["upma"]),
    ("idli", ["idli", "idli sambar"], ["idli", "idly"]),
    ("dosa", ["dosa", "masala dosa", "plain dosa"], ["dosa", "dosai"]),
    ("uttapam", ["uttapam", "uthappam"], ["uttapam", "uthappam", "oothappam"]),
    ("medu vada", ["medu vada", "vada sambar"], ["vada", "vadai"]),
    ("sambar", ["sambar"], ["sambar", "sambhar"]),
    ("chole", ["chole", "chana masala", "chole bhature"], ["chole", "chana", "chhole"]),
    ("rajma", ["rajma", "rajma chawal"], ["rajma"]),
    ("palak paneer", ["palak paneer", "saag paneer"], ["palak", "saag"]),
    ("paneer tikka", ["paneer tikka"], ["paneer tikka"]),
    ("paneer butter masala", ["paneer butter masala", "shahi paneer", "kadai paneer", "matar paneer"], ["paneer"]),
    ("aloo gobi", ["aloo gobi", "gobi sabzi"], ["aloo gobi", "gobi"]),
    ("bhindi masala", ["bhindi masala", "bhindi fry", "okra fry"], ["bhindi", "okra"]),
    ("egg curry", ["egg curry", "anda curry"], ["egg curry", "anda"]),
    ("khichdi", ["khichdi", "khichuri", "pongal"], ["khichdi", "khichuri", "khichri", "pongal"]),
    ("pav bhaji", ["pav bhaji"], ["pav bhaji", "pavbhaji"]),
    ("chicken tikka masala", ["chicken tikka masala", "butter chicken"], ["tikka masala", "butter chicken", "murgh makhani"]),
    ("aloo paratha", ["aloo paratha"], ["aloo paratha"]),
    ("thali", ["thali", "indian thali", "south indian meals banana leaf"], ["thali", "meals"]),
    ("raita", ["raita", "cucumber raita"], ["raita"]),
    ("dhokla", ["dhokla", "khaman"], ["dhokla", "khaman"]),
    ("pakora", ["pakora", "onion pakoda", "bhaji"], ["pakora", "pakoda", "bhajji"]),
]


# Order to collect in: dishes the first test failed on and the Hugging Face set lacks come first, so a
# time-limited run still covers them. (Dishes already done are skipped quickly on resume.)
PRIORITY = ["poha", "idli", "rajma", "chole", "egg curry", "aloo gobi", "bhindi masala", "palak paneer",
            "paneer tikka", "dosa", "upma", "sambar", "khichdi", "thali", "uttapam", "medu vada",
            "chicken tikka masala", "aloo paratha", "raita"]


def main():
    DISHES.sort(key=lambda d: PRIORITY.index(d[0]) if d[0] in PRIORITY else len(PRIORITY))
    OUT.mkdir(parents=True, exist_ok=True)
    test_titles = {r["title"] for t in ("wild/wild.csv", "fresh/fresh.csv") if (ROOT / "data" / t).exists()
                   for r in csv.DictReader(open(ROOT / "data" / t, encoding="utf-8"))}
    done_file = OUT / "rows.jsonl"
    rows = [json.loads(l) for l in open(done_file, encoding="utf-8")] if done_file.exists() else []
    seen = {r["title"] for r in rows} | test_titles
    only = set(filter(None, os.environ.get("ONLY_DISHES", "").split(",")))
    for label, queries, keys in DISHES:
        if only and label not in only:
            continue
        d = OUT / re.sub(r"[^a-z0-9]+", "_", label)
        d.mkdir(exist_ok=True)
        got = sum(1 for r in rows if r["dish"] == label)
        for q in queries:
            offset = 0
            while got < MAX_PER_DISH and offset < 500:
                res = get({"action": "query", "generator": "search", "gsrsearch": q, "gsrnamespace": 6,
                           "gsrlimit": 50, "gsroffset": offset, "prop": "imageinfo",
                           "iiprop": "url|size|mime|extmetadata", "iiurlwidth": 500})
                offset += 50
                pages = sorted(res.get("query", {}).get("pages", {}).values(), key=lambda p: p.get("index", 0))
                if not pages:
                    break
                for p in pages:
                    if got >= MAX_PER_DISH:
                        break
                    title = p["title"]
                    if title in seen or not any(k in title.lower() for k in keys):
                        continue
                    ii = (p.get("imageinfo") or [{}])[0]
                    if ii.get("mime") != "image/jpeg" or min(ii.get("width", 0), ii.get("height", 0)) < 400:
                        continue
                    meta = ii.get("extmetadata", {})
                    lic = strip_html(meta.get("LicenseShortName", {}).get("value"))
                    if not OK_LICENSE.match(lic):
                        continue
                    name = f"{got:03d}.jpg"
                    try:
                        (d / name).write_bytes(fetch(ii["thumburl"]))
                    except Exception as e:
                        print("skip", title, e, flush=True)
                        continue
                    row = {"file": f"{d.name}/{name}", "dish": label, "source_url": ii.get("descriptionurl", ""),
                           "license": lic, "author": strip_html(meta.get("Artist", {}).get("value"))[:120],
                           "title": title}
                    rows.append(row)
                    seen.add(title)
                    with open(done_file, "a", encoding="utf-8") as f:
                        f.write(json.dumps(row) + "\n")
                    got += 1
                    time.sleep(0.5)
            if got >= MAX_PER_DISH:
                break
        print(f"{label}: {got}", flush=True)
    with open(OUT / "attribution.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)
    print(f"DONE: {len(rows)} photos", flush=True)


if __name__ == "__main__":
    main()
