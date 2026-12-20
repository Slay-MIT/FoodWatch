import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MEAL_LABELS, MEALS, type Meal } from '../types/log';
import { useTheme } from './theme';

export function MealPicker({ value, onChange }: { value: Meal; onChange: (m: Meal) => void }) {
  const t = useTheme();
  return (
    <View style={styles.row}>
      {MEALS.map((m) => {
        const on = m === value;
        return (
          <Pressable accessibilityRole="button"
            key={m}
            onPress={() => onChange(m)}
            style={[styles.chip, { backgroundColor: on ? t.accent : t.card, borderColor: on ? t.accent : t.border }]}
            accessibilityState={{ selected: on }}
          >
            <Text style={{ color: on ? t.accentText : t.text, fontWeight: '600' }}>{MEAL_LABELS[m]}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18, borderWidth: 1 },
});
