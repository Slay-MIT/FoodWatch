import { AMOUNT_LIMITS, parseAmount, type AmountUnit } from '../../lib/amount';
import { itemAmount } from '../../lib/itemNutrition';
import { portionGrams, PORTION_SIZES, type PortionSize } from '../../lib/ml/servings';
import type { AmountOrigin, FoodItem, ServingRef } from '../../types/log';

/**
 * Pure rules behind the portion editor. The stored amount is always in the item's own unit (g, ml, or servings of
 * unknown weight). A "serving" unit exists only when the food has a documented serving (`item.serving`: USDA,
 * Katori, saved custom food, package label, pantry piece); it is just that amount times the serving size, with
 * no rounding, so switching units never changes the stored amount.
 */

/** Units this item may be shown in: its own, plus servings when a documented serving of the same kind exists. */
export function portionUnits(item: FoodItem): AmountUnit[] {
  const native = itemAmount(item).unit;
  const units: AmountUnit[] = [native];
  if (native !== 'serving' && item.serving && item.serving.unit === native && item.serving.amount > 0) units.push('serving');
  return units;
}

const servingSize = (item: FoodItem) => (item.serving && item.serving.amount > 0 ? item.serving.amount : undefined);

/** The item's amount expressed in `unit`. Unrounded. */
export function amountIn(item: FoodItem, unit: AmountUnit, nativeAmount?: number): number {
  const { unit: native, amount: own } = itemAmount(item);
  const amount = nativeAmount ?? own;
  if (unit === native) return amount;
  const size = servingSize(item);
  if (unit === 'serving' && size) return amount / size;
  throw new Error(`${unit} is not available for this food`);
}

/** Text typed in `unit` to the amount in the item's own unit, validated in both units; never clamped. */
export function parsePortion(item: FoodItem, unit: AmountUnit, text: string): { ok: true; native: number } | { ok: false; error: string } {
  const p = parseAmount(text, unit);
  if (!p.ok) return p;
  const { unit: native } = itemAmount(item);
  if (unit === native) return { ok: true, native: p.value };
  const size = servingSize(item);
  if (!size) return { ok: false, error: 'This food has no serving size to count in.' };
  const value = p.value * size;
  const { min, max } = AMOUNT_LIMITS[native];
  if (value < min || value > max) return { ok: false, error: `That is ${Math.round(value * 10) / 10} ${native}; allowed ${min} to ${max.toLocaleString('en-US')} ${native}.` };
  return { ok: true, native: value };
}

/** Half / 1 / 1.5 / 2 servings of the food's documented serving; none without one. */
export function quickServings(item: FoodItem): { servings: number; amount: number }[] {
  const size = servingSize(item);
  if (!size || item.measure?.unit === 'serving') return [];
  const { min, max } = AMOUNT_LIMITS[item.serving!.unit];
  return [0.5, 1, 1.5, 2].map((servings) => ({ servings, amount: servings * size })).filter((q) => q.amount >= min && q.amount <= max);
}

/** Small / Medium / Large of a database serving, only where the database defines them (never from the photo). */
export function sizeOptions(item: FoodItem): { size: PortionSize; amount: number }[] {
  const sv = item.serving;
  if (!sv?.sizes || sv.unit !== 'g' || item.measure) return [];
  return PORTION_SIZES.map((size) => ({ size, amount: portionGrams(sv.amount, size) }));
}

/** Half / Full of the package printed on the label, only in the unit the food's numbers use (never g from ml). */
export function packageOptions(item: FoodItem): { label: string; amount: number }[] {
  const pk = item.package;
  if (!pk || !(pk.amount > 0) || pk.unit !== itemAmount(item).unit) return [];
  const { min, max } = AMOUNT_LIMITS[pk.unit];
  return [
    { label: 'Half package', amount: pk.amount / 2 },
    { label: 'Full package', amount: pk.amount },
  ].filter((o) => o.amount >= min && o.amount <= max);
}

export type PortionInput = 'none' | 'typed' | 'step' | 'quick' | 'size' | 'package';

const originOfServing = (from: ServingRef['from']): AmountOrigin => (from === 'saved' || from === 'pantry' ? 'saved' : from === 'package' ? 'package' : 'standard');

/**
 * Where the amount came from after the person closes the editor.
 * Weighed wins. Unchanged and confirmed: an estimate becomes 'confirmed' (a person's check, not a measurement);
 * an amount that was already the person's stays as it was. Typed or stepped grams: 'entered'. Typed servings:
 * 'converted'. A quick serving or size picks the serving's own origin (database, saved or package).
 */
export function portionOrigin(prev: FoodItem, native: number, input: PortionInput, unit: AmountUnit, weighed: boolean): AmountOrigin | undefined {
  if (weighed) return 'measured';
  const was = prev.amountOrigin;
  // The editor starts with "weighed" on for a measured amount, so reaching here with it off means the person turned it off.
  if (native === itemAmount(prev).amount) return was === 'entered' || was === 'confirmed' || (was === 'measured' && weighed) ? was : 'confirmed';
  if (input === 'package') return 'package';
  if (input === 'quick' || input === 'size') return prev.serving ? originOfServing(prev.serving.from) : 'entered';
  if (input === 'typed' && unit === 'serving') return 'converted';
  return 'entered';
}
