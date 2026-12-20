import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { space, useTheme } from '../theme';

export type HeaderAction = {
  onPress: () => void;
  /** Text button, e.g. "Cancel" or "Save". */
  label?: string;
  /** Icon button, e.g. 'chevron-back'. Used when there is no label. */
  icon?: ComponentProps<typeof Ionicons>['name'];
  accessibilityLabel?: string;
  /** Bold, for the main action (Save, Add). */
  primary?: boolean;
  disabled?: boolean;
};

type Side = HeaderAction | HeaderAction[];

type Props = {
  title: string;
  subtitle?: string;
  /** One action, or a few icon buttons side by side. */
  left?: Side;
  right?: Side;
  /** Makes the title tappable, e.g. Today's "jump back to today". */
  onTitlePress?: () => void;
  titleAccessibilityHint?: string;
};

const list = (s?: Side): HeaderAction[] => (!s ? [] : Array.isArray(s) ? s : [s]);

/**
 * The one header every screen uses, drawn inside the screen instead of the native
 * stack header. On iOS 26 the native header is see-through and content could slide
 * under it; an in-screen header can't overlap anything.
 *
 * Put it at the top of a SafeAreaView with edges={['top']} (the `Screen` wrapper does
 * this). Inside a modal sheet the top inset is 0, so the same code works there.
 */
export function ScreenHeader({ title, subtitle, left, right, onTitlePress, titleAccessibilityHint }: Props) {
  const t = useTheme();
  const l = list(left);
  const r = list(right);
  // Both sides get the same width so the title stays centered.
  const sideWidth = Math.max(72, Math.max(l.length, r.length) * 40);
  const titleBlock = (
    <>
      <Text style={[styles.title, { color: t.text }]} numberOfLines={1} accessibilityRole="header">
        {title}
      </Text>
      {subtitle ? (
        <Text style={[styles.subtitle, { color: t.muted }]} numberOfLines={1}>
          {subtitle}
        </Text>
      ) : null}
    </>
  );
  return (
    <View style={styles.bar}>
      <View style={[styles.side, { width: sideWidth, justifyContent: 'flex-start' }]}>
        {l.map((a, i) => (
          <Action key={i} a={a} />
        ))}
      </View>
      {onTitlePress ? (
        <Pressable onPress={onTitlePress} style={styles.middle} accessibilityRole="button" accessibilityHint={titleAccessibilityHint}>
          {titleBlock}
        </Pressable>
      ) : (
        <View style={styles.middle}>{titleBlock}</View>
      )}
      <View style={[styles.side, { width: sideWidth, justifyContent: 'flex-end' }]}>
        {r.map((a, i) => (
          <Action key={i} a={a} />
        ))}
      </View>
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
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={a.accessibilityLabel ?? a.label}
      accessibilityState={{ disabled: !!a.disabled }}
      style={({ pressed }) => [styles.action, pressed && { opacity: 0.5 }]}
    >
      {a.label ? (
        <Text style={{ color, fontSize: 17, fontWeight: a.primary ? '700' : '400' }}>{a.label}</Text>
      ) : (
        <Ionicons name={a.icon ?? 'chevron-back'} size={24} color={color} />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', minHeight: 52, paddingHorizontal: space.lg, paddingVertical: space.sm },
  side: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  action: { minWidth: 32, minHeight: 36, alignItems: 'center', justifyContent: 'center' },
  middle: { flex: 1, alignItems: 'center' },
  title: { fontSize: 22, fontWeight: '700' },
  subtitle: { fontSize: 13, marginTop: 1 },
});
