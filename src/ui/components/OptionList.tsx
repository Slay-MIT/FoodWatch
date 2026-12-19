import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { font, radius, space, useTheme } from '../theme';

export type Option<T extends string> = { value: T; label: string; detail?: string };

type Props<T extends string> = { options: Option<T>[]; value: T | undefined; onChange: (v: T) => void };

/** Single-choice rows with a check, like iOS Settings. */
export function OptionList<T extends string>({ options, value, onChange }: Props<T>) {
  const t = useTheme();
  return (
    <View accessibilityRole="radiogroup" style={{ gap: space.sm }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              onChange(o.value);
            }}
            style={({ pressed }) => [
              styles.row,
              { backgroundColor: on ? t.accentSoft : t.card, borderColor: on ? t.accent : t.border },
              pressed && { opacity: 0.8 },
            ]}
          >
            <View style={{ flex: 1 }}>
              <Text style={[font.headline, { color: t.text }]}>{o.label}</Text>
              {o.detail ? <Text style={[font.footnote, { color: t.muted, marginTop: 2 }]}>{o.detail}</Text> : null}
            </View>
            <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={on ? t.accent : t.faint} />
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', borderRadius: radius.md, borderWidth: 1.5, padding: space.lg },
});
