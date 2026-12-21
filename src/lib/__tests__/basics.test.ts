import assert from 'node:assert/strict';
import { test } from 'node:test';
import { grams, kcal } from '../format';
import { utf8Decode, utf8Encode } from '../security/utf8';
import { addNutrients, scaleNutrients, sumNutrients, ZERO_NUTRIENTS } from '../../types/nutrition';
import { dayKey, dayLabel, longDate, shiftDay } from '../dates';

test('nutrients add, scale and sum; missing keys count as 0', () => {
  const a = { ...ZERO_NUTRIENTS, calories: 100, protein: 5 };
  const b = { calories: 50 } as typeof a;
  assert.equal(addNutrients(a, b).calories, 150);
  assert.equal(addNutrients(a, b).protein, 5);
  assert.equal(scaleNutrients(a, 1.5).calories, 150);
  assert.deepEqual(sumNutrients([]), ZERO_NUTRIENTS);
});

test('number formats', () => {
  assert.equal(grams(9.94), '9.9 g');
  assert.equal(grams(12.6), '13 g');
  assert.equal(kcal(0.4), '0');
});

test('UTF-8 round trip, also without TextEncoder', () => {
  const s = 'Dal makhani 🍛 – crème brûlée';
  assert.equal(utf8Decode(utf8Encode(s)), s);
  const g = globalThis as { TextEncoder?: unknown; TextDecoder?: unknown };
  const [te, td] = [g.TextEncoder, g.TextDecoder];
  try {
    g.TextEncoder = undefined;
    g.TextDecoder = undefined;
    assert.equal(utf8Decode(utf8Encode(s)), s);
  } finally {
    g.TextEncoder = te;
    g.TextDecoder = td;
  }
});

test('days: year and leap-day boundaries', () => {
  assert.equal(shiftDay('2026-12-31', 1), '2027-01-01');
  assert.equal(shiftDay('2028-03-01', -1), '2028-02-29');
  assert.equal(dayLabel(dayKey()), 'Today');
  assert.equal(dayLabel(shiftDay(dayKey(), -1)), 'Yesterday');
  assert.equal(longDate(shiftDay(dayKey(), -5)), undefined);
});
