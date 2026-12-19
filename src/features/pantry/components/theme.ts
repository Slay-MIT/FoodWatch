import { useMemo } from 'react';
import { StyleSheet } from 'react-native';
import { useTheme, type Theme } from '../../../components/theme';

function palette(t: Theme, dark: boolean) {
  return {
    ...t,
    warn: t.carbs,
    accentSoft: dark ? '#123D24' : '#DCFCE7',
  };
}

function makeStyles(c: ReturnType<typeof palette>) {
  return StyleSheet.create({
    card: {
      backgroundColor: c.card,
      borderRadius: 14,
      padding: 14,
      marginHorizontal: 16,
      marginBottom: 10,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: c.border,
    },
    title: { fontSize: 16, fontWeight: '600', color: c.text },
    muted: { fontSize: 13, color: c.muted },
    chip: {
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 999,
      backgroundColor: c.card,
      borderWidth: 1,
      borderColor: c.border,
      marginRight: 8,
    },
    chipOn: { backgroundColor: c.accent, borderColor: c.accent },
    chipText: { fontSize: 14, color: c.text },
    chipTextOn: { color: c.accentText, fontWeight: '600' },
    button: { backgroundColor: c.accent, borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
    buttonText: { color: c.accentText, fontWeight: '600', fontSize: 16 },
    input: {
      backgroundColor: c.card,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontSize: 16,
      color: c.text,
    },
    label: { fontSize: 13, fontWeight: '600', color: c.muted, marginBottom: 6, marginTop: 14 },
  });
}

/** App theme (light and dark) plus the pantry's shared styles. */
export function usePantryStyles() {
  const t = useTheme();
  return useMemo(() => {
    const colors = palette(t, t.bg === '#000000');
    return { colors, s: makeStyles(colors) };
  }, [t]);
}
