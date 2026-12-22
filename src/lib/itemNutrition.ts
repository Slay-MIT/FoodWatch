import type { FoodItem } from '../types/log';
import { scaleNutrients, type Nutrients } from '../types/nutrition';

/**
 * Nutrients for the amount eaten. A gram-based food scales its per-100 g values by grams; a food counted in
 * servings or ml (`measure`) scales its per-serving / per-100 ml values by the amount. Pure, so tests can use it.
 */
export function itemNutrients(item: FoodItem): Nutrients {
  const m = item.measure;
  if (m) return scaleNutrients(m.per, m.unit === 'ml' ? m.amount / 100 : m.amount);
  return scaleNutrients(item.per100g, item.grams / 100);
}

/** What identifies the amount of an item (for comparing drafts): weight, or unit and count. */
export function amountKey(item: FoodItem): [number | string, number] {
  return item.measure ? [item.measure.unit, item.measure.amount] : ['g', item.grams];
}

/** The unit and size of what was eaten: grams, or servings / ml for a food with no weight. */
export function itemAmount(item: FoodItem): { unit: 'g' | 'ml' | 'serving'; amount: number } {
  return item.measure ? { unit: item.measure.unit, amount: item.measure.amount } : { unit: 'g', amount: item.grams };
}

const r1 = (n: number) => Math.round(n * 10) / 10;
/** Text for a serving or ml amount ("1 serving", "2.5 servings", "250 ml"). */
export function measureText(unit: 'serving' | 'ml', amount: number): string {
  return unit === 'ml' ? `${r1(amount)} ml` : `${r1(amount)} serving${amount === 1 ? '' : 's'}`;
}

/** The item with a new amount in its own unit. A served or measured food also gets a matching portion text. */
export function withAmount(item: FoodItem, amount: number): FoodItem {
  if (!item.measure) return { ...item, grams: amount };
  return { ...item, measure: { ...item.measure, amount }, portion: measureText(item.measure.unit, amount) };
}
