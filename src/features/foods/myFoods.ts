import { useEffect, useState } from 'react';
import { serialQueue } from '../../lib/serialQueue';
import { backupSecureItem, getSecureItem, setSecureItem } from '../../lib/security/secureStorage';
import { listLosesItems, parseMyFoods } from '../../lib/security/validate';
import { cleanBarcode, planMyFoodSave, type MyFood } from './convert';

/**
 * "My foods": custom and scanned foods the user saved for reuse.
 * Stored encrypted under one key, like the pantry. Capped so the list stays small.
 */
const KEY = 'foodwatch.myfoods.v1';
const MAX = 300;

let cache: MyFood[] | null = null;
const listeners = new Set<(foods: MyFood[]) => void>();

let loading: Promise<MyFood[]> | null = null;

function load(): Promise<MyFood[]> {
  if (cache) return Promise.resolve(cache);
  if (!loading) {
    loading = (async () => {
      const raw = await getSecureItem(KEY);
      const foods = raw ? (parseMyFoods(raw) as MyFood[]) : [];
      // Keep the stored original before a save can replace it with fewer foods.
      if (raw && listLosesItems(raw, foods.length)) await backupSecureItem(KEY).catch(() => {});
      cache = foods;
      return foods;
    })().finally(() => {
      loading = null;
    });
  }
  return loading;
}

/* Changes run one at a time on the latest list; the screen updates after the write succeeds. */
const serial = serialQueue();

function mutate(change: (foods: MyFood[]) => MyFood[]): Promise<void> {
  const task = async () => {
    const next = change(await load()).slice(0, MAX);
    await setSecureItem(KEY, JSON.stringify(next));
    cache = next;
    listeners.forEach((l) => l(next));
  };
  return serial(KEY, task);
}

export async function getMyFoods(): Promise<MyFood[]> {
  return load();
}

/** Saves a food and resolves with the stored record (its id can differ from the input when ids collide). */
export async function saveMyFood(food: MyFood): Promise<MyFood> {
  let saved = food;
  await mutate((foods) => {
    const plan = planMyFoodSave(foods, food);
    saved = plan.saved;
    return plan.list;
  });
  return saved;
}

export function removeMyFood(id: string): Promise<void> {
  return mutate((foods) => foods.filter((f) => f.id !== id));
}

/** Mark foods as just used, so they sit at the top of the Recent list. */
export async function touchMyFoods(ids: string[]): Promise<void> {
  if (!ids.length) return;
  const now = new Date().toISOString();
  await mutate((foods) => foods.map((f) => (ids.includes(f.id) ? { ...f, lastUsed: now } : f)));
}

export async function findMyFoodByBarcode(code: string): Promise<MyFood | undefined> {
  const want = cleanBarcode(code);
  return want ? (await load()).find((f) => cleanBarcode(f.barcode) === want) : undefined;
}

/** Live list for screens. */
export function useMyFoods(): MyFood[] {
  const [foods, setFoods] = useState<MyFood[]>(cache ?? []);
  useEffect(() => {
    let alive = true;
    load().then(
      (f) => alive && setFoods(f),
      () => {}, // storage locked: opening again retries
    );
    listeners.add(setFoods);
    return () => {
      alive = false;
      listeners.delete(setFoods);
    };
  }, []);
  return foods;
}
