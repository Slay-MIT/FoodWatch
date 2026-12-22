import { UncertainWriteError } from './ambiguousWrite';
import { newSubmission, SubmissionConflictError, type Submission } from './submission';
import type { LogEntry } from '../types/log';
import { amountKey } from './itemNutrition';

/**
 * Save flow for a meal being edited on a screen (add / log-food).
 *
 * The Submission is created at the FIRST Save press and kept for every later press, so a
 * retry can't add a second meal. States:
 *   editing  normal; Save allowed (also after a confirmed failure, with the same Submission)
 *   saving   a save is running; further presses are ignored (set before the first await)
 *   locked   the save's result is unknown: edits and Save are blocked until `check` or `discard`
 *   closed   saved, or discarded: the screen should leave
 *
 * In-session only: the draft and its Submission are lost if the app is closed.
 */
export type DraftState = 'editing' | 'saving' | 'locked' | 'closed';

export type DraftDeps = {
  add: (entry: LogEntry) => Promise<LogEntry>;
  find: (date: string, id: string) => Promise<LogEntry | undefined>;
};

export type SaveResult =
  | { status: 'saved'; entry: LogEntry }
  | { status: 'locked'; error: unknown }
  | { status: 'conflict'; error: SubmissionConflictError }
  | { status: 'ignored' };

export type CheckResult = { status: 'found'; entry: LogEntry; draftDiffers: boolean } | { status: 'none' } | { status: 'ignored' };

export function createDraftSaver(deps: DraftDeps, date: string, onChange: () => void = () => {}, makeSubmission: (d: string) => Submission = newSubmission) {
  let state: DraftState = 'editing';
  let submission: Submission | undefined;
  const set = (s: DraftState) => {
    state = s;
    onChange();
  };

  return {
    state: () => state,
    submission: () => submission,

    async save(build: (s: Submission) => Omit<LogEntry, 'id' | 'date' | 'time'>): Promise<SaveResult> {
      if (state !== 'editing') return { status: 'ignored' };
      state = 'saving'; // before any await
      onChange();
      submission ??= makeSubmission(date);
      const entry: LogEntry = { ...build(submission), id: submission.id, date: submission.date, time: submission.time };
      try {
        const saved = await deps.add(entry);
        set('closed');
        return { status: 'saved', entry: saved };
      } catch (error) {
        if (error instanceof UncertainWriteError) {
          set('locked');
          return { status: 'locked', error };
        }
        set('editing'); // confirmed failure: draft stays editable, same Submission
        if (error instanceof SubmissionConflictError) return { status: 'conflict', error };
        throw error;
      }
    },

    /**
     * After an unknown result: look in storage. Found: the screen should close and any
     * further edits go through the log entry. Not found: unlock the draft. Rejects (still
     * locked) when storage can't be read.
     */
    async check(current?: (s: Submission) => Omit<LogEntry, 'id' | 'date' | 'time'>): Promise<CheckResult> {
      if (state !== 'locked' || !submission) return { status: 'ignored' };
      const found = await deps.find(submission.date, submission.id);
      if (!found) {
        set('editing');
        return { status: 'none' };
      }
      const key = (d: { title: string; meal: string; items: LogEntry['items'] }) => JSON.stringify([d.title, d.meal, d.items.map((i) => [i.name, ...amountKey(i), i.measure?.per.calories ?? i.per100g.calories])]);
      const draftDiffers = !!current && key(current(submission)) !== key(found);
      set('closed');
      return { status: 'found', entry: found, draftDiffers };
    },

    discard() {
      if (state === 'saving') return;
      set('closed');
    },
  };
}
