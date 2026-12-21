import { UncertainWriteError } from './ambiguousWrite';
import { newSubmission, type Submission } from './submission';
import type { LogEntry } from '../types/log';

/**
 * "Log again" on a meal (Today's long-press menu, the meal editor). One tap = one
 * Submission, made before the first storage call. If the result is unknown, the Submission
 * (and the copied meal) are kept, so the next tap or "Check and retry" repeats the SAME
 * save, which the store recognises by id instead of adding a second meal. After a save
 * completes (or confirmed-fails) nothing is kept, so a deliberate repeat is a new meal.
 * Rapid taps on one meal are ignored while a save runs. Memory only: lost on app restart.
 */
export type AgainDeps = {
  again: (entry: LogEntry, submission: Submission) => Promise<LogEntry>;
  find: (date: string, id: string) => Promise<LogEntry | undefined>;
};

export type AgainResult = { status: 'saved'; entry: LogEntry } | { status: 'unknown' } | { status: 'ignored' };

export function createLogAgain(deps: AgainDeps, makeSubmission: () => Submission = () => newSubmission()) {
  const busy = new Set<string>();
  const pending = new Map<string, { submission: Submission; entry: LogEntry }>();

  async function run(source: LogEntry): Promise<AgainResult> {
    const key = source.id;
    if (busy.has(key)) return { status: 'ignored' }; // before any await
    busy.add(key);
    // A retry reuses the earlier Submission and the meal as it was then, so the payload is identical.
    const earlier = pending.get(key);
    const attempt = earlier ?? { submission: makeSubmission(), entry: source };
    try {
      const saved = await deps.again(attempt.entry, attempt.submission);
      pending.delete(key);
      return { status: 'saved', entry: saved };
    } catch (error) {
      if (error instanceof UncertainWriteError) {
        pending.set(key, attempt);
        return { status: 'unknown' };
      }
      // A first attempt that confirmed-failed stored nothing: forget it. But an earlier unknown
      // attempt stays pending on ANY error (e.g. storage still unreadable) until its outcome is
      // positively established, so the retry keeps the same id, date and time.
      if (!earlier) pending.delete(key);
      throw error;
    } finally {
      busy.delete(key);
    }
  }

  return {
    run,
    isPending: (sourceId: string) => pending.has(sourceId),
    /** After an unknown result: is the meal stored? Rejects (stays pending) if storage can't be read. Keeps the Submission when it is not stored. */
    async check(sourceId: string): Promise<'found' | 'none' | 'ignored'> {
      const p = pending.get(sourceId);
      if (!p || busy.has(sourceId)) return 'ignored';
      const found = await deps.find(p.submission.date, p.submission.id);
      // Found: done. Not found: the Submission (id, date, time) is KEPT, so an explicit retry
      // saves under the original day even if midnight has passed.
      if (found) pending.delete(sourceId);
      return found ? 'found' : 'none';
    },
  };
}
