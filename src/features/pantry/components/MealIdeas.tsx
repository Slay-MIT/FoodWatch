import { useMemo, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, FlatList, Pressable, Text, View } from 'react-native';
import { logSuggestedMeal, mealTypeNow, useRemainingToday } from '../appBridge';
import { Switch } from '../../../ui';
import { consumeFromPantry, usePantry } from '../pantryStore';
import { useMealCaps } from '../pantrySettings';
import { suggestMeals, type MealSuggestion } from '../suggest';
import type { MealType } from '../types';
import type { Submission } from '../../../lib/submission';
import { createMealLogger, type LogOutcome } from '../mealLogger';
import { Chips } from './Chips';
import { MacroRow } from './MacroRow';
import { MealCapsEditor } from './MealCapsEditor';
import { SuggestionCard } from './SuggestionCard';
import { usePantryStyles } from './theme';

const MEALS: { value: MealType; label: string }[] = [
  { value: 'breakfast', label: 'Breakfast' },
  { value: 'lunch', label: 'Lunch' },
  { value: 'dinner', label: 'Dinner' },
  { value: 'snack', label: 'Snack' },
];

// Module-level so a card scrolling off screen (or this tab unmounting) can't lose a pending pantry update.
const subs = new Set<() => void>();
const logger = createMealLogger(() => subs.forEach((l) => l()));
const subscribe = (l: () => void) => {
  subs.add(l);
  return () => {
    subs.delete(l);
  };
};

export function MealIdeas({ onAddFood }: { onAddFood?: () => void }) {
  const { colors, s } = usePantryStyles();
  const { items } = usePantry();
  const [mealType, setMealType] = useState<MealType>(mealTypeNow());
  const remaining = useRemainingToday();
  const [almost, setAlmost] = useState(false);
  const caps = useMealCaps();
  const [editCaps, setEditCaps] = useState(false);
  const pending = useSyncExternalStore(subscribe, logger.list);

  const suggestions = useMemo(
    () =>
      suggestMeals(items, { remaining, mealType, maxMealCalories: caps[mealType], includeAlmost: almost, limit: 12 }),
    [items, remaining, mealType, almost, caps],
  );

  const keyOf = (sg: MealSuggestion) => `${sg.recipeId}|${mealType}`;

  const mealDeps = (sg: MealSuggestion) => ({
    saveMeal: (submission: Submission) => logSuggestedMeal(sg.name, sg.nutrition, mealType, submission),
    deduct: consumeFromPantry,
  });

  const onLog = (sg: MealSuggestion, usedPantry: boolean): Promise<LogOutcome> =>
    logger.log(
      keyOf(sg),
      { name: sg.name, calories: sg.nutrition.calories },
      usedPantry ? sg.ingredients.map((i) => ({ itemId: i.itemId, grams: i.grams })) : null,
      mealDeps(sg),
    );

  return (
    <>
    <FlatList
      data={suggestions}
      keyExtractor={(sg) => sg.recipeId}
      contentContainerStyle={{ paddingBottom: 40 }}
      ListHeaderComponent={
        <View>
          {pending.map((p) => (
            <View key={p.key} style={[s.card, { marginTop: 12, borderColor: colors.warn }]}>
              <Text style={s.title}>{p.stage === 'save' ? 'Could not confirm the meal was saved.' : p.stage === 'unverified' ? 'Meal saved. Pantry quantities could not be verified. Please check your pantry.' : 'Meal saved. Pantry could not be updated.'}</Text>
              <Text style={[s.muted, { marginTop: 4 }]}>
                {p.stage === 'unverified'
                  ? `${p.name} (${p.calories} kcal) is in your log. The pantry may or may not have been updated, so it was not changed again.`
                  : p.stage === 'save'
                  ? `${p.name} (${p.calories} kcal) may or may not be in your log. Retrying checks first and never adds it twice.`
                  : `${p.name} (${p.calories} kcal) is in your log. Retrying only updates the pantry; it does not log the meal again.`}
              </Text>
              <View style={{ flexDirection: 'row', marginTop: 10 }}>
                {p.retrying ? (
                  <View style={[s.button, { flex: 1 }]}>
                    <ActivityIndicator color={colors.accentText} />
                  </View>
                ) : p.stage === 'unverified' ? (
                  <Pressable accessibilityRole="button" onPress={() => logger.dismiss(p.key)} style={[s.button, { flex: 1 }]}>
                    <Text style={s.buttonText}>Dismiss</Text>
                  </Pressable>
                ) : (
                  <>
                    <Pressable accessibilityRole="button" onPress={() => void (p.stage === 'save' ? logger.retrySave(p.key).catch(() => {}) : logger.retryPantry(p.key, consumeFromPantry))} style={[s.button, { flex: 1 }]}>
                      <Text style={s.buttonText}>{p.stage === 'save' ? 'Check and retry' : 'Retry pantry update'}</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => logger.dismiss(p.key)}
                      style={[s.button, { flex: 1, marginLeft: 8, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }]}
                    >
                      <Text style={[s.buttonText, { color: colors.text }]}>Dismiss</Text>
                    </Pressable>
                  </>
                )}
              </View>
            </View>
          ))}
          <View style={[s.card, { marginTop: 12 }]}>
            <Text style={s.muted}>Left for today</Text>
            {remaining ? (
              <MacroRow facts={remaining} />
            ) : (
              <Text style={[s.muted, { marginTop: 6 }]}>Set a calorie goal in Settings to size meals to what's left.</Text>
            )}
          </View>
          <Chips options={MEALS} value={mealType} onChange={setMealType} />
          <Pressable accessibilityRole="button" onPress={() => setEditCaps(true)} accessibilityHint="Change the calorie limit for this meal" style={{ marginHorizontal: 16, marginTop: 10 }}>
            <Text style={s.muted}>
              Up to {caps[mealType]} kcal per {mealType} · <Text style={{ color: colors.accent }}>Change</Text>
            </Text>
          </Pressable>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginHorizontal: 16, marginVertical: 10 }}>
            <Text style={s.muted}>Also show meals missing one ingredient</Text>
            <Switch value={almost} onValueChange={setAlmost} accessibilityLabel="Also show meals missing one ingredient" />
          </View>
        </View>
      }
      ListEmptyComponent={
        <View style={{ padding: 32, alignItems: 'center' }}>
          <Text style={s.title}>{items.length ? 'No full meals yet' : 'Add food to your pantry first'}</Text>
          <Text style={[s.muted, { textAlign: 'center', marginTop: 6 }]}>
            {items.length
              ? 'Turn on "missing one ingredient" to see what you could make with one more item.'
              : 'Meal ideas are built from what you have at home.'}
          </Text>
          {!items.length && onAddFood && (
            <Pressable accessibilityRole="button" onPress={onAddFood} style={[s.chip, { marginTop: 12 }]}>
              <Text style={s.chipText}>Add pantry food</Text>
            </Pressable>
          )}
          {items.length > 0 && !almost && (
            <Pressable accessibilityRole="button" onPress={() => setAlmost(true)} style={[s.chip, { marginTop: 12 }]}>
              <Text style={s.chipText}>Show close matches</Text>
            </Pressable>
          )}
        </View>
      }
      renderItem={({ item }) => <SuggestionCard suggestion={item} onLog={onLog} awaiting={pending.find((p) => p.key === keyOf(item))?.stage} />}
    />
    <MealCapsEditor visible={editCaps} caps={caps} onClose={() => setEditCaps(false)} />
    </>
  );
}
