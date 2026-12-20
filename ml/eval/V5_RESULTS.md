# v5: grams-only VLM + split pipeline

## Plate weights and ingredients (Nutrition5k test plates, phone pipeline)

### v2 release (classifier v2 + VLM v2)

| Set | Photos | Classifier top-1 / top-3 (Food-101 labels) | Right dish in chips | VLM dish answer right | Valid JSON | Avg items | Plate weight error | Ingredient F1 | Classifier ms | VLM ms |
|---|---|---|---|---|---|---|---|---|---|---|
| n5k_angled | 60 | n/a | n/a | n/a | 100.0% | 3.9 | 50 g / 46.3% | 0.58 | 21 | 413 |
| n5k_overhead | 100 | n/a | n/a | n/a | 100.0% | 4.3 | 35 g / 27.8% | 0.58 | 21 | 410 |

### v3

| Set | Photos | Classifier top-1 / top-3 (Food-101 labels) | Right dish in chips | VLM dish answer right | Valid JSON | Avg items | Plate weight error | Ingredient F1 | Classifier ms | VLM ms |
|---|---|---|---|---|---|---|---|---|---|---|
| n5k_angled | 60 | n/a | n/a | n/a | 100.0% | 3.3 | 56 g / 55.1% | 0.53 | 27 | 531 |
| n5k_overhead | 100 | n/a | n/a | n/a | 100.0% | 4.0 | 39 g / 35.9% | 0.58 | 27 | 528 |

### v4 (classifier v4 + VLM v4)

| Set | Photos | Classifier top-1 / top-3 (Food-101 labels) | Right dish in chips | VLM dish answer right | Valid JSON | Avg items | Plate weight error | Ingredient F1 | Classifier ms | VLM ms |
|---|---|---|---|---|---|---|---|---|---|---|
| n5k_angled | 60 | n/a | n/a | n/a | 100.0% | 3.5 | 50 g / 49.0% | 0.56 | 31 | 622 |
| n5k_overhead | 100 | n/a | n/a | n/a | 100.0% | 4.0 | 49 g / 49.0% | 0.59 | 31 | 621 |

### A: classifier v4 + VLM v5 (split)

| Set | Photos | Classifier top-1 / top-3 (Food-101 labels) | Right dish in chips | VLM dish answer right | Valid JSON | Avg items | Plate weight error | Ingredient F1 | Classifier ms | VLM ms |
|---|---|---|---|---|---|---|---|---|---|---|
| n5k_angled | 60 | n/a | n/a | n/a | 100.0% | 3.5 | 46 g / 48.0% | 0.57 | 27 | 1191 |
| n5k_overhead | 100 | n/a | n/a | n/a | 100.0% | 4.1 | 33 g / 27.2% | 0.59 | 27 | 1217 |

### B: classifier v4-noHF + VLM v5 (split)

| Set | Photos | Classifier top-1 / top-3 (Food-101 labels) | Right dish in chips | VLM dish answer right | Valid JSON | Avg items | Plate weight error | Ingredient F1 | Classifier ms | VLM ms |
|---|---|---|---|---|---|---|---|---|---|---|
| n5k_angled | 60 | n/a | n/a | n/a | 100.0% | 3.5 | 46 g / 48.0% | 0.57 | 27 | 1215 |
| n5k_overhead | 100 | n/a | n/a | n/a | 100.0% | 4.1 | 33 g / 27.2% | 0.59 | 26 | 1203 |

## Dish recognition (fresh + first real-world sets)

### v2 release (classifier v2 + VLM v2)

| Set | Photos | Top-1 chip | Right dish in top-3 | VLM dish answer | Lists with made-up filler | Valid JSON | ms |
|---|---|---|---|---|---|---|---|
| wild_indian | 97 | 14.4% | 14.4% | 12.4% | 69.1% | 99% | 469 |
| wild_western | 73 | 87.7% | 97.3% | 86.3% | 38.4% | 99% | 444 |

| Set / dish | n | Top-1 | Top-3 | VLM | Example failure |
|---|---|---|---|---|---|

