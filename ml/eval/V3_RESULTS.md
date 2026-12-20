# v3 (Indian dishes + single-dish answers): before / after

Written 2026-12-20 11:02 UTC by run_v3_job.py.

## Made-up filler items (wheat berry, chard, olive oil, melon...) and list length

| Set | v2: lists with filler | v3: lists with filler | v2 avg items | v3 avg items |
|---|---|---|---|---|
| food101 | 46% | 0% | 4.9 | 1.0 |
| n5k_overhead | 43% | 43% | 4.3 | 3.9 |
| n5k_angled | 35% | 25% | 4.0 | 3.3 |
| wild_indian | 69% | 1% | 5.6 | 1.1 |
| wild_western | 38% | 4% | 3.9 | 1.1 |

## v2 (current release)

| Set | Photos | Classifier top-1 / top-3 (Food-101 labels) | Right dish in chips | VLM dish answer right | Valid JSON | Avg items | Plate weight error | Ingredient F1 | Classifier ms | VLM ms |
|---|---|---|---|---|---|---|---|---|---|---|
| food101 | 202 | 89.6% / 97.0% (n=202) | 97.0% | 87.1% | 100.0% | 5.0 | n/a | n/a | 24 | 506 |
| n5k_angled | 60 | n/a | n/a | n/a | 100.0% | 3.9 | 50 g / 46.3% | 0.58 | 21 | 413 |
| n5k_overhead | 100 | n/a | n/a | n/a | 100.0% | 4.3 | 35 g / 27.8% | 0.58 | 21 | 410 |
| wild_indian | 97 | 58.3% / 58.3% (n=24) | 16.5% | 12.4% | 100.0% | 5.7 | n/a | n/a | 23 | 446 |
| wild_western | 73 | 87.7% / 97.3% (n=73) | 97.3% | 86.3% | 100.0% | 4.0 | n/a | n/a | 22 | 422 |

### Per dish (in-the-wild photos)

