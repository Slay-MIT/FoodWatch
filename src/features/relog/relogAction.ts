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
};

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
    /** Removes exactly these entries (the ones a re-log created). Throws if storage refuses. */
    async undo(saved: LogEntry[]): Promise<void> {
      if (!saved.length) return;
      await store.deleteEntries(saved[0].date, saved.map((s) => s.id));
    },
  };
}
