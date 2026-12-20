"""Collect an 'in the wild' food photo test set from Wikimedia Commons (openly licensed only).

For each dish: full-text search of Commons files, keep JPEGs whose title mentions the dish,
whose license is CC0 / public domain / CC BY / CC BY-SA, and which are at least 400 px.
Saves a 768 px thumbnail to data/wild/<dish>/ and one CSV row per photo with the source page,
license, author and the true dish label. Food-101 label is filled when the dish is one of its 101
classes (so the classifier can be scored on it); otherwise it's empty (out of the classifier's vocabulary).
"""
import csv
import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "wild"
API = "https://commons.wikimedia.org/w/api.php"
UA = "FoodModelEval/0.1 (research test set; contact via project repo)"
PER_DISH = 8

# dish label, group, Food-101 class or "", search query, title keywords (any must match)
DISHES = [
    ("dal", "indian", "", "dal tadka OR dal fry OR masoor dal OR toor dal", ["dal", "dhal", "daal"]),
    ("roti / chapati", "indian", "", "chapati OR roti OR phulka", ["chapati", "roti", "phulka"]),
    ("rice with curry", "indian", "chicken_curry", "chicken curry rice OR curry rice OR thali", ["curry", "thali"]),
    ("biryani", "indian", "", "biryani", ["biryani", "biriyani"]),
    ("paneer dish", "indian", "", "paneer OR palak paneer OR paneer tikka", ["paneer"]),
    ("idli", "indian", "", "idli sambar", ["idli", "idly"]),
    ("dosa", "indian", "", "dosa OR masala dosa", ["dosa", "dosai"]),
    ("poha", "indian", "", "poha", ["poha", "pohe"]),
    ("chole", "indian", "", "chole OR chana masala OR chole bhature", ["chole", "chana", "chhole"]),
    ("rajma", "indian", "", "rajma OR rajma chawal", ["rajma"]),
    ("sabzi", "indian", "", "aloo gobi OR bhindi masala OR sabzi", ["aloo", "gobi", "bhindi", "sabzi", "sabji"]),
    ("samosa", "indian", "samosa", "samosa", ["samosa"]),
    ("egg curry / omelette", "indian", "omelette", "egg curry OR masala omelette", ["egg", "omelette", "omelet"]),
    ("fruit plate", "indian", "", "fruit plate OR sliced mango OR banana fruit bowl", ["fruit", "mango", "banana"]),
    ("pizza", "western", "pizza", "pizza", ["pizza"]),
    ("hamburger", "western", "hamburger", "hamburger", ["hamburger", "burger"]),
    ("caesar salad", "western", "caesar_salad", "caesar salad", ["caesar"]),
    ("spaghetti bolognese", "western", "spaghetti_bolognese", "spaghetti bolognese", ["bolognese"]),
    ("pancakes", "western", "pancakes", "pancakes stack", ["pancake"]),
    ("sushi", "western", "sushi", "sushi", ["sushi"]),
    ("fried rice", "western", "fried_rice", "fried rice", ["fried rice", "fried_rice"]),
    ("french fries", "western", "french_fries", "french fries", ["fries", "frites"]),
    ("steak", "western", "steak", "steak dinner", ["steak"]),
    ("waffles", "western", "waffles", "waffles", ["waffle"]),
]
OK_LICENSE = re.compile(r"^(cc0|public domain|pd|cc by(-sa)?( \d\.\d)?)", re.I)


def fetch(url):
    """GET with backoff: Commons answers 429 when asked too fast."""
    for attempt in range(6):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code != 429 or attempt == 5:
                raise
            wait = int(e.headers.get("Retry-After") or 0) or 10 * (attempt + 1)
            print(f"  429, waiting {wait}s", flush=True)
            time.sleep(wait)


def get(params):
    for attempt in range(6):
        res = json.loads(fetch(API + "?" + urllib.parse.urlencode({**params, "format": "json"})))
        if "error" not in res:
            return res
        # e.g. {"error": {"code": "ratelimited"}} comes back with HTTP 200
        print(f"  API error {res['error'].get('code')}, waiting", flush=True)
        time.sleep(15 * (attempt + 1))
    return {}


def strip_html(s):
    return re.sub(r"<[^>]+>", "", s or "").strip()


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    done_file = OUT / "rows.jsonl"  # one row per saved photo; lets a rerun resume
    rows = [json.loads(l) for l in open(done_file, encoding="utf-8")] if done_file.exists() else []
    for label, group, f101, query, keys in DISHES:
        d = OUT / re.sub(r"[^a-z0-9]+", "_", label.lower()).strip("_")
        d.mkdir(exist_ok=True)
        have = [r for r in rows if r["dish"] == label]
        seen = {r["title"] for r in have}
        got = len(have)
        for q in [x.strip() for x in query.split(" OR ")]:
            offset = 0
            while got < PER_DISH and offset < 150:
                res = get({"action": "query", "generator": "search", "gsrsearch": q,
                           "gsrnamespace": 6, "gsrlimit": 50, "gsroffset": offset, "prop": "imageinfo",
                           "iiprop": "url|size|mime|extmetadata", "iiurlwidth": 768})
                offset += 50
                pages = sorted(res.get("query", {}).get("pages", {}).values(), key=lambda p: p.get("index", 0))
                if not pages:
                    break
                for p in pages:
                    if got >= PER_DISH:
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
                    name = f"{got:02d}.jpg"
                    try:
                        (d / name).write_bytes(fetch(ii["thumburl"]))
                    except Exception as e:
                        print("skip", title, e, flush=True)
                        continue
                    row = {"file": f"{d.name}/{name}", "dish": label, "group": group, "food101_label": f101,
                           "source_url": ii.get("descriptionurl", ""), "license": lic,
                           "author": strip_html(meta.get("Artist", {}).get("value"))[:120], "title": title}
                    rows.append(row)
                    seen.add(title)
                    with open(done_file, "a", encoding="utf-8") as f:
                        f.write(json.dumps(row) + "\n")
                    got += 1
                    time.sleep(1.5)
            if got >= PER_DISH:
                break
        print(f"{label}: {got}", flush=True)
    with open(OUT / "wild.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)
    print(f"DONE: {len(rows)} photos", flush=True)


if __name__ == "__main__":
    main()
