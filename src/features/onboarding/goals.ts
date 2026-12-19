// Turns a short profile into daily calorie and macro goals.
// Pure functions, no React, so they are unit-tested in __tests__/goals.test.ts.
//
// Method (guesses to confirm with Shreyash are marked GUESS):
// - Resting energy: Mifflin-St Jeor equation.
// - Daily burn: resting energy x activity factor (1.2 to 1.9).
// - Lose: -500 kcal/day (about 0.5 kg a week). Gain: +300 kcal/day. GUESS
// - Never below 1500 kcal (male) / 1200 kcal (female) without a clinician. GUESS
// - Protein 1.6 g/kg body weight (2.0 g/kg when losing), fat 27.5% of kcal, carbs the rest. GUESS
// - Fiber 14 g per 1000 kcal (US dietary guidelines); sugar cap 10% of kcal; sodium 2300 mg.

import type { Goals } from '../../types/log';

export type Sex = 'male' | 'female';
export type Activity = 'sedentary' | 'light' | 'moderate' | 'active' | 'very';
export type GoalKind = 'lose' | 'maintain' | 'gain';
export type Units = 'metric' | 'imperial';

export type Profile = {
  sex: Sex;
  age: number; // years
  heightCm: number;
  weightKg: number;
  activity: Activity;
  goal: GoalKind;
  units: Units; // display preference only; values above are always metric
};

export const ACTIVITY_FACTOR: Record<Activity, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
  very: 1.9,
};

export const GOAL_DELTA: Record<GoalKind, number> = { lose: -500, maintain: 0, gain: 300 };
export const MIN_KCAL: Record<Sex, number> = { male: 1500, female: 1200 };

export function bmr(p: Pick<Profile, 'sex' | 'age' | 'heightCm' | 'weightKg'>): number {
  return 10 * p.weightKg + 6.25 * p.heightCm - 5 * p.age + (p.sex === 'male' ? 5 : -161);
}

export function tdee(p: Profile): number {
  return bmr(p) * ACTIVITY_FACTOR[p.activity];
}

const round = (n: number, step: number) => Math.round(n / step) * step;

export function goalsFor(p: Profile): Goals {
  const raw = tdee(p) + GOAL_DELTA[p.goal];
  const calories = round(Math.max(raw, MIN_KCAL[p.sex]), 10);
  const proteinPerKg = p.goal === 'lose' ? 2.0 : 1.6;
  // Cap protein at 35% of calories so very heavy profiles stay sensible.
  const protein = round(Math.min(p.weightKg * proteinPerKg, (calories * 0.35) / 4), 5);
  const fat = round((calories * 0.275) / 9, 5);
  const carbs = round(Math.max((calories - protein * 4 - fat * 9) / 4, 0), 5);
  return {
    calories,
    protein,
    carbs,
    fat,
    fiber: round((calories / 1000) * 14, 1),
    sugar: round((calories * 0.1) / 4, 5),
    sodium: 2300,
  };
}

/** Rescale carbs and fat after the user edits calories, keeping protein fixed. */
export function rebalance(goals: Goals, calories: number): Goals {
  const fat = round((calories * 0.275) / 9, 5);
  const carbs = round(Math.max((calories - goals.protein * 4 - fat * 9) / 4, 0), 5);
  return { ...goals, calories, fat, carbs, fiber: round((calories / 1000) * 14, 1), sugar: round((calories * 0.1) / 4, 5) };
}

// Unit helpers for imperial entry.
export const lbToKg = (lb: number) => lb * 0.45359237;
export const kgToLb = (kg: number) => kg / 0.45359237;
export const ftInToCm = (ft: number, inch: number) => (ft * 12 + inch) * 2.54;
export function cmToFtIn(cm: number): { ft: number; inch: number } {
  const total = Math.round(cm / 2.54);
  return { ft: Math.floor(total / 12), inch: total % 12 };
}

export type ProfileErrors = Partial<Record<'age' | 'height' | 'weight', string>>;

export function validate(p: Partial<Profile>): ProfileErrors {
  const e: ProfileErrors = {};
  if (!p.age || p.age < 13 || p.age > 100) e.age = 'Enter an age between 13 and 100.';
  if (!p.heightCm || p.heightCm < 120 || p.heightCm > 230) e.height = 'That height looks off.';
  if (!p.weightKg || p.weightKg < 30 || p.weightKg > 300) e.weight = 'That weight looks off.';
  return e;
}
