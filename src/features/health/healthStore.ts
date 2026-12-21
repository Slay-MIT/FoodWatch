import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { getSettings, useSettings } from '../../lib/settings';
import type { Goals } from '../../types/log';
import { effectiveBudget, type Budget } from './budget';
import { createHealthCore, type DayReading, type HealthState, type HealthStatus } from './healthCore';
import { healthKitAvailable, readEnergySum, readWorkouts, requestHealthAccess } from './healthKit';

/**
 * Apple Health for the app: the two settings (show activity, adjust the budget) are
 * stored; Health data itself stays in Apple Health and is re-read when needed, so
 * nothing health-related is kept on disk by FoodWatch.
 */
const core = createHealthCore({
  available: healthKitAvailable,
  requestAccess: requestHealthAccess,
  readEnergySum,
  readWorkouts,
  storage: {
    get: (k) => AsyncStorage.getItem(k),
    set: (k, v) => AsyncStorage.setItem(k, v),
    remove: (k) => AsyncStorage.removeItem(k),
  },
  warn: (msg, e) => console.warn(msg, e),
});

export type { DayReading, HealthState, HealthStatus };
export const loadHealth = core.load;
export const setHealthEnabled = core.setEnabled;
export const setHealthAdjust = core.setAdjust;

export function useHealthStatus(): HealthState {
  return useSyncExternalStore(core.subscribe, core.getState);
}

/**
 * The day's Apple Health reading while Health is on, else undefined. Re-reads when the
 * app comes back to the front, e.g. after finishing a workout in Hevy.
 */
export function useHealthDay(date: string): DayReading | undefined {
  const { status } = useHealthStatus();
  const reading = useSyncExternalStore(core.subscribe, () => core.getDay(date));
  useEffect(() => {
    if (status !== 'on') return;
    void core.refresh(date);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void core.refresh(date, true);
    });
    return () => sub.remove();
  }, [status, date]);
  return reading;
}

/** The day's budget from the stored goal and the current Health state. */
function budgetFor(goals: Goals, profile: unknown, state: HealthState, reading: DayReading | undefined): Budget {
  return effectiveBudget({
    goalCalories: goals.calories,
    profile,
    adjust: state.status === 'on' && state.adjust,
    energy: reading?.energy,
  });
}

/**
 * Goals for a day with the calorie goal replaced by the day's effective budget. The stored
 * goal is never changed. Used by Today and the pantry, so both show the same "left".
 */
export function useDayBudget(date: string): { goals: Goals; budget: Budget; reading: DayReading | undefined; health: HealthState } {
  const { goals, profile } = useSettings();
  const health = useHealthStatus();
  const reading = useHealthDay(date);
  const budget = budgetFor(goals, profile, health, reading);
  // Keeps its identity while nothing changes, so screens memoizing on goals don't redo work.
  const dayGoals = useMemo(() => ({ ...goals, calories: budget.calories }), [goals, budget.calories]);
  return { goals: dayGoals, budget, reading, health };
}

/** Non-hook version for code outside React (the pantry's getRemainingToday). */
export function getDayGoals(date: string): Goals {
  const { goals, profile } = getSettings();
  const budget = budgetFor(goals, profile, core.getState(), core.getDay(date));
  return { ...goals, calories: budget.calories };
}
