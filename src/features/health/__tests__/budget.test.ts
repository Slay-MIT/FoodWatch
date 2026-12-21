import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_GOALS } from '../../../types/log';
import { bmr, goalsFor, type Profile } from '../../onboarding/goals';
import { remainingFrom } from '../../pantry/suggest';
import { activityBaseline, activityLabel, dayRange, effectiveBudget, energyFromSum, isUsableProfile, type EnergyReading } from '../budget';

// Synthetic profile only.
const profile = (over: Partial<Record<keyof Profile, unknown>> = {}): Profile =>
  ({ sex: 'male', age: 35, heightCm: 180, weightKg: 80, activity: 'moderate', goal: 'maintain', units: 'metric', ...over }) as Profile;
const goalOf = (p: Profile) => goalsFor(p).calories;
const measured = (kcal: number): EnergyReading => ({ status: 'measured', kcal });

test('valid profile: baseline is resting burn x (factor - 1.1)', () => {
  const p = profile();
  const b = activityBaseline(p, goalOf(p));
  assert.equal(b.ok && Math.abs(b.kcal - bmr(p) * 0.45) <= 1, true);
  const sedentary = profile({ activity: 'sedentary' });
  const s = activityBaseline(sedentary, goalOf(sedentary));
  assert.equal(s.ok && Math.abs(s.kcal - bmr(sedentary) * 0.1) <= 1, true);
});

test('unsupported activity ("legacy") gives no baseline and never NaN', () => {
  const p = profile({ activity: 'legacy' });
  assert.equal(isUsableProfile(p), false);
  assert.deepEqual(activityBaseline(p, 2700), { ok: false, reason: 'invalid-profile' });
  const b = effectiveBudget({ goalCalories: 2700, profile: p, adjust: true, energy: measured(700) });
  assert.equal(b.calories, 2700);
  assert.deepEqual(b.adjustment, { kind: 'no-baseline', reason: 'invalid-profile' });
  // Inherited keys are not activity levels either.
  assert.equal(isUsableProfile(profile({ activity: 'constructor' })), false);
  assert.equal(isUsableProfile(profile({ activity: 'toString' })), false);
});

test('invalid numbers in the profile are rejected', () => {
  for (const bad of [
    { age: Number.NaN },
    { age: 5 },
    { heightCm: Number.POSITIVE_INFINITY },
    { heightCm: '180' },
    { weightKg: -80 },
    { weightKg: 1000 },
    { sex: 'other' },
    { goal: 'bulk' },
  ]) {
    assert.equal(isUsableProfile(profile(bad)), false, JSON.stringify(bad));
    const b = effectiveBudget({ goalCalories: 2700, profile: profile(bad), adjust: true, energy: measured(900) });
    assert.equal(b.calories, 2700);
    assert.equal(Number.isFinite(b.calories), true);
  }
  assert.equal(isUsableProfile(null), false);
  assert.equal(isUsableProfile('profile'), false);
});

test('missing profile: no adjustment, no invented baseline', () => {
  const b = effectiveBudget({ goalCalories: 2200, profile: null, adjust: true, energy: measured(1200) });
  assert.deepEqual(b, { calories: 2200, adjustment: { kind: 'no-baseline', reason: 'no-profile' } });
});

test('a goal set by hand is not adjusted (unknown how much activity it includes)', () => {
  const p = profile();
  const b = effectiveBudget({ goalCalories: goalOf(p) - 300, profile: p, adjust: true, energy: measured(2000) });
  assert.deepEqual(b.adjustment, { kind: 'no-baseline', reason: 'manual-goal' });
  assert.equal(b.calories, goalOf(p) - 300);
});

test('below, at and above the baseline: a quiet day never lowers the budget', () => {
  const p = profile({ activity: 'light' });
  const goal = goalOf(p);
  const base = (activityBaseline(p, goal) as { kcal: number }).kcal;
  const at = (kcal: number) => effectiveBudget({ goalCalories: goal, profile: p, adjust: true, energy: measured(kcal) });
  assert.equal(at(base - 200).calories, goal);
  assert.equal(at(base).calories, goal);
  assert.equal(at(base + 320).calories, goal + 320);
  assert.deepEqual(at(base + 320).adjustment, { kind: 'applied', bonus: 320, baseline: base });
});

test('genuine zero is a measurement, not missing data', () => {
  assert.deepEqual(energyFromSum({ quantity: 0, unit: 'kcal' }), { status: 'measured', kcal: 0 });
  const p = profile();
  const b = effectiveBudget({ goalCalories: goalOf(p), profile: p, adjust: true, energy: measured(0) });
  assert.equal(b.adjustment.kind, 'applied');
  assert.equal(b.calories, goalOf(p));
});

