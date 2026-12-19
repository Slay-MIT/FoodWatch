import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { useColorScheme } from 'react-native';
import { LockGate } from '../components/LockGate';
import { loadSettings, useSettings } from '../lib/settings';
import { palettes } from '../ui/theme';

// Keep the native splash up until settings are read, so the first frame is the
// right screen (onboarding or Today) instead of a flash of the wrong one.
SplashScreen.preventAutoHideAsync().catch(() => {});
SplashScreen.setOptions({ duration: 250, fade: true });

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

  useEffect(() => {
    // Hide the splash even if storage fails, so the app never hangs on it.
    loadSettings().finally(() => SplashScreen.hide());
  }, []);

  if (!loaded) return null; // native splash is still showing

  return (
    <ThemeProvider value={navTheme(dark)}>
      <StatusBar style="auto" />
      <LockGate>
        <Stack screenOptions={{ headerTintColor: dark ? palettes.dark.accent : palettes.light.accent }}>
          <Stack.Protected guard={onboarded}>
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen name="add" options={{ presentation: 'modal', title: 'Log a meal' }} />
            <Stack.Screen name="log-food" options={{ presentation: 'modal', title: 'Add food' }} />
            <Stack.Screen name="entry" options={{ title: 'Meal' }} />
            <Stack.Screen name="calendar" options={{ title: 'Calendar', headerShown: false }} />
          </Stack.Protected>
          <Stack.Protected guard={!onboarded}>
            <Stack.Screen name="onboarding" options={{ headerShown: false, animation: 'fade', gestureEnabled: false }} />
          </Stack.Protected>
        </Stack>
      </LockGate>
    </ThemeProvider>
  );
}
