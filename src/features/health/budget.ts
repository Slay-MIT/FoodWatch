// How Apple Health activity changes the day's calorie budget.
// Pure functions, no React or HealthKit, so they're unit-tested in __tests__/budget.test.ts.
//
// The calorie goal from setup already assumes an activity level (Profile.activity), so
// adding every calorie Apple Health counts as "active" would count that activity twice.
// Instead the goal stays as it is, and only activity beyond what the goal assumes is
// added. A lazy day never shrinks the budget; a gym day (Hevy writes its workouts to
// Apple Health, and the Watch or phone counts the energy) grows it.

import { ACTIVITY_FACTOR, bmr, type Profile } from '../onboarding/goals';

export type HealthWorkout = {
  id: string;
  /** Readable activity, e.g. "Strength training". */
  activity: string;
  minutes: number;
  /** Energy the workout recorded, if the app that wrote it gave one. */
  kcal?: number;
  /** App or device that recorded it, e.g. "Hevy". */
  source?: string;
  /** ISO start time. */
  start: string;
};

export type HealthDay = {
  /** Active energy burned that day (HealthKit activeEnergyBurned), kcal. */
  activeKcal: number;
  workouts: HealthWorkout[];
};

/**
 * Active calories a normal day already includes in the goal. Activity factors are total
 * burn / resting burn; Apple Health's "active energy" leaves out resting burn and the
 * energy used digesting food (about 10% of resting), hence factor - 1.1. GUESS
 */
export const DIGESTION_SHARE = 0.1;

/** Used when goals were typed in by hand and there's no profile to work it out from. GUESS */
export const DEFAULT_EXPECTED_ACTIVE_KCAL = 400;

export function expectedActiveKcal(profile: Profile | null): number {
  if (!profile) return DEFAULT_EXPECTED_ACTIVE_KCAL;
  const extra = ACTIVITY_FACTOR[profile.activity] - 1 - DIGESTION_SHARE;
  return Math.max(0, Math.round(bmr(profile) * extra));
}

/** Extra calories to add to the day's goal: activity beyond what the goal assumes, never negative. */
export function activityBonus(activeKcal: number, profile: Profile | null): number {
  if (!Number.isFinite(activeKcal) || activeKcal <= 0) return 0;
  return Math.max(0, Math.round(activeKcal - expectedActiveKcal(profile)));
}

const ACTIVITY_NAMES: Record<string, string> = {
  traditionalStrengthTraining: 'Strength training',
  functionalStrengthTraining: 'Functional strength',
  highIntensityIntervalTraining: 'HIIT',
  mixedMetabolicCardioTraining: 'Cardio',
  mixedCardio: 'Cardio',
  coreTraining: 'Core training',
  crossTraining: 'Cross training',
  other: 'Workout',
};

/** HealthKit's activity name (e.g. "stairClimbing") as a label ("Stair climbing"). */
export function activityLabel(name: string | undefined): string {
  if (!name) return 'Workout';
  if (ACTIVITY_NAMES[name]) return ACTIVITY_NAMES[name];
  const words = name.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Local midnight to the next midnight for a YYYY-MM-DD day, the window HealthKit is asked about. */
export function dayRange(date: string): { start: Date; end: Date } {
  const [y, m, d] = date.split('-').map(Number);
  return { start: new Date(y, m - 1, d), end: new Date(y, m - 1, d + 1) };
}
