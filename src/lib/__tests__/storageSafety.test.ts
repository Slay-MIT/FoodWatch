import assert from 'node:assert/strict';
import { test } from 'node:test';
import { relocatePhotoUri } from '../photoPath';
import { listLosesItems, parseDayChecked } from '../security/validate';
import { serialQueue } from '../serialQueue';

const item = (over: Record<string, unknown> = {}) => ({
  id: 'i1',
  name: 'Rice',
  grams: 150,
  portion: '1 bowl',
  per100g: { calories: 130, protein: 2.7, carbs: 28, fat: 0.3, fiber: 0.4, sugar: 0, sodium: 1 },
  source: { kind: 'ai' },
  confidence: 'medium',
  ...over,
});
const entry = (over: Record<string, unknown> = {}) => ({
  id: 'e1',
  date: '2026-12-20',
  time: '2026-12-20T08:00:00.000Z',
  meal: 'lunch',
  title: 'Lunch',
  items: [item()],
  ...over,
});

test('a clean day parses unchanged and is not marked damaged', () => {
  const r = parseDayChecked(JSON.stringify([entry()]));
  assert.equal(r.entries.length, 1);
  assert.equal(r.damaged, false);
  assert.equal(r.entries[0].items[0].grams, 150);
});

test('out-of-range grams are clamped instead of dropping the meal', () => {
  const r = parseDayChecked(JSON.stringify([entry({ items: [item({ grams: 5_000_000 })] })]));
  assert.equal(r.entries.length, 1);
  assert.equal(r.damaged, true);
  assert.equal(r.entries[0].items[0].grams, 100_000);
});

test('missing grams (NaN saved as null) keep the meal and flag the item', () => {
  const r = parseDayChecked(JSON.stringify([entry({ items: [item({ grams: null })] })]));
  assert.equal(r.entries.length, 1);
  assert.equal(r.entries[0].items[0].grams, 0);
  assert.equal(r.entries[0].items[0].confidence, 'low');
});

test('a long title and name are cut, not dropped', () => {
  const r = parseDayChecked(JSON.stringify([entry({ title: 'x'.repeat(500), items: [item({ name: 'y'.repeat(300) })] })]));
  assert.equal(r.entries.length, 1);
  assert.equal(r.entries[0].title.length, 200);
  assert.equal(r.entries[0].items[0].name.length, 200);
});

test('negative and missing nutrients become 0', () => {
  const r = parseDayChecked(JSON.stringify([entry({ items: [item({ per100g: { calories: -5, protein: 3 } })] })]));
  assert.equal(r.entries.length, 1);
  assert.deepEqual(r.entries[0].items[0].per100g, { calories: 0, protein: 3, carbs: 0, fat: 0, fiber: 0, sugar: 0, sodium: 0 });
});

test('an entry beyond repair is dropped and the day is marked damaged', () => {
  const r = parseDayChecked(JSON.stringify([entry(), { nonsense: true }]));
  assert.equal(r.entries.length, 1);
  assert.equal(r.damaged, true);
});

test('bad JSON is marked damaged', () => {
  assert.equal(parseDayChecked('{not json').damaged, true);
});

test('listLosesItems spots dropped items and bad JSON', () => {
  assert.equal(listLosesItems('[1,2,3]', 3), false);
  assert.equal(listLosesItems('[1,2,3]', 2), true);
  assert.equal(listLosesItems('oops', 0), true);
});

test('photo paths move to the current app folder after a reinstall', () => {
  const old = 'file:///var/mobile/Containers/Data/Application/OLD-UUID/Documents/photos/abc.jpg';
  const docs = 'file:///var/mobile/Containers/Data/Application/NEW-UUID/Documents/';
  assert.equal(relocatePhotoUri(old, docs), `${docs}photos/abc.jpg`);
  assert.equal(relocatePhotoUri(old, docs.slice(0, -1)), `${docs}photos/abc.jpg`);
});

test('photos outside the app photos folder are left alone', () => {
  const tmp = 'file:///var/mobile/Containers/Data/Application/X/Library/Caches/ImagePicker/1.jpg';
  assert.equal(relocatePhotoUri(tmp, 'file:///docs/'), tmp);
});

test('serialQueue runs same-key tasks in order, so no change is lost', async () => {
  const run = serialQueue();
  let list: string[] = [];
  const add = (x: string, ms: number) =>
    run('day', async () => {
      const start = list;
      await new Promise((r) => setTimeout(r, ms));
      list = [...start, x];
    });
  await Promise.all([add('a', 20), add('b', 0), add('c', 5)]);
  assert.deepEqual(list, ['a', 'b', 'c']);
});

test('serialQueue keeps going after a failed task', async () => {
  const run = serialQueue();
  const failed = run('k', async () => {
    throw new Error('boom');
  });
  const ok = run('k', async () => 42);
  await assert.rejects(failed);
  assert.equal(await ok, 42);
});
