import assert from 'node:assert/strict';
import { test } from 'node:test';
import { writeConfirmed } from '../../../lib/ambiguousWrite';
import { applyConsumption } from '../consume';
import { createMealLogger } from '../mealLogger';
import type { PantryItem } from '../types';

const item = (id: string, quantity: number): PantryItem =>
  ({ id, name: id, quantity, unit: 'g', per100g: { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 }, tags: [] }) as unknown as PantryItem;

/** Fake app: a day log and a pantry, each able to fail on demand. Mirrors the real stores: state changes only after a successful write. */
function world(opts: { rice?: number; beans?: number } = {}) {
  const w = {
    calories: 1000,
    entries: 0,
    pantry: [item('rice', opts.rice ?? 500), item('beans', opts.beans ?? 200)],
    saveFails: 0,
    deductFails: 0,
    saveCalls: 0,
    deductCalls: 0,
    // a write that lands but reports failure (ambiguous)
    ambiguous: false,
    deps(calories = 500) {
      return {
        saveMeal: async () => {
          w.saveCalls++;
          await Promise.resolve();
          if (w.saveFails > 0) {
            w.saveFails--;
            throw new Error('save failed');
          }
          w.calories += calories;
          w.entries++;
          return { id: `e${w.entries}` };
        },
        deduct: async (used: { itemId: string; grams: number }[]) => {
          w.deductCalls++;
          await Promise.resolve();
          const next = applyConsumption(w.pantry, used);
          if (w.deductFails > 0) {
            w.deductFails--;
            if (w.ambiguous) {
              // data landed; verify-after-failure confirms it
              await writeConfirmed(
                async () => {
                  w.stored = JSON.stringify(next);
                  throw new Error('timeout');
                },
                async () => w.stored ?? null,
                JSON.stringify(next),
              );
              w.pantry = next;
              return;
            }
            throw new Error('pantry write failed');
          }
          w.pantry = next;
        },
      };
    },
    stored: undefined as string | undefined,
    qty: (id: string) => w.pantry.find((p) => p.id === id)?.quantity,
  };
  return w;
}
const meal = { name: 'Rice bowl', calories: 500 };
const used = [{ itemId: 'rice', grams: 100 }];

test('1. save and pantry both succeed', async () => {
  const w = world();
  const l = createMealLogger();
  const r = await l.log('k', meal, used, w.deps());
  assert.equal(r.status, 'complete');
  assert.equal(w.calories, 1500);
  assert.equal(w.qty('rice'), 400);
  assert.equal(l.list().length, 0);
});

test('2. meal save fails: no pantry deduction, can retry from scratch', async () => {
  const w = world();
  const l = createMealLogger();
  w.saveFails = 1;
  await assert.rejects(l.log('k', meal, used, w.deps()), /save failed/);
  assert.equal(w.deductCalls, 0);
  assert.equal(w.calories, 1000);
  assert.equal(w.qty('rice'), 500);
  assert.equal(l.isBusy('k'), false);
  assert.equal((await l.log('k', meal, used, w.deps())).status, 'complete');
  assert.equal(w.calories, 1500);
  assert.equal(w.qty('rice'), 400);
});

test('3. meal saved, pantry fails: partial, one entry, id kept', async () => {
  const w = world();
  const l = createMealLogger();
  w.deductFails = 1;
  const r = await l.log('k', meal, used, w.deps());
  assert.equal(r.status, 'partial');
  assert.equal(r.status === 'partial' && r.entryId, 'e1');
  assert.equal(w.calories, 1500);
  assert.equal(w.qty('rice'), 500);
  assert.deepEqual(l.list().map((p) => [p.entryId, p.used]), [['e1', used]]);
});

test('4. pantry retry succeeds without re-saving', async () => {
  const w = world();
  const l = createMealLogger();
  w.deductFails = 1;
  await l.log('k', meal, used, w.deps());
  assert.equal(await l.retryPantry('k', w.deps().deduct), 'complete');
  assert.equal(w.saveCalls, 1);
  assert.equal(w.calories, 1500);
  assert.equal(w.qty('rice'), 400);
  assert.equal(l.list().length, 0);
});

