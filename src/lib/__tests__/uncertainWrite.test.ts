import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { itemNutrients } from '../itemNutrition';
import path from 'node:path';

// Run the REAL logStore / pantryStore / mealLogger against an in-memory storage with injected faults.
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

const DAY = '2026-12-21';
const OTHER = '2026-12-20';
let seq = 0;
/** A Submission on `date` (ids are unique per call unless given). */
const S = (date: string, id = `t-${seq++}`) => ({ id, date, time: `${date}T12:00:00.000Z` });
const facts = (calories: number) => ({ calories, protein: 0, carbs: 0, fat: 0, fiber: 0 });

async function setup() {
  const { fake } = await import('./stubs/fakeSecureStorage');
  const log = await import('../logStore');
  const pantry = await import('../../features/pantry/pantryStore');
  const { createMealLogger } = await import('../../features/pantry/mealLogger');
  const { UncertainWriteError } = await import('../ambiguousWrite');
  const { logMeal, getDayTotals } = log;
  const draft = await import('../draftSave');
  const sub = await import('../submission');
  const files = await import('./stubs/expoFileSystem');
  return { fake, draft, sub, files, log, pantry, createMealLogger, UncertainWriteError, logMeal, getDayTotals };
}
const stored = async (s: Awaited<ReturnType<typeof setup>>, day: string) => {
  const raw = s.fake.data.get('foodwatch.log.' + day);
  const entries = raw ? (JSON.parse(raw) as { items: Parameters<typeof itemNutrients>[0][] }[]) : [];
  return entries.reduce((n, e) => n + e.items.reduce((m, i) => m + itemNutrients(i).calories, 0), 0);
};

test('exact sequence: uncertain Rice save, then unrelated meal, loses nothing', async () => {
  const s = await setup();
  s.fake.reset();
  await s.logMeal('Base', facts(1000), 'lunch', S(DAY)); // day = 1000
  assert.equal(await stored(s, DAY), 1000);

  s.fake.setFault = 'after'; // persists, then throws
  s.fake.getFault = true; // verification read also throws
  await assert.rejects(s.logMeal('Rice', facts(500), 'lunch', S(DAY, 'op-rice')), s.UncertainWriteError);
  assert.equal(await stored(s, DAY), 1500, 'storage has the rice meal');
  assert.equal(await s.getDayTotals(DAY).then((t) => t.calories), 1000, 'cache is stale');

  // storage still unreadable: a mutation must be refused, not written from the stale cache
  s.fake.setFault = null;
  await assert.rejects(s.logMeal('Snack', facts(100), 'snack', S(DAY)), /read failed/);
  assert.equal(await stored(s, DAY), 1500);

  s.fake.getFault = false; // storage healthy again
  await s.logMeal('Snack', facts(100), 'snack', S(DAY));
  assert.equal(await stored(s, DAY), 1600);
  assert.equal((await s.getDayTotals(DAY)).calories, 1600);
});

test('retry of the original uncertain save after it landed does not duplicate', async () => {
  const s = await setup();
  s.fake.reset();
  await s.logMeal('Base', facts(1000), 'lunch', S(DAY.replace('21', '19')));
  const day = '2026-12-19';
  s.fake.setFault = 'after';
  s.fake.getFault = true;
  await assert.rejects(s.logMeal('Rice', facts(500), 'lunch', S(day, 'op-1')), s.UncertainWriteError);
  s.fake.setFault = null;
  s.fake.getFault = false;
  const again = await s.logMeal('Rice', facts(500), 'lunch', S(day, 'op-1'));
  assert.equal(again.id, 'op-1');
  assert.equal(await stored(s, day), 1500);
});

test('retry when the uncertain save did NOT land saves it once', async () => {
  const s = await setup();
  s.fake.reset();
  const day = '2026-12-18';
  await s.getDayTotals(day); // load before faults start
  s.fake.setFault = 'before';
  s.fake.getFault = true;
  await assert.rejects(s.logMeal('Rice', facts(500), 'lunch', S(day, 'op-2')), s.UncertainWriteError);
  s.fake.setFault = null;
  s.fake.getFault = false;
  await s.logMeal('Rice', facts(500), 'lunch', S(day, 'op-2'));
  await s.logMeal('Rice', facts(500), 'lunch', S(day, 'op-2')); // same id again: idempotent
  assert.equal(await stored(s, day), 500);
});

