import { UncertainWriteError } from '../../lib/ambiguousWrite';
import { newSubmission, type Submission } from '../../lib/submission';
import type { LogEntry, Meal } from '../../types/log';
import { relogEntries, type QuickPick } from './quickPicks';

/**
 * Saving and undoing a re-log, without React so it's tested with a fake store.
 *  - One tap = one Submission, made before the first attempt and reused by "Try again",
 *    so a retry after a failure (even one where the write actually landed) can't add the
 *    meal twice.
 *  - All of a pick's entries go in one day write (all or none).
 *  - A second tap while a save runs is ignored, so a group can't be logged twice.
 *  - Undo removes exactly the entries this re-log created, by id, in one write.
 */
export type RelogStore = {
  addEntries: (date: string, entries: LogEntry[], groupId: string) => Promise<LogEntry[]>;
  deleteEntries: (date: string, ids: string[]) => Promise<void>;
  /** Re-reads the day from storage first, so it reflects what is really stored. */
  findEntry: (date: string, id: string) => Promise<LogEntry | undefined>;
};

export type UndoResult = 'removed' | 'unknown';

/** A prepared re-log: what will be saved, under which Submission. Keep it to retry. */
export type RelogAttempt = { submission: Submission; entries: LogEntry[]; label: string };

export function prepareRelog(pick: QuickPick, date: string, meal: Meal, submission: Submission = newSubmission(date)): RelogAttempt {
  return { submission, entries: relogEntries(pick, submission, meal), label: pick.label };
}

export function createRelogger(store: RelogStore) {
  let running = false;
  return {
    get busy() {
      return running;
    },
    /** Saves the attempt; resolves null if another save is still running (the tap is ignored). */
    async save(attempt: RelogAttempt): Promise<LogEntry[] | null> {
      if (running) return null;
      running = true;
      try {
        return await store.addEntries(attempt.submission.date, attempt.entries, attempt.submission.id);
      } finally {
        running = false;
      }
    },
    /**
     * Removes exactly these entries (the ones a re-log created).
     * 'removed': done. Throws on a CONFIRMED failure (the entries are still stored).
     * 'unknown': the write may or may not have landed; use `settleUndo`, do not assume either.
     */
    async undo(saved: LogEntry[]): Promise<UndoResult> {
      if (!saved.length) return 'removed';
      try {
        await store.deleteEntries(saved[0].date, saved.map((s) => s.id));
        return 'removed';
      } catch (e) {
        if (e instanceof UncertainWriteError) return 'unknown';
        throw e;
      }
    },
    /**
     * After an unknown Undo: re-read storage and look up the ORIGINAL saved ids. Gone = done;
     * any still there are removed (only those ids, never anything else). Throws if storage
     * can't be read or a confirmed failure occurs; may return 'unknown' again.
     */
    async settleUndo(saved: LogEntry[]): Promise<UndoResult> {
      if (!saved.length) return 'removed';
      const date = saved[0].date;
      const present: string[] = [];
      for (const s of saved) if (await store.findEntry(date, s.id)) present.push(s.id);
      if (!present.length) return 'removed';
      try {
        await store.deleteEntries(date, present);
        return 'removed';
      } catch (e) {
        if (e instanceof UncertainWriteError) return 'unknown';
        throw e;
      }
    },
  };
}
