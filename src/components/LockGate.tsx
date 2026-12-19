import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { initAppLock, lockNow, RELOCK_AFTER_MS, unlock, useAppLock } from '../lib/security/appLock';
import { useTheme } from './theme';

/**
 * Wraps the whole app. While locked, nothing below it is rendered, so no
 * food log data is on screen. It also covers the screen whenever the app
 * leaves the foreground, so the iOS app switcher snapshot shows nothing.
 */
export function LockGate({ children }: { children: React.ReactNode }) {
  const t = useTheme();
  const lock = useAppLock();
  const [covered, setCovered] = useState(false);
  const backgroundedAt = useRef<number | null>(null);

  useEffect(() => {
    void initAppLock();
  }, []);

  useEffect(() => {
    if (lock.ready && lock.enabled && lock.locked) void unlock();
  }, [lock.ready, lock.enabled, lock.locked]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        setCovered(false);
        const away = backgroundedAt.current ? Date.now() - backgroundedAt.current : 0;
        backgroundedAt.current = null;
        if (away > RELOCK_AFTER_MS) lockNow();
      } else {
        setCovered(true);
        if (s === 'background' && backgroundedAt.current == null) backgroundedAt.current = Date.now();
      }
    });
    return () => sub.remove();
  }, []);

  if (!lock.ready) return <View style={{ flex: 1, backgroundColor: t.bg }} />;

  if (lock.enabled && lock.locked) {
    return (
      <View style={[styles.center, { backgroundColor: t.bg }]}>
        <Ionicons name="lock-closed" size={48} color={t.accent} />
        <Text style={[styles.title, { color: t.text }]}>FoodWatch is locked</Text>
        <Pressable onPress={() => void unlock()} style={[styles.button, { backgroundColor: t.accent }]} accessibilityRole="button">
          <Text style={{ color: t.accentText, fontWeight: '700', fontSize: 16 }}>Unlock</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      {children}
      {covered && lock.enabled ? (
        <View style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: t.bg }]}>
          <Ionicons name="lock-closed" size={48} color={t.accent} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 },
  title: { fontSize: 20, fontWeight: '700' },
  button: { height: 46, paddingHorizontal: 32, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
