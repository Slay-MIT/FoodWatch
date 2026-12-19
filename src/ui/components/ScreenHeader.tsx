import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { space, useTheme } from '../theme';

export type HeaderAction = {
  onPress: () => void;
  /** Text button, e.g. "Cancel" or "Save". */
  label?: string;
  /** Icon button, e.g. 'chevron-back'. Used when there is no label. */
  icon?: 'chevron-back' | 'close' | 'add';
  accessibilityLabel?: string;
  /** Bold, for the main action (Save, Add). */
  primary?: boolean;
  disabled?: boolean;
};

type Props = {
  title: string;
  subtitle?: string;
  left?: HeaderAction;
  right?: HeaderAction;
};

/**
 * The one header every screen uses, drawn inside the screen instead of the native
 * stack header. On iOS 26 the native header is see-through and content could slide
 * under it; an in-screen header can't overlap anything.
 *
 * Put it at the top of a SafeAreaView with edges={['top']} (the `Screen` wrapper does
 * this). Inside a modal sheet the top inset is 0, so the same code works there.
 */
export function ScreenHeader({ title, subtitle, left, right }: Props) {
  const t = useTheme();
  return (
    <View style={styles.bar}>
      <View style={[styles.side, { alignItems: 'flex-start' }]}>{left ? <Action a={left} /> : null}</View>
      <View style={styles.middle}>
        <Text style={[styles.title, { color: t.text }]} numberOfLines={1} accessibilityRole="header">
          {title}
        </Text>
        {subtitle ? (
          <Text style={[styles.subtitle, { color: t.muted }]} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      <View style={[styles.side, { alignItems: 'flex-end' }]}>{right ? <Action a={right} /> : null}</View>
    </View>
  );
}

function Action({ a }: { a: HeaderAction }) {
  const t = useTheme();
  const color = a.disabled ? t.faint : t.accent;
  return (
    <Pressable
      onPress={a.onPress}
      disabled={a.disabled}
      hitSlop={12}
      accessibilityRole="button"
      accessibilityLabel={a.accessibilityLabel ?? a.label}
      accessibilityState={{ disabled: !!a.disabled }}
    >
      {a.label ? (
        <Text style={{ color, fontSize: 17, fontWeight: a.primary ? '700' : '400' }}>{a.label}</Text>
      ) : (
        <Ionicons name={a.icon ?? 'chevron-back'} size={26} color={color} />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', minHeight: 52, paddingHorizontal: space.lg, paddingVertical: space.sm },
  side: { width: 72, justifyContent: 'center' },
  middle: { flex: 1, alignItems: 'center' },
  title: { fontSize: 22, fontWeight: '700' },
  subtitle: { fontSize: 13, marginTop: 1 },
});
