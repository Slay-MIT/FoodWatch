# v4: before / after

Written 2026-12-20 14:39 UTC by run_fresh_v4.py.

Trained because v3 missed the bar: {"ind_top3": 0.746, "ind_top1": 0.603, "ind_vlm": 0.619, "west_top3": 0.939, "filler": 0.021}
Weak dishes targeted: bhindi masala, chole, kofta, naan, pakora, paneer butter masala, paneer tikka, poha, rajma, upma

v4: {"ind_top3": 0.81, "ind_top1": 0.619, "ind_vlm": 0.667, "west_top3": 0.909, "filler": 0.01} -> **still misses the bar**

### v3, fresh + first real-world sets

| Set | Photos | Top-1 chip | Right dish in top-3 | VLM dish answer | Lists with made-up filler | Valid JSON | ms |
|---|---|---|---|---|---|---|---|
| fresh_indian | 63 | 60.3% | 74.6% | 61.9% | 0.0% | 100% | 565 |
| fresh_western | 33 | 69.7% | 93.9% | 75.8% | 6.1% | 100% | 525 |

| Set / dish | n | Top-1 | Top-3 | VLM | Example failure |
|---|---|---|---|---|---|

### v4, fresh + first real-world sets

| Set | Photos | Top-1 chip | Right dish in top-3 | VLM dish answer | Lists with made-up filler | Valid JSON | ms |
|---|---|---|---|---|---|---|---|
| fresh_indian | 63 | 61.9% | 81.0% | 66.7% | 0.0% | 100% | 609 |
| fresh_western | 33 | 66.7% | 90.9% | 81.8% | 3.0% | 100% | 619 |
| wild_indian | 97 | 46.4% | 57.7% | 50.5% | 1.0% | 100% | 648 |
| wild_western | 73 | 75.3% | 89.0% | 79.5% | 0.0% | 100% | 634 |

