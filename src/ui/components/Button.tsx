import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import type { ComponentProps } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { radius, space, useTheme, type Theme } from '../theme';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

type Props = {
  title: string;
  onPress: () => void;
  variant?: Variant;
  icon?: ComponentProps<typeof Ionicons>['name'];
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
};

function look(t: Theme, v: Variant) {
  switch (v) {
    case 'primary':
      return { bg: t.accent, pressed: t.accentPressed, fg: t.accentText, border: undefined };
    case 'secondary':
      return { bg: t.card, pressed: t.pressed, fg: t.text, border: t.border };
    case 'ghost':
      return { bg: 'transparent', pressed: t.pressed, fg: t.accent, border: undefined };
    case 'danger':
      return { bg: t.dangerSoft, pressed: t.pressed, fg: t.danger, border: undefined };
  }
}

/** Full-width button with a light haptic tap. Stays disabled while `loading`. */
export function Button({ title, onPress, variant = 'primary', icon, loading, disabled, style }: Props) {
  const t = useTheme();
  const v = look(t, variant);
  const off = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: !!off, busy: !!loading }}
      disabled={off}
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        onPress();
      }}
      style={({ pressed }) => [
        styles.base,
        { backgroundColor: pressed ? v.pressed : v.bg, opacity: disabled ? 0.45 : 1 },
        v.border ? { borderWidth: 1, borderColor: v.border } : null,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={v.fg} />
      ) : (
        <View style={styles.row}>
          {icon ? <Ionicons name={icon} size={18} color={v.fg} /> : null}
          <Text style={[styles.text, { color: v.fg }]}>{title}</Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { minHeight: 50, borderRadius: radius.md, paddingHorizontal: space.lg, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  text: { fontSize: 17, fontWeight: '600' },
});