### v3

| Set | Photos | Top-1 chip | Right dish in top-3 | VLM dish answer | Lists with made-up filler | Valid JSON | ms |
|---|---|---|---|---|---|---|---|
| wild_indian | 97 | 49.5% | 55.7% | 50.5% | 1.0% | 100% | 539 |
| wild_western | 73 | 78.1% | 86.3% | 74.0% | 4.1% | 100% | 556 |

| Set / dish | n | Top-1 | Top-3 | VLM | Example failure |
|---|---|---|---|---|---|

### v4 (classifier v4 + VLM v4)

| Set | Photos | Top-1 chip | Right dish in top-3 | VLM dish answer | Lists with made-up filler | Valid JSON | ms |
|---|---|---|---|---|---|---|---|
| fresh_indian | 63 | 61.9% | 81.0% | 66.7% | 0.0% | 100% | 609 |
| fresh_western | 33 | 66.7% | 90.9% | 81.8% | 3.0% | 100% | 619 |
| wild_indian | 97 | 46.4% | 57.7% | 50.5% | 1.0% | 100% | 648 |
| wild_western | 73 | 75.3% | 89.0% | 79.5% | 0.0% | 100% | 634 |

| Set / dish | n | Top-1 | Top-3 | VLM | Example failure |
|---|---|---|---|---|---|

Bar {"ind_top3": 0.8, "ind_top1": 0.65, "ind_vlm": 0.65, "west_top3": 0.93, "filler": 0.15} -> {"ind_top3": 0.81, "ind_top1": 0.619, "ind_vlm": 0.667, "west_top3": 0.909, "filler": 0.01}: **misses**

### A: classifier v4 + VLM v5 (split)

| Set | Photos | Top-1 chip | Right dish in top-3 | VLM dish answer | Lists with made-up filler | Valid JSON | ms |
|---|---|---|---|---|---|---|---|
| fresh_indian | 63 | 61.9% | 81.0% | 0.0% | 60.3% | 98% | 1346 |
| fresh_western | 33 | 66.7% | 90.9% | 81.8% | 48.5% | 97% | 1396 |
| wild_indian | 97 | 46.4% | 57.7% | 12.4% | 64.9% | 98% | 1410 |
| wild_western | 73 | 75.3% | 89.0% | 84.9% | 45.2% | 97% | 1336 |

