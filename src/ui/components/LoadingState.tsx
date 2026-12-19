import { useEffect, useRef } from 'react';
import { ActivityIndicator, Animated, StyleSheet, Text, View, type DimensionValue, type StyleProp, type ViewStyle } from 'react-native';
import { font, radius, space, useTheme } from '../theme';

/** Centered spinner with an optional line of text, for whole-screen waits. */
export function LoadingState({ message }: { message?: string }) {
  const t = useTheme();
  return (
    <View style={[styles.center, { backgroundColor: t.bg }]} accessibilityRole="progressbar" accessibilityLabel={message ?? 'Loading'}>
      <ActivityIndicator size="large" color={t.accent} />
      {message ? <Text style={[font.callout, { color: t.muted, marginTop: space.md }]}>{message}</Text> : null}
    </View>
  );
}

/** Pulsing block that stands in for content while it loads. */
export function Skeleton({ width = '100%', height = 16, style }: { width?: DimensionValue; height?: number; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const pulse = useRef(new Animated.Value(0.5)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.5, duration: 700, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  return <Animated.View style={[{ width, height, borderRadius: radius.sm, backgroundColor: t.track, opacity: pulse }, style]} />;
}

/** Card-shaped skeleton: a title line and a few text lines. */
export function SkeletonCard({ lines = 2 }: { lines?: number }) {
  const t = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: t.card }]} accessibilityLabel="Loading">
      <Skeleton width="45%" height={18} />
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} width={i === lines - 1 ? '70%' : '100%'} height={12} style={{ marginTop: space.sm }} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl },
  card: { borderRadius: radius.lg, padding: space.lg },
});
