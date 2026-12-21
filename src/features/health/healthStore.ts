import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import type { HealthDay } from './budget';
import { healthKitAvailable, isMissingEntitlement, readHealthDay, requestHealthAccess } from './healthKit';

/**
 * Apple Health on/off, plus the activity read for each day. Only the on/off choice is
 * stored; Health data stays in Apple Health and is re-read when needed, so nothing
 * health-related is kept on disk by FoodWatch.
 */
const KEY = 'foodwatch.health.v1';
/** Re-read a day after this long, so a workout logged in Hevy shows up without a restart. */
const STALE_MS = 5 * 60_000;

export type HealthStatus =
  /** Not turned on. */
  | 'off'
  | 'on'
  /** Expo Go, the web, or an iPhone without Health. */
  | 'unavailable'
  /** The installed app has no HealthKit permission (a sideloader dropped it). */
  | 'no-entitlement';

type State = { loaded: boolean; status: HealthStatus; error?: string };

let state: State = { loaded: false, status: 'off' };
const listeners = new Set<() => void>();
const days = new Map<string, { day: HealthDay; at: number }>();
const reading = new Map<string, Promise<void>>();

function set(next: Partial<State>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

let loading: Promise<void> | null = null;
export function loadHealth(): Promise<void> {
  if (!loading) {
    loading = (async () => {
      const on = (await AsyncStorage.getItem(KEY).catch(() => null)) === '1';
      if (!on) return set({ loaded: true, status: 'off' });
      if (!healthKitAvailable()) return set({ loaded: true, status: 'unavailable' });
      // Asking again shows nothing once answered, but HealthKit wants it asked in each
      // launch before any read of these types.
      try {
        await requestHealthAccess();
      } catch (e) {
        const status: HealthStatus = isMissingEntitlement(e) ? 'no-entitlement' : 'off';
        return set({ loaded: true, status, error: e instanceof Error ? e.message : String(e) });
      }
      set({ loaded: true, status: 'on' });
    })();
  }
  return loading;
}

/** Turn Apple Health on (asks for permission the first time) or off. */
export async function setHealthEnabled(on: boolean): Promise<HealthStatus> {
  if (!on) {
    await AsyncStorage.removeItem(KEY);
    days.clear();
    set({ status: 'off', error: undefined });
    return 'off';
  }
  if (!healthKitAvailable()) {
    set({ status: 'unavailable' });
    return 'unavailable';
  }
  try {
    await requestHealthAccess();
  } catch (e) {
    const status: HealthStatus = isMissingEntitlement(e) ? 'no-entitlement' : 'off';
    set({ status, error: e instanceof Error ? e.message : String(e) });
    return status;
  }
  await AsyncStorage.setItem(KEY, '1');
  days.clear();
  set({ status: 'on', error: undefined });
  return 'on';
}

function readDay(date: string, force = false): Promise<void> {
  const cached = days.get(date);
  if (!force && cached && Date.now() - cached.at < STALE_MS) return Promise.resolve();
  let p = reading.get(date);
  if (!p) {
    p = readHealthDay(date)
      .then((day) => {
        days.set(date, { day, at: Date.now() });
        listeners.forEach((l) => l());
      })
      .catch((e) => {
        if (isMissingEntitlement(e)) set({ status: 'no-entitlement', error: String(e) });
        else console.warn(`Could not read Apple Health for ${date}`, e);
      })
      .finally(() => reading.delete(date));
    reading.set(date, p);
  }
  return p;
}

export function useHealthStatus(): State {
  return useSyncExternalStore(subscribe, () => state);
}

/**
 * Activity for a day while Apple Health is on, else undefined. Re-reads when the app
 * comes back to the front, e.g. after finishing a workout in Hevy.
 */
export function useHealthDay(date: string): HealthDay | undefined {
  const { status } = useHealthStatus();
  const on = status === 'on';
  const entry = useSyncExternalStore(subscribe, () => days.get(date));
  useEffect(() => {
    if (!on) return;
    void readDay(date);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void readDay(date, true);
    });
    return () => sub.remove();
  }, [on, date]);
  return on ? entry?.day : undefined;
}
