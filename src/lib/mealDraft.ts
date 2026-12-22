import type { FoodItem } from '../types/log';
import { withAmount } from './itemNutrition';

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
  const primary: FoodItem = corrected ? { ...withAmount(standard, oldPrimary.grams, 'entered') } : standard;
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
  /** Session provenance of the title; without it, a title equal to the recognition title counts as automatic. */
  titleAuto?: boolean,
): DishDecision {
  let standard: FoodItem | null;
  try {
    standard = makeItem();
  } catch (error) {
    return { action: 'failed', error };
  }
  const titleIsOriginal = titleAuto ?? draft.title === baseline.title;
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

/**
 * The title a meal gets automatically: the main dish's name when there is one (a single recognised dish),
 * else the first three food names. Recognition, replace, add, remove and Save all use this one rule.
 */
export function autoTitle(items: FoodItem[], primaryId?: string): string {
  const primary = primaryId ? items.find((i) => i.id === primaryId) : undefined;
  if (primary) return primary.name.slice(0, 200);
  return items
    .map((i) => i.name)
    .slice(0, 3)
    .join(', ')
    .slice(0, 200);
}

/** The editable parts of a meal on a review screen. `titleAuto`: the title was generated, not typed by the person. */
export type EditState = {
  title: string;
  /** Session provenance: true until the person types a title of their own. */
  titleAuto: boolean;
  items: FoodItem[];
  /** 'dish': `primaryId` is the one main dish the Small / Medium / Large picker sizes. */
  mode: 'dish' | 'plate';
  primaryId?: string;
};

export type ItemsEvent =
  | { type: 'replace'; before: FoodItem; after: FoodItem }
  /** `restorePrimary`: this replacement had switched the main dish off, so Undo may bring it back. */
  | { type: 'undo'; before: FoodItem; after: FoodItem; restorePrimary: boolean };

const namesOf = (items: FoodItem[]) => JSON.stringify(items.map((i) => i.name));

/**
 * The meal after its foods changed (replace, add, remove, rename, undo; amounts alone never retitle).
 * - An automatic title follows the foods; a title the person typed is never touched, even if it looks like food names.
 * - The main dish is dropped when it is replaced or removed, so the portion picker never sizes another food with
 *   the old dish's serving. Undo restores it only if nothing has taken its place since, and never an absent id.
 * Nothing here re-runs recognition.
 */
export function applyItemsEdit(
  s: EditState,
  items: FoodItem[],
  event?: ItemsEvent,
): { state: EditState; primaryCleared: boolean; primaryRestored: boolean } {
  let { mode, primaryId } = s;
  let primaryCleared = false;
  let primaryRestored = false;
  if (primaryId && (!items.some((i) => i.id === primaryId) || (event?.type === 'replace' && event.before.id === primaryId))) {
    mode = 'plate';
    primaryId = undefined;
    primaryCleared = true;
  }
  if (event?.type === 'undo' && event.restorePrimary && !primaryId && mode === 'plate' && items.some((i) => i.id === event.before.id)) {
    mode = 'dish';
    primaryId = event.before.id;
    primaryRestored = true;
  }
  const title = s.titleAuto && namesOf(s.items) !== namesOf(items) ? autoTitle(items, primaryId) : s.title;
  return { state: { ...s, title, items, mode, primaryId }, primaryCleared, primaryRestored };
}

/** Foods can be replaced, added, removed or edited only while the draft is open (not saving, not locked for write recovery). */
export function canEditFoods(s: { saving: boolean; locked: boolean }): boolean {
  return !s.saving && !s.locked;
}
