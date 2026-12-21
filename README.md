# FoodWatch

Snap a photo of a meal on your iPhone. FoodWatch names the dish on the phone, suggests a
standard serving, looks up the nutrition and adds it to your day. It also keeps track of the
food you have at home and suggests meals you can make from it, with the numbers attached.

Everything runs on the phone: no account, no paid API, and meal photos never leave the device.

## Features

- **On-device meal scanner.** A dish classifier (v4, 128 dishes: Food-101 plus 27 Indian dishes)
  runs through Core ML and shows its top three guesses as tappable chips. On a fresh photo test
  the right dish was in the top three 81% of the time for Indian food and 91% for Western food.
- **Serving picker.** When the classifier is sure (top guess at least 50%), the meal is logged as
  that dish at a standard serving. You can switch between Small, Medium and Large
  (0.6x / 1x / 1.5x) or type the grams.
- **Plates with several foods.** When the classifier is unsure, or you tap "Multiple foods on
  this plate", a small on-device vision-language model lists each food with its weight in grams.
- **Manual logging.** Search your saved foods, your pantry, a built-in list of common foods and
  about 13,000 USDA FoodData Central foods built into the app (results as you type, offline); scan a barcode (Open Food Facts); or enter a custom food, optionally
  from a photo of its nutrition label (read on the phone with Apple Vision).
- **Daily log.** Calories against your goal plus protein, carbs, fat, fiber, sugar and sodium,
  grouped by meal. Edit, delete or "log again" any meal.
- **Pantry and meal ideas.** Add what you have at home (search, barcode or label photo, with an
  optional use-by date). Meal ideas are built from it, sized to what's left of today's goal and a
  per-meal limit, using food close to its use-by date first. "Cooked it" logs the meal and takes
  the ingredients out of the pantry.
- **Calendar.** A month view where each day shows whether you met, nearly met or missed your
  goals, plus streak and monthly stats.
- **Trends.** Weekly and monthly bar charts for calories, protein, carbs and fat against your
  goal, averages compared with the previous period, and your macro split.
- **Guided setup.** First launch asks about you (metric or imperial) and works out calorie and
  macro goals with the Mifflin-St Jeor equation. You can redo it later from Settings.
- **Private by default.** Optional Face ID lock; the food log, goals, profile and pantry are
  encrypted at rest (AES-256-GCM, key in the iOS keychain). See [SECURITY.md](SECURITY.md).
- **Graphite look.** A monochrome light and dark theme with a single apricot highlight for
  calories and goals met.

## Install on your iPhone

FoodWatch is installed as a real standalone app, not run inside Expo Go. No Mac and no paid Apple
Developer account are needed.

1. Every merge into `develop` builds the app without an Apple signature on a free GitHub macOS
   runner ([ios-build.yml](.github/workflows/ios-build.yml)); Sideloadly signs it with your
   Apple ID in step 3. (PR 32 adds an ad-hoc signature in CI only to carry the Apple Health
   permission.) The newest build is always at
   https://github.com/Slay-MIT/FoodWatch/releases/download/develop-latest/FoodWatch.ipa
2. On a Windows PC, install iTunes from apple.com (the website installer, not the Microsoft
   Store app), iCloud for Windows (Apple now offers it only through the Microsoft Store) and
   [Sideloadly](https://sideloadly.io).
3. Plug in and unlock the iPhone, drag `FoodWatch.ipa` into Sideloadly, sign in with your free
   Apple ID and click **Start**.
4. On the iPhone, turn on **Settings > Privacy & Security > Developer Mode** and trust your Apple
   ID under **Settings > General > VPN & Device Management**.

A free Apple ID signs apps for 7 days, so run Sideloadly again once a week; your data is kept.
SideStore can do the weekly refresh on the phone instead. Full guide, including SideStore and
troubleshooting: [docs/INSTALL_IPHONE.md](docs/INSTALL_IPHONE.md).

## Architecture

Everything runs on the phone. A meal photo goes through the dish classifier first; only an
unsure guess or a mixed plate goes to the slower food-list model. Nutrition comes from tables
built into the app, and the log is encrypted before it is stored. The one live network call
is the barcode lookup in Open Food Facts.

```mermaid
flowchart LR
  Photo["Meal photo"] --> CLS["Dish classifier<br/>Core ML, top 3"]
  CLS -->|"top guess 50% or more"| Dish["Dish at standard serving<br/>Small / Medium / Large"]
  CLS -->|"unsure, or several foods"| VLM["SmolVLM on device<br/>foods + grams"]
  Dish --> Nut["Nutrition lookup<br/>Katori, USDA table, catalog"]
  VLM --> Nut
  Nut --> Review["Review and edit"]
  Review --> Store[("Encrypted log<br/>AES-256-GCM, keychain key")]
  Barcode["Barcode"] -->|"HTTPS, allow-listed"| OFF(["Open Food Facts"])
  OFF --> Review
  Store --> Ideas["Pantry meal ideas<br/>sized to what is left today"]
```

The full write-up, with diagrams for each flow (scan, nutrition lookup, barcode and label
photos, pantry suggestions, storage and security, build and model pipeline) and the files
behind each step, is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). It also covers open,
unmerged PRs, labelled by number: quick re-log (PR 31), Apple Health activity (PR 32), label
parsing (PR 33), saved-food identity (PR 34), keeping meal corrections (PR 35) and safe
meal and pantry saves (PR 37). In short:

- **Dish classifier.** EfficientNetV2-S trained on Food-101 plus 27 Indian dishes. The weights
  live in the `models-v2` GitHub release. CI converts them to Core ML on the macOS runner
  ([convert_dish_classifier.py](scripts/coreml/convert_dish_classifier.py)), checks the result
  against PyTorch on sample images, and bundles it. The app runs it with Apple Vision through a
  small local Expo module ([modules/dish-classifier](modules/dish-classifier)).
- **Food list model.** A fine-tuned SmolVLM-256M (4-bit GGUF, about 230 MB, `models-v1` release)
  runs through [llama.rn](https://github.com/mybigday/llama.rn) and returns each food with its
  grams. See [runner.ts](src/lib/ml/runner.ts) and [foodModels.ts](src/lib/ml/foodModels.ts).
- **Standard servings** ([dishServings.json](src/lib/ml/dishServings.json), built by
  [build_servings.py](scripts/servings/build_servings.py)). Indian dishes use the Katori Indian
  Food Dataset for serving grams and nutrition per 100 g; other dishes use a curated table of
  typical single servings with USDA nutrition.
- **Nutrition.** Each food is looked up in a USDA FoodData Central table built into the app
  ([usdaFoods.json](src/lib/nutrition/usdaFoods.json): Foundation Foods, SR Legacy and FNDDS
  survey foods, about 13,000 foods per 100 g, ~325 KB compressed), falling back to the built-in
  catalog, and each food shows where its numbers came from. Lookups run on the phone: instant,
  offline, no key or rate limit. [foodTable.ts](src/lib/nutrition/foodTable.ts) ranks foods as
  eaten (cooked over raw, generic over branded) and maps common names USDA spells differently
  (curd, brinjal, roti). Rebuild the table from new USDA downloads with
  [build_food_table.py](scripts/usda/build_food_table.py).
- **Label photos.** Apple Vision text recognition ([modules/text-recognizer](modules/text-recognizer)),
  with table rows rebuilt from the text boxes before the label is parsed.
- **Storage.** On the phone only: encrypted entries (one per day) and photos in the app's
  documents folder. Network calls go through one allow-listed, HTTPS-only `secureFetch`.

Model training code and results are in [ml/](ml) (scripts and notes only; data and weights are
not in the repo).

## Development

Requires Node.js 20 or newer.

```powershell
npm install
npm test            # unit tests (src/**/__tests__), Node's test runner via tsx
npm run typecheck
npx expo start      # dev server
```

Expo Go works for quick checks of screens and logging, but it does not include FoodWatch's
native modules, so the scanner and label photos only work in the installed build.

```
src/app/              routes (Expo Router): tabs (Today, Pantry, Settings), add (photo),
                      log-food (manual), entry, calendar, trends, onboarding
src/features/         calendar, foods, onboarding, pantry, scanner, trends
src/lib/              logStore, settings, usda, recognize, nutrition/ (USDA table), ml/, security/
src/ui/               design system: theme tokens and shared components (import from '../ui')
src/components/       screen-specific pieces (DaySummary, ItemsEditor, MealPicker, ...)
modules/              local Expo modules in Swift: dish-classifier, text-recognizer
plugins/              config plugin that bundles the model files into the iOS app
scripts/              Core ML conversion, serving and USDA table builders, icon generator
ml/                   offline model training scripts and results
```

## Credits

- Indian dish servings and nutrition: [Katori Indian Food Dataset](https://getkatori.com/data),
  CC BY 4.0, credit getkatori.com.
- Nutrition per 100 g: [USDA FoodData Central](https://fdc.nal.usda.gov/) (Foundation Foods,
  SR Legacy, FNDDS; public domain, CC0), built into the app.
- Packaged foods by barcode: [Open Food Facts](https://world.openfoodfacts.org/) (ODbL).
- Model training data: Food-101 (ETH Zurich) and Nutrition5k (Google, CC BY 4.0), plus the extra
  Indian dish photos described in [ml/](ml). Base models: EfficientNetV2 (torchvision, BSD) and
  SmolVLM (Apache 2.0).

These credits are also shown in the app under Settings > About & credits.