test('confirmed failure and confirmed (read-back) success are not treated as uncertain', async () => {
  const s = await setup();
  s.fake.reset();
  const day = '2026-12-17';
  s.fake.setFault = 'before';
  await assert.rejects(s.logMeal('A', facts(100), 'snack', S(day)), /write failed/); // read-back works => confirmed failure
  s.fake.setFault = 'after';
  await s.logMeal('B', facts(200), 'snack', S(day)); // landed, read-back confirms => success, no throw
  s.fake.setFault = null;
  await s.logMeal('C', facts(300), 'snack', S(day));
  assert.equal(await stored(s, day), 500);
  assert.equal((await s.getDayTotals(day)).calories, 500);
});

test('an unrelated day stays editable while another is unsure and storage is down', async () => {
  const s = await setup();
  s.fake.reset();
  const bad = '2026-12-16';
  await s.getDayTotals(bad);
  s.fake.setFault = 'after';
  s.fake.getFault = true;
  await assert.rejects(s.logMeal('Rice', facts(500), 'lunch', S(bad, 'op-3')), s.UncertainWriteError);
  s.fake.setFault = null;
  s.fake.getFault = false;
  await s.logMeal('Other', facts(250), 'lunch', S(OTHER)); // different day: no block
  assert.equal(await stored(s, OTHER), 250);
});

const pitem = { name: 'Rice', quantity: 500, unit: 'g' as const, per100g: facts(130), tags: [] as string[] };

test('uncertain pantry deduction: no double deduction after it landed; repeated verification failure stays blocked', async () => {
  const s = await setup();
  s.fake.reset();
  const rice = await s.pantry.addPantryItem(pitem as never);
  const q = () => (JSON.parse(s.fake.data.get('foodwatch.pantry.v1')!) as { quantity: number }[])[0].quantity;
  assert.equal(q(), 500);

  s.fake.setFault = 'after';
  s.fake.getFault = true;
  await assert.rejects(s.pantry.consumeFromPantry([{ itemId: rice.id, grams: 100 }], 'ded-1'), s.UncertainWriteError);
  assert.equal(q(), 400, 'landed');
  s.fake.setFault = null;
  // verification keeps failing: blocked, nothing rewritten from stale cache
  await assert.rejects(s.pantry.consumeFromPantry([{ itemId: rice.id, grams: 100 }], 'ded-1'), /read failed/);
  await assert.rejects(s.pantry.consumeFromPantry([{ itemId: rice.id, grams: 100 }], 'ded-1'), /read failed/);
  assert.equal(q(), 400);

  s.fake.getFault = false;
  await s.pantry.consumeFromPantry([{ itemId: rice.id, grams: 100 }], 'ded-1'); // retry after it landed: skipped
  assert.equal(q(), 400);
  // recovery followed by an unrelated mutation
  await s.pantry.consumeFromPantry([{ itemId: rice.id, grams: 50 }], 'ded-2');
  assert.equal(q(), 350);
});

test('uncertain pantry deduction that did NOT land is applied once on retry', async () => {
  const s = await setup();
  s.fake.reset();
  const rice = await s.pantry.addPantryItem({ ...pitem, name: 'Pasta' } as never);
  s.fake.setFault = 'before';
  s.fake.getFault = true;
  await assert.rejects(s.pantry.consumeFromPantry([{ itemId: rice.id, grams: 100 }], 'ded-3'), s.UncertainWriteError);
  s.fake.setFault = null;
  s.fake.getFault = false;
  await s.pantry.consumeFromPantry([{ itemId: rice.id, grams: 100 }], 'ded-3');
  const pantry = JSON.parse(s.fake.data.get('foodwatch.pantry.v1')!) as { name: string; quantity: number }[];
  assert.equal(pantry.find((p) => p.name === 'Pasta')!.quantity, 400);
});

