import { StyleSheet, Text, View } from 'react-native';
import { grams, kcal, mg } from '../lib/format';
import type { Nutrients } from '../types/nutrition';
import { radius, useTheme } from '../ui/theme';

export function TotalsLine({ n }: { n: Nutrients }) {
  const t = useTheme();
  const cells = [
    ['kcal', kcal(n.calories), t.calories],
    ['Protein', grams(n.protein), t.protein],
    ['Carbs', grams(n.carbs), t.carbs],
    ['Fat', grams(n.fat), t.fat],
  ] as const;
  return (
    <View style={[styles.card, { backgroundColor: t.card, borderColor: t.border }]}>
      <View style={styles.row}>
        {cells.map(([label, value, color]) => (
          <View key={label} style={styles.cell}>
            <Text style={[styles.value, { color }]}>{value}</Text>
            <Text style={{ color: t.muted, fontSize: 12 }}>{label}</Text>
          </View>
        ))}
      </View>
      <Text style={{ color: t.muted, fontSize: 13, textAlign: 'center' }}>
        Fiber {grams(n.fiber)} · Sugar {grams(n.sugar)} · Sodium {mg(n.sodium)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.lg, padding: 14, gap: 10, borderWidth: 1 },
  row: { flexDirection: 'row' },
  cell: { flex: 1, alignItems: 'center', gap: 2 },
  value: { fontSize: 20, fontWeight: '700', fontVariant: ['tabular-nums'] },
});
