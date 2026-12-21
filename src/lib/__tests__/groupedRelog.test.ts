import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import type { LogEntry, Meal } from '../../types/log';
import { ZERO_NUTRIENTS } from '../../types/nutrition';

// The REAL logStore and re-log action against in-memory storage and files with injected
// faults (same stubs as the pantry save tests). Synthetic meals only.
const stubs = path.resolve(__dirname, 'stubs');
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === 'expo-file-system') return { url: pathToFileURL(path.join(stubs, 'expoFileSystem.ts')).href, shortCircuit: true };
    const r = next(spec, ctx);
    if (r.url.replace(/\\/g, '/').endsWith('/lib/security/secureStorage.ts'))
      return { url: pathToFileURL(path.join(stubs, 'fakeSecureStorage.ts')).href, shortCircuit: true };
    return r;
  },
});

const TODAY = '2026-12-21';
const PHOTOS = 'file:///docs/photos/';

async function setup() {
  const { fake } = await import('./stubs/fakeSecureStorage');
  const { fs } = await import('./stubs/expoFileSystem');
  const log = await import('../logStore');
  const { createRelogger, prepareRelog } = await import('../../features/relog/relogAction');
  const { quickPicks } = await import('../../features/relog/quickPicks');
  const { newSubmission } = await import('../submission');
  return { fake, fs, log, createRelogger, prepareRelog, quickPicks, newSubmission };
}

let n = 0;
function entry(date: string, meal: Meal, name: string, kcalPer100: number, grams = 100, photo?: string): LogEntry {
  n++;
  return {
    id: `src-${n}`,
    date,
    time: `${date}T07:${String(n % 60).padStart(2, '0')}:00.000Z`,
    meal,
    title: name,
    photoUri: photo,
    items: [{ id: `src-${n}-0`, name, grams, portion: `${grams} g`, per100g: { ...ZERO_NUTRIENTS, calories: kcalPer100 }, source: { kind: 'manual', from: 'custom' }, confidence: 'high' }],
  };
}

/** Seed storage directly, as an earlier app session would have left it. */
function seed(s: Awaited<ReturnType<typeof setup>>, date: string, entries: LogEntry[]) {
  s.fake.data.set('foodwatch.log.' + date, JSON.stringify(entries));
}
const stored = (s: Awaited<ReturnType<typeof setup>>, date: string): LogEntry[] => JSON.parse(s.fake.data.get('foodwatch.log.' + date) ?? '[]');
const kcalOf = (entries: LogEntry[]) => entries.reduce((t, e) => t + e.items.reduce((m, i) => m + (i.per100g.calories * i.grams) / 100, 0), 0);

// Each test uses its own pair of days, since logStore caches days in memory. Past dates,
// so every save here is also a "log to an earlier day" save.
let dayN = 0;
function freshDays() {
  dayN++;
  const d = (k: number) => `2025-01-${String(k).padStart(2, '0')}`;
  return { yesterday: d(2 * dayN - 1), today: d(2 * dayN) };
}

async function pickFor(s: Awaited<ReturnType<typeof setup>>, yesterday: string, today: string, meal: Meal) {
  return s.quickPicks([{ date: yesterday, entries: stored(s, yesterday) }], { today, meal, loggedToday: stored(s, today) })[0];
}

test('grouped save: rest of yesterday\'s breakfast is one write, ending at yesterday\'s total', async () => {
  const s = await setup();
  const { yesterday, today } = freshDays();
  const coffee = entry(yesterday, 'breakfast', 'Coffee', 50);
  const toast = entry(yesterday, 'breakfast', 'Toast', 150);
  seed(s, yesterday, [coffee, toast]);
  seed(s, today, [{ ...entry(today, 'breakfast', 'Coffee', 50), id: 'today-coffee' }]);
  await s.log.getDayTotals(today);
  const pick = await pickFor(s, yesterday, today, 'breakfast');
  assert.equal(pick.label, "Rest of yesterday's breakfast");
  assert.deepEqual(pick.foods, ['Toast']);
  assert.equal(pick.calories, 150);
  const writes = s.fake.setCalls;
  const r = s.createRelogger(s.log);
  await r.save(s.prepareRelog(pick, today, 'breakfast'));
  assert.equal(s.fake.setCalls - writes, 1, 'one write');
  assert.equal(kcalOf(stored(s, today)), 200);
});

