import { Text, View } from 'react-native';
import type { NutritionFacts } from '../types';
import { kcal } from '../../../lib/format';
import { usePantryStyles } from './theme';

export function MacroRow({ facts, compact }: { facts: NutritionFacts; compact?: boolean }) {
  const { colors } = usePantryStyles();
  const cell = (label: string, value: string, color: string) => (
    <View style={{ marginRight: 14 }}>
      <Text style={{ fontSize: compact ? 14 : 17, fontWeight: '700', color }}>{value}</Text>
      <Text style={{ fontSize: 11, color: colors.muted }}>{label}</Text>
    </View>
  );
  return (
    <View style={{ flexDirection: 'row', marginTop: 8 }}>
      {cell('kcal', kcal(facts.calories), colors.text)}
      {cell('protein', `${Math.round(facts.protein)} g`, colors.protein)}
      {cell('carbs', `${Math.round(facts.carbs)} g`, colors.carbs)}
      {cell('fat', `${Math.round(facts.fat)} g`, colors.fat)}
      {!compact && cell('fiber', `${Math.round(facts.fiber)} g`, colors.muted)}
    </View>
  );
}