| Dish | Photos | Top chip right | Right dish in chips | VLM dish right | Avg items | Example |
|---|---|---|---|---|---|---|
| biryani | 8 | 0.0% | 0.0% | 0.0% | 6.1 | chips=[Paella 86%, Fried rice 1%, Fish and chips 0%] vlm_dish="paella" items=[{"name":"fried rice","grams":170},{"name":"chicken","grams":131},{"name":"egg whites","grams":50},{"name":"cherry tomatoes","grams":30},{"name":"onions","grams":20},{"name":"olive oil","grams":7},{"name":"vinegar","grams":5}] |
| caesar salad | 10 | 100.0% | 100.0% | 90.0% | 3.3 | chips=[Caesar salad 84%, Greek salad 1%, Dumplings 0%] vlm_dish="caesar salad" items=[{"name":"caesar salad","grams":218}] |
| chole | 8 | 0.0% | 0.0% | 0.0% | 5.5 | chips=[Tacos 42%, Samosa 14%, Chicken quesadilla 11%] vlm_dish="samosa" items=[{"name":"bibimbap","grams":119},{"name":"wheat berry","grams":10},{"name":"chard","grams":2},{"name":"olive oil","grams":2}] |
| dal | 5 | 0.0% | 0.0% | 0.0% | 3.8 | chips=[Lobster bisque 53%, Chicken curry 29%, Clam chowder 2%] vlm_dish="chicken curry" items=[{"name":"chicken curry","grams":149}] |
| dosa | 8 | 0.0% | 0.0% | 0.0% | 5.5 | chips=[Breakfast burrito 18%, Spring rolls 17%, Apple pie 16%] vlm_dish="samosa" items=[{"name":"bulgur","grams":80},{"name":"celery","grams":28},{"name":"milk","grams":20},{"name":"arugula","grams":10},{"name":"chard","grams":5},{"name":"olive oil","grams":4}] |
| egg curry / omelette | 8 | 0.0% | 25.0% | 0.0% | 7.0 | chips=[Grilled salmon 8%, Ravioli 8%, Foie gras 7%] vlm_dish="escargots" items=[{"name":"roasted potatoes","grams":118},{"name":"chicken","grams":91},{"name":"arugula","grams":20},{"name":"wheat berry","grams":12},{"name":"cauliflower","grams":6},{"name":"green beans","grams":3},{"name":"spinach (raw)","grams":3}] |
| french fries | 10 | 80.0% | 100.0% | 90.0% | 2.3 | chips=[French fries 88%, Hamburger 1%, Lobster roll sandwich 0%] vlm_dish="french fries" items=[{"name":"french fries","grams":110}] |
| fried rice | 10 | 70.0% | 90.0% | 60.0% | 3.6 | chips=[Paella 82%, Fried rice 1%, Scallops 1%] vlm_dish="fried rice" items=[{"name":"fried rice","grams":237}] |
| fruit plate | 7 | 0.0% | 0.0% | 0.0% | 4.3 | chips=[Deviled eggs 51%, Caprese salad 15%, Scallops 4%] vlm_dish="caprese salad" items=[{"name":"apple","grams":142},{"name":"caprese salad","grams":41},{"name":"spinach (raw)","grams":8}] |
| hamburger | 10 | 90.0% | 100.0% | 90.0% | 5.8 | chips=[Hamburger 81%, Red velvet cake 1%, French fries 1%] vlm_dish="hamburger" items=[{"name":"hamburger","grams":156},{"name":"honeydew melons","grams":42},{"name":"cheese","grams":34}] |
| idli | 4 | 0.0% | 0.0% | 0.0% | 5.8 | chips=[Chicken curry 19%, Deviled eggs 12%, Macarons 12%] vlm_dish="peking duck" items=[{"name":"pork","grams":152},{"name":"bok choy","grams":72},{"name":"white rice","grams":32},{"name":"sugar","grams":16},{"name":"soy sauce","grams":6},{"name":"garlic","grams":4}] |
| pancakes | 10 | 100.0% | 100.0% | 100.0% | 2.3 | chips=[Pancakes 81%, Tiramisu 2%, Chicken quesadilla 0%] vlm_dish="pancakes" items=[{"name":"pancakes","grams":177},{"name":"walnuts","grams":36},{"name":"chicken apple sausage","grams":32}] |
| paneer dish | 5 | 0.0% | 0.0% | 0.0% | 6.2 | chips=[Gnocchi 56%, French fries 15%, Fried calamari 4%] vlm_dish="chicken wings" items=[{"name":"chicken thighs","grams":260},{"name":"chicken","grams":202},{"name":"carrot","grams":111},{"name":"brown rice","grams":30},{"name":"chard","grams":9},{"name":"olive oil","grams":6}] |
| pizza | 9 | 88.9% | 100.0% | 88.9% | 2.6 | chips=[Pizza 87%, Pancakes 1%, French toast 1%] vlm_dish="pizza" items=[{"name":"pizza","grams":178}] |
| poha | 4 | 0.0% | 0.0% | 0.0% | 7.0 | chips=[Paella 72%, Fried rice 6%, Risotto 4%] vlm_dish="paella" items=[{"name":"fried rice","grams":150},{"name":"sashimi","grams":109},{"name":"cherry tomatoes","grams":88},{"name":"cucumbers","grams":26},{"name":"onions","grams":24},{"name":"kale","grams":14},{"name":"shallots","grams":10},{"name":"garlic","grams":5}] |
| rajma | 8 | 0.0% | 0.0% | 0.0% | 7.4 | chips=[Fried rice 91%, Chicken curry 1%, Omelette 0%] vlm_dish="lobster bisque" items=[{"name":"chicken","grams":111},{"name":"white rice","grams":92},{"name":"fish","grams":67},{"name":"green beans","grams":19},{"name":"artichokes","grams":19},{"name":"chicken salad","grams":11},{"name":"brown rice","grams":11},{"name":"olive oil","grams":6}] |
| rice with curry | 8 | 75.0% | 75.0% | 62.5% | 7.3 | chips=[Chicken curry 88%, Omelette 1%, Fried rice 1%] vlm_dish="chicken curry" items=[{"name":"white rice","grams":149},{"name":"chicken curry","grams":101},{"name":"samosa","grams":57},{"name":"wheat berry","grams":20},{"name":"spinach (raw)","grams":18},{"name":"garlic","grams":5},{"name":"onions","grams":4},{"name":"olive oil","grams":4}] |
| roti / chapati | 8 | 0.0% | 0.0% | 0.0% | 5.6 | chips=[Peking duck 22%, Hummus 21%, Cup cakes 13%] vlm_dish="pancakes" items=[{"name":"tortilla","grams":90}] |
| sabzi | 8 | 0.0% | 0.0% | 0.0% | 5.9 | chips=[Chicken curry 71%, Omelette 9%, Breakfast burrito 4%] vlm_dish="carrot cake" items=[{"name":"cauliflower","grams":217},{"name":"scrambled eggs","grams":125},{"name":"sausage","grams":54},{"name":"carrot","grams":11}] |
| samosa | 10 | 90.0% | 90.0% | 80.0% | 3.2 | chips=[Samosa 68%, Breakfast burrito 12%, Chicken quesadilla 1%] vlm_dish="samosa" items=[{"name":"samosa","grams":116}] |
| spaghetti bolognese | 10 | 100.0% | 100.0% | 100.0% | 4.3 | chips=[Spaghetti bolognese 86%, Pad thai 0%, Waffles 0%] vlm_dish="spaghetti bolognese" items=[{"name":"spaghetti bolognese","grams":150},{"name":"rice noodles","grams":72},{"name":"cheese","grams":48}] |
| steak | 8 | 75.0% | 100.0% | 62.5% | 6.5 | chips=[Steak 66%, Prime rib 15%, Baby back ribs 5%] vlm_dish="pork chop" items=[{"name":"chicken","grams":282},{"name":"carrot","grams":51},{"name":"cottage cheese","grams":41},{"name":"pineapple","grams":26},{"name":"bacon","grams":11},{"name":"olive oil","grams":6}] |
| sushi | 8 | 87.5% | 100.0% | 75.0% | 4.8 | chips=[Sushi 82%, Sashimi 8%, Scallops 1%] vlm_dish="sushi" items=[{"name":"sushi","grams":149},{"name":"cantaloupe","grams":73},{"name":"broccoli","grams":39},{"name":"squash","grams":39},{"name":"cherry tomatoes","grams":30}] |
| waffles | 8 | 87.5% | 87.5% | 100.0% | 4.3 | chips=[Churros 59%, Ravioli 13%, Onion rings 3%] vlm_dish="waffles" items=[{"name":"sausage","grams":107},{"name":"honeydew melons","grams":98},{"name":"cantaloupe","grams":75},{"name":"grapes","grams":47},{"name":"kiwi","grams":24}] |


