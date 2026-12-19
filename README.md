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
5. In the app, open **Settings** (or the last setup step) and paste an Anthropic API key (from https://console.anthropic.com/settings/keys). It is stored in the iPhone keychain and only used to call the Claude API from your phone.

## How it works

- **Recognition**: the photo is resized to 1280 px and sent to Claude (`claude-opus-5-5`) with a JSON schema. Claude returns each food, a portion in words and grams, a USDA search phrase, and its own per-100 g nutrient estimate. See `src/lib/analyze.ts`.
- **Nutrition values**: each food is looked up in USDA FoodData Central (Foundation and SR Legacy data, per 100 g). If the USDA match is far from Claude's estimate (for example a raw food matched for a cooked one), Claude's estimate is used instead. Each food shows its source. See `src/lib/usda.ts`. Works with the public `DEMO_KEY`; add a free key in Settings to raise the rate limit.
- **Review before saving**: adjust grams, rename, remove or add foods, add a note ("large bowl, brown rice") and re-analyze, then pick the meal and save.
- **Daily log**: calories against your goal, protein, carbs, fat, fiber, sugar and sodium, grouped by meal. Browse past days with the arrows. Tap a meal to edit or delete it.
- **Storage**: on the phone only. Entries in AsyncStorage (one key per day), photos copied into the app's documents folder.

## Project layout

```
src/app/            routes (Expo Router)
  _layout.tsx       root stack; holds the splash until settings load, shows onboarding on first launch
  onboarding.tsx    first-launch setup (src/features/onboarding/)
  (tabs)/index.tsx  Today: daily totals and meals
  (tabs)/settings.tsx  API keys and daily goals
  add.tsx           take or choose a photo, review, save
  entry.tsx         view, edit or delete a logged meal
src/lib/            analyze (Claude), usda, recognize (pipeline), logStore, settings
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

Every merge into `develop` builds an unsigned iPhone app on a free GitHub macOS runner (`.github/workflows/ios-build.yml`, free because the repo is public).

1. Open the repo's **Actions** tab, pick the latest green **iOS build** run, and download the `FoodWatch-ipa-…` artifact (a zip containing `FoodWatch-<sha>.ipa`). Artifacts are kept for 14 days.
2. Install [Sideloadly](https://sideloadly.io) on your PC, plug in the iPhone, drop the `.ipa` in, and sign in with your Apple ID. A free Apple ID works; no paid developer account is needed.
3. On the iPhone, turn on **Developer Mode** (Settings > Privacy & Security) and trust your Apple ID under Settings > General > VPN & Device Management.

With a free Apple ID the install expires after 7 days; reinstall the latest build to renew it. You can also start a build by hand from the Actions tab (**Run workflow**) once the workflow is on the default branch.

## Tests

`npm test` runs the unit tests (`src/**/__tests__`) with Node's test runner.

The app icon and splash screen only show in a real build (the standalone build above). Expo Go shows its own.
