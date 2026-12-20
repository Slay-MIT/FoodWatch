import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { AppState, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { initAppLock, lockNow, RELOCK_AFTER_MS, unlock, useAppLock } from '../lib/security/appLock';
import { useTheme } from './theme';

/**
 * Wraps the whole app. While locked, an opaque lock screen covers the app and hides
 * it from VoiceOver, so no food log data can be seen or reached. The lock screen is a
 * full-screen Modal, not a view in this tree: a view would sit under native sheets like
 * Log a meal, while a Modal is presented above whatever is on screen. The app stays mounted
 * underneath, so unlocking returns to exactly where you were (a meal being reviewed
 * or edited isn't lost). It also covers the screen whenever the app leaves the
 * foreground, so the iOS app switcher snapshot shows nothing.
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

  const locked = lock.enabled && lock.locked;

  return (
    <View style={{ flex: 1 }}>
      <View style={{ flex: 1 }} accessibilityElementsHidden={locked} importantForAccessibility={locked ? 'no-hide-descendants' : 'auto'}>
        {children}
      </View>
      <Modal visible={locked} animationType="none" presentationStyle="fullScreen" onRequestClose={() => {}}>
        <View style={[styles.center, { backgroundColor: t.bg }]}>
          <Ionicons name="lock-closed" size={48} color={t.accent} />
          <Text style={[styles.title, { color: t.text }]}>FoodWatch is locked</Text>
          <Pressable onPress={() => void unlock()} style={[styles.button, { backgroundColor: t.accent }]} accessibilityRole="button">
            <Text style={{ color: t.accentText, fontWeight: '700', fontSize: 16 }}>Unlock</Text>
          </Pressable>
        </View>
      </Modal>
      {covered && lock.enabled && !locked ? (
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
