import { Directory, File, Paths } from 'expo-file-system';
import { useCallback, useRef, useSyncExternalStore } from 'react';
import type { FoodItem, LogEntry, Meal } from '../types/log';
import { scaleNutrients, sumNutrients, ZERO_NUTRIENTS, type Nutrients, type NutritionFacts } from '../types/nutrition';
import { dayKey, mealForTime } from './dates';
import { newId } from './id';
import { relocatePhotoUri } from './photoPath';
import { serialQueue } from './serialQueue';
import { backupSecureItem, getSecureItem, getSecureItems, setSecureItem } from './security/secureStorage';
import { SubmissionConflictError } from './submission';
import { parseDayChecked } from './security/validate';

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
      if (!days.has(d)) days.set(d, parsed[i].entries);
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

async function commit(date: string, next: LogEntry[]) {
  await setSecureItem(PREFIX + date, JSON.stringify(next));
  days.set(date, next);
  emit();
}

/**
 * Copy a photo into Documents/photos. With a `name` (taken from the entry or group id), a
 * retried save finds its earlier copy and reuses it instead of piling up new ones. Returns
 * the path and whether this call created the file (only then may a failed save delete it).
 * If copying fails, the original path is kept (the existing fallback) and nothing is left over.
 */
function keepPhoto(uri: string | undefined, name: string = newId()): { uri: string | undefined; created: boolean; failed?: boolean } {
  if (!uri) return { uri: undefined, created: false };
  try {
    const dir = new Directory(Paths.document, 'photos');
    if (!dir.exists) dir.create({ intermediates: true });
    const dest = new File(dir, `${name}.jpg`);
    if (dest.uri === uri) return { uri, created: false };
    if (dest.exists) return { uri: dest.uri, created: false };
    new File(uri).copySync(dest);
    return { uri: dest.uri, created: true };
  } catch (e) {
    console.warn('Could not keep photo', e);
    return { uri, created: false, failed: true };
  }
}

/** Ids stored for a day right now, read straight from storage; null if it can't be read. */
async function storedIds(date: string): Promise<Set<string> | null> {
  try {
    return new Set(parseStored(date, await getSecureItem(PREFIX + date)).entries.map((e) => e.id));
  } catch {
    return null;
  }
}

function deletePhoto(uri: string | undefined) {
  if (!uri?.startsWith(Paths.document.uri)) return;
  try {
    new File(uri).delete();
  } catch {}
}

export function addEntry(entry: Omit<LogEntry, 'id'>): Promise<LogEntry> {
  return serial(entry.date, async () => {
    const list = await loadDay(entry.date);
    const kept = keepPhoto(entry.photoUri);
    const saved: LogEntry = { ...entry, id: newId(), photoUri: kept.uri };
    try {
      await commit(entry.date, [...list, saved].sort((a, b) => a.time.localeCompare(b.time)));
    } catch (e) {
      if (kept.created) deletePhoto(kept.uri); // the copy made for this save
      throw e;
    }
    return saved;
  });
}

/** The fields that say what a save meant; tells a repeat of a save from a different meal with the same id. */
function payloadKey(e: Omit<LogEntry, 'photoUri'>): string {
  return JSON.stringify([e.date, e.time, e.meal, e.title, e.items.map((i) => [i.id, i.name, i.grams, i.per100g.calories])]);
}

/**
 * Save several entries to one day in a single serial write: all of them or none.
 * Ids, date and time come from the caller (a Submission) and stay the same on every retry,
 * so repeating the call after a failure can't add the meal twice: entries already stored
 * with the same contents are returned as they are. Each entry gets its own photo copy,
 * photos/<groupId>-<n>.jpg (photos/<id>.jpg for one entry), reused on a retry, so deleting
 * one meal never removes another's photo.
 */
export function addEntries(date: string, entries: LogEntry[], groupId: string): Promise<LogEntry[]> {
  return serial(date, async () => {
    const list = await loadDay(date);
    const toAdd: LogEntry[] = [];
    const created: string[] = [];
    const result = entries.map((entry, n) => {
      if (entry.date !== date) throw new Error('All entries in one save must be for the same day.');
      const existing = list.find((e) => e.id === entry.id);
      if (existing) {
        if (payloadKey(existing) !== payloadKey(entry)) throw new SubmissionConflictError(entry.id);
        return existing;
      }
      const kept = keepPhoto(entry.photoUri, entries.length > 1 ? `${groupId}-${n}` : entry.id);
      if (kept.created && kept.uri) created.push(kept.uri);
      // Copy failed and the original belongs to another logged meal: save without a photo
      // rather than share that file (deleting either meal would delete it for both).
      const shared = kept.failed === true && !!kept.uri?.startsWith(Paths.document.uri);
      const saved: LogEntry = { ...entry, photoUri: shared ? undefined : kept.uri };
      toAdd.push(saved);
      return saved;
    });
    if (!toAdd.length) return result;
    try {
      await commit(date, [...list, ...toAdd].sort((a, b) => a.time.localeCompare(b.time)));
    } catch (e) {
      // Delete this save's photo copies only when storage shows none of the entries landed.
      // If that can't be told (the write may have gone through), keep them: a retry reuses them.
      const stored = await storedIds(date);
      if (stored && !toAdd.some((s) => stored.has(s.id))) created.forEach(deletePhoto);
      throw e;
    }
    return result;
  });
}

/** Remove several entries from one day in a single serial write (all or none), and their own photos. */
export function deleteEntries(date: string, ids: string[]): Promise<void> {
  return serial(date, async () => {
    const list = await loadDay(date);
    const victims = list.filter((e) => ids.includes(e.id));
    if (!victims.length) return;
    await commit(date, list.filter((e) => !ids.includes(e.id)));
    victims.forEach((v) => deletePhoto(v.photoUri));
  });
}

export function updateEntry(entry: LogEntry): Promise<void> {
  return serial(entry.date, async () => {
    const list = await loadDay(entry.date);
    await commit(entry.date, list.map((e) => (e.id === entry.id ? entry : e)));
  });
}

export function deleteEntry(date: string, id: string): Promise<void> {
  return serial(date, async () => {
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