## v3

| Set | Photos | Classifier top-1 / top-3 (Food-101 labels) | Right dish in chips | VLM dish answer right | Valid JSON | Avg items | Plate weight error | Ingredient F1 | Classifier ms | VLM ms |
|---|---|---|---|---|---|---|---|---|---|---|
| food101 | 202 | 91.6% / 96.0% (n=202) | 96.0% | 86.1% | 100.0% | 1.0 | n/a | n/a | 27 | 570 |
| n5k_angled | 60 | n/a | n/a | n/a | 100.0% | 3.3 | 56 g / 55.1% | 0.53 | 27 | 531 |
| n5k_overhead | 100 | n/a | n/a | n/a | 100.0% | 4.0 | 39 g / 35.9% | 0.58 | 27 | 528 |
| wild_indian | 97 | 33.3% / 33.3% (n=24) | 69.1% | 57.7% | 100.0% | 1.1 | n/a | n/a | 30 | 509 |
| wild_western | 73 | 78.1% / 86.3% (n=73) | 86.3% | 74.0% | 100.0% | 1.1 | n/a | n/a | 29 | 527 |

### Per dish (in-the-wild photos)

| Dish | Photos | Top chip right | Right dish in chips | VLM dish right | Avg items | Example |
|---|---|---|---|---|---|---|
| biryani | 8 | 75.0% | 100.0% | 62.5% | 1.0 | chips=[Biryani 76%, Paella 9%, Pulao 4%] vlm_dish="biryani" items=[{"name":"pulao","grams":250}] |
| caesar salad | 10 | 90.0% | 100.0% | 80.0% | 1.0 | chips=[Caesar salad 94%, Bhindi masala 1%, Greek salad 0%] vlm_dish="caesar salad" items=[{"name":"caesar salad","grams":250}] |
| chole | 8 | 100.0% | 100.0% | 100.0% | 1.0 | chips=[Chole 76%, Chole bhature 21%, Roti 0%] vlm_dish="chole bhature" items=[{"name":"chole bhature","grams":250}] |
| dal | 5 | 80.0% | 100.0% | 80.0% | 1.0 | chips=[Dal 67%, Lobster bisque 7%, Clam chowder 3%] vlm_dish="dal" items=[{"name":"dal","grams":200}] |
| dosa | 8 | 100.0% | 100.0% | 100.0% | 1.0 | chips=[Dosa 88%, Idli 1%, Chole 1%] vlm_dish="dosa" items=[{"name":"dosa","grams":150}] |
| egg curry / omelette | 8 | 25.0% | 62.5% | 62.5% | 1.0 | chips=[Dal 47%, Shrimp and grits 12%, Idli 7%] vlm_dish="egg curry" items=[{"name":"egg curry","grams":220}] |
| french fries | 10 | 70.0% | 80.0% | 80.0% | 1.0 | chips=[French fries 87%, Hamburger 1%, Fish and chips 0%] vlm_dish="french fries" items=[{"name":"french fries","grams":130}] |
| fried rice | 10 | 70.0% | 80.0% | 50.0% | 1.3 | chips=[Fried rice 19%, Paella 17%, Biryani 13%] vlm_dish="paella" items=[{"name":"fried rice","grams":250}] |
| fruit plate | 7 | 0.0% | 0.0% | 14.3% | 1.7 | chips=[Idli 50%, Egg curry 10%, Pulao 5%] vlm_dish="caprese salad" items=[{"name":"paratha","grams":120}] |
| hamburger | 10 | 70.0% | 100.0% | 90.0% | 1.0 | chips=[Hamburger 89%, Bibimbap 1%, French fries 0%] vlm_dish="hamburger" items=[{"name":"hamburger","grams":250}] |
| idli | 4 | 100.0% | 100.0% | 100.0% | 1.0 | chips=[Idli 75%, Egg curry 1%, Deviled eggs 1%] vlm_dish="idli" items=[{"name":"idli","grams":160}] |
| pancakes | 10 | 80.0% | 90.0% | 90.0% | 1.0 | chips=[Pancakes 71%, Naan 4%, Tiramisu 2%] vlm_dish="pancakes" items=[{"name":"pancakes","grams":250}] |
| paneer dish | 5 | 20.0% | 20.0% | 20.0% | 1.0 | chips=[Pakora 29%, Gnocchi 11%, Roti 11%] vlm_dish="pakora" items=[{"name":"pakora","grams":120}] |
| pizza | 9 | 88.9% | 88.9% | 77.8% | 1.0 | chips=[Pizza 89%, Bruschetta 0%, Omelette 0%] vlm_dish="pizza" items=[{"name":"pizza","grams":250}] |
| poha | 4 | 75.0% | 75.0% | 75.0% | 1.0 | chips=[Poha 94%, Paella 1%, Dal 1%] vlm_dish="poha" items=[{"name":"poha","grams":200}] |
| rajma | 8 | 75.0% | 75.0% | 62.5% | 1.0 | chips=[Fried rice 44%, Pulao 15%, Chole bhature 6%] vlm_dish="rajma" items=[{"name":"pulao","grams":250}] |
| rice with curry | 8 | 0.0% | 37.5% | 0.0% | 1.0 | chips=[Dal 29%, Biryani 24%, Pulao 7%] vlm_dish="omelette" items=[{"name":"egg curry","grams":220}] |
| roti / chapati | 8 | 75.0% | 87.5% | 75.0% | 1.0 | chips=[Paratha 58%, Naan 8%, Egg curry 8%] vlm_dish="roti" items=[{"name":"roti","grams":80}] |
| sabzi | 8 | 0.0% | 12.5% | 0.0% | 1.0 | chips=[Chicken curry 57%, Egg curry 14%, Bhindi masala 4%] vlm_dish="egg curry" items=[{"name":"egg curry","grams":220}] |
| samosa | 10 | 90.0% | 90.0% | 70.0% | 1.0 | chips=[Samosa 35%, Breakfast burrito 26%, Kathi roll 17%] vlm_dish="samosa" items=[{"name":"samosa","grams":120}] |
| spaghetti bolognese | 10 | 100.0% | 100.0% | 100.0% | 1.0 | chips=[Spaghetti bolognese 88%, Pav bhaji 1%, Pad thai 0%] vlm_dish="spaghetti bolognese" items=[{"name":"spaghetti bolognese","grams":250}] |
| steak | 8 | 75.0% | 87.5% | 25.0% | 1.0 | chips=[Steak 79%, Peking duck 1%, Prime rib 1%] vlm_dish="pork chop" items=[{"name":"pork chop","grams":250}] |
| sushi | 8 | 87.5% | 87.5% | 75.0% | 1.0 | chips=[Sushi 82%, Sashimi 7%, Idli 1%] vlm_dish="sushi" items=[{"name":"sushi","grams":250}] |
| waffles | 8 | 75.0% | 75.0% | 75.0% | 1.5 | chips=[Jalebi 62%, Dal 4%, Cheese plate 4%] vlm_dish="hot dog" items=[{"name":"sausage","grams":112},{"name":"cantaloupe","grams":64},{"name":"honeydew melons","grams":55},{"name":"grapes","grams":24},{"name":"olive oil","grams":4}] |


