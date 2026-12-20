import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Text, View } from 'react-native';
import { describeError } from '../../../lib/errors';
import type { MealSuggestion } from '../suggest';
import { MacroRow } from './MacroRow';
import { usePantryStyles } from './theme';

export function SuggestionCard({
  suggestion,
  onLog,
}: {
  suggestion: MealSuggestion;
  onLog?: (sg: MealSuggestion, usedPantry: boolean) => Promise<void>;
}) {
  const { colors, s } = usePantryStyles();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [logged, setLogged] = useState<null | 'pantry' | 'only'>(null);
  const almost = suggestion.missing.length > 0;
  const over = suggestion.fitsRemaining === false;

  const log = async (usedPantry: boolean) => {
    if (!onLog) return;
    setBusy(true);
    try {
      await onLog(suggestion, usedPantry);
      setLogged(usedPantry ? 'pantry' : 'only');
    } catch (e) {
      Alert.alert('Could not log this meal', describeError(e));
    } finally {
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
              {logged ? (
                <View style={[s.button, { backgroundColor: colors.highlightSoft }]}>
                  <Text style={[s.buttonText, { color: colors.highlightInk }]}>
                    {logged === 'pantry' ? 'Logged, and taken out of your pantry' : 'Logged. Pantry unchanged'}
                  </Text>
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
