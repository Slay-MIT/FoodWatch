import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { useColorScheme } from 'react-native';
import { LockGate } from '../components/LockGate';
import { loadSettings } from '../lib/settings';

export default function RootLayout() {
  const scheme = useColorScheme();
  useEffect(() => {
    void loadSettings();
  }, []);

  return (
    <ThemeProvider value={scheme === 'dark' ? DarkTheme : DefaultTheme}>
      <StatusBar style="auto" />
      <LockGate>
        <Stack>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="add" options={{ presentation: 'modal', title: 'Log a meal' }} />
          <Stack.Screen name="entry" options={{ title: 'Meal' }} />
        </Stack>
      </LockGate>
    </ThemeProvider>
  );
}
