"""Builds src/lib/ml/dishServings.json: one standard serving per dish the classifier knows.

    python scripts/servings/build_servings.py

Sources:
- Indian dishes: the Katori Indian Food Dataset (katori-indian-food-dataset.csv, version 2026.11.17,
  CC BY 4.0, https://getkatori.com/data). "home" rows: serving grams and kcal/protein/carbs/fat per
  100 g (Katori derives them from USDA FoodData Central). Fiber, sugar and sodium are not in Katori;
  the app fills them from USDA when it can.
- Other dishes (Food-101 classes and the Indian dishes Katori doesn't list): a hand-made table of
  typical single servings (restaurant/home plate, grams). These are approximations, which is why the
  app shows Small / Medium / Large and lets you edit the grams. Their nutrients come from USDA
  FoodData Central at log time (searched with `usda`).
"""
import csv
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
CLASSES = HERE / "classes.json"  # the dish classifier's labels (same file as the models-v2 release)
OUT = ROOT / "src" / "lib" / "ml" / "dishServings.json"

# classifier label -> Katori dish (home preparation)
KATORI = {
    "biryani": "Chicken biryani", "chole": "Chana masala", "chole_bhature": "Chole bhature", "dal": "Dal tadka",
    "dosa": "Dosa", "idli": "Idli", "jalebi": "Jalebi", "naan": "Naan", "pakora": "Pakora",
    "palak_paneer": "Palak paneer", "paneer_butter_masala": "Paneer butter masala", "paneer_tikka": "Paneer tikka",
    "pani_puri": "Pani puri", "paratha": "Paratha", "poha": "Poha", "pulao": "Veg pulao", "rajma": "Rajma chawal",
    "roti": "Roti", "upma": "Upma", "samosa": "Samosa", "chicken_curry": "Chicken curry",
}

