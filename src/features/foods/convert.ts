import { newId } from '../../lib/id';
import type { FoodItem, ManualSource } from '../../types/log';
import { ZERO_NUTRIENTS, type Nutrients, type NutritionFacts } from '../../types/nutrition';

/**
 * Pure helpers for logging food without a photo. No React or storage here,
 * so they can be tested with `npm test`.
 */

/** A food the user saved for reuse ("My foods"). Values are per 100 g. */
export type MyFood = {
  id: string;
  name: string;
  per100g: Nutrients;
  /** One serving in grams, when known. Used as the default amount. */
  servingGrams?: number;
  /** EAN/UPC code, so scanning the same package again finds this food offline. */
  barcode?: string;
  from: 'custom' | 'barcode';
  /** ISO time it was last logged, for the "Recent" list. */
  lastUsed: string;
};

/** What the user typed into the custom food form. Empty strings count as 0. */
export type CustomFoodInput = {
  name: string;
  /** Whether the numbers are for one serving (as on most US labels) or for 100 g. */
  basis: 'serving' | '100g';
  /** Grams in one serving. Optional for 'serving': without it we can't scale by weight. */
  servingGrams?: number;
  /** Servings eaten (basis 'serving') or grams eaten (basis '100g'). */
  amount: number;
  values: Partial<Nutrients>;
};

const r1 = (n: number) => Math.round(n * 10) / 10;

function cleanValues(v: Partial<Nutrients>): Nutrients {
  const out = { ...ZERO_NUTRIENTS };
  for (const k of Object.keys(out) as (keyof Nutrients)[]) {
    const x = v[k];
    out[k] = typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : 0;
  }
  return out;
}

function scale(n: Nutrients, f: number): Nutrients {
  const out = { ...ZERO_NUTRIENTS };
  for (const k of Object.keys(out) as (keyof Nutrients)[]) out[k] = n[k] * f;
  return out;
}

const plural = (n: number, word: string) => `${r1(n)} ${word}${n === 1 ? '' : 's'}`;

/**
 * Turn the custom food form into a log item plus the per-100 g values to save.
 * GUESS: when the user gives per-serving values but no serving weight, one serving
 * is stored as 100 g, so "grams" on that item really means hundredths of a serving.
 * The totals are still right; only the gram number is a stand-in.
 */
export function customFoodToItem(input: CustomFoodInput): { item: FoodItem; per100g: Nutrients; servingGrams?: number } {
  const values = cleanValues(input.values);
  const amount = input.amount > 0 ? input.amount : 1;
  const name = input.name.trim();
  if (input.basis === '100g') {
    return {
      item: { id: newId(), name, grams: amount, portion: `${r1(amount)} g`, per100g: values, source: { kind: 'manual', from: 'custom' }, confidence: 'high' },
      per100g: values,
      servingGrams: input.servingGrams && input.servingGrams > 0 ? input.servingGrams : undefined,
    };
  }
  const sg = input.servingGrams && input.servingGrams > 0 ? input.servingGrams : undefined;
  const per100g = sg ? scale(values, 100 / sg) : values;
  const unitGrams = sg ?? 100;
  return {
    item: {
      id: newId(),
      name,
      grams: amount * unitGrams,
      portion: sg ? `${plural(amount, 'serving')} (${r1(amount * sg)} g)` : plural(amount, 'serving'),
      per100g,
      source: { kind: 'manual', from: 'custom' },
      confidence: 'high',
    },
    per100g,
    servingGrams: sg,
  };
}

/** A log item for a food picked from a list (saved, built-in, barcode, pantry, USDA). */
export function itemFromFood(
  food: { name: string; per100g: NutritionFacts | Nutrients; servingGrams?: number; servingLabel?: string },
  source: FoodItem['source'],
): FoodItem {
  const grams = food.servingGrams && food.servingGrams > 0 ? food.servingGrams : 100;
  const label = food.servingGrams && food.servingLabel ? food.servingLabel : '1 serving';
  return {
    id: newId(),
    name: food.name,
    grams,
    portion: food.servingGrams ? `${label} (${r1(grams)} g)` : '',
    per100g: { ...ZERO_NUTRIENTS, ...food.per100g },
    source,
    confidence: source.kind === 'usda' || source.kind === 'manual' ? 'high' : 'medium',
  };
}

/** Values over 900 kcal per 100 g are almost impossible (pure fat is ~900), so the serving size is likely wrong. */
export function looksImplausible(per100g: Nutrients): boolean {
  return per100g.calories > 905 || per100g.protein + per100g.carbs + per100g.fat > 101;
}

/** Calories from the macros (4/4/9), to hint when the user only typed macros. */
export function kcalFromMacros(v: Partial<Nutrients>): number {
  return Math.round((v.protein ?? 0) * 4 + (v.carbs ?? 0) * 4 + (v.fat ?? 0) * 9);
}

/** Saved foods matching the query, best first; most recently used when the query is empty. */
export function searchMyFoods(foods: MyFood[], query: string, limit = 8): MyFood[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...foods].sort((a, b) => b.lastUsed.localeCompare(a.lastUsed)).slice(0, limit);
  const score = (f: MyFood) => {
    const n = f.name.toLowerCase();
    if (n === q) return 0;
    if (n.startsWith(q)) return 1;
    if (n.split(/\s+/).some((w) => w.startsWith(q))) return 2;
    return n.includes(q) ? 3 : -1;
  };
  return foods
    .map((f) => ({ f, s: score(f) }))
    .filter((x) => x.s >= 0)
    .sort((a, b) => a.s - b.s || b.f.lastUsed.localeCompare(a.f.lastUsed))
    .slice(0, limit)
    .map((x) => x.f);
}

/** Add or replace a saved food. Same id, same barcode, or same name (any case) replaces. */
export function upsertMyFood(list: MyFood[], food: MyFood): MyFood[] {
  const same = (f: MyFood) =>
    f.id === food.id || (!!food.barcode && f.barcode === food.barcode) || f.name.trim().toLowerCase() === food.name.trim().toLowerCase();
  const existing = list.find(same);
  const merged = existing ? { ...food, id: existing.id, barcode: food.barcode ?? existing.barcode } : food;
  return [merged, ...list.filter((f) => !same(f))];
}

export type { ManualSource };
