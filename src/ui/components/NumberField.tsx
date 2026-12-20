import { StyleSheet, Text, TextInput, View } from 'react-native';
import { radius, space, useTheme } from '../theme';

type Props = {
  label: string;
  value: string;
  onChangeText: (t: string) => void;
  unit?: string;
  placeholder?: string;
  error?: string;
  /** Spoken name when the visible label is blank (e.g. the inches half of a height). */
  accessibilityLabel?: string;
};

/** Labelled numeric input with a unit suffix and an inline error line. */
export function NumberField({ label, value, onChangeText, unit, placeholder, error, accessibilityLabel }: Props) {
  const t = useTheme();
  return (
    <View style={{ flex: 1 }}>
      <Text style={[styles.label, { color: t.muted }]}>{label}</Text>
      <View style={[styles.box, { backgroundColor: t.card, borderColor: error ? t.danger : t.border }]}>
        <TextInput
          value={value}
          onChangeText={(s) => onChangeText(s.replace(',', '.').replace(/[^0-9.]/g, ''))}
          keyboardType="decimal-pad"
          placeholder={placeholder}
          placeholderTextColor={t.faint}
          style={[styles.input, { color: t.text }]}
          accessibilityLabel={accessibilityLabel ?? label}
        />
        {unit ? <Text style={[styles.unit, { color: t.muted }]}>{unit}</Text> : null}
      </View>
      {error ? <Text style={[styles.error, { color: t.danger }]}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: 13, fontWeight: '600', marginBottom: 6 },
  box: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: radius.md, paddingHorizontal: space.md },
  input: { flex: 1, fontSize: 17, paddingVertical: 12, fontVariant: ['tabular-nums'] },
  unit: { fontSize: 15, marginLeft: space.sm },
  error: { fontSize: 13, marginTop: 4 },
});
