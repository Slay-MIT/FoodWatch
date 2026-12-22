import { AMOUNT_LIMITS, type AmountUnit } from '../../lib/amount';
import { itemAmount, withAmount } from '../../lib/itemNutrition';
import type { FoodItem } from '../../types/log';
import { amountIn, packageOptions, parsePortion, portionOrigin, portionUnits, type PortionInput } from './portion';

/**
 * The portion editor's state transitions as pure functions, so the screen only renders them and the behaviour
 * can be tested without a UI. `native` is the one canonical amount, in the item's own unit (g, ml, or servings
 * of unknown weight). It is never recomputed from the rounded text: the text is only a view of it, and it changes
 * only when the person changes the amount (types, steps, picks a chip). Switching the unit just re-displays it.
 */
export type PortionState = {
  unit: AmountUnit;
  native: number;
  text: string;
  input: PortionInput;
  /** Unit the person typed in (a typed servings count is a conversion; typed grams are not). */
  typedUnit: AmountUnit;
  weighed: boolean;
  error?: string;
};

export const fmtAmount = (n: number) => String(Math.round(n * 100) / 100);

export function initPortion(item: FoodItem): PortionState {
  const unit = portionUnits(item)[0];
  const native = itemAmount(item).amount;
  return { unit, native, text: fmtAmount(native), input: 'none', typedUnit: unit, weighed: item.amountOrigin === 'measured' };
}

/** Same amount, shown in another unit. Nothing is parsed, rounded or recalculated. */
export function switchUnit(s: PortionState, item: FoodItem, unit: AmountUnit): PortionState {
  if (!portionUnits(item).includes(unit)) return s;
  return { ...s, unit, text: fmtAmount(amountIn(item, unit, s.native)), error: undefined };
}

const setNative = (s: PortionState, item: FoodItem, native: number, how: PortionInput, typedUnit = s.typedUnit): PortionState => ({
  ...s,
  native,
  text: fmtAmount(amountIn(item, s.unit, native)),
  input: how,
  typedUnit,
  // A weighed amount that is then changed was not weighed at that new value; the person can say so again.
  weighed: native === s.native ? s.weighed : false,
  error: undefined,
});

/** Text typed in the current unit. A bad value keeps the last good amount and reports why. */
export function typeAmount(s: PortionState, item: FoodItem, text: string): PortionState {
  const p = parsePortion(item, s.unit, text);
  if (!p.ok) return { ...s, text, input: 'typed', typedUnit: s.unit, error: p.error };
  return { ...setNative(s, item, p.native, 'typed', s.unit), text };
}

/** Step size in the item's own unit: half a serving in servings, else 10 (or 5 under 50) of g or ml. */
export function stepSize(item: FoodItem, unit: AmountUnit, cur: number): number {
  const native = itemAmount(item).unit;
  if (unit === 'serving') return native === 'serving' ? 0.5 : (item.serving?.amount ?? 0) * 0.5;
  return cur >= 50 ? 10 : 5;
}

export function stepAmount(s: PortionState, item: FoodItem, dir: 1 | -1): PortionState {
  const size = stepSize(item, s.unit, s.native);
  if (!(size > 0)) return s;
  const { min, max } = AMOUNT_LIMITS[itemAmount(item).unit];
  const native = Math.min(Math.max(s.native + dir * size, min), max);
  return setNative(s, item, native, 'step');
}

/** A chip (serving multiple, standard size or package part) sets an exact native amount. */
export function pickAmount(s: PortionState, item: FoodItem, native: number, how: 'quick' | 'size' | 'package'): PortionState {
  return setNative(s, item, native, how);
}

export const setWeighed = (s: PortionState, weighed: boolean): PortionState => ({ ...s, weighed });

/** The item as it would be after Confirm, or undefined while the amount is invalid. */
export function portionResult(s: PortionState, item: FoodItem): FoodItem | undefined {
  if (s.error) return undefined;
  return withAmount(item, s.native, portionOrigin(item, s.native, s.input, s.typedUnit, s.weighed));
}

export { packageOptions };
