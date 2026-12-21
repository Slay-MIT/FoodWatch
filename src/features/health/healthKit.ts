import { Platform } from 'react-native';
import { activityLabel, dayRange, type HealthWorkout } from './budget';

/**
 * Thin wrapper over @kingstinct/react-native-healthkit, read-only. Loaded lazily: the
 * native module only exists in the real iPhone build, and requiring it in Expo Go or on
 * the web would throw, so there `healthKitAvailable()` is false and nothing else runs.
 */
type HK = typeof import('@kingstinct/react-native-healthkit');

let mod: HK | null | undefined;
function hk(): HK | null {
  if (mod !== undefined) return mod;
  mod = null;
  if (Platform.OS !== 'ios') return mod;
  try {
    const m: HK = require('@kingstinct/react-native-healthkit');
    if (m.isHealthDataAvailable()) mod = m;
  } catch (e) {
    console.warn('Apple Health module not in this build', e);
  }
  return mod;
}

function need(): HK {
  const m = hk();
  if (!m) throw new Error('Apple Health is not available in this build.');
  return m;
}

export function healthKitAvailable(): boolean {
  return hk() !== null;
}

const READ = ['HKQuantityTypeIdentifierActiveEnergyBurned', 'HKWorkoutTypeIdentifier'] as const;

/**
 * Shows Apple's Health permission sheet (only the first time; later calls return at once).
 * iOS never says whether reading was allowed, so a "no" looks the same as no data.
 * Throws when the install has no HealthKit entitlement.
 */
export async function requestHealthAccess(): Promise<void> {
  await need().requestAuthorization({ toRead: READ });
}

const filterFor = (date: string) => {
  const { start, end } = dayRange(date);
  return { date: { startDate: start, endDate: end } };
};

/** The day's active energy sum, undefined when HealthKit has no samples for it. */
export async function readEnergySum(date: string): Promise<{ quantity?: number; unit?: string } | undefined> {
  const stats = await need().queryStatisticsForQuantity('HKQuantityTypeIdentifierActiveEnergyBurned', ['cumulativeSum'], {
    filter: filterFor(date),
    unit: 'kcal',
  });
  return stats.sumQuantity;
}

export async function readWorkouts(date: string): Promise<HealthWorkout[]> {
  const m = need();
  const workouts = await m.queryWorkoutSamples({ filter: filterFor(date), limit: 20, ascending: true });
  return workouts.map((w) => {
    const minutes = (new Date(w.endDate).getTime() - new Date(w.startDate).getTime()) / 60_000;
    const energy = w.totalEnergyBurned;
    const kcal = energy ? (/kj/i.test(energy.unit) ? energy.quantity / 4.184 : energy.quantity) : undefined;
    const item: HealthWorkout = {
      id: w.uuid,
      activity: activityLabel(m.WorkoutActivityType[w.workoutActivityType]),
      minutes: Number.isFinite(minutes) ? Math.max(0, Math.round(minutes)) : 0,
      kcal: kcal !== undefined && Number.isFinite(kcal) && kcal > 0 ? Math.round(kcal) : undefined,
      source: w.sourceRevision?.source?.name,
      start: new Date(w.startDate).toISOString(),
    };
    w.dispose?.();
    return item;
  });
}
