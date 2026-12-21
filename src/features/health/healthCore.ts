// Apple Health state for the app, without React Native imports so it's unit-tested with
// fakes in __tests__/healthCore.test.ts. healthStore.ts wires it to HealthKit,
// AsyncStorage and React.
//
// Three separate things:
//  - connected ("Show activity from Apple Health"): read and show activity and workouts.
//  - adjust ("Add extra activity to my calorie budget"): off until the person turns it on.
//  - each day's reading: energy and workouts read independently, so one failing never
//    throws away the other.

import { energyFromSum, type EnergyReading, type HealthWorkout, type WorkoutsReading } from './budget';

export type HealthStatus =
  /** Not turned on. */
  | 'off'
  | 'on'
  /** Expo Go, the web, or an iPhone without Health. */
  | 'unsupported'
  /** The installed app has no HealthKit entitlement (a sideloader dropped it). */
  | 'no-entitlement';

export type HealthState = { loaded: boolean; status: HealthStatus; adjust: boolean };

export type DayReading = { energy: EnergyReading; workouts: WorkoutsReading; readAt: number };

export type HealthDeps = {
  available: () => boolean;
  /** Apple's permission sheet (shows nothing once answered). */
  requestAccess: () => Promise<void>;
  /** HealthKit's cumulative sum for the day, undefined when there are no samples. */
  readEnergySum: (date: string) => Promise<{ quantity?: number; unit?: string } | undefined>;
  readWorkouts: (date: string) => Promise<HealthWorkout[]>;
  storage: {
    get: (key: string) => Promise<string | null>;
    set: (key: string, value: string) => Promise<void>;
    remove: (key: string) => Promise<void>;
  };
  now?: () => number;
  warn?: (msg: string, e: unknown) => void;
};

export const ENABLED_KEY = 'foodwatch.health.v1';
export const ADJUST_KEY = 'foodwatch.health.adjust.v1';
/** Re-read a day after this long, so a workout logged in Hevy shows up without a restart. */
export const STALE_MS = 5 * 60_000;
/** Older than this, a reading isn't shown at all until a fresh one arrives. */
export const MAX_AGE_MS = 30 * 60_000;

/** True when an error means this install can't use HealthKit at all (no entitlement). */
export function isMissingEntitlement(e: unknown): boolean {
  return /entitlement/i.test(e instanceof Error ? e.message : String(e));
}

export function createHealthCore(deps: HealthDeps) {
  const now = deps.now ?? Date.now;
  const warn = deps.warn ?? (() => {});
  let state: HealthState = { loaded: false, status: 'off', adjust: false };
  const days = new Map<string, DayReading>();
  const listeners = new Set<() => void>();
  /** Bumped whenever Health is turned on/off or loses access: older reads are dropped. */
  let generation = 0;
  /** Latest read started for each day: an older read finishing late can't overwrite it. */
  const latest = new Map<string, number>();
  const inFlight = new Map<string, Promise<void>>();
  let seq = 0;

  const emit = () => listeners.forEach((l) => l());
  const set = (next: Partial<HealthState>) => {
    state = { ...state, ...next };
    emit();
  };
  const reset = () => {
    generation++;
    days.clear();
    inFlight.clear();
    latest.clear();
  };

  /** Ask for access; returns the resulting status (never throws). */
  async function connect(): Promise<HealthStatus> {
    if (!deps.available()) return 'unsupported';
    try {
      await deps.requestAccess();
      return 'on';
    } catch (e) {
      if (isMissingEntitlement(e)) return 'no-entitlement';
      warn('Apple Health access request failed', e);
      return 'off';
    }
  }

  let loading: Promise<void> | null = null;
  function load(): Promise<void> {
    if (!loading) {
      loading = (async () => {
        const [on, adjust] = await Promise.all([
          deps.storage.get(ENABLED_KEY).catch(() => null),
          deps.storage.get(ADJUST_KEY).catch(() => null),
        ]);
        // The saved choice is kept even if access fails now, so a later launch tries again.
        const status = on === '1' ? await connect() : 'off';
        set({ loaded: true, status, adjust: adjust === '1' });
      })();
    }
    return loading;
  }

  async function setEnabled(on: boolean): Promise<HealthStatus> {
    reset();
    if (!on) {
      await deps.storage.remove(ENABLED_KEY);
      set({ status: 'off' });
      return 'off';
    }
    const status = await connect();
    if (status === 'on') await deps.storage.set(ENABLED_KEY, '1');
    set({ status: status === 'off' ? 'off' : status });
    return status;
  }

  async function setAdjust(on: boolean): Promise<void> {
    if (on) await deps.storage.set(ADJUST_KEY, '1');
    else await deps.storage.remove(ADJUST_KEY);
    set({ adjust: on });
  }

  function refresh(date: string, force = false): Promise<void> {
    if (state.status !== 'on') return Promise.resolve();
    const cached = days.get(date);
    if (!force && cached && now() - cached.readAt < STALE_MS) return Promise.resolve();
    const running = inFlight.get(date);
    if (running && !force) return running;

    const gen = generation;
    const id = ++seq;
    latest.set(date, id);
    const p = (async () => {
      const [sum, list] = await Promise.allSettled([deps.readEnergySum(date), deps.readWorkouts(date)]);
      // Turned off, lost access, or a newer read for this day started: drop this one.
      if (gen !== generation || latest.get(date) !== id) return;
      const failures = [sum, list].filter((r): r is PromiseRejectedResult => r.status === 'rejected');
      if (failures.some((f) => isMissingEntitlement(f.reason))) {
        reset();
        set({ status: 'no-entitlement' });
        return;
      }
      failures.forEach((f) => warn(`Could not read Apple Health for ${date}`, f.reason));
      days.set(date, {
        energy: sum.status === 'fulfilled' ? energyFromSum(sum.value) : { status: 'error' },
        workouts: list.status === 'fulfilled' ? { status: 'ok', list: list.value } : { status: 'error' },
        readAt: now(),
      });
      emit();
    })().finally(() => {
      if (inFlight.get(date) === p) inFlight.delete(date);
    });
    inFlight.set(date, p);
    return p;
  }

  return {
    load,
    setEnabled,
    setAdjust,
    refresh,
    getState: () => state,
    /** The day's reading while Health is on; undefined when off or not read yet. */
    getDay(date: string): DayReading | undefined {
      if (state.status !== 'on') return undefined;
      const d = days.get(date);
      // Never show an old reading as today's (e.g. the app sat in the background for hours
      // and the refresh hasn't answered yet).
      return d && now() - d.readAt < MAX_AGE_MS ? d : undefined;
    },
    subscribe(l: () => void) {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
  };
}

export type HealthCore = ReturnType<typeof createHealthCore>;