test('rapid repeated taps log the group once', async () => {
  const s = await setup();
  const { yesterday, today } = freshDays();
  seed(s, yesterday, [entry(yesterday, 'lunch', 'Rice', 130, 200), entry(yesterday, 'lunch', 'Dal', 110, 200)]);
  await s.log.getDayTotals(today);
  const pick = await pickFor(s, yesterday, today, 'lunch');
  const r = s.createRelogger(s.log);
  const results = await Promise.all([1, 2, 3].map(() => r.save(s.prepareRelog(pick, today, 'lunch'))));
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal(stored(s, today).length, 2);
});

test('the same submission saved twice is stored once', async () => {
  const s = await setup();
  const { yesterday, today } = freshDays();
  seed(s, yesterday, [entry(yesterday, 'lunch', 'Rice', 130, 200), entry(yesterday, 'lunch', 'Dal', 110, 200)]);
  const pick = await pickFor(s, yesterday, today, 'lunch');
  const attempt = s.prepareRelog(pick, today, 'lunch');
  const r = s.createRelogger(s.log);
  await r.save(attempt);
  await r.save(attempt);
  assert.equal(stored(s, today).length, 2);
});

test('failed grouped save stores nothing and leaves no photo copies', async () => {
  const s = await setup();
  const { yesterday, today } = freshDays();
  s.fs.reset();
  const a = entry(yesterday, 'dinner', 'Pasta', 150, 300, `${PHOTOS}y-a.jpg`);
  const b = entry(yesterday, 'dinner', 'Salad', 40, 150, `${PHOTOS}y-b.jpg`);
  s.fs.files.add(a.photoUri!).add(b.photoUri!);
  seed(s, yesterday, [a, b]);
  seed(s, today, []);
  const pick = await pickFor(s, yesterday, today, 'dinner');
  s.fake.setFault = 'before';
  await assert.rejects(s.createRelogger(s.log).save(s.prepareRelog(pick, today, 'dinner')), /write failed/);
  s.fake.setFault = null;
  assert.equal(stored(s, today).length, 0);
  assert.deepEqual([...s.fs.files].sort(), [a.photoUri, b.photoUri].sort(), 'only the originals remain');
});

test('uncertain grouped save, then retry: stored once, photos copied once', async () => {
  const s = await setup();
  const { yesterday, today } = freshDays();
  s.fs.reset();
  const a = entry(yesterday, 'dinner', 'Pasta', 150, 300, `${PHOTOS}u-a.jpg`);
  const b = entry(yesterday, 'dinner', 'Salad', 40, 150, `${PHOTOS}u-b.jpg`);
  s.fs.files.add(a.photoUri!).add(b.photoUri!);
  seed(s, yesterday, [a, b]);
  seed(s, today, []);
  await s.log.getDayTotals(today); // the day is already loaded on screen; only the read-back below fails
  const pick = await pickFor(s, yesterday, today, 'dinner');
  const attempt = s.prepareRelog(pick, today, 'dinner');
  const r = s.createRelogger(s.log);
  s.fake.setFault = 'after'; // stored, then the acknowledgement is lost
  s.fake.getFault = true; // and reading it back fails too, so the outcome is truly unknown
  await assert.rejects(r.save(attempt));
  s.fake.setFault = null;
  s.fake.getFault = false;
  assert.equal(stored(s, today).length, 2, 'the first try landed');
  assert.equal(s.fs.copies, 2);
  await r.save(attempt); // "Try again" with the same Submission
  const after = stored(s, today);
  assert.equal(after.length, 2, 'not added twice');
  assert.equal(s.fs.copies, 2, 'photos not copied again');
  assert.ok(after.every((e) => e.photoUri && s.fs.files.has(e.photoUri)), 'kept copies are the ones stored');
});

