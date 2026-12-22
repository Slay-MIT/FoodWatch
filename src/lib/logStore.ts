import { Directory, File, Paths } from 'expo-file-system';
import { useCallback, useRef, useSyncExternalStore } from 'react';
import type { FoodItem, LogEntry, Meal } from '../types/log';
import { scaleNutrients, sumNutrients, ZERO_NUTRIENTS, type Nutrients, type NutritionFacts } from '../types/nutrition';
import { mealForTime } from './dates';
import { amountKey, itemNutrients } from './itemNutrition';
import { newSubmission, SubmissionConflictError, type Submission } from './submission';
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

/**
 * Copy a photo into Documents/photos under a name taken from the entry id, so a retried
 * save reuses the copy instead of piling up new ones. Returns the new path and whether this
 * call created the file (only then may a confirmed failure delete it).
 */
function keepPhoto(uri: string | undefined, name: string): { uri: string | undefined; created: boolean; failed?: boolean } {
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

function deletePhoto(uri: string | undefined) {
  if (!uri?.startsWith(Paths.document.uri)) return;
  try {
    new File(uri).delete();
  } catch {}
}

/** The fields that identify what a save meant; used to tell a repeat of a save from a different meal with the same id. */
function payloadKey(e: Omit<LogEntry, 'photoUri'>): string {
  return JSON.stringify([e.date, e.time, e.meal, e.title, e.items.map((i) => [i.id, i.name, ...amountKey(i), i.measure?.per.calories ?? i.per100g.calories])]);
}

/** Unsure marks are per day: wait for the day's earlier work, then re-read it if its last write had an unknown result. */
async function readyDay(date: string): Promise<LogEntry[]> {
  await reconcileDay(date);
  const list = await loadDay(date);
  // A delete with an unknown result left its photos in place. Now that the day is re-read,
  // remove those no remaining entry uses (the delete landed); keep the rest (it did not).
  const candidates = photoCleanup.get(date);
  if (candidates) {
    photoCleanup.delete(date);
    const used = new Set(list.map((e) => e.photoUri));
    candidates.filter((u) => !used.has(u)).forEach(deletePhoto);
  }
  return list;
}

/** Photos of entries whose delete had an unknown result, per day, until the day is re-read. */
const photoCleanup = new Map<string, string[]>();

/**
 * Save one entry. `id`, `date` and `time` come from the caller (see Submission) and must stay
 * the same on every retry: an entry with that id already stored with the same contents is
 * returned, not added again; with different contents it throws SubmissionConflictError.
 */
export { SubmissionConflictError };

export function addEntry(entry: LogEntry): Promise<LogEntry> {
  return addEntries(entry.date, [entry], entry.id).then((r) => r[0]);
}

/**
 * Save several entries to one day in a single serial, reconciled write (all or nothing).
 * Repeating the same call is safe, by the same rule as addEntry. A photo is copied to
 * photos/<id>.jpg, or photos/<groupId>-<n>.jpg when there is more than one entry.
 */
export function addEntries(date: string, entries: LogEntry[], groupId: string): Promise<LogEntry[]> {
  return serial(date, async () => {
    const list = await readyDay(date);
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
      // After an unknown result the photo may be referenced by data that did land: keep it.
      if (!(e instanceof UncertainWriteError)) created.forEach(deletePhoto);
      throw e;
    }
    return result;
  });
}

/** Look a saved entry up after reconciling the day with storage; used to check whether an uncertain save landed. Rejects if storage can't be read. */
export function findEntry(date: string, id: string): Promise<LogEntry | undefined> {
  return serial(date, async () => (await readyDay(date)).find((e) => e.id === id));
}

export function updateEntry(entry: LogEntry): Promise<void> {
  return serial(entry.date, async () => {
    const list = await readyDay(entry.date);
    await commit(entry.date, list.map((e) => (e.id === entry.id ? entry : e)));
  });
}

export function deleteEntry(date: string, id: string): Promise<void> {
  return deleteEntries(date, [id]);
}

/** Remove several entries from one day in a single serial, reconciled write. */
export function deleteEntries(date: string, ids: string[]): Promise<void> {
  return serial(date, async () => {
    const list = await readyDay(date);
    const victims = list.filter((e) => ids.includes(e.id));
    if (!victims.length) return; // already gone (e.g. an earlier delete landed): nothing to write
    try {
      await commit(date, list.filter((e) => !ids.includes(e.id)));
    } catch (e) {
      if (e instanceof UncertainWriteError) {
        const photos = victims.map((v) => v.photoUri).filter((u): u is string => !!u);
        photoCleanup.set(date, [...(photoCleanup.get(date) ?? []), ...photos]);
      }
      throw e;
    }
    victims.forEach((v) => deletePhoto(v.photoUri));
  });
}

/**
 * Log a meal again, e.g. the same breakfast as yesterday: a copy dated by `submission`
 * (a fresh one per tap, today by default). The photo is copied too, so deleting one meal
 * never removes the other's photo. Item ids come from the submission, so repeating the
 * same submission is recognised as the same save.
 */
export function logAgain(entry: LogEntry, submission: Submission = newSubmission()): Promise<LogEntry> {
  return addEntry({
    ...entry,
    id: submission.id,
    date: submission.date,
    time: submission.time,
    items: entry.items.map((i, n) => ({ ...i, id: `${submission.id}-${n}` })),
  });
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

export { itemNutrients };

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
 * Stored as one serving of unknown weight (no gram weight is made up) whose per-serving values equal the totals.
 */
export async function logMeal(
  name: string,
  facts: NutritionFacts & Partial<Nutrients>,
  meal: Meal = mealForTime(),
  submission: Submission = newSubmission(),
): Promise<LogEntry> {
  return addEntry({
    id: submission.id,
    date: submission.date,
    time: submission.time,
    meal,
    title: name,
    items: [
      {
        id: `${submission.id}-0`,
        name,
        // Totals for one serving of unknown weight: counted as 1 serving, not as a made-up 100 g.
        grams: 0,
        portion: '1 serving',
        per100g: ZERO_NUTRIENTS,
        measure: { unit: 'serving', amount: 1, per: { ...ZERO_NUTRIENTS, ...facts } },
        amountOrigin: 'saved',
        source: { kind: 'ai' },
        confidence: 'medium',
      },
    ],
  });
}
