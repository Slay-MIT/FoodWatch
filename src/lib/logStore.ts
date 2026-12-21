import { Directory, File, Paths } from 'expo-file-system';
import { useCallback, useRef, useSyncExternalStore } from 'react';
import type { FoodItem, LogEntry, Meal } from '../types/log';
import { scaleNutrients, sumNutrients, ZERO_NUTRIENTS, type Nutrients, type NutritionFacts } from '../types/nutrition';
import { dayKey, mealForTime } from './dates';
import { newId } from './id';
import { relocatePhotoUri } from './photoPath';
import { serialQueue } from './serialQueue';
import { Reconciler, UncertainWriteError, writeConfirmed } from './ambiguousWrite';
import { backupSecureItem, getSecureItem, getSecureItems, setSecureItem } from './security/secureStorage';
import { parseDayChecked } from './security/validate';

/**
 * Food log storage. Entries are kept encrypted, in one AsyncStorage key per day
 * ("foodwatch.log.YYYY-MM-DD"), and photos are copied into the app's
 * documents folder so they survive cache clean-up.
 */
const PREFIX = 'foodwatch.log.';

const days = new Map<string, LogEntry[]>();
/** Exact stored text each loaded day was read as / last written as (null: nothing stored). */
const storedRaw = new Map<string, string | null>();
/** Days whose last write has an unknown result: not mutated from cache until re-read. */
const uncertain = new Reconciler();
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

function parseStored(date: string, raw: string | null): { entries: LogEntry[]; damaged: boolean } {
  if (!raw) return { entries: [], damaged: false };
  try {
    const { entries, damaged } = parseDayChecked(raw);
    if (damaged) console.warn(`Part of the log for ${date} needed repair; a backup was kept.`);
    return { entries: entries.map(withCurrentPhotoPath), damaged };
  } catch (e) {
    // Unreadable day: show it as empty instead of a skeleton that never ends.
    console.warn(`Could not read the log for ${date}`, e);
    return { entries: [], damaged: true };
  }
}

function withCurrentPhotoPath(e: LogEntry): LogEntry {
  if (!e.photoUri) return e;
  const photoUri = relocatePhotoUri(e.photoUri, Paths.document.uri);
  return photoUri === e.photoUri ? e : { ...e, photoUri };
}

async function flush() {
  const batch = queue;
  queue = [];
  const waits = batch.map((d) => [d, waiting.get(d)!] as const);
  batch.forEach((d) => waiting.delete(d));
  try {
    const raws = await getSecureItems(batch.map((d) => PREFIX + d));
    const parsed = batch.map((d, i) => parseStored(d, raws[i]));
    // Keep the stored original of a repaired day before any save can replace it.
    // Days are published only after that, so no write can start first.
    await Promise.all(batch.map((d, i) => (parsed[i].damaged ? backupSecureItem(PREFIX + d).catch(() => {}) : undefined)));
    batch.forEach((d, i) => {
      if (!days.has(d)) {
        days.set(d, parsed[i].entries);
        storedRaw.set(d, raws[i]);
      }
    });
    emit();
    waits.forEach(([d, w]) => w.resolve(days.get(d)!));
  } catch (e) {
    waits.forEach(([, w]) => w.reject(e));
    retrySoon(batch);
  } finally {
    batch.forEach((d) => pending.delete(d));
  }
}

/*
 * A failed read (e.g. the keychain was briefly unavailable) leaves the day unloaded,
 * never empty, so nothing can overwrite it. Retry a few times so a screen waiting on
 * it doesn't show a skeleton forever.
 */
const retries = new Map<string, number>();
function retrySoon(dates: string[]) {
  setTimeout(() => {
    for (const d of dates) {
      const n = retries.get(d) ?? 0;
      if (n >= 5 || days.has(d)) continue;
      retries.set(d, n + 1);
      void loadDay(d).catch(() => {});
    }
  }, 1500);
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

/*
 * Writes to one day run one after another. Each reads the day's latest list inside
 * its turn, so two saves close together (a double tap, a pantry meal while another
 * save runs) can't both start from the same list and drop each other's change.
 * Memory changes only after the encrypted write succeeds, so a failed save never
 * leaves a meal on screen that isn't stored (and a retry can't make a duplicate).
 */
const serial = serialQueue();

/**
 * If a previous write to this day ended with an unknown result, re-read the day from
 * storage and rebuild the cache before anything else touches it. Rejects while storage
 * can't be read, so a stale cache is never written back over data that did land.
 * Other days are unaffected.
 */
async function reconcileDay(date: string) {
  const rec = await uncertain.reconcile(PREFIX + date, () => getSecureItem(PREFIX + date));
  if (!rec) return;
  days.set(date, parseStored(date, rec.raw).entries);
  storedRaw.set(date, rec.raw);
  emit();
}

async function commit(date: string, next: LogEntry[]) {
  const json = JSON.stringify(next);
  try {
    await writeConfirmed(() => setSecureItem(PREFIX + date, json), () => getSecureItem(PREFIX + date), json);
  } catch (e) {
    if (e instanceof UncertainWriteError) uncertain.mark(PREFIX + date, { before: storedRaw.get(date) ?? null, after: json });
    throw e;
  }
  storedRaw.set(date, json);
  days.set(date, next);
  emit();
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

function deletePhoto(uri: string | undefined) {
  if (!uri?.startsWith(Paths.document.uri)) return;
  try {
    new File(uri).delete();
  } catch {}
}

/**
 * Pass `id` to make a save safe to repeat: if an entry with that id is already stored
 * (e.g. an earlier save whose result was unknown did land), it is returned, not added again.
 */
export function addEntry(entry: Omit<LogEntry, 'id'> & { id?: string }): Promise<LogEntry> {
  return serial(entry.date, async () => {
    await reconcileDay(entry.date);
    const list = await loadDay(entry.date);
    const existing = entry.id ? list.find((e) => e.id === entry.id) : undefined;
    if (existing) return existing;
    const photoUri = keepPhoto(entry.photoUri);
    const saved: LogEntry = { ...entry, id: entry.id ?? newId(), photoUri };
    try {
      await commit(entry.date, [...list, saved].sort((a, b) => a.time.localeCompare(b.time)));
    } catch (e) {
      // After an unknown result the photo may be referenced by data that did land: keep it.
      if (photoUri !== entry.photoUri && !(e instanceof UncertainWriteError)) deletePhoto(photoUri);
      throw e;
    }
    return saved;
  });
}

export function updateEntry(entry: LogEntry): Promise<void> {
  return serial(entry.date, async () => {
    await reconcileDay(entry.date);
    const list = await loadDay(entry.date);
    await commit(entry.date, list.map((e) => (e.id === entry.id ? entry : e)));
  });
}

export function deleteEntry(date: string, id: string): Promise<void> {
  return serial(date, async () => {
    await reconcileDay(date);
    const list = await loadDay(date);
    const victim = list.find((e) => e.id === id);
    await commit(date, list.filter((e) => e.id !== id));
    deletePhoto(victim?.photoUri);
  });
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
  id?: string,
): Promise<LogEntry> {
  return addEntry({
    id,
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