## Classifier v3

```json
{
  "classes": 128,
  "new_indian": [
    "bhindi masala",
    "biryani",
    "chole",
    "chole bhature",
    "dabeli",
    "dal",
    "dhokla",
    "dosa",
    "egg curry",
    "idli",
    "jalebi",
    "kathi roll",
    "kofta",
    "naan",
    "pakora",
    "palak paneer",
    "paneer butter masala",
    "paneer tikka",
    "pani puri",
    "paratha",
    "pav bhaji",
    "poha",
    "pulao",
    "rajma",
    "roti",
    "upma",
    "vada pav"
  ],
  "best_val_top1": 0.919375,
  "food101_test_top1": 0.9052277227722773,
  "food101_test_top5": 0.9777425742574257
}
```

## Classifier v3 ONNX

```json
{
  "parity_fp32_vs_torch": {
    "max_abs_diff": 3.814697265625e-06,
    "same_top1": true
  },
  "eval_photos": 1010,
  "torch": {
    "top1": 0.9158415841584159,
    "top5": 0.9693069306930693
  },
  "onnx_fp32": {
    "top1": 0.9158415841584159,
    "top5": 0.9693069306930693
  },
  "onnx_int8": {
    "top1": 0.01782178217821782,
    "top5": 0.13762376237623763
  },
  "onnx_fp16": {
    "top1": 0.9158415841584159,
    "top5": 0.9693069306930693
  },
  "size_mb": {
    "fp32": 81.213796,
    "int8": 22.738921,
    "fp16": 40.736624
  }
}
```

