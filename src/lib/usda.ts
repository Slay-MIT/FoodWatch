import { secureFetch } from './security/net';
import { cleanText, NutrientsSchema } from './security/validate';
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

/*
 * Answers are kept on the phone between launches (the app plugs in encrypted storage
 * with setUsdaCacheStore), so a food is looked up once, not on every launch: that
 * matters with the shared DEMO_KEY's 30 lookups an hour / 50 a day.
 */
export type UsdaCacheStore = { load(): Promise<string | null>; save(json: string): Promise<void> };
const MAX_CACHED = 1000;
let store: UsdaCacheStore | null = null;
let loaded: Promise<void> | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

export function setUsdaCacheStore(s: UsdaCacheStore | null) {
  store = s;
  loaded = null;
}

/** Forget every remembered answer (tests). */
export function clearUsdaCache() {
  cache.clear();
  loaded = null;
}

function validMatch(m: unknown): m is UsdaMatch {
  const o = m as UsdaMatch;
  return !!o && typeof o.fdcId === 'number' && typeof o.description === 'string' && NutrientsSchema.safeParse(o.per100g).success;
}

function loadCache(): Promise<void> {
  if (!store) return Promise.resolve();
  if (!loaded) {
    loaded = store
      .load()
      .then((raw) => {
        const rows: unknown = raw ? JSON.parse(raw) : [];
        if (!Array.isArray(rows)) return;
        for (const r of rows) {
          if (!Array.isArray(r) || typeof r[0] !== 'string') continue;
          if (cache.has(r[0])) continue; // a fresher answer from this session wins
          if (r[1] === null || validMatch(r[1])) cache.set(r[0], r[1]);
        }
      })
      .catch(() => {});
  }
  return loaded;
}

function saveCacheSoon() {
  if (!store) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    const rows = [...cache].slice(-MAX_CACHED); // newest last
    void store?.save(JSON.stringify(rows)).catch(() => {});
  }, 1000);
}

/** Why the last USDA lookup failed, if it did: lets the app explain a missing value. */
export type UsdaProblem = 'rate-limit' | 'offline' | null;
let lastProblem: UsdaProblem = null;
export function usdaProblem(): UsdaProblem {
  return lastProblem;
}

export async function searchUsda(query: string, apiKey: string): Promise<UsdaMatch | null> {
  const q = cleanText(query, 100).toLowerCase();
  if (!q) return null;
  await loadCache();
  if (cache.has(q)) {
    const hit = cache.get(q)!;
    cache.delete(q); // keep recently used answers at the end, so trimming drops old ones
    cache.set(q, hit);
    return hit;
  }

  const params = new URLSearchParams({
    query: q,
    dataType: 'Foundation,SR Legacy',
    pageSize: '5',
    api_key: apiKey || 'DEMO_KEY',
  });
  try {
    const res = await secureFetch(`${BASE}?${params}`, { timeoutMs: 10_000 });
    if (!res.ok) {
      // Don't remember failures: the next try should ask again.
      lastProblem = res.status === 429 ? 'rate-limit' : 'offline';
      return null;
    }
    const body = (await res.json()) as { foods?: FdcFood[] };
    let match: UsdaMatch | null = null;
    for (const food of body.foods ?? []) {
      const per100g = nutrientsFrom(food);
      if (per100g) {
        match = { fdcId: food.fdcId, description: food.description, per100g };
        break;
      }
    }
    lastProblem = null;
    cache.set(q, match);
    saveCacheSoon();
    return match;
  } catch {
    lastProblem = 'offline';
    return null;
  }
}

/** Several matches for a search box. Uncached; callers should debounce. */
export async function searchUsdaList(query: string, apiKey: string, limit = 6): Promise<UsdaMatch[]> {
  const q = cleanText(query, 100).toLowerCase();
  if (!q) return [];
  const params = new URLSearchParams({
    query: q,
    dataType: 'Foundation,SR Legacy',
    pageSize: String(limit * 2),
    api_key: apiKey || 'DEMO_KEY',
  });
  try {
    const res = await secureFetch(`${BASE}?${params}`, { timeoutMs: 10_000 });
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
