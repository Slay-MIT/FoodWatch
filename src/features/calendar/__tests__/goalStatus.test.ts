import { test } from 'node:test';
import assert from 'node:assert/strict';
import { currentStreak, dayStatus, daysInMonth, monthGrid, shiftMonth, type DayStatus } from '../goalStatus';
import { DEFAULT_GOALS } from '../../../types/log';
import { ZERO_NUTRIENTS } from '../../../types/nutrition';

const goals = { ...DEFAULT_GOALS, calories: 2000, protein: 100 };
const day = (calories: number, protein = 100) => ({ ...ZERO_NUTRIENTS, calories, protein });

test('nothing logged is empty, not missed', () => {
  assert.equal(dayStatus(day(0, 0), goals, false), 'empty');
});

test('maintain: within 10% and enough protein is met', () => {
  assert.equal(dayStatus(day(2000), goals, true), 'met');
  assert.equal(dayStatus(day(1800), goals, true), 'met');
  assert.equal(dayStatus(day(2200), goals, true), 'met');
});

test('calories on target but protein short is close', () => {
  assert.equal(dayStatus(day(2000, 60), goals, true), 'close');
});

test('maintain: 10-20% off is close, more is missed', () => {
  assert.equal(dayStatus(day(1700), goals, true), 'close');
  assert.equal(dayStatus(day(2350), goals, true), 'close');
  assert.equal(dayStatus(day(2600), goals, true), 'missed');
  assert.equal(dayStatus(day(900), goals, true), 'missed');
});

test('losing forgives eating less, gaining forgives eating more', () => {
  assert.equal(dayStatus(day(1600), goals, true, 'lose'), 'met');
  assert.equal(dayStatus(day(2200), goals, true, 'lose'), 'close');
  assert.equal(dayStatus(day(2250), goals, true, 'gain'), 'met');
  assert.equal(dayStatus(day(1800), goals, true, 'gain'), 'close');
});

test('month helpers', () => {
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
  assert.equal(daysInMonth('2028-02').length, 29);
  // December 2026 starts on a Tuesday.
  const sun = monthGrid('2026-12', 0);
  assert.deepEqual(sun[0].slice(0, 3), [null, null, '2026-12-01']);
  const mon = monthGrid('2026-12', 1);
  assert.deepEqual(mon[0].slice(0, 2), [null, '2026-12-01']);
  for (const w of sun) assert.equal(w.length, 7);
  assert.equal(sun.flat().filter(Boolean).length, 31);
});

test('streak counts back from today and skips an unfinished today', () => {
  const s: Record<string, DayStatus> = { d5: 'close', d4: 'met', d3: 'met', d2: 'missed', d1: 'met' };
  const prev = (d: string) => `d${Number(d.slice(1)) - 1}`;
  assert.equal(currentStreak((d) => s[d], 'd5', prev), 2);
  s.d5 = 'met';
  assert.equal(currentStreak((d) => s[d], 'd5', prev), 3);
});
