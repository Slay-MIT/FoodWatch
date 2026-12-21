import { Platform } from 'react-native';
import { activityLabel, dayRange, type HealthDay, type HealthWorkout } from './budget';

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

export function healthKitAvailable(): boolean {
  return hk() !== null;
}

const READ = ['HKQuantityTypeIdentifierActiveEnergyBurned', 'HKWorkoutTypeIdentifier'] as const;

/**
 * Shows Apple's Health permission sheet (only the first time; later calls return at once).
 * iOS never says whether reading was allowed, so a "no" just reads as zero activity.
 * Throws when the install has no HealthKit entitlement, which is what a sideloader
 * that drops it causes.
 */
export async function requestHealthAccess(): Promise<void> {
  const m = hk();
  if (!m) throw new Error('Apple Health is not available in this build.');
  await m.requestAuthorization({ toRead: READ });
}

/** True when an error means this install can't use HealthKit at all (no entitlement). */
export function isMissingEntitlement(e: unknown): boolean {
  return /entitlement/i.test(e instanceof Error ? e.message : String(e));
}

export async function readHealthDay(date: string): Promise<HealthDay> {
  const m = hk();
  if (!m) return { activeKcal: 0, workouts: [] };
  const { start, end } = dayRange(date);
  const filter = { date: { startDate: start, endDate: end } };
  const [stats, workouts] = await Promise.all([
    m.queryStatisticsForQuantity('HKQuantityTypeIdentifierActiveEnergyBurned', ['cumulativeSum'], { filter, unit: 'kcal' }),
    m.queryWorkoutSamples({ filter, limit: 20, ascending: true }),
  ]);
  const out: HealthWorkout[] = workouts.map((w) => {
    const minutes = (new Date(w.endDate).getTime() - new Date(w.startDate).getTime()) / 60_000;
    const energy = w.totalEnergyBurned;
    const kcal = energy ? (/kj/i.test(energy.unit) ? energy.quantity / 4.184 : energy.quantity) : undefined;
    const item: HealthWorkout = {
      id: w.uuid,
      activity: activityLabel(m.WorkoutActivityType[w.workoutActivityType]),
      minutes: Math.round(minutes),
      kcal: kcal && kcal > 0 ? Math.round(kcal) : undefined,
      source: w.sourceRevision?.source?.name,
      start: new Date(w.startDate).toISOString(),
    };
    w.dispose?.();
    return item;
  });
  return { activeKcal: Math.round(stats.sumQuantity?.quantity ?? 0), workouts: out };
}
