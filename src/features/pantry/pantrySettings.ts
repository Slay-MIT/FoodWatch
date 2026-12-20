import * as z from 'zod/v4';
import { getSecureItem, setSecureItem } from '../../lib/security/secureStorage';
import { NutrientsSchema } from '../../lib/security/validate';
import { useEffect, useState } from 'react';
import type { MealType } from './types';

/** Largest meal the ideas tab will suggest, per meal type. The user edits these. */
export type MealCaps = Record<MealType, number>;

export const DEFAULT_MEAL_CAPS: MealCaps = { breakfast: 550, lunch: 750, dinner: 800, snack: 300 };

const KEY = 'foodwatch.pantry.mealCaps.v1';
const cap = NutrientsSchema.shape.calories;
const CapsSchema = z.object({ breakfast: cap, lunch: cap, dinner: cap, snack: cap }).partial();
let cache: MealCaps | null = null;
const listeners = new Set<(c: MealCaps) => void>();

export async function getMealCaps(): Promise<MealCaps> {
  if (cache) return cache;
  const raw = await getSecureItem(KEY);
  let saved: Partial<MealCaps> = {};
  try {
    const r = CapsSchema.safeParse(raw ? JSON.parse(raw) : {});
    if (r.success) saved = r.data;
  } catch {}
  cache = { ...DEFAULT_MEAL_CAPS, ...saved };
  return cache;
}

export async function saveMealCaps(caps: MealCaps): Promise<void> {
  cache = caps;
  listeners.forEach((l) => l(caps));
  await setSecureItem(KEY, JSON.stringify(caps));
}

export function useMealCaps(): MealCaps {
  const [caps, setCaps] = useState<MealCaps>(cache ?? DEFAULT_MEAL_CAPS);
  useEffect(() => {
    let alive = true;
    getMealCaps().then((c) => alive && setCaps(c)).catch(() => {}); // storage locked: keep showing the defaults
    listeners.add(setCaps);
    return () => {
      alive = false;
      listeners.delete(setCaps);
    };
  }, []);
  return caps;
}
