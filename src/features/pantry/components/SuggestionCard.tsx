import { useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Text, View } from 'react-native';
import { describeError } from '../../../lib/errors';
import type { LogOutcome } from '../mealLogger';
import type { MealSuggestion } from '../suggest';
import { MacroRow } from './MacroRow';
import { usePantryStyles } from './theme';

export function SuggestionCard({
  suggestion,
  onLog,
  awaiting,
}: {
  suggestion: MealSuggestion;
  onLog?: (sg: MealSuggestion, usedPantry: boolean) => Promise<LogOutcome>;
  /** Meal is saved but its pantry update is pending; recovery actions live above the list. */
  awaiting?: 'save' | 'pantry' | 'unverified';
}) {
  const { colors, s } = usePantryStyles();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [logged, setLogged] = useState<null | 'pantry' | 'only' | 'saved'>(null);
  const tapped = useRef(false); // set synchronously, before any await, so a second tap in the same tick is ignored
  const almost = suggestion.missing.length > 0;
  const over = suggestion.fitsRemaining === false;

  const log = async (usedPantry: boolean) => {
    if (!onLog || tapped.current) return;
    tapped.current = true;
    setBusy(true);
    try {
      const r = await onLog(suggestion, usedPantry);
      if (r.status === 'complete') setLogged(usedPantry ? 'pantry' : 'only');
      else if (r.status === 'partial' || r.status === 'unverified') setLogged('saved'); // the meal IS saved; recovery is offered above the list
    } catch (e) {
      Alert.alert('Could not log this meal', describeError(e)); // meal not saved, pantry untouched
    } finally {
      tapped.current = false;
      setBusy(false);
    }
  };

  return (
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityHint="Shows ingredients and nutrition" style={s.card} onPress={() => setOpen((o) => !o)}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <Text style={[s.title, { flex: 1, paddingRight: 8 }]}>{suggestion.name}</Text>
        {suggestion.portion !== 1 && (
          <Text style={[s.muted, { fontWeight: '600' }]}>{suggestion.portion}× serving</Text>
        )}
      </View>
      <MacroRow facts={suggestion.nutrition} compact={!open} />

      {almost && (
        <Text style={{ marginTop: 8, color: colors.warn, fontSize: 13 }}>Needs: {suggestion.missing.join(', ')}</Text>
      )}
      {suggestion.reasons.length > 0 && (
        <Text style={{ marginTop: 6, fontSize: 13, color: over ? colors.danger : colors.accent }}>
          {suggestion.reasons.join(' · ')}
        </Text>
      )}

      {open && (
        <View style={{ marginTop: 12 }}>
          <Text style={[s.label, { marginTop: 0 }]}>From your pantry</Text>
          {suggestion.ingredients.map((i) => (
            <View key={i.itemId} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 }}>
              <Text style={{ color: colors.text }}>
                {i.name} <Text style={s.muted}>({i.role})</Text>
              </Text>
              <Text style={s.muted}>
                {i.grams} g · {i.nutrition.calories} kcal
              </Text>
            </View>
          ))}
          <Text style={s.label}>Steps</Text>
          {suggestion.steps.map((step, n) => (
            <Text key={n} style={{ color: colors.text, marginBottom: 4 }}>
              {n + 1}. {step}
            </Text>
          ))}
          {!almost && onLog && (
            <View style={{ marginTop: 12 }}>
              {logged || awaiting ? (
                <View style={[s.button, { backgroundColor: awaiting ? colors.card : colors.highlightSoft }]}>
                  <Text style={[s.buttonText, { color: awaiting ? colors.warn : colors.highlightInk }]}>
                    {awaiting
                      ? awaiting === 'save'
                        ? 'Could not confirm the meal was saved.'
                        : awaiting === 'unverified'
                          ? 'Meal saved. Pantry quantities could not be verified. Please check your pantry.'
                          : 'Meal saved. Pantry could not be updated.'
                      : logged === 'pantry'
                        ? 'Meal logged and pantry updated.'
                        : logged === 'saved'
                          ? 'Meal logged.'
                          : 'Logged. Pantry unchanged'}
                  </Text>
                  {!awaiting && (
                    <Pressable accessibilityRole="button" onPress={() => setLogged(null)} style={{ marginTop: 6 }}>
                      <Text style={{ color: colors.accent, fontSize: 13 }}>Log again</Text>
                    </Pressable>
                  )}
                </View>
              ) : busy ? (
                <View style={s.button}>
                  <ActivityIndicator color={colors.accentText} />
                </View>
              ) : (
                <>
                  <Text style={[s.muted, { marginBottom: 8 }]}>
                    Cooked it at home? The amounts above come out of your pantry. Ordered or ate out? Log only.
                  </Text>
                  <Pressable accessibilityRole="button" onPress={() => log(true)} style={s.button}>
                    <Text style={s.buttonText}>Cooked it: log and use pantry</Text>
                  </Pressable>
                  <Pressable accessibilityRole="button"
                    onPress={() => log(false)}
                    style={[s.button, { marginTop: 8, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }]}
                  >
                    <Text style={[s.buttonText, { color: colors.text }]}>Log only, keep pantry as is</Text>
                  </Pressable>
                </>
              )}
            </View>
          )}
        </View>
      )}
    </Pressable>
  );
}
