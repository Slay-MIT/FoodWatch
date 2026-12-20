import { Directory, File, Paths } from 'expo-file-system';
import { useCallback, useRef, useSyncExternalStore } from 'react';
import type { FoodItem, LogEntry, Meal } from '../types/log';
import { scaleNutrients, sumNutrients, ZERO_NUTRIENTS, type Nutrients, type NutritionFacts } from '../types/nutrition';
import { dayKey, mealForTime } from './dates';
import { newId } from './id';
import { getSecureItems, setSecureItem } from './security/secureStorage';
import { parseDay } from './security/validate';

/**
 * Food log storage. Entries are kept encrypted, in one AsyncStorage key per day
 * ("foodwatch.log.YYYY-MM-DD"), and photos are copied into the app's
 * documents folder so they survive cache clean-up.
 */
const PREFIX = 'foodwatch.log.';

const days = new Map<string, LogEntry[]>();
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

/*
 * Reads are batched: every day asked for in the same tick (a calendar month is
 * ~90 days) is fetched with one storage call and published with one update, so
 * screens re-render once instead of once per day.
 */
const pending = new Map<string, Promise<LogEntry[]>>();
const waiting = new Map<string, { resolve: (e: LogEntry[]) => void; reject: (e: unknown) => void }>();
let queue: string[] = [];

function parseStored(date: string, raw: string | null): LogEntry[] {
  if (!raw) return [];
  try {
    return parseDay(raw);
  } catch (e) {
    // Unreadable day: show it as empty instead of a skeleton that never ends.
    console.warn(`Could not read the log for ${date}`, e);
    return [];
  }
}

async function flush() {
  const batch = queue;
  queue = [];
  const waits = batch.map((d) => [d, waiting.get(d)!] as const);
  batch.forEach((d) => waiting.delete(d));
  try {
    const raws = await getSecureItems(batch.map((d) => PREFIX + d));
    batch.forEach((d, i) => {
      if (!days.has(d)) days.set(d, parseStored(d, raws[i]));
    });
    emit();
    waits.forEach(([d, w]) => w.resolve(days.get(d)!));
  } catch (e) {
    waits.forEach(([, w]) => w.reject(e));
  } finally {
    batch.forEach((d) => pending.delete(d));
  }
}

function loadDay(date: string): Promise<LogEntry[]> {
  const cached = days.get(date);
  if (cached) return Promise.resolve(cached);
  let p = pending.get(date);
  if (!p) {
    p = new Promise<LogEntry[]>((resolve, reject) => waiting.set(date, { resolve, reject }));
    pending.set(date, p);
    queue.push(date);
    if (queue.length === 1) void Promise.resolve().then(flush);
  }
  return p;
}

/** Start reading a day before any screen needs it, e.g. today while the splash screen is up. */
export function preloadDay(date: string): Promise<void> {
  return loadDay(date).then(
    () => {},
    () => {},
  );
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

/**
 * Log a meal again, e.g. the same breakfast as yesterday: a copy with the time set to
 * now, on `date` (today by default). The photo is copied too, so deleting one meal
 * never removes the other's photo.
 */
export async function logAgain(entry: LogEntry, date: string = dayKey()): Promise<LogEntry> {
  const { id: _id, ...rest } = entry;
  return addEntry({ ...rest, date, time: new Date().toISOString(), items: entry.items.map((i) => ({ ...i, id: newId() })) });
}

export function getEntry(date: string, id: string): LogEntry | undefined {
  return days.get(date)?.find((e) => e.id === id);
}

/** Entries for a day; loads them from storage the first time. Re-renders only when that day changes. */
export function useDayEntries(date: string): LogEntry[] | undefined {
  const entries = useSyncExternalStore(subscribe, () => days.get(date));
  if (!entries) void loadDay(date).catch(() => {});
  return entries;
}

/**
 * Entries for several days at once (undefined until a day is loaded), e.g. a calendar month.
 * The returned array keeps its identity until one of these days changes, so loading or
 * editing other days doesn't re-render the screen.
 */
export function useDaysEntries(dates: string[]): (LogEntry[] | undefined)[] {
  const last = useRef<(LogEntry[] | undefined)[]>([]);
  const getSnapshot = useCallback(() => {
    const next = dates.map((d) => days.get(d));
    const prev = last.current;
    if (prev.length === next.length && next.every((e, i) => e === prev[i])) return prev;
    last.current = next;
    return next;
  }, [dates]);
  const out = useSyncExternalStore(subscribe, getSnapshot);
  out.forEach((e, i) => {
    if (!e) void loadDay(dates[i]).catch(() => {});
  });
  return out;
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
