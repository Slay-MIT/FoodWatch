# FoodWatch

Snap a photo of a meal on your iPhone and FoodWatch estimates the foods, portions, calories and nutrients, then adds them to your daily log.

Built with Expo (React Native, TypeScript), so it runs on an iPhone from a Windows PC through the Expo Go app.

## Run it on your iPhone

1. Install **Expo Go** from the App Store on your iPhone.
2. On your PC, install Node.js 20 or newer, then in this folder run:
   ```
   npm install
   npx expo start
   ```
3. Scan the QR code shown in the terminal with the iPhone camera. The app opens in Expo Go. Your phone and PC need to be on the same Wi-Fi; if that doesn't work, run `npx expo start --tunnel`.
4. On first launch a short setup asks about you (age, height, weight, activity, goal) and suggests daily calorie and macro goals. You can skip it and edit goals later in Settings.
5. Photo recognition runs on the phone with models built into the installed app (see docs/INSTALL_IPHONE.md). Expo Go doesn't include them, so in Expo Go log meals by hand.

## How it works

- **Recognition, on the phone**: free, offline, and the photo never leaves the iPhone. The models ship inside the app (GitHub release `models-v1`, bundled by CI via `plugins/withBundledModels.js`):
  - a fine-tuned SmolVLM-256M (llama.cpp via `llama.rn`, 4-bit, about 230 MB) lists each food with its weight in grams;
  - a dish classifier (EfficientNetV2-S, top-3 dish names as tappable chips) is coming back as a Core ML model; until then the VLM names the dish. ONNX Runtime's iOS package can't currently be downloaded (its download host serves the wrong TLS certificate).
  See `src/lib/ml/runner.ts` and `src/lib/ml/foodModels.ts`; training code and results are in `ml/` on the `ml-training-scripts` branch.
- **Nutrition values**: each food is looked up in USDA FoodData Central (Foundation and SR Legacy data, per 100 g), falling back to the built-in food catalog. Each food shows its source. See `src/lib/usda.ts`. Works with the public `DEMO_KEY`; add a free key in Settings to raise the rate limit.
- **Review before saving**: adjust grams, rename, remove or add foods, pick a suggested dish name, then pick the meal and save.
- **Daily log**: calories against your goal, protein, carbs, fat, fiber, sugar and sodium, grouped by meal. Browse past days with the arrows. Tap a meal to edit or delete it.
- **Storage**: on the phone only. Entries in AsyncStorage (one key per day), photos copied into the app's documents folder.

## Project layout

```
src/app/            routes (Expo Router)
  _layout.tsx       root stack; holds the splash until settings load, shows onboarding on first launch
  onboarding.tsx    first-launch setup (src/features/onboarding/)
  (tabs)/index.tsx  Today: daily totals and meals
  (tabs)/settings.tsx  USDA key and daily goals
  add.tsx           take or choose a photo, review, save
  entry.tsx         view, edit or delete a logged meal
src/lib/            ml/ (on-device models), usda, recognize (pipeline), logStore, settings
src/ui/             design system: theme.ts (light + dark colors, spacing, type) and components
                    (Screen, Card, Button, EmptyState, LoadingState/Skeleton, ProgressRing, MacroBar,
                    SectionHeader, OptionList, Segmented, NumberField). Import from '../ui'.
src/features/onboarding/  setup flow and goals.ts (Mifflin-St Jeor goal calculator, unit-tested)
src/components/     screen-specific UI pieces (theme.ts re-exports src/ui/theme)
src/types/          NutritionFacts / Nutrients, log types
```

For other features: `getDayTotals(date)`, `logMeal(name, facts, meal?)` in `src/lib/logStore.ts`; `getSettings().goals` in `src/lib/settings.ts`.

## Scripts

- `npm run typecheck`
- `npx expo start`

## Installing the standalone app (no Expo Go)

Every merge into `develop` builds an unsigned iPhone app on a free GitHub macOS runner (`.github/workflows/ios-build.yml`, free because the repo is public). The newest build is always at
https://github.com/Slay-MIT/FoodWatch/releases/download/develop-latest/FoodWatch.ipa

Install it with a free Apple ID using SideStore (on the phone, no cable after a one-time setup) or Sideloadly (from the PC). With a free Apple ID the install expires after 7 days; SideStore can refresh it on the phone. Step-by-step: [docs/INSTALL_IPHONE.md](docs/INSTALL_IPHONE.md).

## Tests

`npm test` runs the unit tests (`src/**/__tests__`) with Node's test runner.

The app icon and splash screen only show in a real build (the standalone build above). Expo Go shows its own.
