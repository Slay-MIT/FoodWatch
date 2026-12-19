import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { font, space, useTheme } from '../theme';
import { Button } from './Button';

type Props = {
  icon: ComponentProps<typeof Ionicons>['name'];
  title: string;
  message?: string;
  actionTitle?: string;
  onAction?: () => void;
};

/** Friendly placeholder for a list or screen with nothing in it yet. */
export function EmptyState({ icon, title, message, actionTitle, onAction }: Props) {
  const t = useTheme();
  return (
    <View style={styles.wrap}>
      <View style={[styles.badge, { backgroundColor: t.accentSoft }]}>
        <Ionicons name={icon} size={34} color={t.accent} />
      </View>
      <Text style={[font.headline, styles.center, { color: t.text }]}>{title}</Text>
      {message ? <Text style={[font.callout, styles.center, { color: t.muted, marginTop: space.xs, lineHeight: 21 }]}>{message}</Text> : null}
      {actionTitle && onAction ? <Button title={actionTitle} onPress={onAction} style={{ marginTop: space.xl, alignSelf: 'stretch' }} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', paddingVertical: space.xxl, paddingHorizontal: space.xl },
  badge: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', marginBottom: space.lg },
  center: { textAlign: 'center' },
});
