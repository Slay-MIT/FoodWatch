import { useMemo, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { logSuggestedMeal, mealTypeNow, useRemainingToday } from '../appBridge';
import { Switch } from '../../../ui';
import { consumeFromPantry, usePantry } from '../pantryStore';
import { useMealCaps } from '../pantrySettings';
import { suggestMeals, type MealSuggestion } from '../suggest';
import type { MealType } from '../types';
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

export function MealIdeas({ onAddFood }: { onAddFood?: () => void }) {
  const { colors, s } = usePantryStyles();
  const { items } = usePantry();
  const [mealType, setMealType] = useState<MealType>(mealTypeNow());
  const remaining = useRemainingToday();
  const [almost, setAlmost] = useState(false);
  const caps = useMealCaps();
  const [editCaps, setEditCaps] = useState(false);

  const suggestions = useMemo(
    () =>
      suggestMeals(items, { remaining, mealType, maxMealCalories: caps[mealType], includeAlmost: almost, limit: 12 }),
    [items, remaining, mealType, almost, caps],
  );

  const onLog = async (sg: MealSuggestion, usedPantry: boolean) => {
    await logSuggestedMeal(sg.name, sg.nutrition, mealType);
    if (usedPantry) await consumeFromPantry(sg.ingredients.map((i) => ({ itemId: i.itemId, grams: i.grams })));
  };

  return (
    <>
    <FlatList
      data={suggestions}
      keyExtractor={(sg) => sg.recipeId}
      contentContainerStyle={{ paddingBottom: 40 }}
      ListHeaderComponent={
        <View>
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
      renderItem={({ item }) => <SuggestionCard suggestion={item} onLog={onLog} />}
    />
    <MealCapsEditor visible={editCaps} caps={caps} onClose={() => setEditCaps(false)} />
    </>
  );
}