test('grouped undo removes exactly the re-logged entries, not identical existing ones', async () => {
  const s = await setup();
  const { yesterday, today } = freshDays();
  s.fs.reset();
  const coffee = entry(yesterday, 'breakfast', 'Coffee', 50, 100, `${PHOTOS}c.jpg`);
  s.fs.files.add(coffee.photoUri!);
  seed(s, yesterday, [coffee, entry(yesterday, 'breakfast', 'Coffee', 50)]);
  // Today already has an identical-looking coffee, logged by hand.
  const own = { ...entry(today, 'breakfast', 'Coffee', 50), id: 'mine' };
  seed(s, today, [own]);
  await s.log.getDayTotals(today);
  const pick = await pickFor(s, yesterday, today, 'breakfast');
  assert.equal(pick.entries.length, 1, 'one of the two coffees is still to log');
  const r = s.createRelogger(s.log);
  const saved = (await r.save(s.prepareRelog(pick, today, 'breakfast')))!;
  assert.equal(stored(s, today).length, 2);
  await r.undo(saved);
  assert.deepEqual(stored(s, today).map((e) => e.id), ['mine']);
  assert.ok(s.fs.files.has(coffee.photoUri!), "yesterday's photo is untouched");
  assert.deepEqual(stored(s, yesterday).length, 2, 'yesterday unaffected');
});

test('failed undo rejects and leaves the entries stored', async () => {
  const s = await setup();
  const { yesterday, today } = freshDays();
  seed(s, yesterday, [entry(yesterday, 'snack', 'Apple', 52, 180), entry(yesterday, 'snack', 'Nuts', 600, 30)]);
  seed(s, today, []);
  const pick = await pickFor(s, yesterday, today, 'snack');
  const r = s.createRelogger(s.log);
  const saved = (await r.save(s.prepareRelog(pick, today, 'snack')))!;
  s.fake.setFault = 'before';
  await assert.rejects(r.undo(saved), /write failed/);
  s.fake.setFault = null;
  assert.equal(stored(s, today).length, 2, 'all still stored, as the message says');
  assert.equal((await s.log.getDayTotals(today)).calories, kcalOf(stored(s, today)), 'screen matches storage');
});

test('each copy owns its photo: deleting one meal keeps the other\'s photo', async () => {
  const s = await setup();
  const { yesterday, today } = freshDays();
  s.fs.reset();
  const a = entry(yesterday, 'lunch', 'Wrap', 220, 200, `${PHOTOS}own.jpg`);
  s.fs.files.add(a.photoUri!);
  seed(s, yesterday, [a]);
  seed(s, today, []);
  const pick = await pickFor(s, yesterday, today, 'lunch');
  const [copy] = (await s.createRelogger(s.log).save(s.prepareRelog(pick, today, 'lunch')))!;
  assert.notEqual(copy.photoUri, a.photoUri);
  await s.log.deleteEntries(today, [copy.id]);
  assert.ok(s.fs.files.has(a.photoUri!), 'original kept');
  assert.equal(s.fs.files.has(copy.photoUri!), false, 'copy removed with its meal');
});

test('logging to a past day goes to that day only', async () => {
  const s = await setup();
  const { yesterday, today } = freshDays();
  seed(s, yesterday, [entry(yesterday, 'dinner', 'Soup', 60, 400)]);
  seed(s, today, []);
  const pick = await pickFor(s, yesterday, today, 'dinner');
  const attempt = s.prepareRelog(pick, today, 'dinner', s.newSubmission(today, new Date(2026, 11, 21, 9)));
  const [saved] = (await s.createRelogger(s.log).save(attempt))!;
  assert.equal(saved.date, today);
  assert.equal(stored(s, today).length, 1);
  const elsewhere = [...s.fake.data.keys()].filter((k) => k !== 'foodwatch.log.' + today && (s.fake.data.get(k) ?? '').includes(saved.id));
  assert.deepEqual(elsewhere, [], 'no other day got it');
  assert.notEqual(today, TODAY);
});

test('a group whose photo copy fails is saved without sharing the original file', async () => {
  const s = await setup();
  const { yesterday, today } = freshDays();
  s.fs.reset();
  const a = entry(yesterday, 'lunch', 'Bowl', 150, 300, `${PHOTOS}fail.jpg`);
  s.fs.files.add(a.photoUri!);
  seed(s, yesterday, [a]);
  seed(s, today, []);
  const pick = await pickFor(s, yesterday, today, 'lunch');
  const { File } = await import('./stubs/expoFileSystem');
  const orig = File.prototype.copySync;
  File.prototype.copySync = () => {
    throw new Error('disk full');
  };
  try {
    const [saved] = (await s.createRelogger(s.log).save(s.prepareRelog(pick, today, 'lunch')))!;
    assert.equal(saved.photoUri, undefined);
  } finally {
    File.prototype.copySync = orig;
  }
  assert.equal(s.fs.files.size, 1, 'nothing leaked');
});

