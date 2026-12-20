// FoodWatch design tokens: colors (light + dark), spacing, radii, type sizes.
// Every screen reads colors through useTheme() so dark mode works everywhere.
// src/components/theme.ts re-exports from here, so older imports keep working.

import { Platform, useColorScheme } from 'react-native';

const light = {
  bg: '#FFFFFF',
  card: '#F5F5F4',
  text: '#171717',
  muted: '#5F5F5C',
  faint: '#9C9C97',
  border: '#E7E7E4',
  track: '#E7E7E4',
  pressed: '#EDEDEA',
  accent: '#1C1C1C',
  accentPressed: '#3A3A3A',
  accentSoft: '#EDEDEA',
  accentText: '#FFFFFF',
  /** The one color in the UI: calories, the calorie ring, goal-met days, "good" badges. */
  highlight: '#E8891C',
  highlightSoft: '#FDEBD3',
  highlightInk: '#9A5B0B',
  /** Text on a filled `highlight` or `danger` block (e.g. calendar days). */
  onHighlight: '#171717',
  onDanger: '#FFFFFF',
  warn: '#B45309',
  warnSoft: '#FEF3C7',
  danger: '#D93025',
  dangerSoft: '#FDE7E5',
  calories: '#E8891C',
  protein: '#3F6FD8',
  carbs: '#7A7A75',
  fat: '#C25A8A',
  fiber: '#7C6BD6',
};

const dark: typeof light = {
  bg: '#0B0B0B',
  card: '#181818',
  text: '#F4F4F2',
  muted: '#A0A09B',
  faint: '#6B6B66',
  border: '#262626',
  track: '#2A2A2A',
  pressed: '#222222',
  accent: '#F4F4F2',
  accentPressed: '#D6D6D2',
  accentSoft: '#2A2A2A',
  accentText: '#111111',
  highlight: '#F5A23C',
  highlightSoft: '#3A2A14',
  highlightInk: '#F7B866',
  onHighlight: '#111111',
  onDanger: '#111111',
  warn: '#F0B24A',
  warnSoft: '#3A2A0C',
  danger: '#FF6B5E',
  dangerSoft: '#3A1512',
  calories: '#F5A23C',
  protein: '#7FA2F0',
  carbs: '#B5B5AF',
  fat: '#E486B0',
  fiber: '#A898EE',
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

/** Barely-there lift; cards are mostly separated by their 1px `border` outline. */
export const shadow =
  Platform.select({
    ios: { shadowColor: '#000', shadowOpacity: 0.025, shadowRadius: 4, shadowOffset: { width: 0, height: 1 } },
    default: { elevation: 0 },
  }) ?? {};
