import { AMOUNT_LIMITS } from '../../lib/amount';
import { itemNutrients, withAmount } from '../../lib/itemNutrition';
import type { AmountOrigin, FoodItem } from '../../types/log';

/**
 * "Set total food weight": the person weighed the whole plate (food only) and the estimated portions are scaled
 * to fit. Only estimates move (the photo's guess, a database standard serving, a default, an earlier adjustment,
 * a carried-over weight). Anything the person entered, confirmed or weighed, a saved or package serving, and
 * anything with no gram weight (ml, servings of unknown weight) is left exactly as it is; items from before
 * origins were recorded are left alone too. Pure: nothing is applied until the screen takes `items`.
 */
const ELIGIBLE = new Set<AmountOrigin>(['ai-photo', 'standard', 'fallback', 'adjusted', 'carried']);

export type FitFailure = 'invalid-total' | 'no-eligible' | 'below-fixed' | 'too-small';

export type ExcludedItem = { id: string; name: string; why: string };

export type FitResult =
  | {
      ok: true;
      items: FoodItem[];
      changes: { id: string; name: string; before: number; after: number; kcalBefore: number; kcalAfter: number }[];
      excluded: ExcludedItem[];
      totalBefore: number;
      totalAfter: number;
      kcalBefore: number;
      kcalAfter: number;
    }
  | { ok: false; reason: FitFailure; message: string; fixedGrams?: number };

const why = (i: FoodItem): string | undefined => {
  if (i.measure) return i.measure.unit === 'ml' ? 'measured in ml, which cannot be turned into grams' : 'counted in servings of unknown weight';
  if (!i.amountOrigin) return 'saved before amounts were tracked, so it is not changed';
  if (!ELIGIBLE.has(i.amountOrigin)) return 'you set this amount, so it is kept';
  return undefined;
};

export function fitToTotal(items: FoodItem[], total: number): FitResult {
  if (!Number.isFinite(total) || total <= 0) return { ok: false, reason: 'invalid-total', message: 'Enter a total weight above 0 g.' };
  const eligible = items.filter((i) => !why(i));
  const fixed = items.filter((i) => !i.measure && why(i));
  if (!eligible.length) return { ok: false, reason: 'no-eligible', message: 'Every portion here is already set by you or has no gram weight, so there is nothing to adjust.' };
  const fixedGrams = fixed.reduce((t, i) => t + i.grams, 0);
  const remaining = total - fixedGrams;
  if (remaining < 0) return { ok: false, reason: 'below-fixed', fixedGrams, message: `The total is less than the ${Math.round(fixedGrams * 10) / 10} g you already set.` };
  if (remaining < eligible.length * AMOUNT_LIMITS.g.min) return { ok: false, reason: 'too-small', fixedGrams, message: 'That total leaves less than 1 g for each estimated food.' };

  // Work in tenths of a gram so the parts add up exactly; the leftover tenths go to the largest remainders.
  const eligibleSum = eligible.reduce((t, i) => t + i.grams, 0);
  const target = Math.round(remaining * 10);
  const raw = eligible.map((i) => (i.grams / eligibleSum) * target);
  const tenths = raw.map((r) => Math.max(Math.floor(r), AMOUNT_LIMITS.g.min * 10));
  let left = target - tenths.reduce((t, x) => t + x, 0);
  const order = raw.map((r, k) => ({ k, frac: r - Math.floor(r) })).sort((a, b) => b.frac - a.frac);
  for (let n = 0; left > 0 && order.length; n = (n + 1) % order.length, left--) tenths[order[n].k]++;
  for (let n = 0; left < 0 && n < 10 * eligible.length; n = (n + 1) % eligible.length) {
    if (tenths[n] > AMOUNT_LIMITS.g.min * 10) {
      tenths[n]--;
      left++;
    }
  }
  if (left !== 0 || tenths.some((x) => x / 10 > AMOUNT_LIMITS.g.max)) return { ok: false, reason: 'too-small', fixedGrams, message: 'That total cannot be shared between the estimated foods.' };

  const byId = new Map(eligible.map((i, k) => [i.id, tenths[k] / 10]));
  const next = items.map((i) => (byId.has(i.id) ? withAmount(i, byId.get(i.id)!, 'adjusted') : i));
  const sum = (l: FoodItem[]) => l.filter((i) => !i.measure).reduce((t, i) => t + i.grams, 0);
  const kcal = (l: FoodItem[]) => l.reduce((t, i) => t + itemNutrients(i).calories, 0);
  return {
    ok: true,
    items: next,
    changes: eligible.map((i, k) => ({ id: i.id, name: i.name, before: i.grams, after: tenths[k] / 10, kcalBefore: itemNutrients(i).calories, kcalAfter: itemNutrients(next.find((x) => x.id === i.id)!).calories })),
    excluded: items.flatMap((i) => (why(i) ? [{ id: i.id, name: i.name, why: why(i)! }] : [])),
    totalBefore: sum(items),
    totalAfter: sum(next),
    kcalBefore: kcal(items),
    kcalAfter: kcal(next),
  };
}
