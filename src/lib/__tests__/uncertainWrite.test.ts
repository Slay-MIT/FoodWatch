import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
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
const facts = (calories: number) => ({ calories, protein: 0, carbs: 0, fat: 0, fiber: 0 });

async function setup() {
  const { fake } = await import('./stubs/fakeSecureStorage');
  const log = await import('../logStore');
  const pantry = await import('../../features/pantry/pantryStore');
  const { createMealLogger } = await import('../../features/pantry/mealLogger');
  const { UncertainWriteError } = await import('../ambiguousWrite');
  const { logMeal, getDayTotals } = log;
  return { fake, log, pantry, createMealLogger, UncertainWriteError, logMeal, getDayTotals };
}
const stored = async (s: Awaited<ReturnType<typeof setup>>, day: string) => {
  const raw = s.fake.data.get('foodwatch.log.' + day);
  const entries = raw ? (JSON.parse(raw) as { items: { grams: number; per100g: { calories: number } }[] }[]) : [];
  return entries.reduce((n, e) => n + e.items.reduce((m, i) => m + (i.per100g.calories * i.grams) / 100, 0), 0);
};

test('exact sequence: uncertain Rice save, then unrelated meal, loses nothing', async () => {
  const s = await setup();
  s.fake.reset();
  await s.logMeal('Base', facts(1000), 'lunch', DAY); // day = 1000
  assert.equal(await stored(s, DAY), 1000);

  s.fake.setFault = 'after'; // persists, then throws
  s.fake.getFault = true; // verification read also throws
  await assert.rejects(s.logMeal('Rice', facts(500), 'lunch', DAY, 'op-rice'), s.UncertainWriteError);
  assert.equal(await stored(s, DAY), 1500, 'storage has the rice meal');
  assert.equal(await s.getDayTotals(DAY).then((t) => t.calories), 1000, 'cache is stale');

  // storage still unreadable: a mutation must be refused, not written from the stale cache
  s.fake.setFault = null;
  await assert.rejects(s.logMeal('Snack', facts(100), 'snack', DAY), /read failed/);
  assert.equal(await stored(s, DAY), 1500);

  s.fake.getFault = false; // storage healthy again
  await s.logMeal('Snack', facts(100), 'snack', DAY);
  assert.equal(await stored(s, DAY), 1600);
  assert.equal((await s.getDayTotals(DAY)).calories, 1600);
});

test('retry of the original uncertain save after it landed does not duplicate', async () => {
  const s = await setup();
  s.fake.reset();
  await s.logMeal('Base', facts(1000), 'lunch', DAY.replace('21', '19'));
  const day = '2026-12-19';
  s.fake.setFault = 'after';
  s.fake.getFault = true;
  await assert.rejects(s.logMeal('Rice', facts(500), 'lunch', day, 'op-1'), s.UncertainWriteError);
  s.fake.setFault = null;
  s.fake.getFault = false;
  const again = await s.logMeal('Rice', facts(500), 'lunch', day, 'op-1');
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
  await assert.rejects(s.logMeal('Rice', facts(500), 'lunch', day, 'op-2'), s.UncertainWriteError);
  s.fake.setFault = null;
  s.fake.getFault = false;
  await s.logMeal('Rice', facts(500), 'lunch', day, 'op-2');
  await s.logMeal('Rice', facts(500), 'lunch', day, 'op-2'); // same id again: idempotent
  assert.equal(await stored(s, day), 500);
});

test('confirmed failure and confirmed (read-back) success are not treated as uncertain', async () => {
  const s = await setup();
  s.fake.reset();
  const day = '2026-12-17';
  s.fake.setFault = 'before';
  await assert.rejects(s.logMeal('A', facts(100), 'snack', day), /write failed/); // read-back works => confirmed failure
  s.fake.setFault = 'after';
  await s.logMeal('B', facts(200), 'snack', day); // landed, read-back confirms => success, no throw
  s.fake.setFault = null;
  await s.logMeal('C', facts(300), 'snack', day);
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
  await assert.rejects(s.logMeal('Rice', facts(500), 'lunch', bad, 'op-3'), s.UncertainWriteError);
  s.fake.setFault = null;
  s.fake.getFault = false;
  await s.logMeal('Other', facts(250), 'lunch', OTHER); // different day: no block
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
  await s.logMeal('Base', facts(1000), 'lunch', dk);
  const rice = await s.pantry.addPantryItem({ ...pitem, name: 'Jasmine' } as never);
  const l = s.createMealLogger();
  const deps = {
    saveMeal: (id: string) => s.logMeal('Rice bowl', facts(500), 'dinner', dk, id),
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