test('missing energy sum means no data, and no data never adjusts', () => {
  assert.deepEqual(energyFromSum(undefined), { status: 'no-data' });
  assert.deepEqual(energyFromSum({ unit: 'kcal' }), { status: 'no-data' });
  const p = profile();
  for (const energy of [{ status: 'no-data' } as const, { status: 'error' } as const, undefined]) {
    const b = effectiveBudget({ goalCalories: goalOf(p), profile: p, adjust: true, energy });
    assert.deepEqual(b, { calories: goalOf(p), adjustment: { kind: 'no-energy' } });
  }
});

test('NaN and Infinity never leave the calculation', () => {
  assert.deepEqual(energyFromSum({ quantity: Number.NaN, unit: 'kcal' }), { status: 'error' });
  assert.deepEqual(energyFromSum({ quantity: Number.POSITIVE_INFINITY, unit: 'kcal' }), { status: 'error' });
  assert.deepEqual(energyFromSum({ quantity: -5, unit: 'kcal' }), { status: 'error' });
  assert.deepEqual(energyFromSum({ quantity: 418.4, unit: 'kJ' }), { status: 'measured', kcal: 100 });
  const p = profile();
  for (const kcal of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -10]) {
    const b = effectiveBudget({ goalCalories: goalOf(p), profile: p, adjust: true, energy: measured(kcal) });
    assert.equal(b.calories, goalOf(p));
  }
  for (const goal of [Number.NaN, Number.POSITIVE_INFINITY, -100]) {
    const b = effectiveBudget({ goalCalories: goal, profile: p, adjust: true, energy: measured(900) });
    assert.equal(Number.isFinite(b.calories), true);
  }
});

test('adjustment off: the goal is used as stored', () => {
  const p = profile();
  const b = effectiveBudget({ goalCalories: goalOf(p), profile: p, adjust: false, energy: measured(3000) });
  assert.deepEqual(b, { calories: goalOf(p), adjustment: { kind: 'off' } });
});

test('Today and the pantry agree on what is left (bonus added once)', () => {
  // Goal 2000-ish case from the review: bonus 300, eaten 1800.
  const p = profile();
  const goal = goalOf(p);
  const base = (activityBaseline(p, goal) as { kcal: number }).kcal;
  const budget = effectiveBudget({ goalCalories: goal, profile: p, adjust: true, energy: measured(base + 300) });
  const dayGoals = { ...DEFAULT_GOALS, calories: budget.calories };
  const eaten = { calories: goal - 200, protein: 0, carbs: 0, fat: 0, fiber: 0 };
  const todayLeft = dayGoals.calories - eaten.calories; // DaySummary
  const pantryLeft = remainingFrom(dayGoals, eaten).calories; // useRemainingToday
  assert.equal(todayLeft, 500);
  assert.equal(pantryLeft, 500);
});

test('recomputing many times never stacks the bonus', () => {
  const p = profile();
  const goal = goalOf(p);
  const base = (activityBaseline(p, goal) as { kcal: number }).kcal;
  const input = { goalCalories: goal, profile: p, adjust: true, energy: measured(base + 250) };
  const results = Array.from({ length: 5 }, () => effectiveBudget(input).calories);
  assert.deepEqual(new Set(results), new Set([goal + 250]));
  assert.equal(input.goalCalories, goal); // the stored goal isn't touched
});

test('activity names read like words', () => {
  assert.equal(activityLabel('traditionalStrengthTraining'), 'Strength training');
  assert.equal(activityLabel('highIntensityIntervalTraining'), 'HIIT');
  assert.equal(activityLabel('stairClimbing'), 'Stair climbing');
  assert.equal(activityLabel('constructor'), 'Constructor');
  assert.equal(activityLabel(undefined), 'Workout');
});

test('a day is local midnight to the next midnight, back to back', () => {
  const a = dayRange('2026-12-21');
  const b = dayRange('2026-12-22');
  assert.equal(a.start.getHours(), 0);
  assert.equal(a.end.getTime(), b.start.getTime());
  const ny = dayRange('2026-12-31');
  assert.equal(ny.end.getFullYear(), 2027);
  assert.equal(ny.end.getMonth(), 0);
});

test('days across a DST change are 23 and 25 hours', () => {
  const saved = process.env.TZ;
  process.env.TZ = 'America/New_York';
  try {
    const spring = dayRange('2026-03-08');
    const fall = dayRange('2026-11-01');
    assert.equal((spring.end.getTime() - spring.start.getTime()) / 3600_000, 23);
    assert.equal((fall.end.getTime() - fall.start.getTime()) / 3600_000, 25);
    assert.equal(spring.start.getHours(), 0);
    assert.equal(fall.end.getHours(), 0);
  } finally {
    if (saved === undefined) delete process.env.TZ;
    else process.env.TZ = saved;
  }
});