| Set / dish | n | Top-1 | Top-3 | VLM | Example failure |
|---|---|---|---|---|---|
| fresh_indian|bhindi masala | 1 | 0% | 100% | 0% |  |
| fresh_indian|biryani | 3 | 33% | 100% | 33% |  |
| fresh_indian|chole | 3 | 0% | 67% | 67% | chips=['naan', 'rajma', 'paneer_butter_masala'] vlm=' chicken curry' items=['chicken curry'] |
| fresh_indian|chole bhature | 4 | 100% | 100% | 100% |  |
| fresh_indian|dabeli | 4 | 100% | 100% | 100% |  |
| fresh_indian|dal | 1 | 0% | 100% | 0% |  |
| fresh_indian|dhokla | 2 | 100% | 100% | 100% |  |
| fresh_indian|dosa | 4 | 50% | 75% | 75% | chips=['pulao', 'apple_pie', 'macaroni_and_cheese'] vlm=' idli' items=['idli'] |
| fresh_indian|idli | 3 | 100% | 100% | 100% |  |
| fresh_indian|jalebi | 3 | 67% | 100% | 100% |  |
| fresh_indian|kofta | 2 | 0% | 0% | 50% | chips=['chicken_curry', 'paneer_butter_masala', 'chicken_quesadilla'] vlm=' chicken curry' items=['chicken curry'] |
| fresh_indian|naan | 3 | 100% | 100% | 67% |  |
| fresh_indian|pakora | 2 | 0% | 50% | 50% | chips=['samosa', 'chole', 'paneer_tikka'] vlm=' dal' items=['dal'] |
| fresh_indian|palak paneer | 4 | 75% | 75% | 75% | chips=['paneer_butter_masala', 'egg_curry', 'hot_and_sour_soup'] vlm=' paneer butter masala' items=['paneer butter masala'] |
| fresh_indian|paneer butter masala | 3 | 67% | 100% | 0% |  |
| fresh_indian|paneer tikka | 3 | 67% | 67% | 67% | chips=['chicken_wings', 'pakora', 'idli'] vlm=' pakora' items=['pakora'] |
| fresh_indian|paratha | 4 | 25% | 50% | 25% | chips=['chole', 'naan', 'paneer_butter_masala'] vlm=' naan' items=['naan'] |
| fresh_indian|pav bhaji | 2 | 100% | 100% | 100% |  |
| fresh_indian|poha | 3 | 67% | 67% | 67% | chips=['paratha', 'upma', 'rajma'] vlm=' idli' items=['kofta'] |
| fresh_indian|pulao | 1 | 100% | 100% | 100% |  |
| fresh_indian|rajma | 2 | 50% | 50% | 50% | chips=['dal', 'chicken_curry', 'paratha'] vlm=' dal' items=['dal'] |
| fresh_indian|roti | 1 | 0% | 100% | 0% |  |
| fresh_indian|upma | 2 | 50% | 50% | 50% | chips=['poha', 'paella', 'biryani'] vlm=' poha' items=['poha'] |
| fresh_indian|vada pav | 3 | 100% | 100% | 100% |  |
| fresh_western|cheesecake | 6 | 67% | 83% | 33% | chips=['chocolate_cake', 'chocolate_mousse', 'roti'] vlm=' chocolate cake' items=['chocolate cake'] |
| fresh_western|chicken wings | 1 | 100% | 100% | 100% |  |
| fresh_western|donuts | 4 | 75% | 100% | 100% |  |
| fresh_western|greek salad | 4 | 75% | 100% | 100% |  |
| fresh_western|grilled salmon | 6 | 17% | 67% | 83% | chips=['sushi', 'dal', 'sashimi'] vlm=' sushi' items=['sushi'] |
| fresh_western|nachos | 3 | 67% | 100% | 100% |  |
| fresh_western|ramen | 4 | 100% | 100% | 100% |  |
| fresh_western|tacos | 5 | 80% | 100% | 80% |  |
| wild_indian|biryani | 8 | 62% | 100% | 62% |  |
| wild_indian|chole | 8 | 100% | 100% | 100% |  |
| wild_indian|dal | 5 | 60% | 100% | 80% |  |
| wild_indian|dosa | 8 | 100% | 100% | 100% |  |
| wild_indian|egg curry / omelette | 8 | 0% | 0% | 50% | chips=['dal', 'idli', 'beet_salad'] vlm=' egg curry' items=['egg curry'] |
| wild_indian|fruit plate | 7 | 0% | 0% | 0% | chips=['pulao', 'idli', 'red_velvet_cake'] vlm=' pho' items=['deprecated', 'carrot'] |
| wild_indian|idli | 4 | 100% | 100% | 100% |  |
| wild_indian|paneer dish | 5 | 0% | 0% | 0% | chips=['pakora', 'gnocchi', 'idli'] vlm=' pakora' items=['pakora'] |
| wild_indian|poha | 4 | 75% | 75% | 75% | chips=['paneer_butter_masala', 'naan', 'donuts'] vlm=' chole' items=['chole'] |
| wild_indian|rajma | 8 | 75% | 88% | 62% | chips=['huevos_rancheros', 'ravioli', 'egg_curry'] vlm=' egg curry' items=['dal'] |
| wild_indian|rice with curry | 8 | 0% | 12% | 0% | chips=['dal', 'poha', 'omelette'] vlm=' dal' items=['dal'] |
| wild_indian|roti / chapati | 8 | 0% | 50% | 25% | chips=['paratha', 'ravioli', 'egg_curry'] vlm=' roti' items=['poha'] |
| wild_indian|sabzi | 8 | 0% | 0% | 0% | chips=['chicken_curry', 'dal', 'bhindi_masala'] vlm=' carrot cake' items=['poha'] |
| wild_indian|samosa | 8 | 100% | 100% | 75% |  |
| wild_western|caesar salad | 8 | 75% | 100% | 62% |  |
| wild_western|french fries | 8 | 62% | 62% | 75% | chips=['croque_madame', 'naan', 'poutine'] vlm=' french fries' items=['french fries'] |
| wild_western|fried rice | 8 | 62% | 88% | 62% | chips=['dal', 'rajma', 'bhindi_masala'] vlm=' poha' items=['carrot cake'] |
| wild_western|hamburger | 8 | 88% | 100% | 100% |  |
| wild_western|pancakes | 8 | 62% | 100% | 88% |  |
| wild_western|pizza | 7 | 86% | 86% | 71% | chips=['waffles', 'roti', 'egg_curry'] vlm=' strawberry shortcake' items=['pizza'] |
| wild_western|spaghetti bolognese | 8 | 100% | 100% | 100% |  |
| wild_western|steak | 6 | 67% | 83% | 67% | chips=['prime_rib', 'palak_paneer', 'filet_mignon'] vlm=' steak' items=['pork chop'] |
| wild_western|sushi | 6 | 83% | 83% | 67% | chips=['spring_rolls', 'pav_bhaji', 'oysters'] vlm=' seaweed salad' items=['kathi roll'] |
| wild_western|waffles | 6 | 67% | 83% | 100% | chips=['chocolate_cake', 'red_velvet_cake', 'carrot_cake'] vlm=' waffles' items=['waffles'] |

