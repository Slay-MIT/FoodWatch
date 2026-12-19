import { useColorScheme } from 'react-native';

const light = {
  bg: '#F2F2F7',
  card: '#FFFFFF',
  text: '#111111',
  muted: '#6B6B72',
  border: '#E3E3E8',
  accent: '#1F9D55',
  accentText: '#FFFFFF',
  danger: '#D93025',
  track: '#E6E6EB',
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
  border: '#2C2C2E',
  accent: '#34C26F',
  accentText: '#04150B',
  danger: '#FF6B5E',
  track: '#2C2C2E',
  calories: '#34C26F',
  protein: '#6F98F0',
  carbs: '#F0B24A',
  fat: '#E06C9F',
  fiber: '#9A86E8',
};

export type Theme = typeof light;

export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? dark : light;
}
