import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_GOALS } from '../../../types/log';
import { cleanText, isPlausibleApiKey, parseDayChecked, parseGoals, parseMyFoods, parsePantry } from '../validate';

const item = {
  id: 'i1',
  name: 'Rice',
  grams: 150,
  portion: '1 bowl',
  per100g: { calories: 130, protein: 2.7, carbs: 28, fat: 0.3, fiber: 0.4, sugar: 0, sodium: 1 },
  source: { kind: 'ai' },
  confidence: 'medium',
};
const entry = { id: 'e1', date: '2026-12-20', time: '2026-12-20T08:00:00.000Z', meal: 'lunch', title: 'Lunch', items: [item] };

test('goals: saved values win, bad or missing ones fall back', () => {
  assert.deepEqual(parseGoals(JSON.stringify({ calories: 2000 }), DEFAULT_GOALS), { ...DEFAULT_GOALS, calories: 2000 });
  assert.deepEqual(parseGoals('not json', DEFAULT_GOALS), DEFAULT_GOALS);
  assert.deepEqual(parseGoals(JSON.stringify({ calories: -1 }), DEFAULT_GOALS), DEFAULT_GOALS);
});

test('cleanText drops control characters, trims and caps', () => {
  assert.equal(cleanText('  Dal\u0000 rice\u0007 '), 'Dal rice');
  assert.equal(cleanText('line1\nline2\tx'), 'line1\nline2\tx');
  assert.equal(cleanText('x'.repeat(10), 4), 'xxxx');
});

test('API keys: letters, digits, _ and - only; empty clears', () => {
  assert.equal(isPlausibleApiKey(''), true);
  assert.equal(isPlausibleApiKey('aBc123_-xyzQ'), true);
  assert.equal(isPlausibleApiKey('"aBc123xyzQ"'), false);
  assert.equal(isPlausibleApiKey('abc 123 xyz'), false);
  assert.equal(isPlausibleApiKey('short'), false);
});

test('pantry and My foods keep valid rows and drop broken ones', () => {
  const pantry = [
    { id: 'p1', name: 'Rice', quantity: 500, unit: 'g', per100g: { calories: 130, protein: 2.7, carbs: 28, fat: 0.3, fiber: 0.4 }, tags: ['rice'] },
    { id: 'p2', name: 'Bad', quantity: -1, unit: 'g', per100g: {}, tags: [] },
  ];
  assert.deepEqual(parsePantry(JSON.stringify(pantry)).map((p) => p.id), ['p1']);
  const mine = [
    { id: 'm1', name: 'Bar', per100g: item.per100g, barcode: '4006381333931', from: 'barcode', lastUsed: '2026-12-20' },
    { id: 'm2', name: 'Bad code', per100g: item.per100g, barcode: 'abc', from: 'barcode', lastUsed: '2026-12-20' },
  ];
  assert.deepEqual(parseMyFoods(JSON.stringify(mine)).map((f) => f.id), ['m1']);
  assert.deepEqual(parsePantry('{"not":"a list"}'), []);
});

test('a meal whose photo path is not a local file keeps the meal, without the photo', () => {
  const r = parseDayChecked(JSON.stringify([{ ...entry, photoUri: 'https://evil.example/x.jpg' }]));
  assert.equal(r.entries.length, 1);
  assert.equal(r.entries[0].photoUri, undefined);
  assert.equal(r.damaged, true);
});

test('an item with an unknown source or confidence keeps the meal', () => {
  const r = parseDayChecked(JSON.stringify([{ ...entry, items: [{ ...item, source: { kind: 'claude' }, confidence: 'sure' }] }]));
  assert.equal(r.entries.length, 1);
  assert.deepEqual(r.entries[0].items[0].source, { kind: 'ai' });
  assert.equal(r.entries[0].items[0].confidence, 'low');
});

test('an unknown meal type becomes a snack instead of dropping the meal', () => {
  const r = parseDayChecked(JSON.stringify([{ ...entry, meal: 'brunch' }]));
  assert.equal(r.entries.length, 1);
  assert.equal(r.entries[0].meal, 'snack');
});