test('end to end: uncertain meal save through mealLogger, retry keeps one meal and one deduction', async () => {
  const s = await setup();
  s.fake.reset();
  const dk = '2026-12-15';
  await s.logMeal('Base', facts(1000), 'lunch', S(dk));
  const rice = await s.pantry.addPantryItem({ ...pitem, name: 'Jasmine' } as never);
  const l = s.createMealLogger(undefined, () => S(dk));
  const deps = {
    saveMeal: (sub: { id: string; date: string; time: string }) => s.logMeal('Rice bowl', facts(500), 'dinner', sub),
    deduct: s.pantry.consumeFromPantry,
  };
  s.fake.setFault = 'after';
  s.fake.getFault = true;
  const r = await l.log('k', { name: 'Rice bowl', calories: 500 }, [{ itemId: rice.id, grams: 100 }], deps);
  assert.equal(r.status, 'uncertain');
  s.fake.setFault = null;
  assert.equal((await l.log('k', { name: 'x', calories: 1 }, null, deps)).status, 'ignored');
  await assert.rejects(l.retrySave('k'), /read failed/); // storage still down: stays pending
  s.fake.getFault = false;
  assert.equal((await l.retrySave('k')).status, 'complete');
  assert.equal(await stored(s, dk), 1500);
  const p = JSON.parse(s.fake.data.get('foodwatch.pantry.v1')!) as { name: string; quantity: number }[];
  assert.equal(p.find((x) => x.name === 'Jasmine')!.quantity, 400);
  assert.equal(l.list().length, 0);
});

// ---- Submission / draft / pantry-recovery scenarios ----
const entryFor = (id: string, date: string, over: Record<string, unknown> = {}) => ({
  id,
  date,
  time: `${date}T12:00:00.000Z`,
  meal: 'lunch' as const,
  title: 'Rice',
  items: [{ id: id + '-0', name: 'Rice', grams: 100, portion: '1', per100g: { calories: 500, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, sodium: 0 }, source: { kind: 'ai' as const }, confidence: 'medium' as const }],
  ...over,
});
const build = (title = 'Rice', cal = 500) => (sub: { id: string }) => {
  const e = entryFor(sub.id, '2000-01-01', { title });
  e.items[0].per100g.calories = cal;
  return { meal: e.meal, title: e.title, items: e.items };
};
const makeSaver = (s: Awaited<ReturnType<typeof setup>>, date: string) =>
  s.draft.createDraftSaver({ add: s.log.addEntry, find: s.log.findEntry }, date, undefined, (d) => S(d));

test('manual save: ack lost and verification fails locks the draft; check finds it and closes with one meal', async () => {
  const s = await setup();
  s.fake.reset();
  const day = '2026-11-01';
  await s.getDayTotals(day);
  const saver = makeSaver(s, day);
  s.fake.setFault = 'after';
  s.fake.getFault = true;
  assert.equal((await saver.save(build())).status, 'locked');
  assert.equal(saver.state(), 'locked');
  s.fake.setFault = null;
  assert.equal((await saver.save(build('Edited'))).status, 'ignored', 'edits/save blocked while locked');
  await assert.rejects(saver.check(), /read failed/); // still unreadable: stays locked
  assert.equal(saver.state(), 'locked');
  s.fake.getFault = false;
  const r = await saver.check(build('Edited'));
  assert.equal(r.status, 'found');
  assert.equal(r.status === 'found' && r.draftDiffers, true);
  assert.equal(saver.state(), 'closed');
  assert.equal(await stored(s, day), 500);
});

test('manual save: check finds nothing, draft unlocks, edited save reuses the same Submission and lands once', async () => {
  const s = await setup();
  s.fake.reset();
  const day = '2026-11-02';
  await s.getDayTotals(day);
  const saver = makeSaver(s, day);
  s.fake.setFault = 'before';
  s.fake.getFault = true;
  await saver.save(build());
  const first = saver.submission()!;
  s.fake.setFault = null;
  s.fake.getFault = false;
  assert.equal((await saver.check()).status, 'none');
  assert.equal(saver.state(), 'editing');
  const r = await saver.save(build('Edited', 600)); // edits allowed: nothing was stored under this id
  assert.equal(r.status, 'saved');
  assert.deepEqual(saver.submission(), first);
  assert.equal(await stored(s, day), 600);
});

