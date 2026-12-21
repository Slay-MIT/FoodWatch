import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bmr, type Profile } from '../../onboarding/goals';
import { activityBonus, activityLabel, dayRange, DEFAULT_EXPECTED_ACTIVE_KCAL, expectedActiveKcal } from '../budget';

const profile = (activity: Profile['activity']): Profile => ({
  sex: 'male',
  age: 28,
  heightCm: 178,
  weightKg: 75,
  activity,
  goal: 'maintain',
  units: 'metric',
});

test('the goal already covers the activity level chosen in setup', () => {
  const rest = bmr(profile('moderate'));
  assert.equal(expectedActiveKcal(profile('moderate')), Math.round(rest * 0.45));
  assert.equal(expectedActiveKcal(profile('sedentary')), Math.round(rest * 0.1));
  assert.ok(expectedActiveKcal(profile('very')) > expectedActiveKcal(profile('light')));
});

test('without a profile a fixed everyday amount is assumed', () => {
  assert.equal(expectedActiveKcal(null), DEFAULT_EXPECTED_ACTIVE_KCAL);
  assert.equal(activityBonus(DEFAULT_EXPECTED_ACTIVE_KCAL + 250, null), 250);
});

test('only activity beyond the usual is added, and a quiet day never lowers the budget', () => {
  const p = profile('light');
  const usual = expectedActiveKcal(p);
  assert.equal(activityBonus(usual + 320, p), 320);
  assert.equal(activityBonus(usual, p), 0);
  assert.equal(activityBonus(usual - 200, p), 0);
  assert.equal(activityBonus(0, p), 0);
});

test('bad readings add nothing', () => {
  assert.equal(activityBonus(Number.NaN, null), 0);
  assert.equal(activityBonus(-50, null), 0);
  assert.equal(activityBonus(Number.POSITIVE_INFINITY, null), 0);
});

test('activity names read like words', () => {
  assert.equal(activityLabel('traditionalStrengthTraining'), 'Strength training');
  assert.equal(activityLabel('highIntensityIntervalTraining'), 'HIIT');
  assert.equal(activityLabel('stairClimbing'), 'Stair climbing');
  assert.equal(activityLabel('running'), 'Running');
  assert.equal(activityLabel(undefined), 'Workout');
});

test('a day is local midnight to the next midnight', () => {
  const { start, end } = dayRange('2026-12-21');
  assert.equal(start.getDate(), 21);
  assert.equal(start.getHours(), 0);
  assert.equal(end.getDate(), 22);
  assert.equal(end.getTime() - start.getTime() >= 23 * 3600_000, true);
});