## Classifier v4

```json
{
  "classes": 128,
  "new_indian": [],
  "best_val_top1": 0.9542997542997543,
  "food101_test_top1": 0.9067722772277228,
  "food101_test_top5": 0.9788118811881188
}
```

## VLM v4 (PyTorch, standard test sets)

```json
{
  "run": "vlm_256m_v4_indian",
  "best_val_score": 0.7629558560521836,
  "test": {
    "n5k/json_valid": 0.9940711462450593,
    "n5k/mass_mae_g": 37.07554671968191,
    "n5k/mass_pct_err": 0.25223365981508133,
    "n5k/mass_pct_err_median": 0.14166666666666666,
    "n5k/ingredient_f1_strict": 0.5947026486756621,
    "n5k/ingredient_f1_lenient": 0.6116941529235383,
    "n5k_side/json_valid": 1.0,
    "n5k_side/mass_mae_g": 51.76106194690266,
    "n5k_side/mass_pct_err": 0.3583019448440603,
    "n5k_side/mass_pct_err_median": 0.20774647887323944,
    "n5k_side/ingredient_f1_strict": 0.5314505776636714,
    "n5k_side/ingredient_f1_lenient": 0.5442875481386392,
    "food101/top1": 0.8930693069306931
  }
}
```

## Standard + first real-world sets (app scoring)

| Set | Photos | Classifier top-1 / top-3 (Food-101 labels) | Right dish in chips | VLM dish answer right | Valid JSON | Avg items | Plate weight error | Ingredient F1 | Classifier ms | VLM ms |
|---|---|---|---|---|---|---|---|---|---|---|
| food101 | 202 | 90.1% / 97.0% (n=202) | 97.0% | 87.6% | 100.0% | 1.0 | n/a | n/a | 31 | 667 |
| fresh_indian | 63 | 61.9% / 81.0% (n=63) | 81.0% | 66.7% | 100.0% | 1.0 | n/a | n/a | 31 | 578 |
| fresh_western | 33 | 66.7% / 90.9% (n=33) | 90.9% | 81.8% | 100.0% | 1.2 | n/a | n/a | 30 | 589 |
| n5k_angled | 60 | n/a | n/a | n/a | 100.0% | 3.5 | 50 g / 49.0% | 0.56 | 31 | 622 |
| n5k_overhead | 100 | n/a | n/a | n/a | 100.0% | 4.0 | 49 g / 49.0% | 0.59 | 31 | 621 |
| wild_indian | 97 | 33.3% / 37.5% (n=24) | 69.1% | 55.7% | 100.0% | 1.0 | n/a | n/a | 34 | 614 |
| wild_western | 73 | 75.3% / 89.0% (n=73) | 89.0% | 79.5% | 100.0% | 1.0 | n/a | n/a | 33 | 601 |

### Per dish (in-the-wild photos)