test('confirmed failure keeps the draft editable with the same Submission; retry saves once', async () => {
  const s = await setup();
  s.fake.reset();
  const day = '2026-11-03';
  const saver = makeSaver(s, day);
  s.fake.setFault = 'before';
  await assert.rejects(saver.save(build()), /write failed/);
  const id = saver.submission()!.id;
  assert.equal(saver.state(), 'editing');
  s.fake.setFault = null;
  assert.equal((await saver.save(build())).status, 'saved');
  assert.equal(saver.submission()!.id, id);
  assert.equal(await stored(s, day), 500);
});

test('rapid Save presses create one meal', async () => {
  const s = await setup();
  s.fake.reset();
  const day = '2026-11-04';
  const saver = makeSaver(s, day);
  const rs = await Promise.all([1, 2, 3].map(() => saver.save(build())));
  assert.deepEqual(rs.map((r) => r.status), ['saved', 'ignored', 'ignored']);
  assert.equal(await stored(s, day), 500);
});

test('historical date is kept and a deliberate repeat is a new meal', async () => {
  const s = await setup();
  s.fake.reset();
  const day = '2025-03-09';
  await makeSaver(s, day).save(build());
  await makeSaver(s, day).save(build()); // a new draft = a new Submission
  assert.equal(await stored(s, day), 1000);
  const first = JSON.parse(s.fake.data.get('foodwatch.log.' + day)!)[0];
  const again = await s.log.logAgain(first, S('2025-03-10')); // re-log tap = fresh Submission, on the day it names
  assert.equal(again.date, '2025-03-10');
  assert.equal(await stored(s, '2025-03-10'), 500);
  assert.equal(await stored(s, day), 1000);
});

test('payload conflict on a stored id throws and stores nothing new', async () => {
  const s = await setup();
  s.fake.reset();
  const day = '2026-11-05';
  await s.log.addEntry(entryFor('same-id', day));
  await assert.rejects(s.log.addEntry(entryFor('same-id', day, { title: 'Different' })), s.sub.SubmissionConflictError);
  assert.equal(await stored(s, day), 500);
  assert.equal((await s.log.addEntry(entryFor('same-id', day))).id, 'same-id'); // identical repeat is fine
  assert.equal(await stored(s, day), 500);
});

test('photo meal: retried save reuses photos/<id>.jpg instead of copying again', async () => {
  const s = await setup();
  s.fake.reset();
  s.files.fs.reset();
  const day = '2026-11-06';
  await s.getDayTotals(day);
  const e = { ...entryFor('photo-1', day), photoUri: 'file:///cache/shot.jpg' };
  s.fake.setFault = 'after';
  s.fake.getFault = true;
  await assert.rejects(s.log.addEntry(e), s.UncertainWriteError);
  s.fake.setFault = null;
  s.fake.getFault = false;
  const saved = await s.log.addEntry(e);
  assert.equal(saved.id, 'photo-1');
  assert.equal(s.files.fs.copies, 1);
  assert.ok(s.files.fs.files.has('file:///docs/photos/photo-1.jpg'), 'photo kept after an unknown result');
  assert.equal(await stored(s, day), 500);
});

test('addEntries / deleteEntries: one write per day, repeatable, other days untouched', async () => {
  const s = await setup();
  s.fake.reset();
  const day = '2026-11-07';
  const group = [entryFor('g-0', day), entryFor('g-1', day), entryFor('g-2', day)];
  await s.getDayTotals(day);
  const before = s.fake.setCalls;
  await s.log.addEntries(day, group, 'g');
  assert.equal(s.fake.setCalls - before, 1);
  await s.log.addEntries(day, group, 'g'); // repeat: nothing new
  assert.equal(s.fake.setCalls - before, 1);
  assert.equal(await stored(s, day), 1500);
  await s.log.deleteEntries(day, ['g-0', 'g-1']);
  assert.equal(s.fake.setCalls - before, 2);
  assert.equal(await stored(s, day), 500);
});

