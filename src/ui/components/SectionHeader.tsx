import { Pressable, StyleSheet, Text, View } from 'react-native';
import { space, useTheme } from '../theme';

type Props = { title: string; actionTitle?: string; onAction?: () => void };

/** Small uppercase heading above a group, with an optional link on the right. */
export function SectionHeader({ title, actionTitle, onAction }: Props) {
  const t = useTheme();
  return (
    <View style={styles.row}>
      <Text style={[styles.title, { color: t.muted }]} accessibilityRole="header">
        {title}
      </Text>
      {actionTitle && onAction ? (
        <Pressable onPress={onAction} hitSlop={8} accessibilityRole="button">
          <Text style={[styles.action, { color: t.accent }]}>{actionTitle}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginTop: space.xl, marginBottom: space.sm, paddingHorizontal: space.xs },
  title: { fontSize: 13, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5 },
  action: { fontSize: 15, fontWeight: '600' },
});
