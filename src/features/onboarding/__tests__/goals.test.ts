import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bmr, cmToFtIn, ftInToCm, goalsFor, kgToLb, lbToKg, rebalance, validate, type Profile } from '../goals';

const base: Profile = { sex: 'male', age: 30, heightCm: 180, weightKg: 80, activity: 'moderate', goal: 'maintain', units: 'metric' };

test('Mifflin-St Jeor matches the published formula', () => {
  assert.equal(bmr(base), 10 * 80 + 6.25 * 180 - 5 * 30 + 5); // 1780
  assert.equal(bmr({ ...base, sex: 'female' }), 1780 - 166);
});

test('maintain goal is BMR x activity, rounded to 10 kcal', () => {
  const g = goalsFor(base);
  assert.equal(g.calories, 2760); // 1780 * 1.55 = 2759
});

test('lose subtracts 500 and raises protein per kg', () => {
  const m = goalsFor(base);
  const l = goalsFor({ ...base, goal: 'lose' });
  assert.equal(l.calories, m.calories - 500);
  assert.equal(l.protein, 160); // 2.0 g/kg
  assert.equal(m.protein, 130); // 1.6 g/kg = 128, rounded to 5
});

test('never goes under the safety floor', () => {
  const g = goalsFor({ sex: 'female', age: 70, heightCm: 150, weightKg: 45, activity: 'sedentary', goal: 'lose', units: 'metric' });
  assert.equal(g.calories, 1200);
});

test('macros add back up to roughly the calorie goal', () => {
  for (const goal of ['lose', 'maintain', 'gain'] as const) {
    const g = goalsFor({ ...base, goal });
    const kcal = g.protein * 4 + g.carbs * 4 + g.fat * 9;
    assert.ok(Math.abs(kcal - g.calories) <= 40, `${goal}: ${kcal} vs ${g.calories}`);
    assert.ok(g.carbs >= 0 && g.fiber > 0 && g.sodium === 2300);
  }
});

test('rebalance keeps protein and moves carbs and fat', () => {
  const g = goalsFor(base);
  const r = rebalance(g, 2000);
  assert.equal(r.protein, g.protein);
  assert.equal(r.calories, 2000);
  assert.ok(r.carbs < g.carbs && r.fat < g.fat);
});

test('unit conversions round-trip', () => {
  assert.ok(Math.abs(kgToLb(lbToKg(180)) - 180) < 1e-9);
  assert.deepEqual(cmToFtIn(ftInToCm(5, 11)), { ft: 5, inch: 11 });
});

test('validate flags out-of-range values', () => {
  assert.deepEqual(validate(base), {});
  const e = validate({ age: 5, heightCm: 50, weightKg: 500 });
  assert.ok(e.age && e.height && e.weight);
});
