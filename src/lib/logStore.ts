import { Directory, File, Paths } from 'expo-file-system';
import { useSyncExternalStore } from 'react';
import type { FoodItem, LogEntry, Meal } from '../types/log';
import { scaleNutrients, sumNutrients, ZERO_NUTRIENTS, type Nutrients, type NutritionFacts } from '../types/nutrition';
import { dayKey, mealForTime } from './dates';
import { newId } from './id';
import { getSecureItem, setSecureItem } from './security/secureStorage';
import { parseDay } from './security/validate';

/**
 * Food log storage. Entries are kept encrypted, in one AsyncStorage key per day
 * ("foodwatch.log.YYYY-MM-DD"), and photos are copied into the app's
 * documents folder so they survive cache clean-up.
 */
const PREFIX = 'foodwatch.log.';

const days = new Map<string, LogEntry[]>();
const listeners = new Set<() => void>();
let version = 0;

function emit() {
  version++;
  listeners.forEach((l) => l());
}

const pending = new Map<string, Promise<LogEntry[]>>();

function loadDay(date: string): Promise<LogEntry[]> {
  const cached = days.get(date);
  if (cached) return Promise.resolve(cached);
  // One read per day even when many screens ask at once (e.g. the calendar).
  let p = pending.get(date);
  if (!p) {
    p = (async () => {
      try {
        const raw = await getSecureItem(PREFIX + date);
        const entries: LogEntry[] = raw ? parseDay(raw) : [];
        if (!days.has(date)) days.set(date, entries);
        emit();
        return days.get(date)!;
      } finally {
        pending.delete(date);
      }
    })();
    pending.set(date, p);
  }
  return p;
}

async function persist(date: string) {
  await setSecureItem(PREFIX + date, JSON.stringify(days.get(date) ?? []));
}

function keepPhoto(uri: string | undefined): string | undefined {
  if (!uri) return undefined;
  try {
    const dir = new Directory(Paths.document, 'photos');
    if (!dir.exists) dir.create({ intermediates: true });
    const dest = new File(dir, `${newId()}.jpg`);
    new File(uri).copySync(dest);
    return dest.uri;
  } catch (e) {
    console.warn('Could not keep photo', e);
    return uri;
  }
}

export async function addEntry(entry: Omit<LogEntry, 'id'>): Promise<LogEntry> {
  const list = await loadDay(entry.date);
  const saved: LogEntry = { ...entry, id: newId(), photoUri: keepPhoto(entry.photoUri) };
  days.set(entry.date, [...list, saved].sort((a, b) => a.time.localeCompare(b.time)));
  await persist(entry.date);
  emit();
  return saved;
}

export async function updateEntry(entry: LogEntry) {
  const list = await loadDay(entry.date);
  days.set(entry.date, list.map((e) => (e.id === entry.id ? entry : e)));
  await persist(entry.date);
  emit();
}

export async function deleteEntry(date: string, id: string) {
  const list = await loadDay(date);
  const victim = list.find((e) => e.id === id);
  days.set(date, list.filter((e) => e.id !== id));
  await persist(date);
  emit();
  if (victim?.photoUri?.startsWith(Paths.document.uri)) {
    try {
      new File(victim.photoUri).delete();
    } catch {}
  }
}

export function getEntry(date: string, id: string): LogEntry | undefined {
  return days.get(date)?.find((e) => e.id === id);
}

/** Entries for a day; loads them from storage the first time. */
export function useDayEntries(date: string): LogEntry[] | undefined {
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => version,
  );
  const entries = days.get(date);
  if (!entries) void loadDay(date);
  return entries;
}

/** Entries for several days at once (undefined until a day is loaded), e.g. a calendar month. */
export function useDaysEntries(dates: string[]): (LogEntry[] | undefined)[] {
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => version,
  );
  return dates.map((d) => {
    const entries = days.get(d);
    if (!entries) void loadDay(d).catch(() => {});
    return entries;
  });
}

export function itemNutrients(item: FoodItem): Nutrients {
  return scaleNutrients(item.per100g, item.grams / 100);
}

export function entryNutrients(entry: LogEntry): Nutrients {
  return sumNutrients(entry.items.map(itemNutrients));
}

export function dayNutrients(entries: LogEntry[]): Nutrients {
  return sumNutrients(entries.map(entryNutrients));
}

/** Totals for a day, for other features such as the pantry's "what's left today". */
export async function getDayTotals(date: string): Promise<Nutrients> {
  return dayNutrients(await loadDay(date));
}

/**
 * Log a meal that has known totals but no photo, e.g. a pantry suggestion.
 * Stored as one 100 g item whose per-100 g values equal the totals.
 */
export async function logMeal(
  name: string,
  facts: NutritionFacts & Partial<Nutrients>,
  meal: Meal = mealForTime(),
  date: string = dayKey(),
): Promise<LogEntry> {
  return addEntry({
    date,
    time: new Date().toISOString(),
    meal,
    title: name,
    items: [
      {
        id: newId(),
        name,
        grams: 100,
        portion: '1 serving',
        per100g: { ...ZERO_NUTRIENTS, ...facts },
        source: { kind: 'ai' },
        confidence: 'medium',
      },
    ],
  });
}
