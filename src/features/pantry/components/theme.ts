import { useMemo } from 'react';
import { StyleSheet } from 'react-native';
import { font, radius, space, useTheme, type Theme } from '../../../ui/theme';

/** Pantry styles built on the app's design tokens (src/ui), so light and dark mode match. */
function makeStyles(c: Theme) {
  return StyleSheet.create({
    card: {
      backgroundColor: c.card,
      borderRadius: radius.lg,
      padding: space.md + 2,
      marginHorizontal: space.lg,
      marginBottom: 10,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: c.border,
    },
    title: { ...font.headline, color: c.text },
    muted: { ...font.footnote, color: c.muted },
    chip: {
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: radius.pill,
      backgroundColor: c.card,
      borderWidth: 1,
      borderColor: c.border,
      marginRight: 8,
    },
    chipOn: { backgroundColor: c.accent, borderColor: c.accent },
    chipText: { fontSize: 14, color: c.text },
    chipTextOn: { color: c.accentText, fontWeight: '600' },
    button: { backgroundColor: c.accent, borderRadius: radius.md, paddingVertical: 12, alignItems: 'center' },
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
  const colors = useTheme();
  return useMemo(() => ({ colors, s: makeStyles(colors) }), [colors]);
}