// ---- uncertain Undo ----
async function undoSetup(photos: boolean) {
  const s = await setup();
  const { yesterday, today } = freshDays();
  s.fs.reset();
  const a = entry(yesterday, 'snack', 'Apple', 52, 180, photos ? `${PHOTOS}src-a.jpg` : undefined);
  const b = entry(yesterday, 'snack', 'Nuts', 600, 30, photos ? `${PHOTOS}src-b.jpg` : undefined);
  if (photos) s.fs.files.add(a.photoUri!).add(b.photoUri!);
  seed(s, yesterday, [a, b]);
  const own = { ...entry(today, 'breakfast', 'Toast', 80, 100, `${PHOTOS}mine.jpg`), id: 'mine' };
  s.fs.files.add(own.photoUri!);
  seed(s, today, [own]);
  await s.log.getDayTotals(today);
  const pick = await pickFor(s, yesterday, today, 'snack');
  const r = s.createRelogger(s.log);
  const saved = (await r.save(s.prepareRelog(pick, today, 'snack')))!;
  assert.equal(saved.length, 2);
  return { s, r, saved, yesterday, today, own, a, b };
}

test('uncertain Undo that landed: reported unknown, then settled as removed; its photos cleaned, others kept', async () => {
  const { s, r, saved, today, own, a, b } = await undoSetup(true);
  const copies = saved.map((e) => e.photoUri!);
  assert.ok(copies.every((u) => s.fs.files.has(u)));
  s.fake.setFault = 'after';
  s.fake.getFault = true;
  assert.equal(await r.undo(saved), 'unknown'); // not "still in your log"
  s.fake.setFault = null;
  s.fake.getFault = false;
  assert.deepEqual(stored(s, today).map((e) => e.id), ['mine'], 'the delete actually landed');
  assert.ok(copies.every((u) => s.fs.files.has(u)), 'photos not removed before the day is re-read');
  assert.equal(await r.settleUndo(saved), 'removed');
  assert.ok(copies.every((u) => !s.fs.files.has(u)), 'photos of the removed meals are cleaned up');
  assert.ok(s.fs.files.has(own.photoUri!) && s.fs.files.has(a.photoUri!) && s.fs.files.has(b.photoUri!), 'unrelated photos untouched');
  assert.deepEqual(stored(s, today).map((e) => e.id), ['mine']);
});

test('uncertain Undo that did not land: entries and photos stay, settle removes exactly them once', async () => {
  const { s, r, saved, today } = await undoSetup(true);
  const copies = saved.map((e) => e.photoUri!);
  s.fake.setFault = 'before';
  s.fake.getFault = true;
  assert.equal(await r.undo(saved), 'unknown');
  s.fake.setFault = null;
  s.fake.getFault = false;
  assert.equal(stored(s, today).length, 3, 'nothing was removed');
  await assert.doesNotReject(s.log.findEntry(today, saved[0].id));
  assert.ok(copies.every((u) => s.fs.files.has(u)), 'still referenced: photos kept');
  assert.equal(await r.settleUndo(saved), 'removed');
  assert.deepEqual(stored(s, today).map((e) => e.id), ['mine']);
  assert.ok(copies.every((u) => !s.fs.files.has(u)));
});

test('settling an Undo needs readable storage and is repeatable after reconciliation', async () => {
  const { s, r, saved, today } = await undoSetup(false);
  s.fake.setFault = 'after';
  s.fake.getFault = true;
  assert.equal(await r.undo(saved), 'unknown');
  await assert.rejects(r.settleUndo(saved), /read failed/); // unreadable: never assumed empty or present
  s.fake.setFault = null;
  s.fake.getFault = false;
  assert.equal(await r.settleUndo(saved), 'removed');
  assert.equal(await r.settleUndo(saved), 'removed'); // repeated after reconciliation: nothing more happens
  assert.equal(await r.undo(saved), 'removed');
  assert.deepEqual(stored(s, today).map((e) => e.id), ['mine'], 'the unrelated entry survives every repeat');
});

test('confirmed Undo success and confirmed failure stay distinguishable from unknown', async () => {
  const { s, r, saved, today } = await undoSetup(false);
  s.fake.setFault = 'before'; // read-back works: a confirmed failure
  await assert.rejects(r.undo(saved), /write failed/);
  s.fake.setFault = null;
  assert.equal(stored(s, today).length, 3);
  assert.equal(await r.undo(saved), 'removed');
  assert.equal(stored(s, today).length, 1);
});
