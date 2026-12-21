// How Apple Health activity can change the day's calorie budget.
// Pure functions, no React or HealthKit, so they're unit-tested in __tests__/budget.test.ts.
//
// The calorie goal from setup already assumes an activity level (Profile.activity), so
// adding every calorie Apple Health counts as "active" would count that activity twice.
// When the person turns the adjustment on, the goal stays as it is and only activity
// beyond what the goal assumes is added. A quiet day never shrinks the budget.
//
// The adjustment needs a trustworthy baseline: a valid profile whose suggested goal is
// the goal actually in use. A goal typed in by hand may or may not include activity, so
// no assumption is made for it: the goal is left unadjusted and the UI says why.

import { ACTIVITY_FACTOR, bmr, goalsFor, type Activity, type Profile } from '../onboarding/goals';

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

/**
 * Active energy for one day. HealthKit returns no sum when there are no samples at all,
 * which is different from a measured 0 (samples that add up to nothing).
 */
export type EnergyReading = { status: 'measured'; kcal: number } | { status: 'no-data' } | { status: 'error' };
export type WorkoutsReading = { status: 'ok'; list: HealthWorkout[] } | { status: 'error' };

/**
 * Active calories a normal day already includes in the goal. Activity factors are total
 * burn / resting burn; Apple Health's "active energy" leaves out resting burn and the
 * energy used digesting food (about 10% of resting), hence factor - 1.1. GUESS
 */
export const DIGESTION_SHARE = 0.1;

const ACTIVITIES = Object.keys(ACTIVITY_FACTOR) as Activity[];
const isActivity = (a: unknown): a is Activity => typeof a === 'string' && (ACTIVITIES as string[]).includes(a);
const inRange = (n: unknown, min: number, max: number): n is number => typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max;

/** Same limits onboarding enforces (validate in goals.ts), plus the fixed choice lists. */
export function isUsableProfile(p: unknown): p is Profile {
  if (!p || typeof p !== 'object') return false;
  const o = p as Record<string, unknown>;
  return (
    (o.sex === 'male' || o.sex === 'female') &&
    isActivity(o.activity) &&
    (o.goal === 'lose' || o.goal === 'maintain' || o.goal === 'gain') &&
    inRange(o.age, 13, 100) &&
    inRange(o.heightCm, 120, 230) &&
    inRange(o.weightKg, 30, 300)
  );
}

export type Baseline =
  | { ok: true; kcal: number }
  | {
      ok: false;
      /** no-profile: setup was skipped. invalid-profile: saved stats are unusable. manual-goal: the goal isn't the one setup worked out. */
      reason: 'no-profile' | 'invalid-profile' | 'manual-goal';
    };

/**
 * How much activity the current goal already assumes, in active kcal, or why it can't be
 * known. Never returns NaN or Infinity.
 */
export function activityBaseline(profile: unknown, goalCalories: number): Baseline {
  if (profile == null) return { ok: false, reason: 'no-profile' };
  if (!isUsableProfile(profile)) return { ok: false, reason: 'invalid-profile' };
  // Goals are rounded to 10 kcal; anything further off was edited by hand.
  if (!Number.isFinite(goalCalories) || Math.abs(goalsFor(profile).calories - goalCalories) > 10) {
    return { ok: false, reason: 'manual-goal' };
  }
  const kcal = bmr(profile) * (ACTIVITY_FACTOR[profile.activity] - 1 - DIGESTION_SHARE);
  if (!Number.isFinite(kcal)) return { ok: false, reason: 'invalid-profile' };
  return { ok: true, kcal: Math.max(0, Math.round(kcal)) };
}

/** Why the budget is or isn't adjusted today. */
export type Adjustment =
  /** Adjustment is on and applied (bonus may be 0 on a quiet day). */
  | { kind: 'applied'; bonus: number; baseline: number }
  /** The person hasn't turned the adjustment on. */
  | { kind: 'off' }
  /** On, but there's no trustworthy baseline (see Baseline reasons). */
  | { kind: 'no-baseline'; reason: 'no-profile' | 'invalid-profile' | 'manual-goal' }
  /** On, but no usable energy reading for the day (no data, read failed, or not read yet). */
  | { kind: 'no-energy' };

export type BudgetInput = {
  /** The stored calorie goal. Never changed here. */
  goalCalories: number;
  profile: unknown;
  /** The person's "add activity to my budget" setting. */
  adjust: boolean;
  /** Undefined while Health is off or the day hasn't been read. */
  energy?: EnergyReading;
};

export type Budget = { calories: number; adjustment: Adjustment };

/**
 * The day's calorie budget: the stored goal, plus extra activity when the person chose
 * that and it can be worked out reliably. The one place this is calculated, so Today and
 * the pantry's "left for today" always agree, and the bonus can't be added twice.
 */
export function effectiveBudget({ goalCalories, profile, adjust, energy }: BudgetInput): Budget {
  const goal = Number.isFinite(goalCalories) && goalCalories > 0 ? goalCalories : 0;
  if (!adjust) return { calories: goal, adjustment: { kind: 'off' } };
  const base = activityBaseline(profile, goal);
  if (!base.ok) return { calories: goal, adjustment: { kind: 'no-baseline', reason: base.reason } };
  if (!energy || energy.status !== 'measured' || !Number.isFinite(energy.kcal) || energy.kcal < 0) {
    return { calories: goal, adjustment: { kind: 'no-energy' } };
  }
  const bonus = Math.max(0, Math.round(energy.kcal - base.kcal));
  return { calories: goal + bonus, adjustment: { kind: 'applied', bonus, baseline: base.kcal } };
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
  if (Object.prototype.hasOwnProperty.call(ACTIVITY_NAMES, name)) return ACTIVITY_NAMES[name];
  const words = name.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Local midnight to the next local midnight for a YYYY-MM-DD day (23 or 25 h across a DST change). */
export function dayRange(date: string): { start: Date; end: Date } {
  const [y, m, d] = date.split('-').map(Number);
  return { start: new Date(y, m - 1, d), end: new Date(y, m - 1, d + 1) };
}

/** Turns HealthKit's statistics answer into a reading: no sum means no samples that day. */
export function energyFromSum(sum: { quantity?: number; unit?: string } | undefined): EnergyReading {
  if (!sum || typeof sum.quantity !== 'number') return { status: 'no-data' };
  const kcal = sum.unit && /kj/i.test(sum.unit) ? sum.quantity / 4.184 : sum.quantity;
  if (!Number.isFinite(kcal) || kcal < 0) return { status: 'error' };
  return { status: 'measured', kcal: Math.round(kcal) };
}
