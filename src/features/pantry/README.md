# Pantry and meal ideas (FoodWatch)

Drop-in feature for the Expo app. Paths mirror the app repo:

- `src/features/pantry/` the feature
  - `types.ts` pantry item, tags, nutrition helpers (uses `src/types/nutrition.ts`)
  - `foodCatalog.ts` ~50 common foods with nutrition per 100 g (rounded USDA values) for autofill
  - `recipes.ts` 16 meal templates built from roles (protein, grain, vegetable...), so one template covers many real meals
  - `suggest.ts` suggestion engine: fills each template from the pantry, sizes the portion to what's left today, ranks by calorie fit, protein and use-by date
  - `openFoodFacts.ts` barcode lookup in Open Food Facts (free, no key); `components/BarcodeScanner.tsx` uses expo-camera (in Expo Go)
  - `labelParser.ts` reads kcal and macros from nutrition-label OCR text (per 100 g or scaled from serving size). Not wired up yet: waits for the shared on-device OCR runner (Tesseract.js in a web view)
  - `pantryStore.ts` AsyncStorage store (`foodwatch.pantry.v1`) and `usePantry()` hook
  - `appBridge.ts` the only file that calls the food log and settings
  - `PantryScreen.tsx`, `components/` UI: "Meal ideas" and "My pantry" segments, add/edit sheet
  - `__tests__/suggest.test.ts` engine tests; `barcode-label.test.ts` barcode and label parsing (node:test, 16 passing)
- `src/app/(tabs)/pantry.tsx` tab route

## Needs from the base app
- `src/types/nutrition.ts` with `NutritionFacts`
- `src/lib/logStore.ts`: `getDayTotals(date: 'YYYY-MM-DD'): Promise<NutritionFacts>` and `logMeal(name, facts, meal?)`
- `src/lib/settings.ts`: `loadSettings()` then sync `getSettings().goals`
- `src/lib/usda.ts`: `searchUsdaList(query, key)` for the add-item search
- Packages: `@react-native-async-storage/async-storage`, `react-native-safe-area-context`, `expo-router`

## Decided with the user
- Meal size limits are editable in the Meal ideas tab (defaults 550/750/800/300 kcal), stored under `foodwatch.pantry.mealCaps.v1`
- Meal type by clock: before 11:00 breakfast, 12:00-15:00 lunch, 18:30-23:30 dinner, otherwise snack
- Logging a suggestion offers two choices: "Cooked it" logs and takes the listed amounts out of the pantry, "Log only" leaves the pantry alone. Food logged by photo never touches the pantry.

## Still guesses
- Portions scale between 0.5x and 1.5x, rounded down to quarter servings, never more than what's in stock
- Adding a food: scan a barcode (Open Food Facts), or type to search the built-in list, then USDA FoodData Central. USDA foods get a meal role guessed from the name (`guessTags`); the user picks one when the guess is empty. Typing values from the label is the last resort.