test('pantry meal: uncertain save retried later keeps the original day (midnight)', async () => {
  const s = await setup();
  s.fake.reset();
  const original = '2026-11-08';
  await s.getDayTotals(original);
  const l = s.createMealLogger(undefined, () => S(original)); // the Submission made at tap time
  const deps = { saveMeal: (sub: { id: string; date: string; time: string }) => s.logMeal('Rice bowl', facts(500), 'dinner', sub), deduct: s.pantry.consumeFromPantry };
  s.fake.setFault = 'after';
  s.fake.getFault = true;
  assert.equal((await l.log('k', { name: 'Rice bowl', calories: 500 }, null, deps)).status, 'uncertain');
  s.fake.setFault = null;
  s.fake.getFault = false;
  assert.equal((await l.retrySave('k')).status, 'complete'); // "tomorrow" now, but the Submission is unchanged
  assert.equal(await stored(s, original), 500);
  assert.equal(s.sub.newSubmission().date === original, false); // the clock has moved on; the entry did not
  assert.equal(JSON.parse(s.fake.data.get('foodwatch.log.' + original)!).length, 1);
});

async function pantryMeal(s: Awaited<ReturnType<typeof setup>>, name: string, day: string) {
  await s.getDayTotals(day);
  const item = await s.pantry.addPantryItem({ ...pitem, name } as never);
  const l = s.createMealLogger(undefined, () => S(day));
  const deps = { saveMeal: (sub: { id: string; date: string; time: string }) => s.logMeal('Bowl', facts(500), 'dinner', sub), deduct: s.pantry.consumeFromPantry };
  const qty = () => (JSON.parse(s.fake.data.get('foodwatch.pantry.v1')!) as { name: string; quantity: number }[]).find((p) => p.name === name)!.quantity;
  return { l, deps, item, qty };
}

test('uncertain deduction that landed: retry reports success, deducts once, meal once', async () => {
  const s = await setup();
  s.fake.reset();
  const day = '2026-11-09';
  const { l, deps, item, qty } = await pantryMeal(s, 'Landed', day);
  s.fake.setFault = 'after'; // meal save passes? make only the pantry key fail
  s.fake.setFault = null;
  const realSet = s.fake.setFault;
  void realSet;
  // fail only the pantry write: first let the meal save succeed, then fault
  const saveOnly = { ...deps, saveMeal: async (sub: { id: string; date: string; time: string }) => { const r = await deps.saveMeal(sub); s.fake.setFault = 'after'; s.fake.getFault = true; return r; } };
  const r = await l.log('k', { name: 'Bowl', calories: 500 }, [{ itemId: item.id, grams: 100 }], saveOnly);
  assert.equal(r.status, 'partial');
  assert.equal(qty(), 400, 'landed');
  s.fake.setFault = null;
  s.fake.getFault = false;
  assert.equal(await l.retryPantry('k', deps.deduct), 'complete');
  assert.equal(qty(), 400);
  assert.equal(await stored(s, day), 500);
  assert.equal(l.list().length, 0);
});

test('uncertain deduction that did not land: retry applies it once', async () => {
  const s = await setup();
  s.fake.reset();
  const day = '2026-11-10';
  const { l, deps, item, qty } = await pantryMeal(s, 'NotLanded', day);
  const saveOnly = { ...deps, saveMeal: async (sub: { id: string; date: string; time: string }) => { const r = await deps.saveMeal(sub); s.fake.setFault = 'before'; s.fake.getFault = true; return r; } };
  assert.equal((await l.log('k', { name: 'Bowl', calories: 500 }, [{ itemId: item.id, grams: 100 }], saveOnly)).status, 'partial');
  assert.equal(qty(), 500);
  s.fake.setFault = null;
  s.fake.getFault = false;
  assert.equal(await l.retryPantry('k', deps.deduct), 'complete');
  assert.equal(qty(), 400);
  assert.equal(await stored(s, day), 500);
});

