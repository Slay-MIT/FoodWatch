import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { HealthWorkout } from '../budget';
import { ADJUST_KEY, createHealthCore, ENABLED_KEY, MAX_AGE_MS, type HealthDeps } from '../healthCore';

// Synthetic HealthKit stand-ins only.
type Pending<T> = { promise: Promise<T>; resolve: (v: T) => void; reject: (e: unknown) => void };
function pending<T>(): Pending<T> {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const workout: HealthWorkout = { id: 'w1', activity: 'Strength training', minutes: 52, kcal: 310, source: 'Hevy', start: '2026-12-21T07:00:00.000Z' };
const DAY = '2026-12-21';

function setup(over: Partial<HealthDeps> = {}, stored: Record<string, string> = { [ENABLED_KEY]: '1' }) {
  const store = new Map(Object.entries(stored));
  let clock = 1_000_000;
  const calls = { energy: 0, workouts: 0 };
  const deps: HealthDeps = {
    available: () => true,
    requestAccess: async () => {},
    readEnergySum: async () => {
      calls.energy++;
      return { quantity: 640, unit: 'kcal' };
    },
    readWorkouts: async () => {
      calls.workouts++;
      return [workout];
    },
    storage: {
      get: async (k) => store.get(k) ?? null,
      set: async (k, v) => void store.set(k, v),
      remove: async (k) => void store.delete(k),
    },
    now: () => clock,
    ...over,
  };
  const core = createHealthCore(deps);
  return { core, store, calls, tick: (ms: number) => (clock += ms) };
}

test('integration off: nothing is read and no day is shown', async () => {
  const { core, calls } = setup({}, {});
  await core.load();
  assert.equal(core.getState().status, 'off');
  await core.refresh(DAY);
  assert.equal(calls.energy, 0);
  assert.equal(core.getDay(DAY), undefined);
});

test('new users get activity without budget adjustment', async () => {
  const { core } = setup({}, {});
  await core.load();
  await core.setEnabled(true);
  assert.deepEqual(core.getState(), { loaded: true, status: 'on', adjust: false });
  await core.setAdjust(true);
  assert.equal(core.getState().adjust, true);
});

test('energy and workouts both read: one reading for the day', async () => {
  const { core } = setup();
  await core.load();
  await core.refresh(DAY);
  const d = core.getDay(DAY)!;
  assert.deepEqual(d.energy, { status: 'measured', kcal: 640 });
  assert.deepEqual(d.workouts, { status: 'ok', list: [workout] });
});

test('energy ok, workouts fail: energy is kept', async () => {
  const { core } = setup({ readWorkouts: async () => Promise.reject(new Error('query failed')) });
  await core.load();
  await core.refresh(DAY);
  const d = core.getDay(DAY)!;
  assert.deepEqual(d.energy, { status: 'measured', kcal: 640 });
  assert.deepEqual(d.workouts, { status: 'error' });
});

test('workouts ok, energy fails: workouts kept, energy marked as an error', async () => {
  const { core } = setup({ readEnergySum: async () => Promise.reject(new Error('query failed')) });
  await core.load();
  await core.refresh(DAY);
  const d = core.getDay(DAY)!;
  assert.deepEqual(d.energy, { status: 'error' });
  assert.deepEqual(d.workouts, { status: 'ok', list: [workout] });
});

test('no energy samples is "no data", not zero', async () => {
  const { core } = setup({ readEnergySum: async () => undefined, readWorkouts: async () => [] });
  await core.load();
  await core.refresh(DAY);
  assert.deepEqual(core.getDay(DAY)!.energy, { status: 'no-data' });
  assert.deepEqual(core.getDay(DAY)!.workouts, { status: 'ok', list: [] });
});

test('missing entitlement when connecting', async () => {
  const { core, store } = setup({ requestAccess: async () => Promise.reject(new Error('Missing com.apple.developer.healthkit entitlement')) }, {});
  await core.load();
  assert.equal(await core.setEnabled(true), 'no-entitlement');
  assert.equal(core.getState().status, 'no-entitlement');
  assert.equal(store.has(ENABLED_KEY), false);
});

test('missing entitlement during a read clears the day', async () => {
  const { core } = setup({ readEnergySum: async () => Promise.reject(new Error('Missing com.apple.developer.healthkit entitlement')) });
  await core.load();
  await core.refresh(DAY);
  assert.equal(core.getState().status, 'no-entitlement');
  assert.equal(core.getDay(DAY), undefined);
});

test('unsupported platform: never asks for access or reads', async () => {
  let asked = false;
  const { core, calls } = setup({ available: () => false, requestAccess: async () => void (asked = true) });
  await core.load();
  assert.equal(core.getState().status, 'unsupported');
  assert.equal(await core.setEnabled(true), 'unsupported');
  await core.refresh(DAY);
  assert.equal(asked, false);
  assert.equal(calls.energy, 0);
});

test('disabling during an in-flight read: the late result is dropped', async () => {
  const gate = pending<{ quantity: number; unit: string }>();
  const { core } = setup({ readEnergySum: () => gate.promise });
  await core.load();
  const read = core.refresh(DAY);
  await core.setEnabled(false);
  gate.resolve({ quantity: 999, unit: 'kcal' });
  await read;
  assert.equal(core.getDay(DAY), undefined);
  await core.setEnabled(true);
  assert.equal(core.getDay(DAY), undefined); // the old value didn't sneak back in
});

test('a newer read wins over an older one that finishes later', async () => {
  const first = pending<{ quantity: number; unit: string }>();
  let n = 0;
  const { core } = setup({
    readEnergySum: () => (++n === 1 ? first.promise : Promise.resolve({ quantity: 800, unit: 'kcal' })),
  });
  await core.load();
  const old = core.refresh(DAY);
  await core.refresh(DAY, true);
  first.resolve({ quantity: 100, unit: 'kcal' });
  await old;
  assert.deepEqual(core.getDay(DAY)!.energy, { status: 'measured', kcal: 800 });
});

test('repeated refreshes reuse the cache, then re-read once stale', async () => {
  const { core, calls, tick } = setup();
  await core.load();
  await core.refresh(DAY);
  await core.refresh(DAY);
  await core.refresh(DAY);
  assert.equal(calls.energy, 1);
  tick(6 * 60_000);
  await core.refresh(DAY);
  assert.equal(calls.energy, 2);
});

test('an old reading is not shown as current', async () => {
  const { core, tick } = setup();
  await core.load();
  await core.refresh(DAY);
  assert.ok(core.getDay(DAY));
  tick(MAX_AGE_MS + 1);
  assert.equal(core.getDay(DAY), undefined);
});

test('a failed refresh replaces the old value instead of showing it as current', async () => {
  let fail = false;
  const { core } = setup({ readEnergySum: async () => (fail ? Promise.reject(new Error('busy')) : { quantity: 640, unit: 'kcal' }) });
  await core.load();
  await core.refresh(DAY);
  fail = true;
  await core.refresh(DAY, true);
  assert.deepEqual(core.getDay(DAY)!.energy, { status: 'error' });
});

test('the adjustment setting is stored separately and survives a restart', async () => {
  const { core, store } = setup();
  await core.load();
  await core.setAdjust(true);
  assert.equal(store.get(ADJUST_KEY), '1');
  const again = createHealthCore({
    available: () => true,
    requestAccess: async () => {},
    readEnergySum: async () => undefined,
    readWorkouts: async () => [],
    storage: { get: async (k) => store.get(k) ?? null, set: async () => {}, remove: async () => {} },
  });
  await again.load();
  assert.deepEqual(again.getState(), { loaded: true, status: 'on', adjust: true });
});
