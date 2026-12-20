import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mealForTime, shiftDay } from '../dates';

const at = (h: number, m = 0) => new Date(2026, 11, 20, h, m);

test('meal by clock time follows one rule everywhere', () => {
  assert.equal(mealForTime(at(7)), 'breakfast');
  assert.equal(mealForTime(at(10, 59)), 'breakfast');
  assert.equal(mealForTime(at(11, 30)), 'snack');
  assert.equal(mealForTime(at(12)), 'lunch');
  assert.equal(mealForTime(at(14, 59)), 'lunch');
  assert.equal(mealForTime(at(17)), 'snack');
  assert.equal(mealForTime(at(18, 30)), 'dinner');
  assert.equal(mealForTime(at(23, 29)), 'dinner');
  assert.equal(mealForTime(at(23, 45)), 'snack');
});

test('shiftDay crosses month and year ends', () => {
  assert.equal(shiftDay('2026-12-31', 1), '2027-01-01');
  assert.equal(shiftDay('2026-03-01', -1), '2026-02-28');
});
