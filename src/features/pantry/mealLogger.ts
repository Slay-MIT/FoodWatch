/**
 * Logging a suggested meal is two writes: the food-log entry, then the pantry deduction.
 * This tracks them separately so a failed deduction never makes the (already saved) meal
 * look unsaved, and a retry only ever repeats the deduction.
 *
 * Guarantees: within the running app, a meal is saved at most once per attempt and its
 * deduction is applied at most once. The pending state is held in memory only, so after
 * the app is closed in the "meal saved, pantry not updated" state the pantry has to be
 * adjusted by hand (the meal itself is safe).
 *
 * Every attempt has a stable operation id (also the log entry's id). A save or deduction
 * whose result is UNKNOWN (UncertainWriteError: the write threw and the read-back failed)
 * is repeated with that same id, and the stores skip it if the original actually landed.
 */
import { UncertainWriteError } from '../../lib/ambiguousWrite';

export type Used = { itemId: string; grams: number }[];

export type PendingPantry = {
  key: string;
  /** 'save': the meal's save may or may not be stored. 'pantry': the meal is saved, the deduction is not. */
  stage: 'save' | 'pantry';
  opId: string;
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
  | { status: 'uncertain'; opId: string; error: unknown }
  | { status: 'ignored' };

export type MealLoggerDeps = {
  /** Must be safe to repeat with the same `opId` (the store returns the existing entry). */
  saveMeal: (opId: string) => Promise<{ id: string }>;
  /** Must be safe to repeat with the same `opId`. */
  deduct: (used: Used, opId: string) => Promise<void>;
};

export type MealLogger = ReturnType<typeof createMealLogger>;

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

let counter = 0;
const newOpId = () => `meal-${Date.now().toString(36)}-${(counter++).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export function createMealLogger(onChange: () => void = () => {}, makeId: () => string = newOpId) {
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
    opId: string,
    meal: { name: string; calories: number },
    used: Used | null,
    deps: MealLoggerDeps,
  ): Promise<LogOutcome> {
    const base = { key, opId, name: meal.name, calories: meal.calories, used: used ?? [], retrying: false };
    let saved: { id: string };
    try {
      saved = await deps.saveMeal(opId); // confirmed failure: nothing saved, nothing deducted
    } catch (error) {
      if (error instanceof UncertainWriteError) {
        // Maybe stored, maybe not: keep the operation id and let the user repeat the same save.
        pending.set(key, { ...base, stage: 'save', entryId: opId, error: msg(error) });
        saveDeps.set(key, deps);
        publish();
        return { status: 'uncertain', opId, error };
      }
      throw error;
    }
    pending.delete(key);
    if (!used || used.length === 0) {
      publish();
      return { status: 'complete', entryId: saved.id };
    }
    try {
      await deps.deduct(used, opId);
      publish();
      return { status: 'complete', entryId: saved.id };
    } catch (error) {
      pending.set(key, { ...base, stage: 'pantry', entryId: saved.id, error: msg(error) });
      publish();
      return { status: 'partial', entryId: saved.id, error };
    }
  }

  return {
    /** Pending pantry recoveries; a new array only when something changed. */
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
      const opId = makeId();
      try {
        return await saveThenDeduct(key, opId, meal, used, deps);
      } finally {
        saving.delete(key);
      }
    },

    /** Repeat the save of a meal whose first save had an unknown result (same operation id, so it can't duplicate). */
    async retrySave(key: string, deps: MealLoggerDeps | undefined = saveDeps.get(key)): Promise<LogOutcome> {
      const p = pending.get(key);
      if (!p || !deps || p.stage !== 'save' || p.retrying) return { status: 'ignored' };
      pending.set(key, { ...p, retrying: true });
      publish();
      try {
        return await saveThenDeduct(key, p.opId, { name: p.name, calories: p.calories }, p.used, deps);
      } catch (error) {
        pending.set(key, { ...p, retrying: false, error: msg(error) });
        publish();
        throw error;
      }
    },

    /** Repeat only the pantry deduction for a meal that is already saved. */
    async retryPantry(key: string, deduct: MealLoggerDeps['deduct']): Promise<'complete' | 'failed' | 'ignored'> {
      const p = pending.get(key);
      if (!p || p.stage !== 'pantry' || p.retrying) return 'ignored';
      pending.set(key, { ...p, retrying: true });
      publish();
      try {
        await deduct(p.used, p.opId);
        pending.delete(key);
        publish();
        return 'complete';
      } catch (error) {
        pending.set(key, { ...p, retrying: false, error: msg(error) });
        publish();
        return 'failed';
      }
    },

    /** Give up on the pantry update; the saved meal stays. */
    dismiss(key: string) {
      const p = pending.get(key);
      if (!p || p.retrying) return;
      pending.delete(key);
      publish();
    },
  };
}
