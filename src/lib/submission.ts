import { dayKey } from './dates';

/**
 * One logical "log this meal" action by the user: created once (first Save of a draft, one
 * pantry Log tap, one re-log tap) BEFORE the first storage attempt, and reused unchanged by
 * every retry of that action. `id` becomes the log entry's id, so a repeated attempt is
 * recognised as the same save and can never add a second meal. A deliberately repeated meal
 * gets a new Submission. Date and time are fixed here, so a retry after midnight still
 * lands on the original day.
 */
export type Submission = { id: string; date: string; time: string };

let counter = 0;

/** `date` is the day the user chose (e.g. a past day opened from the calendar); default is today. */
export function newSubmission(date: string = dayKey(), now: Date = new Date()): Submission {
  const id = `${now.getTime().toString(36)}-${(counter++).toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return { id, date, time: now.toISOString() };
}

/** An entry with this id is already stored, but with different contents: the new edits were NOT saved. */
export class SubmissionConflictError extends Error {
  constructor(public readonly id: string) {
    super('This meal was already saved with different details. Open it from the log to edit it.');
    this.name = 'SubmissionConflictError';
  }
}
