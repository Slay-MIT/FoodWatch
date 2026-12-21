# Apple Health: manual iPhone checklist

Run this on the installed iPhone build (not Expo Go: there Apple Health shows as not
available). It hasn't been run on a device yet; the unit tests use fakes for HealthKit.

Setup: install the develop build with Sideloadly (see `INSTALL_IPHONE.md`).

1. **Entitlement kept after sideloading.** Settings > Apple Health > turn on
   "Show activity from Apple Health". Expected: Apple's Health sheet appears. If instead
   Settings says "This install of FoodWatch wasn't given Apple Health access", the
   sideloader dropped the entitlement; stop here and note which tool you used.
2. **Authorization.** On Apple's sheet allow both Active Energy and Workouts. Today shows
   "N kcal active" under the calorie bar. The budget number doesn't change yet.
3. **Partial access.** Health app > profile > Apps > FoodWatch: turn off Active Energy, keep
   Workouts. Back in FoodWatch (bring it to the front): workouts still listed, the line says
   "No activity data available for this day." (iOS doesn't tell apps about a denial, so
   this is expected wording). Turn Active Energy back on.
4. **No workouts.** On a day with no workouts, no Workouts card shows; the active line still does.
5. **Hevy sync.** Finish a workout in Hevy (with Apple Health on in Hevy's settings). Switch to
   FoodWatch: the workout appears under Workouts within a few seconds, with Hevy as the source.
6. **Background/foreground refresh.** Leave FoodWatch, walk or log activity, come back: the
   active number updates. After 30+ minutes away, an old number isn't shown while re-reading.
7. **Adjustment setting.** Settings: turn on "Add extra activity to my calorie budget".
   - Goal from setup: Today's "of N kcal" grows only once active kcal passes the baseline
     shown in Settings; a quiet day never lowers it. Pantry > Meal ideas "left for today"
     matches Today's "kcal left".
   - Edit the calorie goal by hand and save: the switch is greyed out with the "set by hand"
     note, and Today shows "Budget not adjusted: your goal was set by hand".
   - Calendar and Trends say "base goal" and show the note that past days don't include activity.
8. **Toggling Health off.** Turn "Show activity" off: the activity line, Workouts card and
   any adjustment disappear at once, and don't come back until it's turned on again.