| Dish | Photos | Top chip right | Right dish in chips | VLM dish right | Avg items | Example |
|---|---|---|---|---|---|---|
| biryani | 11 | 54.5% | 100.0% | 54.5% | 1.0 | chips=[Biryani 68%, Paella 10%, Pulao 1%] vlm_dish="biryani" items=[{"name":"biryani","grams":300}] |
| caesar salad | 10 | 80.0% | 100.0% | 70.0% | 1.0 | chips=[Caesar salad 91%, Bhindi masala 1%, Beet salad 0%] vlm_dish="caesar salad" items=[{"name":"caesar salad","grams":250}] |
| chole | 11 | 72.7% | 90.9% | 90.9% | 1.0 | chips=[Chole 80%, Chole bhature 11%, Dal 0%] vlm_dish="chole bhature" items=[{"name":"chole bhature","grams":250}] |
| dal | 6 | 50.0% | 100.0% | 66.7% | 1.0 | chips=[Dal 82%, Chicken curry 2%, Lobster bisque 2%] vlm_dish="dal" items=[{"name":"dal","grams":200}] |
| dosa | 12 | 83.3% | 91.7% | 91.7% | 1.0 | chips=[Dosa 74%, Chole 2%, Idli 2%] vlm_dish="dosa" items=[{"name":"dosa","grams":150}] |
| egg curry / omelette | 8 | 25.0% | 50.0% | 50.0% | 1.0 | chips=[Dal 21%, Idli 19%, Beet salad 13%] vlm_dish="egg curry" items=[{"name":"egg curry","grams":220}] |
| french fries | 10 | 70.0% | 70.0% | 80.0% | 1.0 | chips=[French fries 80%, Grilled cheese sandwich 1%, Hot dog 0%] vlm_dish="french fries" items=[{"name":"french fries","grams":138}] |
| fried rice | 10 | 70.0% | 90.0% | 60.0% | 1.0 | chips=[Fried rice 54%, Paella 18%, Biryani 3%] vlm_dish="paella" items=[{"name":"fried rice","grams":250}] |
| fruit plate | 7 | 0.0% | 0.0% | 0.0% | 1.6 | chips=[Pulao 16%, Idli 16%, Red velvet cake 9%] vlm_dish="pho" items=[{"name":"deprecated","grams":143}] |
| hamburger | 10 | 80.0% | 100.0% | 80.0% | 1.0 | chips=[Hamburger 87%, Bibimbap 1%, French fries 0%] vlm_dish="hamburger" items=[{"name":"hamburger","grams":250}] |
| idli | 7 | 100.0% | 100.0% | 100.0% | 1.0 | chips=[Idli 85%, Pani puri 1%, Dumplings 0%] vlm_dish="idli" items=[{"name":"idli","grams":160}] |
| pancakes | 10 | 70.0% | 100.0% | 90.0% | 1.0 | chips=[Pancakes 39%, Tiramisu 10%, Naan 5%] vlm_dish="pancakes" items=[{"name":"pancakes","grams":250}] |
| paneer dish | 5 | 20.0% | 40.0% | 20.0% | 1.0 | chips=[Pakora 83%, Gnocchi 1%, Idli 1%] vlm_dish="pakora" items=[{"name":"pakora","grams":120}] |
| pizza | 9 | 88.9% | 88.9% | 77.8% | 1.0 | chips=[Pizza 88%, Omelette 0%, Bruschetta 0%] vlm_dish="pizza" items=[{"name":"pizza","grams":250}] |
| poha | 7 | 71.4% | 71.4% | 71.4% | 1.0 | chips=[Poha 89%, French fries 3%, Dal 1%] vlm_dish="poha" items=[{"name":"poha","grams":200}] |
| rajma | 10 | 70.0% | 80.0% | 60.0% | 1.0 | chips=[Fried rice 83%, Rajma 2%, Dal 2%] vlm_dish="rajma" items=[{"name":"pulao","grams":250}] |
| rice with curry | 8 | 0.0% | 12.5% | 0.0% | 1.0 | chips=[Dal 57%, Poha 7%, Omelette 3%] vlm_dish="dal" items=[{"name":"dal","grams":200}] |
| roti / chapati | 8 | 87.5% | 100.0% | 75.0% | 1.0 | chips=[Paratha 29%, Ravioli 15%, Egg curry 8%] vlm_dish="roti" items=[{"name":"poha","grams":200}] |
| sabzi | 8 | 0.0% | 12.5% | 0.0% | 1.0 | chips=[Chicken curry 79%, Dal 2%, Bhindi masala 1%] vlm_dish="carrot cake" items=[{"name":"poha","grams":200}] |
| samosa | 10 | 90.0% | 90.0% | 70.0% | 1.0 | chips=[Samosa 79%, Breakfast burrito 3%, Kathi roll 1%] vlm_dish="samosa" items=[{"name":"samosa","grams":120}] |
| spaghetti bolognese | 10 | 100.0% | 100.0% | 100.0% | 1.0 | chips=[Spaghetti bolognese 91%, Biryani 0%, Upma 0%] vlm_dish="spaghetti bolognese" items=[{"name":"spaghetti bolognese","grams":250}] |
| steak | 8 | 75.0% | 87.5% | 62.5% | 1.0 | chips=[Steak 77%, Prime rib 2%, Peking duck 1%] vlm_dish="pork chop" items=[{"name":"pork chop","grams":250}] |
| sushi | 8 | 87.5% | 87.5% | 62.5% | 1.0 | chips=[Sushi 90%, Sashimi 0%, Seaweed salad 0%] vlm_dish="sushi" items=[{"name":"sushi","grams":250}] |
| waffles | 8 | 75.0% | 87.5% | 100.0% | 1.0 | chips=[Churros 39%, Waffles 14%, Jalebi 11%] vlm_dish="waffles" items=[{"name":"french toast","grams":250}] |