test('unknown pantry result: not repeated, never success, Dismiss only', async () => {
  const s = await setup();
  s.fake.reset();
  const day = '2026-11-11';
  const { l, deps, item, qty } = await pantryMeal(s, 'Unknown', day);
  const saveOnly = { ...deps, saveMeal: async (sub: { id: string; date: string; time: string }) => { const r = await deps.saveMeal(sub); s.fake.setFault = 'before'; s.fake.getFault = true; return r; } };
  await l.log('k', { name: 'Bowl', calories: 500 }, [{ itemId: item.id, grams: 100 }], saveOnly);
  s.fake.setFault = null;
  s.fake.getFault = false;
  // something else changed the stored pantry meanwhile: neither "before" nor "after"
  const raw = JSON.parse(s.fake.data.get('foodwatch.pantry.v1')!) as { name: string; quantity: number }[];
  raw.find((p) => p.name === 'Unknown')!.quantity = 321;
  s.fake.data.set('foodwatch.pantry.v1', JSON.stringify(raw));
  assert.equal(await l.retryPantry('k', deps.deduct), 'unverified');
  assert.equal(qty(), 321, 'not deducted again');
  assert.equal(l.list()[0].stage, 'unverified');
  assert.equal(await l.retryPantry('k', deps.deduct), 'ignored'); // no retry offered
  assert.equal((await l.log('k', { name: 'Bowl', calories: 500 }, null, deps)).status, 'ignored');
  l.dismiss('k');
  assert.equal(l.list().length, 0);
  assert.equal(await stored(s, day), 500);
});

test('acceptance: 1000 + uncertain rice 500 + unrelated snack 100 is 1600 (never 1100 or 2100)', async () => {
  const s = await setup();
  s.fake.reset();
  const day = '2026-11-12';
  await s.logMeal('Base', facts(1000), 'lunch', S(day));
  const rice = S(day, 'rice-op');
  s.fake.setFault = 'after';
  s.fake.getFault = true;
  await assert.rejects(s.logMeal('Rice', facts(500), 'lunch', rice), s.UncertainWriteError);
  s.fake.setFault = null;
  s.fake.getFault = false;
  await s.logMeal('Snack', facts(100), 'snack', S(day));
  await s.logMeal('Rice', facts(500), 'lunch', rice); // retry after it landed
  assert.equal(await stored(s, day), 1600);
});

test('failed photo copy: a photo that belongs to another logged meal is not shared; a cache photo is kept', async () => {
  const s = await setup();
  s.fake.reset();
  s.files.fs.reset();
  const day = '2026-11-13';
  s.files.fs.failCopy = true;
  const own = await s.log.addEntry({ ...entryFor('relog-1', day), photoUri: 'file:///docs/photos/other-meal.jpg' });
  assert.equal(own.photoUri, undefined, 'saved without a photo instead of sharing the other meal\'s file');
  const fresh = await s.log.addEntry({ ...entryFor('cam-1', day), photoUri: 'file:///cache/shot.jpg' });
  assert.equal(fresh.photoUri, 'file:///cache/shot.jpg', 'fallback to the original cache path is unchanged');
  s.files.fs.failCopy = false;
});

// ---- ordinary "Log again" (Today menu / meal editor) ----
async function againSetup(day: string) {
  const s = await setup();
  s.fake.reset();
  const { createLogAgain } = await import('../logAgainFlow');
  const source = await s.log.addEntry(entryFor(`src-${day}`, '2026-10-01')); // a 500 kcal meal from an earlier day
  await s.getDayTotals(day);
  const flow = createLogAgain({ again: s.log.logAgain, find: s.log.findEntry }, () => S(day));
  return { s, flow, source };
}

test('Log again: uncertain result then the same action again stores one meal (500, not 1000)', async () => {
  const day = '2026-11-20';
  const { s, flow, source } = await againSetup(day);
  s.fake.setFault = 'after';
  s.fake.getFault = true;
  assert.equal((await flow.run(source)).status, 'unknown');
  assert.equal(flow.isPending(source.id), true);
  s.fake.setFault = null;
  s.fake.getFault = false;
  assert.equal((await flow.run(source)).status, 'saved'); // repeat of the same action
  assert.equal(await stored(s, day), 500);
  assert.equal(flow.isPending(source.id), false);
});

