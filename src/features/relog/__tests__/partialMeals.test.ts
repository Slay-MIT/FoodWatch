import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LogEntry, Meal } from '../../../types/log';
import { ZERO_NUTRIENTS } from '../../../types/nutrition';
import { mealSignature, quickPicks, relogEntries } from '../quickPicks';

// Partial meals and count-based matching. Synthetic entries only.
const TODAY = '2026-12-21';
const Y = '2026-12-20';
let n = 0;
function one(date: string, meal: Meal, name: string, grams: number, kcalPer100: number): LogEntry {
  n++;
  return {
    id: `e${n}`,
    date,
    time: `${date}T08:${String(n % 60).padStart(2, '0')}:00.000Z`,
    meal,
    title: name,
    items: [{ id: `i${n}`, name, grams, portion: `${grams} g`, per100g: { ...ZERO_NUTRIENTS, calories: kcalPer100 }, source: { kind: 'manual', from: 'custom' }, confidence: 'high' }],
  };
}
const yPick = (yesterday: LogEntry[], today: LogEntry[], meal: Meal = 'breakfast') =>
  quickPicks([{ date: Y, entries: yesterday }], { today: TODAY, meal, loggedToday: today }).find((p) => p.kind === 'yesterday');

test("no overlap: all of yesterday's breakfast", () => {
  const p = yPick([one(Y, 'breakfast', 'Coffee', 100, 50), one(Y, 'breakfast', 'Toast', 100, 150)], [])!;
  assert.equal(p.label, "Yesterday's breakfast");
  assert.equal(p.partial, false);
  assert.equal(Math.round(p.calories), 200);
  assert.deepEqual(p.foods, ['Coffee', 'Toast']);
});

test('partial overlap: only the rest is offered, with exactly its calories', () => {
  const p = yPick([one(Y, 'breakfast', 'Coffee', 100, 50), one(Y, 'breakfast', 'Toast', 100, 150)], [one(TODAY, 'breakfast', 'Coffee', 100, 50)])!;
  assert.equal(p.label, "Rest of yesterday's breakfast");
  assert.deepEqual(p.foods, ['Toast']);
  assert.equal(Math.round(p.calories), 150); // 50 already logged + 150 = yesterday's 200
});

test('full overlap hides the grouped suggestion', () => {
  const y = [one(Y, 'breakfast', 'Coffee', 100, 50), one(Y, 'breakfast', 'Toast', 100, 150)];
  assert.equal(yPick(y, [one(TODAY, 'breakfast', 'Toast', 100, 150), one(TODAY, 'breakfast', 'Coffee', 100, 50)]), undefined);
});

test('two coffees yesterday, one today: one coffee is left', () => {
  const p = yPick([one(Y, 'breakfast', 'Coffee', 250, 2), one(Y, 'breakfast', 'Coffee', 250, 2)], [one(TODAY, 'breakfast', 'Coffee', 250, 2)])!;
  assert.equal(p.label, "Rest of yesterday's breakfast");
  assert.equal(p.entries.length, 1);
});

test("multiple identical items: each of today's entries counts once", () => {
  const egg = () => one(Y, 'breakfast', 'Egg', 50, 155);
  const today = [one(TODAY, 'breakfast', 'Egg', 50, 155), one(TODAY, 'breakfast', 'Egg', 50, 155)];
  assert.equal(yPick([egg(), egg(), egg()], today)!.entries.length, 1);
  assert.equal(yPick([egg(), egg()], today), undefined);
});

test('the same food in another slot does not count', () => {
  const p = yPick([one(Y, 'breakfast', 'Coffee', 250, 2)], [one(TODAY, 'dinner', 'Coffee', 250, 2)])!;
  assert.equal(p.label, "Yesterday's breakfast");
});

test('same name and weight but different nutrition are different foods', () => {
  const p = yPick([one(Y, 'snack', 'Protein bar', 60, 380)], [one(TODAY, 'snack', 'Protein bar', 60, 420)], 'snack')!;
  assert.equal(p.label, "Yesterday's snack");
  assert.notEqual(mealSignature(one(Y, 'snack', 'Protein bar', 60, 380)), mealSignature(one(Y, 'snack', 'Protein bar', 60, 420)));
});

test('5 g rounding boundary: 148 g matches 150 g, 147 g does not', () => {
  const y = [one(Y, 'lunch', 'Rice', 150, 130)];
  assert.equal(yPick(y, [one(TODAY, 'lunch', 'Rice', 148, 130)], 'lunch'), undefined);
  assert.ok(yPick(y, [one(TODAY, 'lunch', 'Rice', 147, 130)], 'lunch'));
});

test('a fully logged meal stays available as a recent pick for a deliberate repeat', () => {
  const picks = quickPicks([{ date: Y, entries: [one(Y, 'breakfast', 'Oats', 80, 380)] }], {
    today: TODAY,
    meal: 'breakfast',
    loggedToday: [one(TODAY, 'breakfast', 'Oats', 80, 380)],
  });
  assert.deepEqual(picks.map((p) => [p.kind, p.label]), [['recent', 'Oats']]);
});

test('logging to an earlier day compares with the day before that one', () => {
  const picks = quickPicks([{ date: '2026-12-09', entries: [one('2026-12-09', 'dinner', 'Soup', 400, 60)] }], { today: '2026-12-10', meal: 'dinner' });
  assert.equal(picks[0].label, "Yesterday's dinner");
});

test('one submission always builds the same entries, filed under the chosen slot', () => {
  const y = [one(Y, 'dinner', 'Pasta', 300, 150), one(Y, 'dinner', 'Salad', 150, 40)];
  const sub = { id: 'sub1', date: TODAY, time: '2026-12-21T12:00:00.000Z' };
  const a = relogEntries({ entries: y }, sub, 'lunch');
  assert.deepEqual(a, relogEntries({ entries: y }, sub, 'lunch'));
  assert.deepEqual(
    a.map((e) => [e.id, e.date, e.meal]),
    [
      ['sub1-0', TODAY, 'lunch'],
      ['sub1-1', TODAY, 'lunch'],
    ],
  );
  assert.equal(new Set(a.flatMap((e) => e.items.map((i) => i.id))).size, 2);
  assert.deepEqual(y.map((e) => e.date), [Y, Y], 'originals unchanged');
});
