import { useEffect, useState } from 'react';
import { getSecureItem, setSecureItem } from '../../lib/security/secureStorage';
import { parseMyFoods } from '../../lib/security/validate';
import { upsertMyFood, type MyFood } from './convert';

/**
 * "My foods": custom and scanned foods the user saved for reuse.
 * Stored encrypted under one key, like the pantry. Capped so the list stays small.
 */
const KEY = 'foodwatch.myfoods.v1';
const MAX = 300;

let cache: MyFood[] | null = null;
const listeners = new Set<(foods: MyFood[]) => void>();

async function load(): Promise<MyFood[]> {
  if (cache) return cache;
  const raw = await getSecureItem(KEY);
  cache = raw ? (parseMyFoods(raw) as MyFood[]) : [];
  return cache;
}

async function save(foods: MyFood[]): Promise<void> {
  cache = foods.slice(0, MAX);
  listeners.forEach((l) => l(cache!));
  await setSecureItem(KEY, JSON.stringify(cache));
}

export async function getMyFoods(): Promise<MyFood[]> {
  return load();
}

export async function saveMyFood(food: MyFood): Promise<void> {
  await save(upsertMyFood(await load(), food));
}

export async function removeMyFood(id: string): Promise<void> {
  await save((await load()).filter((f) => f.id !== id));
}

/** Mark foods as just used, so they sit at the top of the Recent list. */
export async function touchMyFoods(ids: string[]): Promise<void> {
  if (!ids.length) return;
  const now = new Date().toISOString();
  await save((await load()).map((f) => (ids.includes(f.id) ? { ...f, lastUsed: now } : f)));
}

export async function findMyFoodByBarcode(code: string): Promise<MyFood | undefined> {
  return (await load()).find((f) => f.barcode === code);
}

/** Live list for screens. */
export function useMyFoods(): MyFood[] {
  const [foods, setFoods] = useState<MyFood[]>(cache ?? []);
  useEffect(() => {
    let alive = true;
    load().then((f) => alive && setFoods(f));
    listeners.add(setFoods);
    return () => {
      alive = false;
      listeners.delete(setFoods);
    };
  }, []);
  return foods;
}
