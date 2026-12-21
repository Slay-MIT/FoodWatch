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