## VLM v3 (PyTorch, standard test sets)

```json
{
  "run": "vlm_256m_v3_indian",
  "best_val_score": 0.8224352226593293,
  "test": {
    "n5k/json_valid": 1.0,
    "n5k/mass_mae_g": 37.219367588932805,
    "n5k/mass_pct_err": 0.253741007109656,
    "n5k/mass_pct_err_median": 0.1525809781907343,
    "n5k/ingredient_f1_strict": 0.5841238142785822,
    "n5k/ingredient_f1_lenient": 0.6050923614578133,
    "n5k_side/json_valid": 0.9911504424778761,
    "n5k_side/mass_mae_g": 52.294642857142854,
    "n5k_side/mass_pct_err": 0.3625799996306992,
    "n5k_side/mass_pct_err_median": 0.2187719298245614,
    "n5k_side/ingredient_f1_strict": 0.5464052287581699,
    "n5k_side/ingredient_f1_lenient": 0.5568627450980391,
    "food101/top1": 0.8811881188118812
  }
}
```
## Fresh real-world test (photos never used anywhere before)

Decision bar: {"ind_top3": 0.8, "ind_top1": 0.65, "ind_vlm": 0.65, "west_top3": 0.93, "filler": 0.15}
v3 on the fresh set: {"ind_top3": 0.746, "ind_top1": 0.603, "ind_vlm": 0.619, "west_top3": 0.939, "filler": 0.021}
**v3 misses the bar.** Weak dishes (top-3 < 70%): bhindi masala, chole, kofta, naan, pakora, paneer butter masala, paneer tikka, poha, rajma, upma