test('Log again: check finds nothing -> a retry saves once; check finds it -> nothing more is added', async () => {
  const day = '2026-11-21';
  const { s, flow, source } = await againSetup(day);
  s.fake.setFault = 'before';
  s.fake.getFault = true;
  assert.equal((await flow.run(source)).status, 'unknown');
  s.fake.setFault = null;
  assert.equal(await flow.check(source.id).catch(() => 'unreadable'), 'unreadable'); // storage still down
  s.fake.getFault = false;
  assert.equal(await flow.check(source.id), 'none');
  assert.equal((await flow.run(source)).status, 'saved');
  assert.equal(await stored(s, day), 500);

  const d2 = await againSetup('2026-11-22');
  d2.s.fake.setFault = 'after';
  d2.s.fake.getFault = true;
  assert.equal((await d2.flow.run(d2.source)).status, 'unknown');
  d2.s.fake.setFault = null;
  d2.s.fake.getFault = false;
  assert.equal(await d2.flow.check(d2.source.id), 'found');
  assert.equal(await stored(d2.s, '2026-11-22'), 500);
});

test('Log again: a deliberate repeat after completion is a new meal; rapid taps make one; confirmed failure keeps nothing', async () => {
  const day = '2026-11-23';
  const { s, flow, source } = await againSetup(day);
  const rs = await Promise.all([1, 2, 3].map(() => flow.run(source)));
  assert.deepEqual(rs.map((r) => r.status), ['saved', 'ignored', 'ignored']);
  assert.equal((await flow.run(source)).status, 'saved'); // intentional second repetition
  assert.equal(await stored(s, day), 1000);
  s.fake.setFault = 'before';
  await assert.rejects(flow.run(source), /write failed/);
  assert.equal(flow.isPending(source.id), false);
  s.fake.setFault = null;
  assert.equal((await flow.run(source)).status, 'saved');
  assert.equal(await stored(s, day), 1500);
});

test('Log again: storage still unreadable on a retry keeps the pending Submission (500, not 1000)', async () => {
  const day = '2026-11-24';
  const { s, flow, source } = await againSetup(day);
  s.fake.setFault = 'after';
  s.fake.getFault = true;
  assert.equal((await flow.run(source)).status, 'unknown');
  s.fake.setFault = null;
  await assert.rejects(flow.run(source), /read failed/); // reconciliation can't read storage
  await assert.rejects(flow.run(source), /read failed/);
  assert.equal(flow.isPending(source.id), true, 'not discarded');
  s.fake.getFault = false;
  assert.equal((await flow.run(source)).status, 'saved');
  assert.equal(await stored(s, day), 500);
});

test('Log again: Check and retry after midnight keeps the original day and time', async () => {
  const s = await setup();
  s.fake.reset();
  const { createLogAgain } = await import('../logAgainFlow');
  const source = await s.log.addEntry(entryFor('src-midnight', '2026-10-01'));
  const before = '2026-11-26';
  const after = '2026-11-27';
  await s.getDayTotals(before);
  await s.getDayTotals(after);
  let today = before;
  const flow = createLogAgain({ again: s.log.logAgain, find: s.log.findEntry }, () => ({ id: 'mid-1', date: today, time: today + 'T23:59:00.000Z' }));
  s.fake.setFault = 'before'; // did not land
  s.fake.getFault = true; // and verification fails
  assert.equal((await flow.run(source)).status, 'unknown');
  s.fake.setFault = null;
  s.fake.getFault = false;
  today = after; // 00:01: the clock has moved on
  assert.equal(await flow.check(source.id), 'none');
  assert.equal(flow.isPending(source.id), true, 'Submission kept after "not stored"');
  assert.equal((await flow.run(source)).status, 'saved');
  assert.equal(await stored(s, before), 500, 'saved on the original day');
  assert.equal(await stored(s, after), 0);
  assert.equal(JSON.parse(s.fake.data.get('foodwatch.log.' + before)!)[0].time, before + 'T23:59:00.000Z');
  // a deliberate repeat after completion is a new Submission on the new day
  assert.equal((await flow.run(source)).status, 'saved');
  assert.equal(await stored(s, after), 500);
});
