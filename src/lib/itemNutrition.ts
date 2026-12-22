import type { AmountOrigin, FoodItem } from '../types/log';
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
const r2 = (n: number) => Math.round(n * 100) / 100;
/** Text for a serving or ml amount ("1 serving", "2.5 servings", "250 ml"). */
export function measureText(unit: 'serving' | 'ml', amount: number): string {
  return unit === 'ml' ? `${r1(amount)} ml` : `${r1(amount)} serving${amount === 1 ? '' : 's'}`;
}

/**
 * The portion text for an item, always derived from its amount so the two can't disagree:
 * "150 g", or with a documented serving "2 servings, 60 g" (never "1 serving, 30 g" for 60 g).
 */
export function portionText(item: FoodItem): string {
  if (item.measure) return measureText(item.measure.unit, item.measure.amount);
  const sv = item.serving;
  if (sv && sv.unit === 'g' && sv.amount > 0) {
    const n = r2(item.grams / sv.amount);
    return `${n} serving${n === 1 ? '' : 's'}, ${r1(item.grams)} g`;
  }
  return `${r1(item.grams)} g`;
}

/** The item with a new amount in its own unit: portion text follows, and the origin is set when given. */
export function withAmount(item: FoodItem, amount: number, origin?: AmountOrigin): FoodItem {
  const next: FoodItem = item.measure ? { ...item, measure: { ...item.measure, amount } } : { ...item, grams: amount };
  if (origin) next.amountOrigin = origin;
  next.portion = portionText(next);
  return next;
}

/** Amounts that are only a guess; saving them is fine, they are just never shown as verified. */
const ESTIMATES = new Set<AmountOrigin>(['ai-photo', 'fallback', 'adjusted', 'carried']);
export const isEstimated = (item: FoodItem) => !!item.amountOrigin && ESTIMATES.has(item.amountOrigin);

/**
 * What to say about a row's amount, in neutral words. Items from before origins were recorded show their
 * saved portion text as it was, with no claim about where it came from.
 */
export function amountLabel(item: FoodItem): string {
  const o = item.amountOrigin;
  if (!o) return item.portion || portionText(item);
  const q = portionText(item);
  const sv = item.serving;
  const strip = (l: string) => l.replace(/\s*\(.*\)\s*$/, '');
  const once = !item.measure && sv && sv.unit === 'g' && item.grams === sv.amount;
  switch (o) {
    case 'ai-photo':
      return `Estimated ${q}`;
    case 'fallback':
      return `Default amount ${q}, not verified`;
    case 'adjusted':
      return `Adjusted estimate ${q}`;
    case 'carried':
      return `Carried over ${q}`;
    case 'entered':
      return `Manually entered ${q}`;
    case 'confirmed':
      return `Confirmed ${q}`;
    case 'measured':
      return `Weighed ${q}`;
    case 'converted':
      return `${q} (converted)`;
    case 'standard':
    case 'saved':
    case 'package': {
      const who = o === 'standard' ? 'Standard serving' : o === 'saved' ? 'Saved serving' : 'Package serving';
      if (item.measure) return `${q} (${who.toLowerCase()})`;
      return once && sv ? `${who}: ${strip(sv.label)}, ${r1(item.grams)} g` : `${q} (${who.toLowerCase()})`;
    }
  }
}

/** One short line for the whole meal, e.g. "2 portions estimated"; empty when nothing is a guess. */
export function portionSummary(items: FoodItem[]): string {
  const n = items.filter(isEstimated).length;
  return n ? `${n} portion${n === 1 ? '' : 's'} estimated` : '';
}

/**
 * Origin after the food was replaced and the old amount kept: a weight the person set, or the photo's
 * estimate of that plate item, stays as it was; a weight that came from the OLD food's serving no longer
 * describes anything about the new food, so it is only a carried-over estimate.
 */
export function carriedOrigin(o: AmountOrigin | undefined): AmountOrigin | undefined {
  if (o === 'standard' || o === 'saved' || o === 'package' || o === 'converted') return 'carried';
  return o;
}

/** Alias for modules that already import another `portionText`. */
export const itemPortionText = portionText;
