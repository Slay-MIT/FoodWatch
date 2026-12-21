import Ionicons from '@expo/vector-icons/Ionicons';
import { StyleSheet, Text, View } from 'react-native';
import { grams, kcal, mg } from '../lib/format';
import type { Goals } from '../types/log';
import type { Nutrients } from '../types/nutrition';
import { ProgressBar } from './ProgressBar';
import { radius, space, useTheme } from '../ui/theme';

/** Apple Health activity for the day: what was burned, and how much of it is added to the goal. */
export type DayActivity = { activeKcal: number; bonus: number };

export function DaySummary({ totals, goals, activity }: { totals: Nutrients; goals: Goals; activity?: DayActivity }) {
  const t = useTheme();
  const budget = goals.calories + (activity?.bonus ?? 0);
  const left = budget - totals.calories;
  const macros = [
    { label: 'Protein', key: 'protein', color: t.protein },
    { label: 'Carbs', key: 'carbs', color: t.carbs },
    { label: 'Fat', key: 'fat', color: t.fat },
    { label: 'Fiber', key: 'fiber', color: t.fiber },
  ] as const;

  return (
    <View style={[styles.card, { backgroundColor: t.card, borderColor: t.border }]}>
      <View style={styles.calRow}>
        <View>
          <Text style={[styles.big, { color: t.text }]}>{kcal(totals.calories)}</Text>
          <Text style={{ color: t.muted }}>of {kcal(budget)} kcal eaten</Text>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={[styles.left, { color: left < 0 ? t.danger : t.text }]}>{kcal(Math.abs(left))}</Text>
          <Text style={{ color: t.muted }}>{left < 0 ? 'kcal over' : 'kcal left'}</Text>
        </View>
      </View>
      <ProgressBar value={totals.calories} max={budget} color={t.calories} height={12} />
      {activity ? (
        <View
          style={styles.activity}
          accessible
          accessibilityLabel={`Apple Health: ${kcal(activity.activeKcal)} active calories burned. ${activity.bonus > 0 ? `Plus ${kcal(activity.bonus)} added to your goal.` : 'Your goal already covers this.'}`}
        >
          <Ionicons name="flame-outline" size={15} color={t.muted} />
          <Text style={{ color: t.muted, flex: 1, fontSize: 13 }} numberOfLines={2}>
            {kcal(activity.activeKcal)} kcal burned
            {activity.bonus > 0 ? `, +${kcal(activity.bonus)} added to your goal` : ', already counted in your goal'}
          </Text>
        </View>
      ) : null}

      <View style={styles.macros}>
        {macros.map((m) => (
          <View key={m.key} style={styles.macro}>
            <Text style={[styles.macroLabel, { color: t.muted }]}>{m.label}</Text>
            <Text style={[styles.macroValue, { color: t.text }]}>
              {grams(totals[m.key])}
              <Text style={{ color: t.muted, fontWeight: '400' }}> / {Math.round(goals[m.key])}</Text>
            </Text>
            <ProgressBar value={totals[m.key]} max={goals[m.key]} color={m.color} height={6} />
          </View>
        ))}
      </View>
      <View style={styles.extra}>
        <Text style={{ color: t.muted }}>
          Sugar {grams(totals.sugar)} / {Math.round(goals.sugar)} g
        </Text>
        <Text style={{ color: t.muted }}>
          Sodium {mg(totals.sodium)} / {Math.round(goals.sodium)} mg
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.lg, padding: space.lg, gap: space.md, borderWidth: 1 },
  calRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
  big: { fontSize: 40, fontWeight: '700', fontVariant: ['tabular-nums'] },
  left: { fontSize: 24, fontWeight: '600', fontVariant: ['tabular-nums'] },
  macros: { flexDirection: 'row', gap: 12, marginTop: 4 },
  macro: { flex: 1, gap: 4 },
  macroLabel: { fontSize: 12 },
  macroValue: { fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
  extra: { flexDirection: 'row', justifyContent: 'space-between' },
  activity: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: -4 },
});
