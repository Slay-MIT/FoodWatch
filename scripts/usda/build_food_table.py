"""Builds src/lib/nutrition/usdaFoods.json: the USDA food table that ships inside the app.

    python scripts/usda/build_food_table.py <folder with the three extracted JSON files>

The app looks up nutrition in this table on the phone instead of calling the USDA API, so
lookups are instant, work offline, have no rate limit and need no key.

Sources (USDA FoodData Central, public domain / CC0, https://fdc.nal.usda.gov/download-datasets):
- Foundation Foods, 2026-10-29: FoodData_Central_foundation_food_json_2026-10-29.zip
- SR Legacy, 2018-04:            FoodData_Central_sr_legacy_food_json_2018-04.zip
- FNDDS 2021-2023 (survey foods, "as eaten", incl. mixed dishes such as curries and biryani),
  2024-10-31:                     FoodData_Central_survey_food_json_2024-10-31.zip
Download them from https://fdc.nal.usda.gov/fdc-datasets/<file name> and unzip into one folder.

Each food keeps: FDC id, description, dataset, kcal, protein, carbs, fat, fiber, sugar (g) and
sodium (mg) per 100 g, and one typical portion (label + grams) when USDA lists one.
Foods without calories, protein, carbs and fat are left out, and so are baby foods, infant
formula, toddler foods and human milk, which a food log for adults never needs.
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "src" / "lib" / "nutrition" / "usdaFoods.json"

SOURCES = [
    # code, file, top-level key, dataset name, release
    ("F", "FoodData_Central_foundation_food_json_2026-10-29.json", "FoundationFoods", "Foundation Foods", "2026-10-29"),
    ("S", "FoodData_Central_sr_legacy_food_json_2018-04.json", "SRLegacyFoods", "SR Legacy", "2018-04"),
    ("N", "surveyDownload.json", "SurveyFoods", "FNDDS (survey foods)", "2024-10-31"),
]

SKIP_CATEGORIES = {"Baby Foods", "Human milk", "Infant formulas"}
SKIP_WORDS = ("babyfood", "baby food", "baby toddler", "infant formula", "human milk", "toddler formula", "toddler meal", "water, baby")


def nutrient_map(food):
    out = {}
    for n in food.get("foodNutrients", []):
        num = (n.get("nutrient") or {}).get("number")
        amt = n.get("amount")
        if num and isinstance(amt, (int, float)):
            out.setdefault(num, amt)
    return out


def first(m, *nums):
    for x in nums:
        if x in m:
            return m[x]
    return None


def category(food):
    c = food.get("foodCategory") or {}
    w = food.get("wweiaFoodCategory") or {}
    return c.get("description") or w.get("wweiaFoodCategoryDescription") or ""


def portion(food, code):
    """One typical portion: FNDDS 'Quantity not specified' is USDA's typical amount; otherwise the first listed."""
    best = None
    for p in food.get("foodPortions", []):
        grams = p.get("gramWeight")
        if not isinstance(grams, (int, float)) or grams <= 0:
            continue
        if code == "N":
            label = (p.get("portionDescription") or "").strip()
        else:
            unit = ((p.get("measureUnit") or {}).get("name") or "").strip()
            mod = (p.get("modifier") or "").strip()
            amount = p.get("value") or p.get("amount") or 1
            amount = int(amount) if float(amount).is_integer() else round(amount, 2)
            what = mod if unit in ("", "undetermined") else f"{unit} {mod}".strip()
            label = f"{amount} {what}".strip()
        if not label or label.lower().startswith("guideline"):
            continue
        if code == "N" and label.lower() == "quantity not specified":
            return [round(grams, 1), "1 serving"]
        if best is None:
            best = [round(grams, 1), label[:60]]
    return best


def r1(x):
    # Foundation Foods computes carbs "by difference", which can come out slightly
    # below zero for meat and fish (-0.7 g at most); nothing can be negative on a plate.
    return max(0.0, round(float(x or 0), 1))


def main(folder: Path):
    foods = []
    skipped = {"incomplete": 0, "baby": 0}
    for code, fname, key, _, _ in SOURCES:
        data = json.loads((folder / fname).read_text(encoding="utf-8"))[key]
        for f in data:
            desc = " ".join((f.get("description") or "").split())
            low = desc.lower()
            if category(f) in SKIP_CATEGORIES or any(w in low for w in SKIP_WORDS):
                skipped["baby"] += 1
                continue
            m = nutrient_map(f)
            kcal = first(m, "208", "958", "957")
            if kcal is None and "268" in m:
                kcal = m["268"] / 4.184
            protein, fat, carbs = m.get("203"), m.get("204"), m.get("205")
            if kcal is None or protein is None or fat is None or carbs is None:
                skipped["incomplete"] += 1
                continue
            row = [
                f["fdcId"], desc, code,
                max(0, round(kcal)), r1(protein), r1(carbs), r1(fat),
                r1(first(m, "291")), r1(first(m, "269", "269.3", "2000")), max(0, round(first(m, "307") or 0)),
            ]
            p = portion(f, code)
            if p:
                row += p
            foods.append(row)

    foods.sort(key=lambda r: (r[1].lower(), r[2]))
    out = {
        "about": "USDA FoodData Central (public domain, CC0). Values per 100 g: kcal, protein, carbs, fat, fiber, sugar (g), sodium (mg). Generated by scripts/usda/build_food_table.py.",
        "columns": ["fdcId", "name", "dataset", "kcal", "protein", "carbs", "fat", "fiber", "sugar", "sodium", "portionGrams", "portionLabel"],
        "datasets": {code: f"{name} {release}" for code, _, _, name, release in SOURCES},
        "foods": foods,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    print(f"{len(foods)} foods -> {OUT.relative_to(ROOT)} ({OUT.stat().st_size / 1e6:.2f} MB); skipped {skipped}")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(Path(sys.argv[1]))
