import { StyleSheet, Text, View } from 'react-native';
import { font, radius, useTheme } from '../theme';

type Props = { label: string; value: number; goal: number; unit?: string; color: string };

/** One labelled horizontal bar: "Protein 82 / 140 g". */
export function MacroBar({ label, value, goal, unit = 'g', color }: Props) {
  const t = useTheme();
  const pct = goal > 0 ? Math.min(value / goal, 1) : 0;
  return (
    <View accessibilityLabel={`${label} ${Math.round(value)} of ${Math.round(goal)} ${unit}`}>
      <View style={styles.row}>
        <Text style={[font.callout, { color: t.text }]}>{label}</Text>
        <Text style={[font.footnote, { color: t.muted, fontVariant: ['tabular-nums'] }]}>
          <Text style={{ color: t.text, fontWeight: '600' }}>{Math.round(value)}</Text> / {Math.round(goal)} {unit}
        </Text>
      </View>
      <View style={[styles.track, { backgroundColor: t.track }]}>
        <View style={[styles.fill, { width: `${pct * 100}%`, backgroundColor: color }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 },
  track: { height: 8, borderRadius: radius.pill, overflow: 'hidden' },
  fill: { height: 8, borderRadius: radius.pill },
});