# label -> (serving description, grams, USDA search query). Approximate typical servings.
CURATED = {
    "apple_pie": ("1 slice", 125, "apple pie"), "baby_back_ribs": ("half rack", 300, "pork ribs cooked"),
    "baklava": ("2 pieces", 60, "baklava"), "beef_carpaccio": ("1 plate", 100, "beef raw"),
    "beef_tartare": ("1 plate", 150, "beef raw ground"), "beet_salad": ("1 bowl", 180, "beet salad"),
    "beignets": ("3 pieces", 90, "beignet"), "bibimbap": ("1 bowl", 450, "bibimbap"),
    "bread_pudding": ("1 bowl", 150, "bread pudding"), "breakfast_burrito": ("1 burrito", 250, "breakfast burrito"),
    "bruschetta": ("3 pieces", 120, "bruschetta"), "caesar_salad": ("1 bowl", 200, "caesar salad"),
    "cannoli": ("2 pieces", 120, "cannoli"), "caprese_salad": ("1 plate", 200, "caprese salad"),
    "carrot_cake": ("1 slice", 130, "carrot cake"), "ceviche": ("1 bowl", 200, "ceviche"),
    "cheese_plate": ("1 plate", 100, "cheese"), "cheesecake": ("1 slice", 125, "cheesecake"),
    "chicken_quesadilla": ("1 quesadilla", 250, "chicken quesadilla"), "chicken_wings": ("6 wings", 200, "chicken wings"),
    "chocolate_cake": ("1 slice", 110, "chocolate cake"), "chocolate_mousse": ("1 cup", 120, "chocolate mousse"),
    "churros": ("3 churros", 90, "churros"), "clam_chowder": ("1 bowl", 250, "clam chowder"),
    "club_sandwich": ("1 sandwich", 250, "club sandwich"), "crab_cakes": ("2 cakes", 150, "crab cake"),
    "creme_brulee": ("1 ramekin", 120, "creme brulee"), "croque_madame": ("1 sandwich", 250, "ham and cheese sandwich"),
    "cup_cakes": ("1 cupcake", 70, "cupcake"), "deviled_eggs": ("4 halves", 120, "deviled eggs"),
    "donuts": ("1 donut", 70, "doughnut"), "dumplings": ("6 dumplings", 150, "dumplings"),
    "edamame": ("1 bowl", 120, "edamame"), "eggs_benedict": ("2 halves", 300, "eggs benedict"),
    "escargots": ("6 snails", 100, "snails"), "falafel": ("4 pieces", 100, "falafel"),
    "filet_mignon": ("1 steak", 200, "beef tenderloin steak cooked"), "fish_and_chips": ("1 plate", 400, "fish and chips"),
    "foie_gras": ("1 slice", 60, "foie gras"), "french_fries": ("1 medium serving", 120, "french fries"),
    "french_onion_soup": ("1 bowl", 300, "french onion soup"), "french_toast": ("2 slices", 150, "french toast"),
    "fried_calamari": ("1 plate", 150, "fried calamari"), "fried_rice": ("1 plate", 300, "fried rice"),
    "frozen_yogurt": ("1 cup", 150, "frozen yogurt"), "garlic_bread": ("2 slices", 80, "garlic bread"),
    "gnocchi": ("1 plate", 250, "gnocchi"), "greek_salad": ("1 bowl", 250, "greek salad"),
    "grilled_cheese_sandwich": ("1 sandwich", 150, "grilled cheese sandwich"),
    "grilled_salmon": ("1 fillet", 170, "salmon cooked"), "guacamole": ("1/2 cup", 120, "guacamole"),
    "gyoza": ("6 pieces", 150, "potsticker"), "hamburger": ("1 burger", 220, "hamburger"),
    "hot_and_sour_soup": ("1 bowl", 250, "hot and sour soup"), "hot_dog": ("1 hot dog in bun", 100, "hot dog with bun"),
    "huevos_rancheros": ("1 plate", 300, "huevos rancheros"), "hummus": ("1/4 cup", 60, "hummus"),
    "ice_cream": ("2 scoops", 130, "ice cream"), "lasagna": ("1 piece", 300, "lasagna"),
    "lobster_bisque": ("1 bowl", 250, "lobster bisque"), "lobster_roll_sandwich": ("1 roll", 200, "lobster roll"),
    "macaroni_and_cheese": ("1 bowl", 250, "macaroni and cheese"), "macarons": ("3 macarons", 45, "macaron"),
    "miso_soup": ("1 bowl", 250, "miso soup"), "mussels": ("1 bowl", 300, "mussels cooked"),
    "nachos": ("1 plate", 250, "nachos"), "omelette": ("2-egg omelette", 150, "omelet"),
    "onion_rings": ("1 serving", 120, "onion rings"), "oysters": ("6 oysters", 90, "oysters raw"),
    "pad_thai": ("1 plate", 350, "pad thai"), "paella": ("1 plate", 350, "paella"),
    "pancakes": ("3 pancakes", 180, "pancakes"), "panna_cotta": ("1 cup", 130, "panna cotta"),
    "peking_duck": ("1 plate", 200, "roast duck"), "pho": ("1 bowl", 600, "pho"),
    "pizza": ("2 slices", 220, "pizza"), "pork_chop": ("1 chop", 180, "pork chop cooked"),
    "poutine": ("1 serving", 350, "poutine"), "prime_rib": ("1 slice", 280, "prime rib cooked"),
    "pulled_pork_sandwich": ("1 sandwich", 250, "pulled pork sandwich"), "ramen": ("1 bowl", 550, "ramen soup"),
    "ravioli": ("1 plate", 250, "ravioli"), "red_velvet_cake": ("1 slice", 110, "red velvet cake"),
    "risotto": ("1 plate", 300, "risotto"), "sashimi": ("8 pieces", 120, "raw fish sashimi"),
    "scallops": ("5 scallops", 120, "scallops cooked"), "seaweed_salad": ("1 bowl", 100, "seaweed salad"),
    "shrimp_and_grits": ("1 bowl", 350, "shrimp and grits"), "spaghetti_bolognese": ("1 plate", 350, "spaghetti with meat sauce"),
    "spaghetti_carbonara": ("1 plate", 300, "spaghetti carbonara"), "spring_rolls": ("2 rolls", 120, "spring roll"),
    "steak": ("1 steak", 220, "beef steak cooked"), "strawberry_shortcake": ("1 piece", 150, "strawberry shortcake"),
    "sushi": ("8 pieces", 200, "sushi"), "tacos": ("2 tacos", 200, "taco"), "takoyaki": ("6 balls", 150, "takoyaki"),
    "tiramisu": ("1 piece", 120, "tiramisu"), "tuna_tartare": ("1 plate", 120, "tuna raw"),
    "waffles": ("2 waffles", 150, "waffle"),
    # Indian dishes Katori doesn't list
    "bhindi_masala": ("1 katori", 150, "okra cooked"), "dabeli": ("1 dabeli", 130, "potato sandwich"),
    "dhokla": ("4 pieces", 120, "dhokla"), "egg_curry": ("1 katori + 2 eggs", 220, "egg curry"),
    "kathi_roll": ("1 roll", 200, "chicken wrap"), "kofta": ("1 katori", 200, "kofta curry"),
    "pav_bhaji": ("1 plate (2 pav)", 300, "pav bhaji"), "vada_pav": ("1 vada pav", 150, "vada pav"),
}


def num(x):
    return float(x) if x not in ("", None) else 0.0


def main():
    labels = json.loads(CLASSES.read_text())
    rows = {r["dish"]: r for r in csv.DictReader(open(HERE / "katori-indian-food-dataset.csv", encoding="utf-8"))
            if r["preparation"] == "home"}
    out = {}
    for label in labels:
        if label in KATORI:
            r = rows[KATORI[label]]
            out[label] = {
                "serving": r["serving"], "grams": round(num(r["serving_g"])),
                "per100g": {"calories": num(r["kcal_per_100g"]), "protein": num(r["protein_g_per_100g"]),
                            "carbs": num(r["carbs_g_per_100g"]), "fat": num(r["fat_g_per_100g"])},
                "source": "katori", "katori": r["dish"], "usda": r["dish"].lower(),
            }
        elif label in CURATED:
            serving, grams, query = CURATED[label]
            out[label] = {"serving": serving, "grams": grams, "source": "curated", "usda": query}
        else:
            raise SystemExit(f"no serving for {label}")
    OUT.write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"{len(out)} dishes ({sum(v['source'] == 'katori' for v in out.values())} from Katori) -> {OUT}")


if __name__ == "__main__":
    main()
