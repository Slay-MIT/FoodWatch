import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changeFrom, countedDays, macroShare, niceAxis, periodDays, shiftPeriod, summarize, type DayPoint } from '../trends';
import { ZERO_NUTRIENTS } from '../../../types/nutrition';

const pt = (day: string, calories: number, protein = 0, logged = true): DayPoint => ({
  day,
  totals: { ...ZERO_NUTRIENTS, calories, protein },
  logged,
});

test('a week is the 7 days ending on the anchor, across a month boundary', () => {
  const w = periodDays('week', '2027-01-02');
  assert.equal(w.length, 7);
  assert.equal(w[0], '2026-12-27');
  assert.equal(w[6], '2027-01-02');
});

test('a month is the calendar month', () => {
  const m = periodDays('month', '2026-02-14');
  assert.equal(m.length, 28);
  assert.equal(m[0], '2026-02-01');
  assert.equal(m[27], '2026-02-28');
});

test('shifting periods', () => {
  assert.equal(shiftPeriod('week', '2026-12-20', -1), '2026-12-13');
  assert.equal(shiftPeriod('month', '2026-12-20', 1), '2027-01-01');
  assert.equal(shiftPeriod('month', '2026-01-31', -1), '2025-12-01');
});

test('averages skip empty days and an unfinished today', () => {
  const today = '2026-12-20';
  const points = [pt('2026-12-18', 2000, 100), pt('2026-12-19', 0, 0, false), pt('2026-12-20', 500, 20)];
  assert.deepEqual(countedDays(points, today).map((p) => p.day), ['2026-12-18']);
  const s = summarize(points, today);
  assert.equal(s.days, 1);
  assert.equal(s.avg.calories, 2000);
  assert.equal(s.avg.protein, 100);
});

test('today counts when it is the only logged day', () => {
  const s = summarize([pt('2026-12-20', 800)], '2026-12-20');
  assert.equal(s.days, 1);
  assert.equal(s.avg.calories, 800);
});

test('future days never count', () => {
  const s = summarize([pt('2026-12-18', 1000), pt('2026-12-22', 3000)], '2026-12-20');
  assert.equal(s.days, 1);
  assert.equal(s.avg.calories, 1000);
});

test('high and low days', () => {
  const s = summarize([pt('2026-12-15', 1800), pt('2026-12-16', 2500), pt('2026-12-17', 1500)], '2026-12-20');
  assert.equal(s.high.calories?.day, '2026-12-16');
  assert.equal(s.low.calories?.day, '2026-12-17');
  assert.equal(Math.round(s.avg.calories), 1933);
});

test('nothing logged gives zero averages', () => {
  const s = summarize([], '2026-12-20');
  assert.equal(s.days, 0);
  assert.equal(s.avg.calories, 0);
  assert.equal(s.high.calories, undefined);
});

test('macro share uses 4/4/9 kcal per gram', () => {
  const s = macroShare({ protein: 100, carbs: 200, fat: 400 / 9 });
  assert.ok(Math.abs(s.protein - 0.25) < 1e-9);
  assert.ok(Math.abs(s.carbs - 0.5) < 1e-9);
  assert.ok(Math.abs(s.fat - 0.25) < 1e-9);
  assert.deepEqual(macroShare({ protein: 0, carbs: 0, fat: 0 }), { protein: 0, carbs: 0, fat: 0 });
});

test('change from previous period needs both periods logged', () => {
  const a = summarize([pt('2026-12-15', 2000)], '2026-12-20');
  const b = summarize([pt('2026-12-08', 1800)], '2026-12-20');
  assert.equal(changeFrom(a, b, 'calories'), 200);
  assert.equal(changeFrom(a, summarize([], '2026-12-20'), 'calories'), undefined);
  // Only a half-eaten today this period: no comparison yet.
  assert.equal(changeFrom(summarize([pt('2026-12-20', 600)], '2026-12-20'), b, 'calories'), undefined);
});

test('nice axis covers the max with round ticks', () => {
  assert.deepEqual(niceAxis(2340), { top: 3000, step: 1000, ticks: [0, 1000, 2000, 3000] });
  const a = niceAxis(2340);
  assert.ok(a.top >= 2340);
  assert.equal(a.ticks[0], 0);
  assert.equal(a.ticks[a.ticks.length - 1], a.top);
  assert.ok(a.ticks.length >= 2 && a.ticks.length <= 6);
  const b = niceAxis(0);
  assert.ok(b.top > 0);
  const c = niceAxis(140);
  assert.ok(c.top >= 140 && c.ticks.every((v) => v % c.step === 0));
});
