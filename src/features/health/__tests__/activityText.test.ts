import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activityText } from '../activityText';
import type { Budget, EnergyReading } from '../budget';
import type { DayReading, HealthState } from '../healthCore';

const on: HealthState = { loaded: true, status: 'on', adjust: true };
const day = (energy: EnergyReading): DayReading => ({ energy, workouts: { status: 'ok', list: [] }, readAt: 0 });
const budget = (adjustment: Budget['adjustment']): Budget => ({ calories: 2500, adjustment });

test('off and unsupported say nothing', () => {
  assert.equal(activityText({ ...on, status: 'off' }, undefined, budget({ kind: 'off' })), null);
  assert.equal(activityText({ ...on, status: 'unsupported' }, undefined, budget({ kind: 'off' })), null);
});

test('missing entitlement is named as this install, not as a denial', () => {
  const s = activityText({ ...on, status: 'no-entitlement' }, undefined, budget({ kind: 'off' }))!;
  assert.match(s, /isn't available in this install/);
  assert.doesNotMatch(s, /denied|permission/i);
});

test('not read yet says nothing rather than guessing', () => {
  assert.equal(activityText(on, undefined, budget({ kind: 'no-energy' })), null);
});

test('no data is neutral and never claims zero is in the goal', () => {
  const s = activityText(on, day({ status: 'no-data' }), budget({ kind: 'no-energy' }))!;
  assert.equal(s, 'No activity data available for this day.');
});

test('a temporary read failure says so', () => {
  assert.match(activityText(on, day({ status: 'error' }), budget({ kind: 'no-energy' }))!, /Couldn't read Apple Health just now/);
});

test('measured zero is shown as a measurement', () => {
  assert.equal(activityText(on, day({ status: 'measured', kcal: 0 }), budget({ kind: 'applied', bonus: 0, baseline: 700 })), '0 kcal active, not more than your goal already allows for');
});

test('applied bonus, adjustment off, and no baseline', () => {
  const m = day({ status: 'measured', kcal: 1100 });
  assert.equal(activityText(on, m, budget({ kind: 'applied', bonus: 400, baseline: 700 })), '1,100 kcal active, +400 added to your budget');
  assert.equal(activityText({ ...on, adjust: false }, m, budget({ kind: 'off' })), '1,100 kcal active');
  assert.match(activityText(on, m, budget({ kind: 'no-baseline', reason: 'manual-goal' }))!, /not adjusted: your goal was set by hand/);
  assert.match(activityText(on, m, budget({ kind: 'no-baseline', reason: 'invalid-profile' }))!, /not adjusted: no usable setup profile/);
});