### v2 (current release) on the fresh set

| Set | Photos | Top-1 chip | Right dish in top-3 | VLM dish answer | Lists with made-up filler | Valid JSON | ms |
|---|---|---|---|---|---|---|---|
| fresh_indian | 63 | 0.0% | 0.0% | 0.0% | 57.1% | 97% | 624 |
| fresh_western | 33 | 78.8% | 97.0% | 84.8% | 60.6% | 97% | 606 |

| Set / dish | n | Top-1 | Top-3 | VLM | Example failure |
|---|---|---|---|---|---|
| fresh_indian|bhindi masala | 1 | 0% | 0% | 0% | chips=['chicken_curry', 'nachos', 'oysters'] vlm=' chicken curry' items=['salmon', 'brussels sprouts', 'chicken', 'squash', 'brown rice'] |
| fresh_indian|biryani | 3 | 0% | 0% | 0% | chips=['paella', 'chicken_wings', 'mussels'] vlm=' paella' items=['chicken', 'oatmeal', 'brown rice', 'chard', 'olive oil'] |
| fresh_indian|chole | 3 | 0% | 0% | 0% | chips=['chicken_curry', 'fried_rice', 'chicken_wings'] vlm=' chicken curry' items=['chicken', 'white rice', 'fish', 'squash', 'tortilla'] |
| fresh_indian|chole bhature | 4 | 0% | 0% | 0% | chips=['chicken_quesadilla', 'breakfast_burrito', 'samosa'] vlm=' chicken curry' items=['country rice', 'churros', 'beef', 'bok choy', 'spinach (raw)'] |
| fresh_indian|dabeli | 4 | 0% | 0% | 0% | chips=['foie_gras', 'samosa', 'pulled_pork_sandwich'] vlm=' chicken quesadilla' items=['sausage', 'cantaloupe', 'broccoli', 'cucumbers', 'cherry tomatoes'] |
| fresh_indian|dal | 1 | 0% | 0% | 0% | chips=['omelette', 'chicken_curry', 'donuts'] vlm=' samosa' items=['scrambled eggs', 'bagels', 'mushroom', 'shallots', 'onions'] |
| fresh_indian|dhokla | 2 | 0% | 0% | 0% | chips=['beet_salad', 'garlic_bread', 'beef_carpaccio'] vlm=' baklava' items=['salmon', 'bok choy', 'pasta', 'brown rice', 'spinach (raw)'] |
| fresh_indian|dosa | 4 | 0% | 0% | 0% | chips=['spring_rolls', 'apple_pie', 'pancakes'] vlm=' samosa' items=['bok choy', 'olive oil'] |
| fresh_indian|idli | 3 | 0% | 0% | 0% | chips=['pancakes', 'chicken_curry', 'caprese_salad'] vlm=' chicken curry' items=['umpires', 'fish', 'corn', 'arugula', 'carrot'] |
| fresh_indian|jalebi | 3 | 0% | 0% | 0% | chips=['onion_rings', 'french_onion_soup', 'spaghetti_carbonara'] vlm=' onion rings' items=[' onion rings'] |
| fresh_indian|kofta | 2 | 0% | 0% | 0% | chips=['chicken_curry', 'samosa', 'carrot_cake'] vlm=' chicken curry' items=['chicken curry', 'white rice', 'black beans', 'onions', 'spinach (raw)'] |
| fresh_indian|naan | 3 | 0% | 0% | 0% | chips=['apple_pie', 'chicken_quesadilla', 'garlic_bread'] vlm=' garlic bread' items=['baklava', 'millet', 'shallots', 'bok choy', 'spinach (cooked)'] |
| fresh_indian|pakora | 2 | 0% | 0% | 0% | chips=['samosa', 'apple_pie', 'spring_rolls'] vlm=' samosa' items=['fish', 'wheat berry', 'chard', 'olive oil'] |
| fresh_indian|palak paneer | 4 | 0% | 0% | 0% | chips=['chicken_curry', 'miso_soup', 'ramen'] vlm=' chicken curry' items=['chicken', 'white rice', 'turkey bacon', 'spinach (raw)', 'onions'] |
| fresh_indian|paneer butter masala | 3 | 0% | 0% | 0% | chips=['chicken_curry', 'lobster_bisque', 'paella'] vlm=' hummus' items=['chicken curry', 'steak', 'wheat berry', 'cauliflower'] |
| fresh_indian|paneer tikka | 3 | 0% | 0% | 0% | chips=['chicken_wings', 'pork_chop', 'baby_back_ribs'] vlm=' chicken wings' items=['chicken', 'brown rice', 'pepper', 'arugula'] |
| fresh_indian|paratha | 4 | 0% | 0% | 0% | chips=['chocolate_mousse', 'tiramisu', 'tacos'] vlm=' chicken curry' items=[] |
| fresh_indian|pav bhaji | 2 | 0% | 0% | 0% | chips=['chicken_curry', 'pulled_pork_sandwich', 'ice_cream'] vlm=' chicken curry' items=['chicken', 'bok choy', 'wheat berry', 'mushroom', 'squash'] |
| fresh_indian|poha | 3 | 0% | 0% | 0% | chips=['fried_rice', 'risotto', 'garlic_bread'] vlm=' risotto' items=['fried rice'] |
| fresh_indian|pulao | 1 | 0% | 0% | 0% | chips=['risotto', 'fried_rice', 'chicken_curry'] vlm=' risotto' items=['white rice', 'chicken apple sausage', 'mushroom'] |
| fresh_indian|rajma | 2 | 0% | 0% | 0% | chips=['cheese_plate', 'beef_tartare', 'foie_gras'] vlm=' olives' items=['olives', 'carrot', 'pilaf', 'mixed greens', 'olive oil'] |
| fresh_indian|roti | 1 | 0% | 0% | 0% | chips=['hummus', 'chicken_curry', 'pancakes'] vlm=' hummus' items=['chicken hummus', 'wheat berry', 'tatsoi', 'zucchini', 'squash'] |
| fresh_indian|upma | 2 | 0% | 0% | 0% | chips=['deviled_eggs', 'fried_rice', 'risotto'] vlm=' ceviche' items=['ceviche', 'eggs'] |
| fresh_indian|vada pav | 3 | 0% | 0% | 0% | chips=['pulled_pork_sandwich', 'hot_dog', 'hamburger'] vlm=' pulled pork sandwich' items=[' pulled pork', ' chicken curry', ' samosa', ' fried rice', 'wheat berry'] |
| fresh_western|cheesecake | 6 | 67% | 83% | 67% | chips=['chocolate_cake', 'churros', 'baby_back_ribs'] vlm=' chocolate cake' items=['chicken apple pie', 'brownies', 'cream cheese', 'walnuts', 'olive oil'] |
| fresh_western|chicken wings | 1 | 100% | 100% | 100% |  |
| fresh_western|donuts | 4 | 75% | 100% | 100% |  |
| fresh_western|greek salad | 4 | 100% | 100% | 100% |  |
| fresh_western|grilled salmon | 6 | 67% | 100% | 67% |  |
| fresh_western|nachos | 3 | 67% | 100% | 100% |  |
| fresh_western|ramen | 4 | 100% | 100% | 100% |  |
| fresh_western|tacos | 5 | 80% | 100% | 80% |  |

