/**
 * Logging a suggested meal is two writes: the food-log entry, then the pantry deduction.
 * This tracks them separately so a failed deduction never makes the (already saved) meal
 * look unsaved, and a retry only ever repeats the deduction.
 *
 * Each Log tap creates one Submission (id, date, time) up front, before any storage call,
 * and every retry of that tap reuses it: the id is the log entry's id (so a repeated save
 * is recognised, never duplicated) and the date/time are fixed (so a retry after midnight
 * still lands on the original day). A deliberate second Log tap makes a new Submission.
 *
 * Guarantees hold within the running app only. The pending state lives in memory: after
 * the app is closed in the "meal saved, pantry not updated" state the pantry has to be
 * adjusted by hand (the meal itself is safe), and an uncertain save can't be re-checked.
 * This is not an exactly-once guarantee.
 */
import { UncertainWriteError, UnverifiedDeductionError } from '../../lib/ambiguousWrite';
import { newSubmission, type Submission } from '../../lib/submission';

export type Used = { itemId: string; grams: number }[];

export type PendingPantry = {
  key: string;
  /**
   * 'save': the meal's save may or may not be stored (Check and retry).
   * 'pantry': the meal is saved, the deduction failed (Retry / Dismiss).
   * 'unverified': the meal is saved; whether the deduction applied can't be told (Dismiss only).
   */
  stage: 'save' | 'pantry' | 'unverified';
  submission: Submission;
  name: string;
  calories: number;
  entryId: string;
  used: Used;
  retrying: boolean;
  error: string;
};

export type LogOutcome =
  | { status: 'complete'; entryId: string }
  | { status: 'partial'; entryId: string; error: unknown }
  | { status: 'unverified'; entryId: string }
  | { status: 'uncertain'; submission: Submission; error: unknown }
  | { status: 'ignored' };

export type MealLoggerDeps = {
  /** Must be safe to repeat with the same submission (the store returns the existing entry). */
  saveMeal: (submission: Submission) => Promise<{ id: string }>;
  /** Must be safe to repeat with the same opId (the pantry skips an earlier attempt that landed). */
  deduct: (used: Used, opId: string) => Promise<void>;
};

export type MealLogger = ReturnType<typeof createMealLogger>;

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function createMealLogger(onChange: () => void = () => {}, makeSubmission: () => Submission = () => newSubmission()) {
  const saving = new Set<string>();
  const pending = new Map<string, PendingPantry>();
  const saveDeps = new Map<string, MealLoggerDeps>(); // so a save retry can run without the original card
  let snapshot: PendingPantry[] = [];
  const publish = () => {
    snapshot = [...pending.values()];
    onChange();
  };

  async function saveThenDeduct(
    key: string,
    submission: Submission,
    meal: { name: string; calories: number },
    used: Used | null,
    deps: MealLoggerDeps,
  ): Promise<LogOutcome> {
    const base = { key, submission, name: meal.name, calories: meal.calories, used: used ?? [], retrying: false };
    let saved: { id: string };
    try {
      saved = await deps.saveMeal(submission); // confirmed failure: nothing saved, nothing deducted
    } catch (error) {
      if (error instanceof UncertainWriteError) {
        // Maybe stored, maybe not: keep the submission and let the user repeat the same save.
        pending.set(key, { ...base, stage: 'save', entryId: submission.id, error: msg(error) });
        saveDeps.set(key, deps);
        publish();
        return { status: 'uncertain', submission, error };
      }
      throw error;
    }
    pending.delete(key);
    if (!used || used.length === 0) {
      publish();
      return { status: 'complete', entryId: saved.id };
    }
    try {
      await deps.deduct(used, submission.id);
      publish();
      return { status: 'complete', entryId: saved.id };
    } catch (error) {
      if (error instanceof UnverifiedDeductionError) {
        pending.set(key, { ...base, stage: 'unverified', entryId: saved.id, error: msg(error) });
        publish();
        return { status: 'unverified', entryId: saved.id };
      }
      pending.set(key, { ...base, stage: 'pantry', entryId: saved.id, error: msg(error) });
      publish();
      return { status: 'partial', entryId: saved.id, error };
    }
  }

  return {
    /** Pending recoveries; a new array only when something changed. */
    list: () => snapshot,
    isBusy: (key: string) => saving.has(key) || pending.has(key),

    /**
     * Save the meal, then (if `used`) deduct it. Throws only when the meal itself was not
     * saved; a failed deduction after a saved meal resolves as 'partial'.
     */
    async log(
      key: string,
      meal: { name: string; calories: number },
      used: Used | null,
      deps: MealLoggerDeps,
    ): Promise<LogOutcome> {
      // Guard first, before any await, so rapid taps in one tick can't both get through.
      if (saving.has(key) || pending.has(key)) return { status: 'ignored' };
      saving.add(key);
      try {
        return await saveThenDeduct(key, makeSubmission(), meal, used, deps);
      } finally {
        saving.delete(key);
      }
    },

    /** Repeat the save of a meal whose first save had an unknown result (same submission, so it can't duplicate). */
    async retrySave(key: string, deps: MealLoggerDeps | undefined = saveDeps.get(key)): Promise<LogOutcome> {
      const p = pending.get(key);
      if (!p || !deps || p.stage !== 'save' || p.retrying) return { status: 'ignored' };
      pending.set(key, { ...p, retrying: true });
      publish();
      try {
        return await saveThenDeduct(key, p.submission, { name: p.name, calories: p.calories }, p.used, deps);
      } catch (error) {
        pending.set(key, { ...p, retrying: false, error: msg(error) });
        publish();
        throw error;
      }
    },

    /** Repeat only the pantry deduction for a meal that is already saved. */
    async retryPantry(key: string, deduct: MealLoggerDeps['deduct']): Promise<'complete' | 'failed' | 'unverified' | 'ignored'> {
      const p = pending.get(key);
      if (!p || p.stage !== 'pantry' || p.retrying) return 'ignored';
      pending.set(key, { ...p, retrying: true });
      publish();
      try {
        await deduct(p.used, p.submission.id);
        pending.delete(key);
        publish();
        return 'complete';
      } catch (error) {
        const unverified = error instanceof UnverifiedDeductionError;
        pending.set(key, { ...p, stage: unverified ? 'unverified' : 'pantry', retrying: false, error: msg(error) });
        publish();
        return unverified ? 'unverified' : 'failed';
      }
    },

    /** Give up on the pantry update; the saved meal stays. */
    dismiss(key: string) {
      const p = pending.get(key);
      if (!p || p.retrying) return;
      pending.delete(key);
      saveDeps.delete(key);
      publish();
    },
  };
}
