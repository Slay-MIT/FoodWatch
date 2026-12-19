// FoodWatch design tokens: colors (light + dark), spacing, radii, type sizes.
// Every screen reads colors through useTheme() so dark mode works everywhere.
// src/components/theme.ts re-exports from here, so older imports keep working.

import { Platform, useColorScheme } from 'react-native';

const light = {
  bg: '#F2F2F7',
  card: '#FFFFFF',
  text: '#111111',
  muted: '#6B6B72',
  faint: '#A1A1A8',
  border: '#E3E3E8',
  track: '#E6E6EB',
  pressed: '#ECECF1',
  accent: '#1F9D55',
  accentPressed: '#18804A',
  accentSoft: '#E3F5EA',
  accentText: '#FFFFFF',
  warn: '#B45309',
  warnSoft: '#FEF3C7',
  danger: '#D93025',
  dangerSoft: '#FDE7E5',
  calories: '#1F9D55',
  protein: '#3B6FD8',
  carbs: '#E39B1B',
  fat: '#C2457A',
  fiber: '#6E56CF',
};

const dark: typeof light = {
  bg: '#000000',
  card: '#1C1C1E',
  text: '#F5F5F7',
  muted: '#9A9AA1',
  faint: '#6A6A70',
  border: '#2C2C2E',
  track: '#2C2C2E',
  pressed: '#2A2A2D',
  accent: '#34C26F',
  accentPressed: '#2AA35C',
  accentSoft: '#12301F',
  accentText: '#04150B',
  warn: '#F0B24A',
  warnSoft: '#3A2A0C',
  danger: '#FF6B5E',
  dangerSoft: '#3A1512',
  calories: '#34C26F',
  protein: '#6F98F0',
  carbs: '#F0B24A',
  fat: '#E06C9F',
  fiber: '#9A86E8',
};

export type Theme = typeof light;
export const palettes = { light, dark };

export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? dark : light;
}

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 8, md: 12, lg: 14, xl: 20, pill: 999 } as const;

/** Font sizes and weights only; add `color: t.text` / `t.muted` where used. */
export const font = {
  largeTitle: { fontSize: 32, fontWeight: '700', letterSpacing: 0.2 },
  title: { fontSize: 22, fontWeight: '700' },
  headline: { fontSize: 17, fontWeight: '600' },
  body: { fontSize: 16 },
  callout: { fontSize: 15 },
  footnote: { fontSize: 13 },
  caption: { fontSize: 12 },
  number: { fontSize: 28, fontWeight: '700', fontVariant: ['tabular-nums'] },
} as const;

export const shadow =
  Platform.select({
    ios: { shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 8, shadowOffset: { width: 0, height: 2 } },
    default: { elevation: 1 },
  }) ?? {};