### v3 on the fresh set

| Set | Photos | Top-1 chip | Right dish in top-3 | VLM dish answer | Lists with made-up filler | Valid JSON | ms |
|---|---|---|---|---|---|---|---|
| fresh_indian | 63 | 60.3% | 74.6% | 61.9% | 0.0% | 100% | 565 |
| fresh_western | 33 | 69.7% | 93.9% | 75.8% | 6.1% | 100% | 525 |

| Set / dish | n | Top-1 | Top-3 | VLM | Example failure |
|---|---|---|---|---|---|
| fresh_indian|bhindi masala | 1 | 0% | 0% | 0% | chips=['dal', 'chicken_curry', 'palak_paneer'] vlm=' dal' items=['egg curry'] |
| fresh_indian|biryani | 3 | 33% | 100% | 33% |  |
| fresh_indian|chole | 3 | 33% | 67% | 33% | chips=['naan', 'rajma', 'dal'] vlm=' chicken curry' items=['egg curry'] |
| fresh_indian|chole bhature | 4 | 100% | 100% | 100% |  |
| fresh_indian|dabeli | 4 | 75% | 75% | 100% | chips=['vada_pav', 'egg_curry', 'apple_pie'] vlm=' dabeli' items=['dabeli'] |
| fresh_indian|dal | 1 | 0% | 100% | 0% |  |
| fresh_indian|dhokla | 2 | 100% | 100% | 100% |  |
| fresh_indian|dosa | 4 | 50% | 75% | 75% | chips=['idli', 'upma', 'naan'] vlm=' upma' items=['upma'] |
| fresh_indian|idli | 3 | 100% | 100% | 100% |  |
| fresh_indian|jalebi | 3 | 67% | 100% | 67% |  |
| fresh_indian|kofta | 2 | 50% | 50% | 50% | chips=['chicken_curry', 'paneer_butter_masala', 'naan'] vlm=' chicken curry' items=['chicken curry'] |
| fresh_indian|naan | 3 | 67% | 67% | 67% | chips=['biryani', 'carrot_cake', 'pulao'] vlm=' naan' items=['fish', 'naan', 'roti', 'pizza', 'celiflower'] |
| fresh_indian|pakora | 2 | 0% | 50% | 50% | chips=['samosa', 'paratha', 'spring_rolls'] vlm=' samosa' items=['idli'] |
| fresh_indian|palak paneer | 4 | 75% | 75% | 75% | chips=['egg_curry', 'hot_and_sour_soup', 'paneer_butter_masala'] vlm=' paneer butter masala' items=['chicken curry'] |
| fresh_indian|paneer butter masala | 3 | 0% | 0% | 0% | chips=['chicken_curry', 'egg_curry', 'dal'] vlm=' egg curry' items=['dal'] |
| fresh_indian|paneer tikka | 3 | 67% | 67% | 67% | chips=['chicken_wings', 'idli', 'pakora'] vlm=' pakora' items=['pakora'] |
| fresh_indian|paratha | 4 | 75% | 75% | 25% | chips=['chole', 'palak_paneer', 'egg_curry'] vlm=' roti' items=['roti'] |
| fresh_indian|pav bhaji | 2 | 50% | 100% | 100% |  |
| fresh_indian|poha | 3 | 67% | 67% | 33% | chips=['paratha', 'upma', 'roti'] vlm=' gnocchi' items=['gnocchi'] |
| fresh_indian|pulao | 1 | 100% | 100% | 100% |  |
| fresh_indian|rajma | 2 | 50% | 50% | 50% | chips=['dal', 'paratha', 'roti'] vlm=' chole' items=['chole'] |
| fresh_indian|roti | 1 | 0% | 100% | 0% |  |
| fresh_indian|upma | 2 | 50% | 50% | 50% | chips=['poha', 'pulao', 'cheese_plate'] vlm=' poha' items=['pulao'] |
| fresh_indian|vada pav | 3 | 100% | 100% | 100% |  |
| fresh_western|cheesecake | 6 | 67% | 83% | 17% | chips=['chocolate_cake', 'roti', 'paneer_tikka'] vlm=' chocolate cake' items=['tiramisu'] |
| fresh_western|chicken wings | 1 | 0% | 100% | 100% |  |
| fresh_western|donuts | 4 | 75% | 100% | 100% |  |
| fresh_western|greek salad | 4 | 75% | 100% | 75% |  |
| fresh_western|grilled salmon | 6 | 67% | 100% | 83% |  |
| fresh_western|nachos | 3 | 33% | 100% | 100% |  |
| fresh_western|ramen | 4 | 100% | 100% | 100% |  |
| fresh_western|tacos | 5 | 80% | 80% | 80% | chips=['chole', 'palak_paneer', 'roti'] vlm=' huevos rancheros' items=['bacala', 'chicken', 'wheat berry', 'cauliflower', 'parmesan cheese'] |
