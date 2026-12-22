import { replaceInList, retitleAfterChange } from '../features/foods/replace';
import type { FoodItem } from '../types/log';

/**
 * Rules for when a new recognition result may change the meal on the Log a meal
 * screen. Pure (no React, no models) so it is unit tested. The screen keeps a
 * `baseline`: the title and items as recognition last produced them. Anything that
 * differs from it is a correction by the person, and is never overwritten silently.
 */
export type Draft = { title: string; items: FoodItem[] };

export const MEAL_KEPT = 'Your current meal has been kept.';
export const NO_NEW_FOODS_MESSAGE = `Could not identify additional foods. ${MEAL_KEPT}`;

/** True when the person changed the title or any food (grams, name, an added or removed food) since `baseline`. */
export function isDraftEdited(draft: Draft, baseline: Draft): boolean {
  return draft.title !== baseline.title || JSON.stringify(draft.items) !== JSON.stringify(baseline.items);
}

export type PlateDecision =
  | { action: 'keep'; message: string }
  | { action: 'replace' }
  | { action: 'confirm' };

/**
 * What to do with a "multiple foods" result. Only a genuine detection can replace the
 * meal, and replacing corrections needs the person's OK. Judged against the draft as
 * it is when the result arrives, so a result that finishes after a manual edit asks first.
 */
export function planPlateResult(draft: Draft, baseline: Draft, result: { detected: boolean; items: FoodItem[] }): PlateDecision {
  if (!result.detected || !result.items.length) return { action: 'keep', message: NO_NEW_FOODS_MESSAGE };
  return isDraftEdited(draft, baseline) ? { action: 'confirm' } : { action: 'replace' };
}

/**
 * Switch the main dish (a dish chip) without losing the person's work: foods they
 * added stay, and a weight they corrected on the main dish carries over (all weights
 * are grams). `standard` is the new dish at its standard serving. The returned
 * baseline has the dish at that standard serving, so the carried weight and the
 * kept foods still count as corrections.
 */
export function switchPrimaryDish(
  draft: Draft,
  baseline: Draft,
  primaryId: string | undefined,
  standard: FoodItem,
): { items: FoodItem[]; baseline: Draft } {
  const oldPrimary = draft.items.find((i) => i.id === primaryId);
  const basePrimary = baseline.items.find((i) => i.id === primaryId);
  const corrected = !!oldPrimary && !!basePrimary && oldPrimary.grams !== basePrimary.grams;
  const primary: FoodItem = corrected ? { ...standard, grams: oldPrimary.grams, portion: `${oldPrimary.grams} g` } : standard;
  const others = draft.items.filter((i) => i.id !== primaryId);
  return {
    items: [primary, ...others],
    baseline: { title: standard.name, items: [standard] },
  };
}

export type DishDecision =
  /** Apply now: nothing the person did is lost. `title` is the title to show. */
  | { action: 'apply'; title: string; items: FoodItem[]; baseline: Draft }
  /** Replacing would drop corrections: ask first, and change nothing until they accept. */
  | { action: 'confirm'; title: string; items: FoodItem[]; baseline: Draft }
  /** The dish has no standard serving: only the title may change. */
  | { action: 'rename'; title: string; baseline: Draft }
  /** The dish lookup threw: nothing changes. */
  | { action: 'failed'; error: unknown };

/**
 * A dish chip was tapped. Never changes state itself; returns what to do. The title is
 * replaced only while it still matches the recognition title (or when the person accepts a
 * replacement); a title they typed is kept. `makeItem` builds the dish at its standard serving
 * (null: no serving). A throwing lookup gives 'failed'.
 */
export function planDishSwitch(
  draft: Draft,
  baseline: Draft,
  primaryId: string | undefined,
  dishName: string,
  makeItem: () => FoodItem | null,
): DishDecision {
  let standard: FoodItem | null;
  try {
    standard = makeItem();
  } catch (error) {
    return { action: 'failed', error };
  }
  const titleIsOriginal = draft.title === baseline.title;
  const title = titleIsOriginal ? dishName : draft.title;
  if (!standard) return { action: 'rename', title, baseline: titleIsOriginal ? { ...baseline, title } : baseline };
  if (primaryId) {
    const next = switchPrimaryDish(draft, baseline, primaryId, standard);
    return { action: 'apply', title, items: next.items, baseline: next.baseline };
  }
  // After a plate detection there is no single main dish: the chip replaces the foods.
  const replacement = { title: dishName, items: [standard] };
  const result = { title: dishName, items: [standard], baseline: replacement };
  return isDraftEdited(draft, baseline) ? { action: 'confirm', ...result } : { action: 'apply', ...result };
}

/** Saving is locked while a plate analysis runs or a save is in flight (both Save buttons use this). */
export function canSave(s: { saving: boolean; analyzing: boolean; itemCount: number }): boolean {
  return !s.saving && !s.analyzing && s.itemCount > 0;
}

/** Request ids for async results: only the latest request may apply, and `invalidate` cancels it. */
export class RequestGate {
  private current = 0;
  start(): number {
    return ++this.current;
  }
  invalidate(): void {
    this.current++;
  }
  isCurrent(id: number): boolean {
    return id === this.current;
  }
}

/**
 * Synchronous "a save is in progress" flag. React state updates after the press handler
 * returns, so two quick presses could both pass a `saving` check; this flips immediately.
 * While held, analysis, recognition and dish switching must not start. `end` releases it
 * after a failed save (the draft was never changed, so nothing is lost).
 */
export class SaveGuard {
  private held = false;
  tryBegin(): boolean {
    if (this.held) return false;
    this.held = true;
    return true;
  }
  end(): void {
    this.held = false;
  }
  isHeld(): boolean {
    return this.held;
  }
}

/** Foods can be replaced, added or removed only while the draft is open for editing (not saving, not locked for write recovery). */
export function canEditFoods(s: { saving: boolean; locked: boolean }): boolean {
  return !s.saving && !s.locked;
}

/** Which item the Small / Medium / Large picker belongs to ('dish' mode), if any. */
export type PrimaryState = { mode: 'dish' | 'plate'; primaryId?: string };

/**
 * The draft after the person replaced `before` with `after` (same row id). The title follows the foods only
 * while it is automatic. If the main dish was replaced, the portion picker is switched off: it would
 * otherwise size the new food with the old dish's serving. Foods the person added stay; nothing is re-analysed.
 */
export function draftAfterReplace(draft: Draft, primary: PrimaryState, before: FoodItem, after: FoodItem): { draft: Draft; primary: PrimaryState } {
  const items = replaceInList(draft.items, before.id, after);
  if (!items) return { draft, primary };
  return {
    draft: { title: retitleAfterChange(draft.title, draft.items, items, before.name, after.name), items },
    primary: before.id === primary.primaryId ? { mode: 'plate' } : primary,
  };
}

/** Undo of `draftAfterReplace`: the old food back, the title back if it still follows the foods, and the picker as it was. */
export function draftAfterUndo(draft: Draft, current: PrimaryState, saved: PrimaryState, before: FoodItem, after: FoodItem): { draft: Draft; primary: PrimaryState } {
  const items = replaceInList(draft.items, after.id, before);
  if (!items) return { draft, primary: current };
  return {
    draft: { title: retitleAfterChange(draft.title, draft.items, items, after.name, before.name), items },
    primary: saved,
  };
}