| Set / dish | n | Top-1 | Top-3 | VLM | Example failure |
|---|---|---|---|---|---|
| fresh_indian|bhindi masala | 1 | 0% | 100% | 0% |  |
| fresh_indian|biryani | 3 | 33% | 100% | 0% |  |
| fresh_indian|chole | 3 | 0% | 67% | 0% | chips=['naan', 'rajma', 'paneer_butter_masala'] vlm=' chicken curry' items=['chicken', 'white rice', 'eggplant', 'onions', 'mushroom'] |
| fresh_indian|chole bhature | 4 | 100% | 100% | 0% |  |
| fresh_indian|dabeli | 4 | 100% | 100% | 0% |  |
| fresh_indian|dal | 1 | 0% | 100% | 0% |  |
| fresh_indian|dhokla | 2 | 100% | 100% | 0% |  |
| fresh_indian|dosa | 4 | 50% | 75% | 0% | chips=['pulao', 'apple_pie', 'macaroni_and_cheese'] vlm=' pancakes' items=['cheese pancakes', 'cauliflower'] |
| fresh_indian|idli | 3 | 100% | 100% | 0% |  |
| fresh_indian|jalebi | 3 | 67% | 100% | 0% |  |
| fresh_indian|kofta | 2 | 0% | 0% | 0% | chips=['chicken_curry', 'paneer_butter_masala', 'chicken_quesadilla'] vlm=' chicken curry' items=['chicken curry', 'white rice', 'fish', 'onions', 'quinoa'] |
| fresh_indian|naan | 3 | 100% | 100% | 0% |  |
| fresh_indian|pakora | 2 | 0% | 50% | 0% | chips=['samosa', 'chole', 'paneer_tikka'] vlm=' samosa' items=['millet'] |
| fresh_indian|palak paneer | 4 | 75% | 75% | 0% | chips=['paneer_butter_masala', 'egg_curry', 'hot_and_sour_soup'] vlm=' chicken curry' items=['chicken curry', 'steak', 'wheat berry', 'cauliflower', 'spinach (raw)'] |
| fresh_indian|paneer butter masala | 3 | 67% | 100% | 0% |  |
| fresh_indian|paneer tikka | 3 | 67% | 67% | 0% | chips=['chicken_wings', 'pakora', 'idli'] vlm=' chicken wings' items=['chicken', 'brown rice', 'pepper', 'arugula'] |
| fresh_indian|paratha | 4 | 25% | 50% | 0% | chips=['chole', 'naan', 'paneer_butter_masala'] vlm=' chicken curry' items=['tatsoi', 'chicken', 'wheat berry', 'cauliflower'] |
| fresh_indian|pav bhaji | 2 | 100% | 100% | 0% |  |
| fresh_indian|poha | 3 | 67% | 67% | 0% | chips=['paratha', 'upma', 'rajma'] vlm=' potatoes' items=['potatoes', 'caesar dressing', 'olive oil', 'onions'] |
| fresh_indian|pulao | 1 | 100% | 100% | 0% |  |
| fresh_indian|rajma | 2 | 50% | 50% | 0% | chips=['dal', 'chicken_curry', 'paratha'] vlm=' chicken curry' items=['chicken curry', 'wheat berry', ' chicken', 'onions', 'olive oil'] |
| fresh_indian|roti | 1 | 0% | 100% | 0% |  |
| fresh_indian|upma | 2 | 50% | 50% | 0% | chips=['poha', 'paella', 'biryani'] vlm=' paella' items=['jumbo rice'] |
| fresh_indian|vada pav | 3 | 100% | 100% | 0% |  |
| fresh_western|cheesecake | 6 | 67% | 83% | 50% | chips=['chocolate_cake', 'chocolate_mousse', 'roti'] vlm=' chocolate cake' items=['chicken apple sausage', 'brownies', 'olive oil'] |
| fresh_western|chicken wings | 1 | 100% | 100% | 100% |  |
| fresh_western|donuts | 4 | 75% | 100% | 100% |  |
| fresh_western|greek salad | 4 | 75% | 100% | 75% |  |
| fresh_western|grilled salmon | 6 | 17% | 67% | 83% | chips=['sushi', 'dal', 'sashimi'] vlm=' sushi' items=['salmon', 'brown rice', 'beef', 'bok choy', 'brown rice'] |
| fresh_western|nachos | 3 | 67% | 100% | 100% |  |
| fresh_western|ramen | 4 | 100% | 100% | 100% |  |
| fresh_western|tacos | 5 | 80% | 100% | 80% |  |
| wild_indian|biryani | 8 | 62% | 100% | 0% |  |
| wild_indian|chole | 8 | 100% | 100% | 0% |  |
| wild_indian|dal | 5 | 60% | 100% | 0% |  |
| wild_indian|dosa | 8 | 100% | 100% | 0% |  |
| wild_indian|egg curry / omelette | 8 | 0% | 0% | 0% | chips=['dal', 'idli', 'beet_salad'] vlm=' escargots' items=['roasted potatoes', 'chicken', 'arugula', 'mustard greens', 'millet'] |
| wild_indian|fruit plate | 7 | 0% | 0% | 0% | chips=['pulao', 'idli', 'red_velvet_cake'] vlm=' caprese salad' items=['deprecated', ' caprese salad'] |
| wild_indian|idli | 4 | 100% | 100% | 0% |  |
| wild_indian|paneer dish | 5 | 0% | 0% | 0% | chips=['pakora', 'gnocchi', 'idli'] vlm=' chicken wings' items=['chicken thighs', 'carrot', 'brown rice', 'chard', 'olive oil'] |
| wild_indian|poha | 4 | 75% | 75% | 0% | chips=['paneer_butter_masala', 'naan', 'donuts'] vlm=' chicken curry' items=['cantaloupe', 'egg whites', 'noodles', 'wheat berry', 'olive oil'] |
| wild_indian|rajma | 8 | 75% | 88% | 0% | chips=['huevos_rancheros', 'ravioli', 'egg_curry'] vlm=' chicken curry' items=['chicken curry', 'white rice', 'bell peppers', 'onions', 'spinach (raw)'] |
| wild_indian|rice with curry | 8 | 0% | 12% | 62% | chips=['dal', 'poha', 'omelette'] vlm=' chicken curry' items=['white rice', 'arugula', 'chicken thighs', 'onions', 'pineapple'] |
| wild_indian|roti / chapati | 8 | 0% | 50% | 0% | chips=['paratha', 'ravioli', 'egg_curry'] vlm=' chicken quesadilla' items=['tortilla'] |
| wild_indian|sabzi | 8 | 0% | 0% | 0% | chips=['chicken_curry', 'dal', 'bhindi_masala'] vlm=' carrot cake' items=['scrambled eggs', 'cauliflower', 'sausage', 'arugula', 'garlic'] |
| wild_indian|samosa | 8 | 100% | 100% | 88% |  |
| wild_western|caesar salad | 8 | 75% | 100% | 88% |  |
| wild_western|french fries | 8 | 62% | 62% | 88% | chips=['croque_madame', 'naan', 'poutine'] vlm=' french fries' items=[' french fries', 'eggs'] |
| wild_western|fried rice | 8 | 62% | 88% | 75% | chips=['dal', 'rajma', 'bhindi_masala'] vlm=' carrot cake' items=['carrot', 'chilaquiles', 'mixed greens', 'olive oil', 'green beans'] |
| wild_western|hamburger | 8 | 88% | 100% | 88% |  |
| wild_western|pancakes | 8 | 62% | 100% | 100% |  |
| wild_western|pizza | 7 | 86% | 86% | 86% | chips=['waffles', 'roti', 'egg_curry'] vlm=' panna cotta' items=['pizza', 'strawberries', 'banana', 'ice cream cones'] |
| wild_western|spaghetti bolognese | 8 | 100% | 100% | 100% |  |
| wild_western|steak | 6 | 67% | 83% | 50% | chips=['prime_rib', 'palak_paneer', 'filet_mignon'] vlm=' steak' items=['beef', 'pork', 'couscous', 'almonds'] |
| wild_western|sushi | 6 | 83% | 83% | 67% | chips=['spring_rolls', 'pav_bhaji', 'oysters'] vlm=' seaweed salad' items=['cabbage', 'cucumbers', 'cherry tomatoes', 'onions', 'carrot'] |
| wild_western|waffles | 6 | 67% | 83% | 100% | chips=['chocolate_cake', 'red_velvet_cake', 'carrot_cake'] vlm=' waffles' items=['waffles', 'bean(seed)', 'cantaloupe'] |

