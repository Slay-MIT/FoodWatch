import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo } from 'react';
import { AppState, useColorScheme } from 'react-native';
import { LockGate } from '../components/LockGate';
import { dayKey } from '../lib/dates';
import { loadHealth } from '../features/health';
import { preloadDay } from '../lib/logStore';
import { releaseVlm } from '../lib/ml/runner';
import { removeSecureItem } from '../lib/security/secureStorage';
import { warmFoodTable } from '../lib/nutrition/foodTable';
import { initAppLock } from '../lib/security/appLock';
import { loadSettings, useSettings } from '../lib/settings';
import { palettes } from '../ui/theme';

// Keep the native splash up until settings are read, so the first frame is the
// right screen (onboarding or Today) instead of a flash of the wrong one.
SplashScreen.preventAutoHideAsync().catch(() => {});
SplashScreen.setOptions({ duration: 250, fade: true });

/** Saved answers of the old online USDA lookup; the food table is built in now, so they are deleted. */
const OLD_USDA_CACHE_KEY = 'foodwatch.usdaCache.v1';

function navTheme(dark: boolean) {
  const base = dark ? DarkTheme : DefaultTheme;
  const p = dark ? palettes.dark : palettes.light;
  return {
    ...base,
    colors: { ...base.colors, primary: p.accent, background: p.bg, card: p.card, text: p.text, border: p.border },
  };
}

export default function RootLayout() {
  const dark = useColorScheme() === 'dark';
  const { loaded, onboarded } = useSettings();
  // Same object between renders, so a settings change doesn't re-render every screen.
  const theme = useMemo(() => navTheme(dark), [dark]);

  useEffect(() => {
    // Read settings, the app-lock choice and today's log together while the splash is
    // up, so the first frame is the finished Today screen (no blank flash, no skeleton).
    // Hide the splash even if storage fails, so the app never hangs on it.
    Promise.allSettled([loadSettings(), initAppLock(), preloadDay(dayKey())]).finally(() => {
      SplashScreen.hide();
      // Not part of the splash wait: Health data is extra and must never hold up the app.
      void loadHealth();
    });
    // Index the built-in USDA food table once the first screen is up, so the first
    // food search or photo doesn't pause for it.
    const timer = setTimeout(() => {
      warmFoodTable();
      void removeSecureItem(OLD_USDA_CACHE_KEY).catch(() => {});
    }, 1500);
    return () => clearTimeout(timer);
  }, []);

  // Free the food model in the background; it is reloaded on the next photo.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'background') void releaseVlm();
    });
    return () => sub.remove();
  }, []);

  if (!loaded) return null; // native splash is still showing

  return (
    <ThemeProvider value={theme}>
      <StatusBar style="auto" />
      <LockGate>
        {/* No native stack headers: every screen draws its own ScreenHeader (src/ui) so
            nothing can slide under the see-through iOS 26 header. */}
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Protected guard={onboarded}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="add" options={{ presentation: 'modal' }} />
            <Stack.Screen name="log-food" options={{ presentation: 'modal' }} />
            <Stack.Screen name="entry" />
            <Stack.Screen name="calendar" />
            <Stack.Screen name="trends" />
          </Stack.Protected>
          <Stack.Protected guard={!onboarded}>
            <Stack.Screen name="onboarding" options={{ animation: 'fade', gestureEnabled: false }} />
          </Stack.Protected>
        </Stack>
      </LockGate>
    </ThemeProvider>
  );
}
