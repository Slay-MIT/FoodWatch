import { ZERO_NUTRIENTS, type Nutrients } from '../types/nutrition';

/**
 * USDA FoodData Central lookup. Searches the generic food datasets
 * (Foundation and SR Legacy), whose values are per 100 g.
 * Works with the public DEMO_KEY (low rate limit); a free personal key
 * from https://fdc.nal.usda.gov/api-key-signup raises the limit.
 */

const BASE = 'https://api.nal.usda.gov/fdc/v1/foods/search';

type FdcNutrient = { nutrientNumber?: string; nutrientName?: string; unitName?: string; value?: number };
type FdcFood = { fdcId: number; description: string; dataType: string; foodNutrients: FdcNutrient[] };

export type UsdaMatch = { fdcId: number; description: string; per100g: Nutrients };

function nutrientsFrom(food: FdcFood): Nutrients | null {
  const byNumber = new Map<string, FdcNutrient>();
  for (const n of food.foodNutrients ?? []) if (n.nutrientNumber) byNumber.set(n.nutrientNumber, n);
  const val = (...nums: string[]) => {
    for (const num of nums) {
      const v = byNumber.get(num)?.value;
      if (typeof v === 'number') return v;
    }
    return undefined;
  };
  // 208 = Energy (kcal); Foundation foods often report 957/958 (Atwater) instead.
  let calories = val('208', '958', '957');
  if (calories === undefined) {
    const kj = (food.foodNutrients ?? []).find((n) => n.nutrientNumber === '268')?.value;
    if (typeof kj === 'number') calories = kj / 4.184;
  }
  const protein = val('203');
  const fat = val('204');
  const carbs = val('205');
  if (calories === undefined || protein === undefined || fat === undefined || carbs === undefined) return null;
  return {
    ...ZERO_NUTRIENTS,
    calories,
    protein,
    fat,
    carbs,
    fiber: val('291') ?? 0,
    sugar: val('269', '2000') ?? 0,
    sodium: val('307') ?? 0,
  };
}

const cache = new Map<string, UsdaMatch | null>();

export async function searchUsda(query: string, apiKey: string): Promise<UsdaMatch | null> {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  if (cache.has(q)) return cache.get(q)!;

  const params = new URLSearchParams({
    query: q,
    dataType: 'Foundation,SR Legacy',
    pageSize: '5',
    api_key: apiKey || 'DEMO_KEY',
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(`${BASE}?${params}`, { signal: controller.signal });
    if (!res.ok) return null; // don't cache failures (e.g. DEMO_KEY rate limit)
    const body = (await res.json()) as { foods?: FdcFood[] };
    let match: UsdaMatch | null = null;
    for (const food of body.foods ?? []) {
      const per100g = nutrientsFrom(food);
      if (per100g) {
        match = { fdcId: food.fdcId, description: food.description, per100g };
        break;
      }
    }
    cache.set(q, match);
    return match;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Several matches for a search box. Uncached; callers should debounce. */
export async function searchUsdaList(query: string, apiKey: string, limit = 6): Promise<UsdaMatch[]> {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const params = new URLSearchParams({
    query: q,
    dataType: 'Foundation,SR Legacy',
    pageSize: String(limit * 2),
    api_key: apiKey || 'DEMO_KEY',
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(`${BASE}?${params}`, { signal: controller.signal });
    if (!res.ok) return [];
    const body = (await res.json()) as { foods?: FdcFood[] };
    const out: UsdaMatch[] = [];
    for (const food of body.foods ?? []) {
      const per100g = nutrientsFrom(food);
      if (per100g) out.push({ fdcId: food.fdcId, description: food.description, per100g });
      if (out.length >= limit) break;
    }
    return out;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Accept the USDA value only when it is in the same ballpark as Claude's estimate.
 * A search can return a raw or dried version of a cooked food, which would be far off.
 */
export function plausible(usda: Nutrients, ai: Nutrients): boolean {
  if (ai.calories <= 5) return usda.calories <= 30;
  const ratio = usda.calories / ai.calories;
  return ratio > 0.5 && ratio < 2;
}