Bar {"ind_top3": 0.8, "ind_top1": 0.65, "ind_vlm": 0.65, "west_top3": 0.93, "filler": 0.15} -> {"ind_top3": 0.81, "ind_top1": 0.619, "ind_vlm": 0.0, "west_top3": 0.909, "filler": 0.562}: **misses**

### B: classifier v4-noHF + VLM v5 (split)

| Set | Photos | Top-1 chip | Right dish in top-3 | VLM dish answer | Lists with made-up filler | Valid JSON | ms |
|---|---|---|---|---|---|---|---|
| fresh_indian | 63 | 34.9% | 49.2% | 0.0% | 60.3% | 98% | 1343 |
| fresh_western | 33 | 69.7% | 84.8% | 81.8% | 48.5% | 97% | 1391 |
| wild_indian | 97 | 37.1% | 51.5% | 12.4% | 64.9% | 98% | 1408 |
| wild_western | 73 | 79.5% | 90.4% | 84.9% | 45.2% | 97% | 1339 |

| Set / dish | n | Top-1 | Top-3 | VLM | Example failure |
|---|---|---|---|---|---|
| fresh_indian|bhindi masala | 1 | 0% | 0% | 0% | chips=['dal', 'nachos', 'chicken_curry'] vlm=' chicken curry' items=['squash', 'white rice', 'brussels sprouts', 'chicken', 'eggplant'] |
| fresh_indian|biryani | 3 | 0% | 100% | 0% |  |
| fresh_indian|chole | 3 | 67% | 67% | 0% | chips=['naan', 'palak_paneer', 'chicken_curry'] vlm=' chicken curry' items=['chicken', 'white rice', 'eggplant', 'onions', 'mushroom'] |
| fresh_indian|chole bhature | 4 | 50% | 100% | 0% |  |
| fresh_indian|dabeli | 4 | 0% | 0% | 0% | chips=['poha', 'chole', 'rajma'] vlm=' chicken quesadilla' items=['sausage', 'watermelon', 'turkey bacon', 'couscous', 'bell peppers'] |
| fresh_indian|dal | 1 | 0% | 100% | 0% |  |
| fresh_indian|dhokla | 2 | 0% | 0% | 0% | chips=['beet_salad', 'upma', 'dal'] vlm=' baklava' items=['salmon', 'pork', 'brown rice', 'spinach (raw)', 'garlic'] |
| fresh_indian|dosa | 4 | 0% | 0% | 0% | chips=['french_toast', 'spring_rolls', 'pancakes'] vlm=' samosa' items=['sour cream', 'olive oil'] |
| fresh_indian|idli | 3 | 100% | 100% | 0% |  |
| fresh_indian|jalebi | 3 | 0% | 0% | 0% | chips=['onion_rings', 'paratha', 'egg_curry'] vlm=' onion rings' items=[' onion rings'] |
| fresh_indian|kofta | 2 | 0% | 0% | 0% | chips=['chicken_curry', 'paneer_butter_masala', 'paneer_tikka'] vlm=' chicken curry' items=['chicken curry', 'white rice', 'fish', 'onions', 'quinoa'] |
| fresh_indian|naan | 3 | 67% | 67% | 0% | chips=['paneer_butter_masala', 'paratha', 'chole'] vlm=' chicken quesadilla' items=['quinoa', 'bok choy', 'arugula', 'tomatillo', 'cucumbers'] |
| fresh_indian|pakora | 2 | 0% | 0% | 0% | chips=['samosa', 'chole', 'roti'] vlm=' samosa' items=['millet'] |
| fresh_indian|palak paneer | 4 | 75% | 75% | 0% | chips=['paneer_butter_masala', 'egg_curry', 'hot_and_sour_soup'] vlm=' chicken curry' items=['chicken curry', 'steak', 'wheat berry', 'cauliflower', 'spinach (raw)'] |
| fresh_indian|paneer butter masala | 3 | 67% | 100% | 0% |  |
| fresh_indian|paneer tikka | 3 | 67% | 67% | 0% | chips=['chicken_wings', 'pulao', 'idli'] vlm=' chicken wings' items=['chicken', 'brown rice', 'pepper', 'arugula'] |
| fresh_indian|paratha | 4 | 25% | 50% | 0% | chips=['naan', 'paneer_butter_masala', 'roti'] vlm=' chicken curry' items=['tatsoi', 'chicken', 'wheat berry', 'cauliflower'] |
| fresh_indian|pav bhaji | 2 | 0% | 0% | 0% | chips=['chole', 'palak_paneer', 'naan'] vlm=' chicken curry' items=['chicken', 'bok choy', 'wheat berry', 'squash', 'zucchini'] |
| fresh_indian|poha | 3 | 67% | 67% | 0% | chips=['paratha', 'naan', 'chole'] vlm=' potatoes' items=['potatoes', 'caesar dressing', 'olive oil', 'onions'] |
| fresh_indian|pulao | 1 | 100% | 100% | 0% |  |
| fresh_indian|rajma | 2 | 50% | 50% | 0% | chips=['roti', 'chicken_curry', 'dal'] vlm=' chicken curry' items=['chicken curry', 'wheat berry', ' chicken', 'onions', 'olive oil'] |
| fresh_indian|roti | 1 | 0% | 0% | 0% | chips=['idli', 'naan', 'paneer_butter_masala'] vlm=' hummus' items=[' hummus', ' chicken quesadilla', 'tortilla', ' cheese', 'walnuts'] |
| fresh_indian|upma | 2 | 50% | 100% | 0% |  |
| fresh_indian|vada pav | 3 | 0% | 0% | 0% | chips=['pulled_pork_sandwich', 'hot_dog', 'idli'] vlm=' pulled pork sandwich' items=['fish', 'pizza', 'quinoa', 'tomatillo', 'arugula'] |
| fresh_western|cheesecake | 6 | 67% | 67% | 50% | chips=['chocolate_cake', 'rajma', 'ravioli'] vlm=' chocolate cake' items=['chicken apple sausage', 'brownies', 'olive oil'] |
| fresh_western|chicken wings | 1 | 100% | 100% | 100% |  |
| fresh_western|donuts | 4 | 100% | 100% | 100% |  |
| fresh_western|greek salad | 4 | 75% | 100% | 75% |  |
| fresh_western|grilled salmon | 6 | 33% | 83% | 83% | chips=['dal', 'sushi', 'naan'] vlm=' sushi' items=['salmon', 'brown rice', 'beef', 'bok choy', 'brown rice'] |
| fresh_western|nachos | 3 | 67% | 100% | 100% |  |
| fresh_western|ramen | 4 | 75% | 75% | 100% | chips=['naan', 'idli', 'eggs_benedict'] vlm=' ramen' items=['otter', 'bok choy', 'rice noodles', 'cabbage', 'mixed greens'] |
| fresh_western|tacos | 5 | 80% | 80% | 80% | chips=['chole', 'bhindi_masala', 'naan'] vlm=' hummus' items=['bulgur', 'tortilla', 'cheese', 'onions', 'bacon'] |
| wild_indian|biryani | 8 | 75% | 100% | 0% |  |
| wild_indian|chole | 8 | 100% | 100% | 0% |  |
| wild_indian|dal | 5 | 80% | 100% | 0% |  |
| wild_indian|dosa | 8 | 0% | 0% | 0% | chips=['idli', 'chole', 'breakfast_burrito'] vlm=' samosa' items=['bulgur', 'celery', 'milk', 'arugula', 'quinoa'] |
| wild_indian|egg curry / omelette | 8 | 0% | 0% | 0% | chips=['idli', 'beet_salad', 'scallops'] vlm=' escargots' items=['roasted potatoes', 'chicken', 'arugula', 'mustard greens', 'millet'] |
| wild_indian|fruit plate | 7 | 0% | 0% | 0% | chips=['caprese_salad', 'deviled_eggs', 'pulao'] vlm=' caprese salad' items=['deprecated', ' caprese salad'] |
| wild_indian|idli | 4 | 100% | 100% | 0% |  |
| wild_indian|paneer dish | 5 | 0% | 0% | 0% | chips=['roti', 'idli', 'paneer_tikka'] vlm=' chicken wings' items=['chicken thighs', 'carrot', 'brown rice', 'chard', 'olive oil'] |
| wild_indian|poha | 4 | 75% | 75% | 0% | chips=['donuts', 'naan', 'upma'] vlm=' chicken curry' items=['cantaloupe', 'egg whites', 'noodles', 'wheat berry', 'olive oil'] |
| wild_indian|rajma | 8 | 38% | 88% | 0% | chips=['chicken_curry', 'egg_curry', 'ravioli'] vlm=' chicken curry' items=['chicken curry', 'white rice', 'bell peppers', 'onions', 'spinach (raw)'] |
| wild_indian|rice with curry | 8 | 0% | 25% | 62% | chips=['dal', 'rajma', 'paratha'] vlm=' chicken curry' items=['chicken curry', 'fish', 'quinoa', 'tortilla', 'cheese'] |
| wild_indian|roti / chapati | 8 | 12% | 62% | 0% | chips=['paratha', 'strawberry_shortcake', 'egg_curry'] vlm=' chicken quesadilla' items=['tortilla'] |
| wild_indian|sabzi | 8 | 0% | 0% | 0% | chips=['chicken_curry', 'egg_curry', 'pad_thai'] vlm=' carrot cake' items=['scrambled eggs', 'cauliflower', 'sausage', 'arugula', 'garlic'] |
| wild_indian|samosa | 8 | 88% | 100% | 88% |  |
| wild_western|caesar salad | 8 | 88% | 100% | 88% |  |
| wild_western|french fries | 8 | 75% | 75% | 88% | chips=['palak_paneer', 'dal', 'naan'] vlm=' croque madame' items=['fried rice', 'lemon juice', 'corn', 'olive oil'] |
| wild_western|fried rice | 8 | 50% | 88% | 75% | chips=['dal', 'rajma', 'poha'] vlm=' carrot cake' items=['carrot', 'chilaquiles', 'mixed greens', 'olive oil', 'green beans'] |
| wild_western|hamburger | 8 | 88% | 100% | 88% |  |
| wild_western|pancakes | 8 | 88% | 100% | 100% |  |
| wild_western|pizza | 7 | 86% | 86% | 86% | chips=['waffles', 'french_toast', 'pancakes'] vlm=' panna cotta' items=['pizza', 'strawberries', 'banana', 'ice cream cones'] |
| wild_western|spaghetti bolognese | 8 | 100% | 100% | 100% |  |
| wild_western|steak | 6 | 67% | 100% | 50% |  |
| wild_western|sushi | 6 | 83% | 83% | 67% | chips=['spring_rolls', 'caesar_salad', 'upma'] vlm=' seaweed salad' items=['cabbage', 'cucumbers', 'cherry tomatoes', 'onions', 'carrot'] |
| wild_western|waffles | 6 | 67% | 67% | 100% | chips=['churros', 'cheese_plate', 'paratha'] vlm=' waffles' items=[] |

