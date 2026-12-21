import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LogEntry, Meal } from '../../../types/log';
import { ZERO_NUTRIENTS } from '../../../types/nutrition';
import { mealSignature, quickPicks, type DayLog } from '../quickPicks';

let n = 0;
function entry(date: string, meal: Meal, title: string, foods: [string, number, number][]): LogEntry {
  n++;
  return {
    id: `e${n}`,
    date,
    time: `${date}T0${n % 10}:00:00.000Z`,
    meal,
    title,
    items: foods.map(([name, grams, kcalPer100], i) => ({
      id: `i${n}-${i}`,
      name,
      grams,
      portion: `${grams} g`,
      per100g: { ...ZERO_NUTRIENTS, calories: kcalPer100 },
      source: { kind: 'manual', from: 'custom' },
      confidence: 'high',
    })),
  };
}

const oats = (date: string, meal: Meal = 'breakfast') => entry(date, meal, 'Oats', [['Oats', 80, 380], ['Milk', 200, 60]]);
const TODAY = '2026-12-21';

test('same foods in about the same amounts count as one meal', () => {
  const a = entry(TODAY, 'lunch', 'Rice bowl', [['Rice', 148, 130], ['Dal', 200, 110]]);
  const b = entry(TODAY, 'lunch', 'rice and dal', [['dal ', 201, 110], ['RICE', 150, 130]]);
  const c = entry(TODAY, 'lunch', 'Rice bowl', [['Rice', 250, 130], ['Dal', 200, 110]]);
  assert.equal(mealSignature(a), mealSignature(b));
  assert.notEqual(mealSignature(a), mealSignature(c));
});

test("yesterday's meal for this slot comes first, with all its entries and total calories", () => {
  const y1 = oats('2026-12-20');
  const y2 = entry('2026-12-20', 'breakfast', 'Coffee', [['Coffee', 250, 2]]);
  const picks = quickPicks([{ date: '2026-12-20', entries: [y1, y2, entry('2026-12-20', 'dinner', 'Pasta', [['Pasta', 300, 150]])] }], {
    today: TODAY,
    meal: 'breakfast',
  });
  assert.equal(picks[0].kind, 'yesterday');
  assert.equal(picks[0].label, "Yesterday's breakfast");
  assert.deepEqual(picks[0].entries.map((e) => e.id), [y1.id, y2.id]);
  assert.equal(Math.round(picks[0].calories), Math.round(0.8 * 380 + 2 * 60 + 2.5 * 2));
});

test("yesterday's meal is not offered once it's logged today", () => {
  const picks = quickPicks([{ date: '2026-12-20', entries: [oats('2026-12-20')] }], {
    today: TODAY,
    meal: 'breakfast',
    loggedToday: [oats(TODAY)],
  });
  assert.equal(picks.find((p) => p.kind === 'yesterday'), undefined);
});

test('a single meal from yesterday is not repeated as a recent pick', () => {
  const picks = quickPicks([{ date: '2026-12-20', entries: [oats('2026-12-20')] }], { today: TODAY, meal: 'breakfast' });
  assert.equal(picks.length, 1);
});

test('frequent meals in this slot rank above one-offs and other slots', () => {
  const history: DayLog[] = [
    { date: '2026-12-15', entries: [oats('2026-12-15'), entry('2026-12-15', 'dinner', 'Curry', [['Curry', 400, 120]])] },
    { date: '2026-12-16', entries: [oats('2026-12-16'), entry('2026-12-16', 'dinner', 'Curry', [['Curry', 400, 120]])] },
    { date: '2026-12-18', entries: [entry('2026-12-18', 'breakfast', 'Toast', [['Toast', 60, 260]])] },
  ];
  const breakfast = quickPicks(history, { today: TODAY, meal: 'breakfast' }).map((p) => p.label);
  assert.deepEqual(breakfast, ['Oats', 'Toast', 'Curry']);
  const dinner = quickPicks(history, { today: TODAY, meal: 'dinner' }).map((p) => p.label);
  assert.equal(dinner[0], 'Curry');
});

test('the newest copy of a repeated meal is the one re-logged', () => {
  const old = oats('2026-12-10');
  const recent = oats('2026-12-17');
  const picks = quickPicks(
    [
      { date: '2026-12-17', entries: [recent] },
      { date: '2026-12-10', entries: [old] },
    ],
    { today: TODAY, meal: 'lunch' },
  );
  assert.equal(picks[0].entries[0].id, recent.id);
});

test('ignores today, future days, old days and empty meals, and respects the limit', () => {
  const history: DayLog[] = [
    { date: TODAY, entries: [entry(TODAY, 'lunch', 'Today meal', [['A', 100, 100]])] },
    { date: '2026-12-22', entries: [entry('2026-12-22', 'lunch', 'Future', [['B', 100, 100]])] },
    { date: '2026-11-01', entries: [entry('2026-11-01', 'lunch', 'Ancient', [['C', 100, 100]])] },
    { date: '2026-12-19', entries: [{ ...entry('2026-12-19', 'lunch', 'Empty', []) }] },
    {
      date: '2026-12-18',
      entries: Array.from({ length: 10 }, (_, i) => entry('2026-12-18', 'snack', `Snack ${i}`, [[`S${i}`, 50, 400]])),
    },
  ];
  const picks = quickPicks(history, { today: TODAY, meal: 'lunch', limit: 4 });
  assert.equal(picks.length, 4);
  assert.ok(picks.every((p) => p.label.startsWith('Snack')));
});
