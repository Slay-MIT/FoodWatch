import { AMOUNT_LIMITS, type AmountUnit } from '../../lib/amount';
import { newId } from '../../lib/id';
import { carriedOrigin, itemAmount, itemNutrients, portionText } from '../../lib/itemNutrition';
import type { FoodItem } from '../../types/log';
import { ZERO_NUTRIENTS, type Nutrients } from '../../types/nutrition';
import { allServingLabels, katoriPer100g, servingFor } from '../../lib/ml/servings';

/**
 * Pure rules for correcting a food inside one meal draft: replace it with another food from the
 * offline database, add a missing one, and undo a replacement. No React, no storage: a replacement
 * only produces new items for the draft, and nothing here touches the saved-food catalog.
 */


/**
 * Whether `item.grams` is a real weight. Foods counted in servings or ml (`measure`) have none. An older
 * custom food typed "per serving" with no serving weight stored 100 g per serving as a stand-in
 * ("2 servings" = 200 g); that number is not a weight either, so it must not be carried onto a different food.
 */
export function hasReliableGrams(item: FoodItem): boolean {
  if (item.measure) return false;
  const p = item.portion.trim().toLowerCase();
  if (!p) return true;
  return !(/\bservings?\b/.test(p) && !/\d\s*g\)?$/.test(p));
}

export type ReplacementAmount = {
  /** Unit of the new food's amount: grams, or servings / ml when it has no weight. */
  unit: AmountUnit;
  /** Starting amount in the amount box, in `unit`. */
  amount: number;
  /** True when the old amount can't be carried over, so the person must enter the new one. */
  needsConfirm: boolean;
};

/** Where the amount box starts for a new food nobody has sized yet: its serving, 1 serving, or 100 ml. */
function startingAmount(picked: FoodItem): number {
  const { unit, amount } = itemAmount(picked);
  return unit === 'serving' ? 1 : amount;
}

/**
 * Carry the amount over only when both foods are measured the same reliable way: grams to grams, or ml to ml.
 * A weight never becomes servings or ml (no density), servings never become grams, and one serving of the old
 * food is not one serving of the new one; in those cases the person enters the amount.
 */
export function planReplacementAmount(current: FoodItem, picked: FoodItem): ReplacementAmount {
  const from = itemAmount(current);
  const to = itemAmount(picked);
  const same = from.unit === to.unit && (to.unit === 'g' ? hasReliableGrams(current) : to.unit === 'ml');
  if (same) return { unit: to.unit, amount: from.amount, needsConfirm: false };
  return { unit: to.unit, amount: startingAmount(picked), needsConfirm: true };
}

/**
 * The item after replacing `current` with the food `picked` (from the search; its own id is dropped).
 * Everything that describes the food comes from `picked`, nothing from the old food. The row id stays so
 * the editor row is updated in place. `amount` is in the picked food's unit and must already be valid
 * (see lib/amount.ts); it is never clamped.
 *
 * Replacing a food confirms WHICH food it is, not how much. The old weight confidence is kept while the old
 * amount carries over, and so is its origin (a photo estimate stays a photo estimate; an amount that came from
 * the old food's serving becomes a carried-over estimate). Only an amount the person typed or confirmed in
 * the sheet (`amountEdited`) becomes 'entered' / 'high'. Portion text is derived from the new amount and
 * the new food's serving, so it never describes the old food.
 */
export function buildReplacement(current: FoodItem, picked: FoodItem, amount: number, amountEdited = false): FoodItem {
  const { unit } = itemAmount(picked);
  const was = itemAmount(current);
  // The old origin (a weighing, a photo estimate) only describes an amount that really carried over unchanged.
  const sameAmount = was.unit === unit && was.amount === amount;
  const { min, max } = AMOUNT_LIMITS[unit];
  if (!(amount >= min && amount <= max)) throw new RangeError(`Amount ${amount} is outside ${min}-${max} ${unit}.`);
  const next: FoodItem = {
    id: current.id,
    name: picked.name,
    grams: picked.measure ? 0 : amount,
    portion: '',
    per100g: { ...ZERO_NUTRIENTS, ...picked.per100g },
    source: picked.source,
    confidence: amountEdited ? 'high' : current.confidence,
    amountOrigin: amountEdited ? 'entered' : sameAmount ? carriedOrigin(current.amountOrigin) : (picked.amountOrigin ?? 'standard'),
  };
  if (picked.measure) next.measure = { unit: picked.measure.unit, amount, per: { ...ZERO_NUTRIENTS, ...picked.measure.per } };
  if (picked.serving) next.serving = picked.serving;
  if (picked.package) next.package = picked.package;
  next.portion = portionText(next);
  return next;
}

/** `items` with the one row `id` replaced; every other item is the same object. Null if the row is gone. */
export function replaceInList(items: FoodItem[], id: string, next: FoodItem): FoodItem[] | null {
  if (!items.some((i) => i.id === id)) return null;
  return items.map((i) => (i.id === id ? next : i));
}

/** Add a food to the end of the meal; a clashing id gets a fresh one so no row is overwritten. */
export function addFoodItem(items: FoodItem[], added: FoodItem): FoodItem[] {
  const item = items.some((i) => i.id === added.id) ? { ...added, id: newId() } : added;
  return [...items, item];
}

export type PreviewRow = { key: 'calories' | 'protein' | 'carbs' | 'fat'; label: string; before: number; after: number; delta: number };

/** Old versus new nutrition for the amounts eaten; unrounded (the screen rounds with its usual formats). */
export function previewReplacement(before: FoodItem, after: FoodItem): PreviewRow[] {
  const b = itemNutrients(before);
  const a = itemNutrients(after);
  const rows: [PreviewRow['key'], string][] = [
    ['calories', 'Calories'],
    ['protein', 'Protein'],
    ['carbs', 'Carbs'],
    ['fat', 'Fat'],
  ];
  return rows.map(([key, label]) => ({ key, label, before: b[key], after: a[key], delta: a[key] - b[key] }));
}

export type ReplaceUndo = { before: FoodItem; after: FoodItem };

/** The meal with the replacement undone, or null when that row was changed or removed since (never overwrites newer edits). */
export function undoReplacement(items: FoodItem[], undo: ReplaceUndo): FoodItem[] | null {
  const now = items.find((i) => i.id === undo.after.id);
  if (!now || JSON.stringify(now) !== JSON.stringify(undo.after)) return null;
  return replaceInList(items, undo.after.id, undo.before);
}

export type KatoriFood = { name: string; per100g: Nutrients; servingGrams: number; servingLabel: string; dish: string };

/** Indian dishes with Katori nutrition whose name matches the query (offline). */
export function searchKatori(query: string, limit = 5): KatoriFood[] {
  const q = query.trim().toLowerCase().replace(/[\s_-]+/g, ' ');
  if (q.length < 2) return [];
  const out: KatoriFood[] = [];
  for (const label of allServingLabels()) {
    const s = servingFor(label);
    const per100g = s && s.source === 'katori' ? katoriPer100g(s) : undefined;
    if (!s || !per100g) continue;
    const words = label.replace(/_/g, ' ');
    if (!words.includes(q)) continue;
    out.push({ name: words.replace(/\b\w/g, (c) => c.toUpperCase()), per100g, servingGrams: s.grams, servingLabel: s.serving, dish: s.katori ?? label });
    if (out.length >= limit) break;
  }
  return out;
}
