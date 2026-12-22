/**
 * One validator for every amount a person types (Add, Replace, and the amount box on a food row).
 * It never rounds, clamps or guesses: what it accepts is exactly what is displayed and saved.
 */
export type AmountUnit = 'g' | 'ml' | 'serving';

/** Most grams one food can have on the log; keeps a typo like 1000000 from breaking the meal. */
export const MAX_ITEM_GRAMS = 10_000;

export const AMOUNT_LIMITS: Record<AmountUnit, { min: number; max: number }> = {
  g: { min: 1, max: MAX_ITEM_GRAMS },
  ml: { min: 1, max: MAX_ITEM_GRAMS },
  serving: { min: 0.1, max: 100 },
};

const UNIT_WORD: Record<AmountUnit, string> = { g: 'g', ml: 'ml', serving: 'servings' };

export type AmountResult = { ok: true; value: number } | { ok: false; error: string };

/** Digits with at most one "." or "," as the decimal mark. Nothing else (no signs, spaces inside, exponents). */
export function parseAmount(text: string, unit: AmountUnit): AmountResult {
  const raw = text.trim();
  if (!raw) return { ok: false, error: `Enter an amount in ${UNIT_WORD[unit]}.` };
  if (!/^(\d+[.,]?\d*|[.,]\d+)$/.test(raw)) {
    return { ok: false, error: /[.,].*[.,]/.test(raw) ? 'Use only one decimal point, like 12.5.' : 'Use numbers only, like 150 or 12.5.' };
  }
  const value = Number(raw.replace(',', '.'));
  const { min, max } = AMOUNT_LIMITS[unit];
  if (!Number.isFinite(value) || value <= 0) return { ok: false, error: 'The amount must be more than 0.' };
  if (value < min) return { ok: false, error: `The smallest amount is ${min} ${UNIT_WORD[unit]}.` };
  if (value > max) return { ok: false, error: `The most is ${max.toLocaleString('en-US')} ${UNIT_WORD[unit]}.` };
  return { ok: true, value };
}
