/**
 * Logging a suggested meal is two writes: the food-log entry, then the pantry deduction.
 * This tracks them separately so a failed deduction never makes the (already saved) meal
 * look unsaved, and a retry only ever repeats the deduction.
 *
 * Guarantees: within the running app, a meal is saved at most once per attempt and its
 * deduction is applied at most once. The pending state is held in memory only, so after
 * the app is closed in the "meal saved, pantry not updated" state the pantry has to be
 * adjusted by hand (the meal itself is safe).
 */
export type Used = { itemId: string; grams: number }[];

export type PendingPantry = {
  key: string;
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
  | { status: 'ignored' };

export type MealLoggerDeps = {
  saveMeal: () => Promise<{ id: string }>;
  deduct: (used: Used) => Promise<void>;
};

export type MealLogger = ReturnType<typeof createMealLogger>;

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function createMealLogger(onChange: () => void = () => {}) {
  const saving = new Set<string>();
  const pending = new Map<string, PendingPantry>();
  let snapshot: PendingPantry[] = [];
  const publish = () => {
    snapshot = [...pending.values()];
    onChange();
  };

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
      try {
        const saved = await deps.saveMeal(); // failure: nothing saved, nothing deducted
        if (!used || used.length === 0) return { status: 'complete', entryId: saved.id };
        try {
          await deps.deduct(used);
          return { status: 'complete', entryId: saved.id };
        } catch (error) {
          pending.set(key, { key, name: meal.name, calories: meal.calories, entryId: saved.id, used, retrying: false, error: msg(error) });
          publish();
          return { status: 'partial', entryId: saved.id, error };
        }
      } finally {
        saving.delete(key);
      }
    },

    /** Repeat only the pantry deduction for a meal that is already saved. */
    async retryPantry(key: string, deduct: MealLoggerDeps['deduct']): Promise<'complete' | 'failed' | 'ignored'> {
      const p = pending.get(key);
      if (!p || p.retrying) return 'ignored';
      pending.set(key, { ...p, retrying: true });
      publish();
      try {
        await deduct(p.used);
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
