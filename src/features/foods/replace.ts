import { newId } from '../../lib/id';
import type { FoodItem } from '../../types/log';
import { scaleNutrients, ZERO_NUTRIENTS, type Nutrients } from '../../types/nutrition';
import { allServingLabels, katoriPer100g, servingFor } from '../../lib/ml/servings';

/**
 * Pure rules for correcting a food inside one meal draft: replace it with another food from the
 * offline database, add a missing one, and undo a replacement. No React, no storage: a replacement
 * only produces new items for the draft, and nothing here touches the saved-food catalog.
 */

const r1 = (n: number) => Math.round(n * 10) / 10;
const MAX_GRAMS = 10_000;

/**
 * Whether `item.grams` is a real weight. Grams are always the stored unit, but a custom food typed in
 * "per serving" form with no serving weight stores 100 g per serving as a stand-in ("2 servings" = 200 g),
 * so that number must not be carried onto a different food.
 */
export function hasReliableGrams(item: FoodItem): boolean {
  const p = item.portion.trim().toLowerCase();
  if (!p) return true;
  return !(/\bservings?\b/.test(p) && !/\d\s*g\)?$/.test(p));
}

export type ReplacementAmount = {
  /** Starting amount in the amount box. */
  grams: number;
  /** True when the old amount can't be carried over, so the person must confirm the new one. */
  needsConfirm: boolean;
};

/** The old weight carries over when it is a real weight; otherwise start from the new food's serving and ask. */
export function planReplacementAmount(current: FoodItem, picked: FoodItem): ReplacementAmount {
  if (hasReliableGrams(current)) return { grams: current.grams, needsConfirm: false };
  return { grams: picked.grams, needsConfirm: true };
}

/** Portion text that matches the new weight: the food's own serving label only at exactly that weight. */
function portionFor(picked: FoodItem, grams: number): string {
  if (picked.portion && grams === picked.grams) return picked.portion;
  return `${r1(grams)} g`;
}

const clampGrams = (g: number) => Math.min(Math.max(g, 1), MAX_GRAMS);

/**
 * The item after replacing `current` with the food `picked` (from the search; its own id is dropped).
 * Everything that describes the food comes from `picked`, nothing from the old food. The row id stays so
 * the editor row is updated in place. `amountEdited`: the person set or confirmed the weight in the sheet.
 * A weight that was only an estimate ('low') stays flagged "check portion" unless they confirmed it.
 */
export function buildReplacement(current: FoodItem, picked: FoodItem, grams: number, amountEdited = false): FoodItem {
  const g = clampGrams(grams);
  return {
    id: current.id,
    name: picked.name,
    grams: g,
    portion: portionFor(picked, g),
    per100g: { ...ZERO_NUTRIENTS, ...picked.per100g },
    source: picked.source,
    confidence: current.confidence === 'low' && !amountEdited ? 'low' : picked.confidence,
  };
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
  const b = scaleNutrients(before.per100g, before.grams / 100);
  const a = scaleNutrients(after.per100g, after.grams / 100);
  const rows: [PreviewRow['key'], string][] = [
    ['calories', 'Calories'],
    ['protein', 'Protein'],
    ['carbs', 'Carbs'],
    ['fat', 'Fat'],
  ];
  return rows.map(([key, label]) => ({ key, label, before: b[key], after: a[key], delta: a[key] - b[key] }));
}

const joinNames = (items: FoodItem[]) => items.map((i) => i.name).join(', ').slice(0, 200);

/**
 * The meal title after a food changed. A title the person wrote is kept. It counts as automatic when it is
 * empty, is the old foods' names joined (what Save uses when the title is empty), or is just the replaced
 * food's old name (a single dish).
 */
export function retitleAfterChange(title: string, oldItems: FoodItem[], newItems: FoodItem[], oldName: string, newName: string): string {
  const t = title.trim();
  if (!t || t === joinNames(oldItems)) return joinNames(newItems);
  if (t === oldName) return newName;
  return title;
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