test('5. pantry retry fails repeatedly: still one meal, pantry untouched, still retryable', async () => {
  const w = world();
  const l = createMealLogger();
  w.deductFails = 3;
  await l.log('k', meal, used, w.deps());
  assert.equal(await l.retryPantry('k', w.deps().deduct), 'failed');
  assert.equal(await l.retryPantry('k', w.deps().deduct), 'failed');
  assert.equal(w.saveCalls, 1);
  assert.equal(w.calories, 1500);
  assert.equal(w.qty('rice'), 500);
  assert.equal(await l.retryPantry('k', w.deps().deduct), 'complete'); // 4th try
  assert.equal(w.qty('rice'), 400);
  assert.equal(w.calories, 1500);
});

test('6. rapid taps on Log meal save once', async () => {
  const w = world();
  const l = createMealLogger();
  const rs = await Promise.all([1, 2, 3, 4].map(() => l.log('k', meal, used, w.deps())));
  assert.deepEqual(rs.map((r) => r.status), ['complete', 'ignored', 'ignored', 'ignored']);
  assert.equal(w.saveCalls, 1);
  assert.equal(w.calories, 1500);
  assert.equal(w.qty('rice'), 400);
});

test('6b. Log meal is blocked while a pantry update is pending', async () => {
  const w = world();
  const l = createMealLogger();
  w.deductFails = 1;
  await l.log('k', meal, used, w.deps());
  assert.equal((await l.log('k', meal, used, w.deps())).status, 'ignored');
  assert.equal(w.saveCalls, 1);
  assert.equal(w.calories, 1500);
});

test('7. rapid taps on Retry deduct once', async () => {
  const w = world();
  const l = createMealLogger();
  w.deductFails = 1;
  await l.log('k', meal, used, w.deps());
  const rs = await Promise.all([1, 2, 3].map(() => l.retryPantry('k', w.deps().deduct)));
  assert.deepEqual(rs, ['complete', 'ignored', 'ignored']);
  assert.equal(w.qty('rice'), 400);
  assert.equal(w.saveCalls, 1);
});

test('8. partial ingredient failure: all-or-nothing, nothing deducted twice', async () => {
  const w = world();
  const two = [{ itemId: 'rice', grams: 100 }, { itemId: 'beans', grams: 50 }];
  const l = createMealLogger();
  w.deductFails = 1; // the single write for both ingredients fails
  await l.log('k', meal, two, w.deps());
  assert.equal(w.qty('rice'), 500);
  assert.equal(w.qty('beans'), 200);
  await l.retryPantry('k', w.deps().deduct);
  assert.equal(w.qty('rice'), 400);
  assert.equal(w.qty('beans'), 150);
  assert.equal(w.calories, 1500);
});

test('9. intentionally logging the same meal again later works', async () => {
  const w = world();
  const l = createMealLogger();
  await l.log('k', meal, used, w.deps());
  assert.equal((await l.log('k', meal, used, w.deps())).status, 'complete');
  assert.equal(w.calories, 2000);
  assert.equal(w.qty('rice'), 300);
  // also after a recovered partial
  w.deductFails = 1;
  await l.log('k', meal, used, w.deps());
  await l.retryPantry('k', w.deps().deduct);
  assert.equal(w.calories, 2500);
  assert.equal(w.qty('rice'), 200);
});

test('10. ambiguous write (landed but threw) counts as success: no double deduction', async () => {
  const w = world();
  w.deductFails = 1;
  w.ambiguous = true;
  const l = createMealLogger();
  assert.equal((await l.log('k', meal, used, w.deps())).status, 'complete');
  assert.equal(w.qty('rice'), 400);
  assert.equal(w.calories, 1500);
});

test('writeConfirmed rethrows when the read-back differs or fails', async () => {
  await assert.rejects(writeConfirmed(async () => { throw new Error('x'); }, async () => 'old', 'new'), /x/);
  await assert.rejects(writeConfirmed(async () => { throw new Error('x'); }, async () => { throw new Error('y'); }, 'new'), /x/);
  await writeConfirmed(async () => {}, async () => { throw new Error('unused'); }, 'new');
});

test('dismiss keeps the saved meal and frees the key', async () => {
  const w = world();
  const l = createMealLogger();
  w.deductFails = 1;
  await l.log('k', meal, used, w.deps());
  l.dismiss('k');
  assert.equal(l.list().length, 0);
  assert.equal(w.calories, 1500);
  assert.equal(l.isBusy('k'), false);
});

test('log only never touches the pantry', async () => {
  const w = world();
  const l = createMealLogger();
  assert.equal((await l.log('k', meal, null, w.deps())).status, 'complete');
  assert.equal(w.deductCalls, 0);
});