Bar {"ind_top3": 0.8, "ind_top1": 0.65, "ind_vlm": 0.65, "west_top3": 0.93, "filler": 0.15} -> {"ind_top3": 0.492, "ind_top1": 0.349, "ind_vlm": 0.0, "west_top3": 0.848, "filler": 0.562}: **misses**

## VLM v5 (PyTorch, standard test sets)

```json
{
  "run": "vlm_256m_v5_grams",
  "best_val_score": 0.819060096821351,
  "test": {
    "n5k/json_valid": 0.9980237154150198,
    "n5k/mass_mae_g": 34.877227722772275,
    "n5k/mass_pct_err": 0.23569694147181322,
    "n5k/mass_pct_err_median": 0.13793103448275862,
    "n5k/ingredient_f1_strict": 0.5851723282915943,
    "n5k/ingredient_f1_lenient": 0.604016860897595,
    "n5k_side/json_valid": 1.0,
    "n5k_side/mass_mae_g": 40.982300884955755,
    "n5k_side/mass_pct_err": 0.3234274472219109,
    "n5k_side/mass_pct_err_median": 0.17901234567901234,
    "n5k_side/ingredient_f1_strict": 0.5569620253164557,
    "n5k_side/ingredient_f1_lenient": 0.5696202531645569,
    "food101/top1": 0.8772277227722772
  }
}
```

## Classifier v4-noHF

```json
{
  "classes": 117,
  "new_indian": [
    "bhindi masala",
    "biryani",
    "chole",
    "dal",
    "egg curry",
    "idli",
    "naan",
    "palak paneer",
    "paneer butter masala",
    "paneer tikka",
    "paratha",
    "poha",
    "pulao",
    "rajma",
    "roti",
    "upma"
  ],
  "best_val_top1": 0.929903536977492,
  "food101_test_top1": 0.9093069306930693,
  "food101_test_top5": 0.98
}
```
