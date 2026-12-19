import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import type { MealType } from './types';

/** Largest meal the ideas tab will suggest, per meal type. The user edits these. */
export type MealCaps = Record<MealType, number>;

export const DEFAULT_MEAL_CAPS: MealCaps = { breakfast: 550, lunch: 750, dinner: 800, snack: 300 };

const KEY = 'foodwatch.pantry.mealCaps.v1';
let cache: MealCaps | null = null;
const listeners = new Set<(c: MealCaps) => void>();

export async function getMealCaps(): Promise<MealCaps> {
  if (cache) return cache;
  const raw = await AsyncStorage.getItem(KEY);
  cache = { ...DEFAULT_MEAL_CAPS, ...(raw ? (JSON.parse(raw) as Partial<MealCaps>) : {}) };
  return cache;
}

export async function saveMealCaps(caps: MealCaps): Promise<void> {
  cache = caps;
  listeners.forEach((l) => l(caps));
  await AsyncStorage.setItem(KEY, JSON.stringify(caps));
}

export function useMealCaps(): MealCaps {
  const [caps, setCaps] = useState<MealCaps>(cache ?? DEFAULT_MEAL_CAPS);
  useEffect(() => {
    let alive = true;
    getMealCaps().then((c) => alive && setCaps(c));
    listeners.add(setCaps);
    return () => {
      alive = false;
      listeners.delete(setCaps);
    };
  }, []);
  return caps;
}
