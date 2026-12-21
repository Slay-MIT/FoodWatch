# FoodWatch architecture

FoodWatch is an Expo (React Native) app for iPhone that does all of its work on the phone.
There is no backend, no account and no paid API. A "request" in FoodWatch is a call from a
screen into local TypeScript modules, which in turn call two native Swift modules and one
native inference library. The only live network call is the barcode lookup in Open Food Facts.

This document walks through each part and names the files that implement it.

- [1. Components](#1-components)
- [2. Scanning a meal photo](#2-scanning-a-meal-photo)
- [3. Nutrition lookup](#3-nutrition-lookup)
- [4. Manual logging, barcodes and label photos](#4-manual-logging-barcodes-and-label-photos)
- [5. Pantry and meal ideas](#5-pantry-and-meal-ideas)
- [6. Storage and security](#6-storage-and-security)
- [7. Build and model pipeline](#7-build-and-model-pipeline)
- [8. Design decisions](#8-design-decisions)

## 1. Components

```mermaid
flowchart TB
  subgraph UI["Screens (Expo Router, src/app)"]
    Today["Today tab"]
    Add["add.tsx: photo scan"]
    LogFood["log-food.tsx: manual, barcode"]
    Pantry["Pantry tab"]
    Insights["calendar, trends"]
  end

  subgraph Logic["App logic (TypeScript, src/lib and src/features)"]
    Recognize["recognize.ts"]
    Runner["ml/runner.ts"]
    Servings["ml/servings.ts"]
    Usda["usda.ts + nutrition/foodTable.ts"]
    Suggest["pantry/suggest.ts"]
    LogStore["logStore.ts"]
    PantryStore["pantryStore.ts, myFoods.ts, settings.ts"]
    Net["security/net.ts: secureFetch"]
  end

  subgraph Native["Native code on the phone"]
    Classifier["dish-classifier module: Core ML via Vision"]
    Ocr["text-recognizer module: Vision OCR"]
    Llama["llama.rn: SmolVLM GGUF"]
  end

  subgraph Data["Data on the phone"]
    Bundle[("App bundle: models, usdaFoods.json, dishServings.json")]
    Store[("AsyncStorage, AES-256-GCM sealed")]
    Keychain[("iOS keychain: vault key")]
    Photos[("Documents/photos")]
  end

  OFF(["Open Food Facts API"])

  Add --> Recognize
  Recognize --> Runner
  Recognize --> Servings
  Recognize --> Usda
  Runner --> Classifier
  Runner --> Llama
  Runner --> Ocr
  LogFood --> Usda
  LogFood --> Net
  Pantry --> Suggest
  Pantry --> PantryStore
  Pantry --> Net
  Today --> LogStore
  Insights --> LogStore
  Add --> LogStore
  Net -->|"HTTPS, allow-listed"| OFF
  Classifier --> Bundle
  Llama --> Bundle
  Usda --> Bundle
  Servings --> Bundle
  LogStore --> Store
  LogStore --> Photos
  PantryStore --> Store
  Store -.-> Keychain
```

| Layer | Where | What it does |
| --- | --- | --- |
| Routes | [src/app](../src/app) | Expo Router screens. Tabs are Today, Pantry and Settings; `add`, `log-food`, `entry`, `calendar`, `trends` and `onboarding` are stacked routes. [_layout.tsx](../src/app/_layout.tsx) loads settings, the app lock and today's log before hiding the splash screen. |
| Features | [src/features](../src/features) | Self-contained feature folders (calendar, foods, onboarding, pantry, scanner, trends). Each exports from its own `index.ts`. |
| Core logic | [src/lib](../src/lib) | Recognition, nutrition lookup, the encrypted stores, dates and formatting. |
| UI kit | [src/ui](../src/ui) | Theme tokens and shared components. |
| Native modules | [modules](../modules) | Two small local Expo modules in Swift: the Core ML dish classifier and Apple Vision text recognition. |
| Build | [plugins](../plugins), [.github/workflows](../.github/workflows), [scripts](../scripts) | Bundles the model files, converts the classifier to Core ML and builds the unsigned `.ipa`. |
| Training | [ml](../ml) | Offline training and evaluation scripts, run on a Windows PC with an NVIDIA GPU. Not part of the app. |

## 2. Scanning a meal photo

This is the main request path. It starts in [add.tsx](../src/app/add.tsx) and is handled by
`recognizeMeal` in [recognize.ts](../src/lib/recognize.ts).

```mermaid
sequenceDiagram
  autonumber
  actor User
  participant Add as add.tsx
  participant Rec as recognize.ts
  participant Run as ml/runner.ts
  participant CLS as Dish classifier (Core ML)
  participant VLM as SmolVLM (llama.rn)
  participant Srv as ml/servings.ts
  participant Nut as usda.ts
  participant Log as logStore.ts

  User->>Add: Take or pick a photo
  Add->>Rec: recognizeMeal(photoUri)
  Rec->>Run: classifyDish(photoUri)
  Run->>CLS: classify(uri, topK 3)
  CLS-->>Rec: top 3 dishes with probabilities
  alt Top guess at least 0.5 and it has a standard serving
    Rec->>Srv: servingFor(label)
    Rec->>Nut: nutritionFor (or Katori values for Indian dishes)
    Rec-->>Add: mode "dish": one item at Medium serving
    User->>Add: Pick Small / Medium / Large, grams, or another chip
  else Unsure, or user taps "Multiple foods on this plate"
    Rec->>Run: analyzeMealOnDevice(photo, dishes)
    Run->>Run: shrink photo to 512 px long side
    Run->>VLM: "List the foods ... with their weight in grams as JSON"
    VLM-->>Run: items with grams
    loop each food
      Rec->>Nut: nutritionFor(usda_query, name)
    end
    Rec-->>Add: mode "plate": several items, loose matches marked low
  end
  User->>Add: Review, edit items, pick meal, Save
  Add->>Log: addEntry(entry)
  Log->>Log: copy photo to Documents/photos, seal day, write
```

**Step by step**

1. **Classify.** `classifyDish` in [runner.ts](../src/lib/ml/runner.ts) calls the native
   module in [DishClassifierModule.swift](../modules/dish-classifier/ios/DishClassifierModule.swift).
   It runs an EfficientNetV2-S model (v4: 128 dishes, Food-101 plus 27 Indian dishes) through
   `VNCoreMLRequest` and returns the top three labels with probabilities. A bundled `.mlmodel`
   is compiled on first use and the compiled copy is cached. In Expo Go or on the web the
   module is missing and this returns an empty list.
2. **Decide.** If the top guess has probability `>= DISH_CONFIDENT` (0.5, in
   [foodModels.ts](../src/lib/ml/foodModels.ts)) and
   [dishServings.json](../src/lib/ml/dishServings.json) has a standard serving for it, the meal
   is logged as that one dish. `dishItem` sizes it with the Small / Medium / Large factors
   (0.6x / 1x / 1.5x) from [servings.ts](../src/lib/ml/servings.ts).
3. **Plate path.** Otherwise `analyzePlate` runs the vision-language model: a fine-tuned
   SmolVLM-256M in 4-bit GGUF with its vision projector, run by `llama.rn` with GPU offload.
   The prompt is fixed because the model was fine-tuned on that exact wording. The answer is
   parsed by `parseVlmItems` and merged with the classifier's guesses by `mergeAnalysis`. If
   the build has no classifier, the VLM is also asked for the dish name.
4. **Look up nutrition** for each food (section 3). Items whose match is loose, or that
   matched nothing, are marked low confidence so the review screen asks the user to check.
5. **Review and save.** The user can edit names, grams and items, switch dish chips, or change
   the meal. `addEntry` in [logStore.ts](../src/lib/logStore.ts) stores it (section 6).

**Model lifecycle.** The VLM is loaded on first use (a second or two) and kept in memory.
Every call goes through a one-at-a-time queue, because the native context can only run one
completion at once. Cancelling the screen calls `stopVlm`, and when the app goes to the
background [_layout.tsx](../src/app/_layout.tsx) calls `releaseVlm` to free about 230 MB so iOS
is less likely to kill the app.

## 3. Nutrition lookup

All nutrition comes from tables inside the app bundle, so a lookup never touches the network.

```mermaid
flowchart TD
  Q["Food name, plus the model's USDA-style query if any"] --> K{"Indian dish with a Katori serving?"}
  K -->|yes| Katori["Katori values per 100 g<br/>confidence medium"]
  K -->|no| U1{"Close match in the USDA table?"}
  U1 -->|yes| Usda["USDA food, sure"]
  U1 -->|no| C1{"Exact name in the built-in catalog?"}
  C1 -->|yes| Cat["Catalog food, sure"]
  C1 -->|no| U2{"Loose USDA match, one word dropped?"}
  U2 -->|yes| UsdaLoose["USDA food, marked low"]
  U2 -->|no| C2{"Nearest catalog name?"}
  C2 -->|yes| CatLoose["Catalog food, marked low"]
  C2 -->|no| Zero["Zeros, source 'ai'<br/>add screen flags it before saving"]
```

- **USDA table.** [usdaFoods.json](../src/lib/nutrition/usdaFoods.json) holds about 13,000
  FoodData Central foods (Foundation, SR Legacy and FNDDS) per 100 g. It is built offline by
  [build_food_table.py](../scripts/usda/build_food_table.py).
  [foodTable.ts](../src/lib/nutrition/foodTable.ts) does the matching and ranking: cooked
  before raw, generic before branded, and aliases for names USDA spells differently (curd,
  brinjal, roti). [usda.ts](../src/lib/usda.ts) wraps it with `lookupUsda`, `searchUsdaList`
  and the fallback order above in `nutritionFor`.
- **Katori.** Indian dish servings and nutrition come from the Katori Indian Food Dataset,
  merged into [dishServings.json](../src/lib/ml/dishServings.json) by
  [build_servings.py](../scripts/servings/build_servings.py).
- **Built-in catalog.** About 50 common foods in
  [foodCatalog.ts](../src/features/pantry/foodCatalog.ts), mostly pantry ingredients.

Every logged item keeps its `source` (USDA id, Katori dish, catalog, barcode or manual), so the
app can show where its numbers came from.

## 4. Manual logging, barcodes and label photos

[log-food.tsx](../src/app/log-food.tsx) searches four sources as you type: your saved foods
([myFoods.ts](../src/features/foods/myFoods.ts)), your pantry, the built-in catalog and the
USDA table. Two inputs use native or network code:

```mermaid
flowchart LR
  subgraph Barcode
    Cam["expo-camera scan"] --> OFFts["openFoodFacts.ts<br/>lookupBarcode"]
    OFFts --> SF["secureFetch"]
    SF -->|"HTTPS GET, no cookies"| OFF(["world.openfoodfacts.org"])
    OFF --> Parse["parseOffProduct"]
  end
  subgraph Label["Nutrition label photo"]
    Shot["Photo of label"] --> OCR["text-recognizer module<br/>Apple Vision"]
    OCR --> Rows["ocrLayout.ts<br/>rebuild table rows"]
    Rows --> LP["labelParser.ts<br/>kcal and macros per 100 g"]
  end
  Parse --> Form["Custom food or pantry item form"]
  LP --> Form
```

- **Barcode.** [BarcodeScanner.tsx](../src/features/pantry/components/BarcodeScanner.tsx) reads
  the code with `expo-camera`; [openFoodFacts.ts](../src/features/pantry/openFoodFacts.ts)
  fetches only the fields it needs and turns the product into per-100 g values. Only the
  barcode number is sent.
- **Label photo.** [TextRecognizerModule.swift](../modules/text-recognizer/ios/TextRecognizerModule.swift)
  runs `VNRecognizeTextRequest` and returns text boxes.
  [ocrLayout.ts](../src/lib/ml/ocrLayout.ts) groups them back into rows, and
  [labelParser.ts](../src/features/pantry/labelParser.ts) reads calories and macros, scaling
  from the serving size when the label is per serving. Used by
  [CustomFoodForm.tsx](../src/features/foods/components/CustomFoodForm.tsx) and the pantry
  [ItemEditor.tsx](../src/features/pantry/components/ItemEditor.tsx).

## 5. Pantry and meal ideas

```mermaid
sequenceDiagram
  autonumber
  actor User
  participant MI as MealIdeas.tsx
  participant Bridge as appBridge.ts
  participant Log as logStore.ts
  participant PS as pantryStore.ts
  participant Sug as suggest.ts
  participant Rec as recipes.ts

  User->>MI: Open Meal ideas
  MI->>Bridge: useRemainingToday()
  Bridge->>Log: getDayTotals(today) minus goals
  MI->>PS: usePantry()
  MI->>Sug: suggestMeals(items, remaining, meal type, per-meal cap)
  Sug->>Rec: 16 role-based templates
  Sug-->>MI: ranked suggestions with nutrition and missing roles
  User->>MI: "Cooked it" or "Log only"
  MI->>Bridge: logSuggestedMeal(name, facts, meal)
  Bridge->>Log: logMeal
  opt Cooked it
    MI->>PS: consumeFromPantry(ingredient grams)
  end
```

- **Templates, not recipes.** [recipes.ts](../src/features/pantry/recipes.ts) describes meals
  as roles (protein, grain, vegetable and so on), so one template covers many real meals.
- **Engine.** [suggest.ts](../src/features/pantry/suggest.ts) fills each role from the pantry,
  scales the portion between 0.5x and 1.5x to fit what is left of today's calories and the
  per-meal cap (editable, stored by [pantrySettings.ts](../src/features/pantry/pantrySettings.ts)),
  never uses more than is in stock, and ranks by calorie fit, protein and how close an item is
  to its use-by date. It is pure TypeScript and unit tested.
- **Boundary.** [appBridge.ts](../src/features/pantry/appBridge.ts) is the only pantry file that
  reads the food log or settings, so the feature stays decoupled from the rest of the app.
- **Meal type** comes from the clock (`mealTypeNow`).

## 6. Storage and security

```mermaid
flowchart LR
  subgraph Writers
    LS["logStore.ts<br/>key foodwatch.log.YYYY-MM-DD"]
    PSt["pantryStore.ts<br/>foodwatch.pantry.v1"]
    MF["myFoods.ts<br/>foodwatch.myfoods.v1"]
    ST["settings.ts<br/>goals, profile"]
  end
  Q["serialQueue.ts<br/>one write per key at a time"]
  SS["secureStorage.ts<br/>getSecureItem / setSecureItem"]
  V["vault.ts<br/>AES-256-GCM seal / open<br/>storage key bound as AAD"]
  KC[("iOS keychain<br/>WHEN_UNLOCKED_THIS_DEVICE_ONLY")]
  AS[("AsyncStorage<br/>values prefixed fw1:")]
  PH[("Documents/photos/*.jpg")]

  LS --> Q
  PSt --> Q
  MF --> Q
  Q --> SS
  ST --> SS
  SS --> V
  V --> KC
  SS --> AS
  LS --> PH
```

- **Encryption at rest.** [vault.ts](../src/lib/security/vault.ts) creates a random AES-256 key
  on first use and keeps it in the keychain, readable only while the phone is unlocked and
  never synced to another device. Each value is sealed with AES-GCM and the storage key is
  passed as additional data, so a value copied to another key will not decrypt.
- **Safe reads.** [secureStorage.ts](../src/lib/security/secureStorage.ts) migrates old plain
  values, and if a value will not decrypt it keeps a backup copy before treating it as empty.
  A locked keychain is reported as an error instead of "no data", so the next save cannot
  overwrite good data.
- **Safe writes.** [serialQueue.ts](../src/lib/serialQueue.ts) runs writes to the same key one
  at a time, so two saves close together cannot both start from the same list and drop each
  other's change. The in-memory copy only changes after the encrypted write succeeds.
- **One day per entry.** The log is stored as one sealed value per day, so the Today screen
  and calendar read only the days they show (`getSecureItems` reads many in one native call).
- **Photos** are copied into `Documents/photos` when a meal is saved and deleted with it.
- **App lock.** [appLock.ts](../src/lib/security/appLock.ts) and
  [LockGate.tsx](../src/components/LockGate.tsx) add an optional Face ID lock that relocks after
  30 seconds in the background.
- **Network.** [net.ts](../src/lib/security/net.ts) `secureFetch` is the single way to the
  network: HTTPS only, an allow-list of hosts, no credentials, no redirects and a timeout. In
  use today: `world.openfoodfacts.org`. The list also has `huggingface.co` for the optional
  model downloader in [src/features/scanner](../src/features/scanner), which is switched off
  (`published: false` in [manifest.ts](../src/features/scanner/manifest.ts)) because the models
  ship inside the app instead.
- **Input checks.** [validate.ts](../src/lib/security/validate.ts) cleans and bounds text and
  numbers before they are stored (log, pantry, settings) or used as a search query.

More detail in [SECURITY.md](../SECURITY.md).

## 7. Build and model pipeline

```mermaid
flowchart LR
  subgraph PC["Windows PC with NVIDIA GPU (ml/)"]
    Data["Food-101, Nutrition5k,<br/>Indian dish photos"] --> TrainC["Train dish classifier<br/>EfficientNetV2-S"]
    Data --> TrainV["Fine-tune SmolVLM-256M<br/>train_vlm_v2.py"]
    TrainV --> GGUF["Quantize to GGUF"]
  end
  TrainC -->|".pth + classes.json"| R2[("GitHub release models-v2")]
  GGUF -->|".gguf + mmproj"| R1[("GitHub release models-v1")]

  subgraph CI["GitHub Actions on merge to develop"]
    Checks["checks.yml: typecheck + unit tests (Ubuntu)"]
    DL["Download models,<br/>verify sha256 from foodModels.ts"]
    Conv["convert_dish_classifier.py<br/>Core ML, checked against PyTorch"]
    Pre["expo prebuild + withBundledModels.js"]
    Build["xcodebuild Release, unsigned (macOS)"]
    Ipa["Package FoodWatch.ipa"]
    DL --> Conv --> Pre --> Build --> Ipa
  end
  R1 --> DL
  R2 --> DL
  Ipa --> Rel[("Release develop-latest")]
  Rel --> SL["Sideloadly + free Apple ID"]
  SL --> Phone["iPhone"]
```

- **Training** happens offline in [ml/](../ml); weights and data are not in git. Results and
  evaluation are in [OVERNIGHT_RESULTS.md](../ml/OVERNIGHT_RESULTS.md) and [ml/eval](../ml/eval).
- **Model integrity.** The file names, sizes and SHA-256 hashes live in
  [foodModels.ts](../src/lib/ml/foodModels.ts). [ios-build.yml](../.github/workflows/ios-build.yml)
  parses them and fails the build if any download does not match.
- **Core ML conversion** runs on the macOS runner because `coremltools` has no Windows build.
  [convert_dish_classifier.py](../scripts/coreml/convert_dish_classifier.py) compares Core ML
  output with PyTorch on sample images and fails on disagreement.
- **Bundling.** [withBundledModels.js](../plugins/withBundledModels.js) copies the models into the
  generated Xcode project's resources. If they are missing (local builds), it warns and skips,
  and the app falls back to manual entry.
- **Release.** The unsigned `.ipa` is published to the `develop-latest` release and installed
  with Sideloadly. See [INSTALL_IPHONE.md](INSTALL_IPHONE.md).

## 8. Design decisions

- **On-device only.** Photos never leave the phone and nothing costs money. The trade-off is a
  larger app (about 270 MB of models) and smaller models than a cloud API would use.
- **Two models, cheap one first.** The classifier is a single small image model and covers the
  common case of one known dish. The VLM generates text token by token, so it is slower and only runs for mixed plates or unsure
  guesses.
- **Bundled USDA table instead of the USDA API.** The API needed a key, had a small free quota
  and often ranked raw foods above cooked ones. The table is about 325 KB compressed and makes
  lookups instant and offline.
- **Pure logic, thin native edges.** Ranking, serving math, label parsing, suggestions and model
  output parsing are plain TypeScript with no React Native imports, so they run under Node's
  test runner ([src/**/__tests__](../src/lib/__tests__)). Native code is limited to two small
  Swift modules and `llama.rn`, each loaded lazily so Expo Go and tests still run without them.
