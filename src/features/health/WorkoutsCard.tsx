import Ionicons from '@expo/vector-icons/Ionicons';
import { StyleSheet, Text, View } from 'react-native';
import { kcal } from '../../lib/format';
import { radius, space, useTheme } from '../../ui';
import type { WorkoutsReading } from './budget';

/** The day's workouts from Apple Health (Hevy, the Watch, ...), under the calorie summary. */
export function WorkoutsCard({ workouts: reading }: { workouts: WorkoutsReading }) {
  const t = useTheme();
  if (reading.status === 'error') {
    return <Text style={[styles.error, { color: t.muted }]}>Couldn&apos;t read workouts from Apple Health just now.</Text>;
  }
  const workouts = reading.list;
  if (!workouts.length) return null;
  return (
    <View style={{ gap: space.sm }}>
      <Text style={[styles.heading, { color: t.muted }]} accessibilityRole="header">
        Workouts
      </Text>
      <View style={[styles.card, { backgroundColor: t.card, borderColor: t.border }]}>
        {workouts.map((w, i) => (
          <View
            key={w.id}
            style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.border }]}
            accessible
            accessibilityLabel={`${w.activity}, ${w.minutes} minutes${w.kcal ? `, ${w.kcal} calories` : ''}${w.source ? `, from ${w.source}` : ''}`}
          >
            <Ionicons name="barbell-outline" size={20} color={t.muted} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: t.text, fontSize: 16, fontWeight: '600' }} numberOfLines={1}>
                {w.activity}
              </Text>
              <Text style={{ color: t.muted, fontSize: 13 }} numberOfLines={1}>
                {w.minutes} min
                {w.source ? ` · ${w.source}` : ''}
              </Text>
            </View>
            {w.kcal ? (
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={{ color: t.text, fontWeight: '600', fontVariant: ['tabular-nums'] }}>{kcal(w.kcal)}</Text>
                <Text style={{ color: t.muted, fontSize: 12 }}>kcal</Text>
              </View>
            ) : null}
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  error: { fontSize: 13, paddingHorizontal: space.xs },
  heading: { fontSize: 13, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5, paddingHorizontal: space.xs },
  card: { borderRadius: radius.lg, borderWidth: 1, paddingHorizontal: space.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md },
});
