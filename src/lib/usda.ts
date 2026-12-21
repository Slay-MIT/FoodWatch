import { findCatalogFood, findCatalogFoodExact } from '../features/pantry/foodCatalog';
import type { FoodItem } from '../types/log';
import { ZERO_NUTRIENTS, type Nutrients } from '../types/nutrition';
import { bestMatch, searchFoods, type TableFood } from './nutrition/foodTable';
import { cleanText } from './security/validate';

/**
 * USDA FoodData Central nutrition, from the table built into the app
 * (src/lib/nutrition/usdaFoods.json, about 13,000 foods, public domain).
 *
 * Earlier versions asked USDA's web API for every food. That needed the
 * network, shared a small free quota (DEMO_KEY: 30 lookups an hour, 50 a day)
 * and often returned the raw version of a cooked food first. Now every lookup
 * runs on the phone: instant, offline, no key, no limit, nothing sent anywhere.
 * The answers are the same USDA values; only the ranking is ours (foodTable.ts).
 */

export type UsdaMatch = {
  fdcId: number;
  description: string;
  per100g: Nutrients;
  /** 'low' when a word of the name had to be left out to find it; the app asks the person to check. */
  confidence: 'high' | 'low';
  /** A typical portion USDA lists for this food, when it is a sensible default amount (see usefulPortion). */
  portion?: { grams: number; label: string };
};

/**
 * USDA's first listed portion, when it makes a sensible default amount: "1 cup",
 * "1 serving", "1 medium". Weights ("1 lb", "3 oz"), spoons, the label unit
 * "RACC" and long cooking-yield notes are left out, and so is anything under
 * 15 g or over 700 g; the app then starts at 100 g.
 */
export function usefulPortion(p: TableFood['portion']): UsdaMatch['portion'] {
  if (!p || !(p.grams >= 15 && p.grams <= 700)) return undefined;
  const label = p.label.trim();
  if (!label || label.length > 30) return undefined;
  if (/\b(lb|lbs|oz|fl|racc|tbsp|tsp|tablespoons?|teaspoons?|yield|roast|package|container)\b/i.test(label)) return undefined;
  return { grams: Math.round(p.grams), label };
}

function toMatch(food: TableFood, confidence: 'high' | 'low'): UsdaMatch {
  return { fdcId: food.fdcId, description: food.name, per100g: { ...food.per100g }, confidence, portion: usefulPortion(food.portion) };
}

/** The single best food for a name, or null when the table has nothing that fits. */
export function lookupUsda(query: string): UsdaMatch | null {
  const q = cleanText(query, 100);
  if (!q) return null;
  const m = bestMatch(q);
  return m ? toMatch(m.food, m.confidence) : null;
}

/** Ranked foods for a search box, matching as you type. */
export function searchUsdaList(query: string, limit = 6): UsdaMatch[] {
  const q = cleanText(query, 100);
  if (!q) return [];
  return searchFoods(q, limit).map((f) => toMatch(f, 'high'));
}

/**
 * Nutrition per 100 g for a food on a meal, in this order:
 * 1. a close match in the built-in USDA table (each query tried in turn);
 * 2. FoodWatch's own food list, when it has this exact name;
 * 3. a loose USDA match (one word left out: "paneer tikka" -> paneer);
 * 4. the food list's nearest name ("shrimp and grits" -> shrimp).
 * 3 and 4 come back with sure = false, so the app marks them for checking. With
 * nothing at all: zeros and source 'ai', which the add screen flags before saving.
 * (The food list is mostly pantry ingredients, some dry or raw, which is why a
 * partial name match there ranks last.)
 */
export function nutritionFor(
  queries: (string | undefined)[],
  name: string,
): { per100g: Nutrients; source: FoodItem['source']; sure: boolean } {
  let loose: UsdaMatch | null = null;
  for (const q of queries) {
    const m = q ? lookupUsda(q) : null;
    if (m?.confidence === 'high') return fromUsda(m, true);
    loose ??= m;
  }
  const exact = findCatalogFoodExact(name);
  if (exact) return fromCatalog(exact.per100g, true);
  if (loose) return fromUsda(loose, false);
  const near = findCatalogFood(name);
  if (near) return fromCatalog(near.per100g, false);
  return { per100g: { ...ZERO_NUTRIENTS }, source: { kind: 'ai' }, sure: false };
}

function fromUsda(m: UsdaMatch, sure: boolean) {
  return { per100g: m.per100g, source: { kind: 'usda' as const, fdcId: m.fdcId, description: m.description }, sure };
}

function fromCatalog(per100g: Partial<Nutrients>, sure: boolean) {
  return { per100g: { ...ZERO_NUTRIENTS, ...per100g }, source: { kind: 'manual' as const, from: 'catalog' as const }, sure };
}
