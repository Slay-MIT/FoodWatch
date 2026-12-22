import { newId } from '../../lib/id';
import { portionText } from '../../lib/itemNutrition';
import { barcodeKey } from '../pantry/barcode';
import type { AmountOrigin, FoodItem, ManualSource, ServingRef } from '../../types/log';
import { ZERO_NUTRIENTS, type Nutrients, type NutritionFacts } from '../../types/nutrition';

/**
 * Pure helpers for logging food without a photo. No React or storage here,
 * so they can be tested with `npm test`.
 */

/** A food the user saved for reuse ("My foods"). Values are per 100 g. */
export type MyFood = {
  id: string;
  name: string;
  per100g: Nutrients;
  /** One serving in grams, when known. Used as the default amount. */
  servingGrams?: number;
  /**
   * How `per100g` was entered. 'serving' with no servingGrams means the values are for ONE serving of unknown
   * weight (so they are not per 100 g). Absent on foods saved before this existed: the basis is unknown and is
   * never guessed (they are treated as per 100 g, as they always were).
   */
  basis?: FoodBasis;
  /** One serving in ml, for a food measured by volume (a package label's serving). */
  servingMl?: number;
  /** Package size in g or ml (the label's, kept apart from a serving). */
  packageGrams?: number;
  packageMl?: number;
  /** EAN/UPC code, so scanning the same package again finds this food offline. */
  barcode?: string;
  from: 'custom' | 'barcode';
  /** ISO time it was last logged, for the "Recent" list. */
  lastUsed: string;
};

/** How a food's numbers were entered. */
export type FoodBasis = 'per100g' | 'serving' | 'per100ml';

/**
 * What a food's amount means, from its fields alone:
 *  gram-based: per 100 g, or a serving with a known weight (amount is grams);
 *  serving-unknown: per one serving of unknown weight (amount is servings, never grams);
 *  per100ml: amount is ml;
 *  legacy: saved before `basis` existed; treated as gram-based, without claiming to know.
 * A missing servingGrams alone does NOT make a food serving-based.
 */
export type QuantityKind = 'gram' | 'serving-unknown' | 'per100ml' | 'legacy';
export function quantityKind(food: { basis?: FoodBasis; servingGrams?: number }): QuantityKind {
  if (food.basis === 'per100ml') return 'per100ml';
  if (food.basis === 'serving') return food.servingGrams && food.servingGrams > 0 ? 'gram' : 'serving-unknown';
  return food.basis === 'per100g' ? 'gram' : 'legacy';
}

/** What the user typed into the custom food form. Empty strings count as 0. */
export type CustomFoodInput = {
  name: string;
  /** Whether the numbers are for one serving (as on most US labels) or for 100 g. */
  basis: 'serving' | '100g' | '100ml';
  /** Grams in one serving. Optional for 'serving': without it we can't scale by weight. */
  servingGrams?: number;
  /** Millilitres in one serving, for a '100ml' food. */
  servingMl?: number;
  /** Servings eaten (basis 'serving') or grams eaten (basis '100g'). */
  amount: number;
  values: Partial<Nutrients>;
};

const r1 = (n: number) => Math.round(n * 10) / 10;

function cleanValues(v: Partial<Nutrients>): Nutrients {
  const out = { ...ZERO_NUTRIENTS };
  for (const k of Object.keys(out) as (keyof Nutrients)[]) {
    const x = v[k];
    out[k] = typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : 0;
  }
  return out;
}

function scale(n: Nutrients, f: number): Nutrients {
  const out = { ...ZERO_NUTRIENTS };
  for (const k of Object.keys(out) as (keyof Nutrients)[]) out[k] = n[k] * f;
  return out;
}

const plural = (n: number, word: string) => `${r1(n)} ${word}${n === 1 ? '' : 's'}`;

/**
 * Turn the custom food form into a log item plus the values to save.
 * Per-serving values with no serving weight are kept per serving: the item counts servings (`measure`) and
 * its grams are 0, so no weight is invented (1 serving = the typed values, 2 servings = double).
 * The saved food then has basis 'serving' and its `per100g` field holds the per-serving values.
 */
export function customFoodToItem(input: CustomFoodInput): { item: FoodItem; per100g: Nutrients; servingGrams?: number; servingMl?: number; basis: FoodBasis } {
  const values = cleanValues(input.values);
  const amount = input.amount > 0 ? input.amount : 1;
  const name = input.name.trim();
  const source = { kind: 'manual', from: 'custom' } as const;
  if (input.basis === '100ml') {
    // A drink's numbers stay per 100 ml and its amount stays in ml: no density, never read as per 100 g.
    const ml = input.servingMl && input.servingMl > 0 ? input.servingMl : undefined;
    const item: FoodItem = {
      id: newId(),
      name,
      grams: 0,
      portion: '',
      per100g: ZERO_NUTRIENTS,
      source,
      confidence: 'high',
      measure: { unit: 'ml', amount, per: values },
      amountOrigin: 'entered',
      ...(ml ? { serving: { label: '1 serving', amount: ml, unit: 'ml' as const, from: 'saved' as const } } : {}),
    };
    item.portion = portionText(item);
    return { item, per100g: values, servingMl: ml, basis: 'per100ml' };
  }
  if (input.basis === '100g') {
    return {
      item: { id: newId(), name, grams: amount, portion: `${r1(amount)} g`, per100g: values, source, confidence: 'high', amountOrigin: 'entered' },
      per100g: values,
      servingGrams: input.servingGrams && input.servingGrams > 0 ? input.servingGrams : undefined,
      basis: 'per100g',
    };
  }
  const sg = input.servingGrams && input.servingGrams > 0 ? input.servingGrams : undefined;
  if (!sg) {
    return {
      item: { id: newId(), name, grams: 0, portion: plural(amount, 'serving'), per100g: ZERO_NUTRIENTS, source, confidence: 'high', measure: { unit: 'serving', amount, per: values }, amountOrigin: 'entered' },
      per100g: values,
      servingGrams: undefined,
      basis: 'serving',
    };
  }
  const per100g = scale(values, 100 / sg);
  return {
    item: {
      id: newId(),
      name,
      grams: amount * sg,
      portion: `${plural(amount, 'serving')} (${r1(amount * sg)} g)`,
      per100g,
      source,
      confidence: 'high',
      amountOrigin: 'entered',
      serving: { label: '1 serving', amount: sg, unit: 'g', from: 'saved' },
    },
    per100g,
    servingGrams: sg,
    basis: 'serving',
  };
}

/**
 * A log item for a food picked from a list (saved, built-in, barcode, pantry, USDA).
 * The starting amount is the food's own documented serving when it has one (origin: database, saved or
 * package serving); otherwise a default nobody sized (100 g, 100 ml, or 1 serving of unknown weight),
 * which is marked as an unverified fallback. No weight is ever invented for a serving or a volume.
 */
export function itemFromFood(
  food: {
    name: string;
    per100g: NutritionFacts | Nutrients;
    servingGrams?: number;
    servingMl?: number;
    packageGrams?: number;
    packageMl?: number;
    servingLabel?: string;
    basis?: FoodBasis;
    servingFrom?: ServingRef['from'];
    sizes?: boolean;
  },
  source: FoodItem['source'],
): FoodItem {
  const per = { ...ZERO_NUTRIENTS, ...food.per100g };
  const kind = quantityKind(food);
  const confidence = source.kind === 'usda' || source.kind === 'manual' ? 'high' : 'medium';
  const from = food.servingFrom ?? (source.kind === 'usda' ? 'usda' : source.kind === 'katori' ? 'katori' : 'catalog');
  const originOf = (f: ServingRef['from']): AmountOrigin => (f === 'saved' ? 'saved' : f === 'package' ? 'package' : f === 'pantry' ? 'saved' : 'standard');
  let item: FoodItem;
  if (kind === 'serving-unknown') {
    item = { id: newId(), name: food.name, grams: 0, portion: '', per100g: ZERO_NUTRIENTS, source, confidence, measure: { unit: 'serving', amount: 1, per }, amountOrigin: 'saved' };
  } else if (kind === 'per100ml') {
    const ml = food.servingMl && food.servingMl > 0 ? food.servingMl : undefined;
    item = {
      id: newId(),
      name: food.name,
      grams: 0,
      portion: '',
      per100g: ZERO_NUTRIENTS,
      source,
      confidence,
      measure: { unit: 'ml', amount: ml ?? 100, per },
      amountOrigin: ml ? originOf(from) : 'fallback',
      ...(ml ? { serving: { label: food.servingLabel ?? '1 serving', amount: ml, unit: 'ml' as const, from } } : {}),
    };
  } else {
    const g = food.servingGrams && food.servingGrams > 0 ? food.servingGrams : undefined;
    item = {
      id: newId(),
      name: food.name,
      grams: g ?? 100,
      portion: '',
      per100g: per,
      source,
      confidence,
      amountOrigin: g ? originOf(from) : 'fallback',
      ...(g ? { serving: { label: food.servingLabel ?? '1 serving', amount: g, unit: 'g' as const, from, ...(food.sizes ? { sizes: true } : {}) } } : {}),
    };
  }
  // A package is kept only in the unit the food's numbers use: grams for a gram basis, ml for a volume basis.
  const pkg = kind === 'per100ml' ? { amount: food.packageMl, unit: 'ml' as const } : kind !== 'serving-unknown' ? { amount: food.packageGrams, unit: 'g' as const } : undefined;
  if (pkg && pkg.amount && pkg.amount > 0) item.package = { amount: pkg.amount, unit: pkg.unit };
  item.portion = portionText(item);
  return item;
}

/** Values over 900 kcal per 100 g are almost impossible (pure fat is ~900), so the serving size is likely wrong. */
export function looksImplausible(per100g: Nutrients): boolean {
  return per100g.calories > 905 || per100g.protein + per100g.carbs + per100g.fat > 101;
}

/** Calories from the macros (4/4/9), to hint when the user only typed macros. */
export function kcalFromMacros(v: Partial<Nutrients>): number {
  return Math.round((v.protein ?? 0) * 4 + (v.carbs ?? 0) * 4 + (v.fat ?? 0) * 9);
}

/** Saved foods matching the query, best first; most recently used when the query is empty. */
export function searchMyFoods(foods: MyFood[], query: string, limit = 8): MyFood[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...foods].sort((a, b) => b.lastUsed.localeCompare(a.lastUsed)).slice(0, limit);
  const score = (f: MyFood) => {
    const n = f.name.toLowerCase();
    if (n === q) return 0;
    if (n.startsWith(q)) return 1;
    if (n.split(/\s+/).some((w) => w.startsWith(q))) return 2;
    return n.includes(q) ? 3 : -1;
  };
  return foods
    .map((f) => ({ f, s: score(f) }))
    .filter((x) => x.s >= 0)
    .sort((a, b) => a.s - b.s || b.f.lastUsed.localeCompare(a.f.lastUsed))
    .slice(0, limit)
    .map((x) => x.f);
}

/** Barcodes are identifiers, not numbers: keep them as trimmed strings so leading zeros survive. */
export function cleanBarcode(code: string | undefined | null): string | undefined {
  const c = typeof code === 'string' ? code.trim() : '';
  return c || undefined;
}

/**
 * The saved food for a scanned or typed code. Unlike saving (exact text, FW03), looking up treats a UPC-A and
 * its EAN-13 spelling with a leading zero as one product, because iOS reports UPC-A that way.
 */
export function findFoodByBarcode(list: MyFood[], code: string | undefined | null): MyFood | undefined {
  const want = barcodeKey(code);
  return want ? list.find((f) => barcodeKey(f.barcode) === want) : undefined;
}

const normName = (n: string) => n.trim().toLowerCase().replace(/\s+/g, ' ');
const sameNutrition = (a: MyFood, b: MyFood) =>
  a.servingGrams === b.servingGrams &&
  (Object.keys({ ...a.per100g, ...b.per100g }) as (keyof Nutrients)[]).every((k) => (a.per100g[k] ?? 0) === (b.per100g[k] ?? 0));

/** The id and the barcode of a food being saved belong to two different saved foods; neither is changed. */
export class FoodIdentityConflictError extends Error {
  constructor() {
    super("This food's ID and barcode belong to two different saved foods, so it was not saved. Edit the saved food you meant instead.");
  }
}

/**
 * Save a food and report the record that was stored (its id can differ from the input).
 * Identity rules, in order. A name alone never identifies a packaged product:
 *  1. Same exact barcode: the same product, updated in place (name, nutrition) and keeping its id.
 *  2. Same id (an explicit edit): updated in place, but only when barcodes agree. Foods with different
 *     non-empty barcodes, or a barcoded food landing on a manual food's id, are different products.
 *  3. Id and barcode pointing at two different records: throws FoodIdentityConflictError, nothing changes.
 *  4. No barcode: reuse a barcode-less record only if name AND nutrition are identical (a plain duplicate).
 *  Anything else is added as a new record; if its id is taken it gets a derived unique id. Nothing is deleted.
 */
export function planMyFoodSave(list: MyFood[], input: MyFood): { list: MyFood[]; saved: MyFood } {
  const barcode = cleanBarcode(input.barcode);
  const food: MyFood = { ...input, barcode };
  // Moving the updated record to the front keeps the old "most recent first" order.
  const front = (target: MyFood, next: MyFood) => ({ list: [next, ...list.filter((f) => f !== target)], saved: next });

  if (barcode) {
    const byBarcode = list.find((f) => cleanBarcode(f.barcode) === barcode);
    if (byBarcode && food.id !== byBarcode.id && list.some((f) => f.id === food.id)) throw new FoodIdentityConflictError();
    if (byBarcode) return front(byBarcode, { ...food, id: byBarcode.id, barcode });
    const byId = list.find((f) => f.id === food.id);
    if (!byId) return { list: [food, ...list], saved: food };
    // The id is taken by a food with no barcode or another barcode: a different product.
    return addWithFreshId(list, food, barcode);
  }

  const byId = list.find((f) => f.id === food.id);
  if (byId) return front(byId, { ...food, barcode: cleanBarcode(byId.barcode) }); // edit: keeps its barcode
  const twin = list.find((f) => !cleanBarcode(f.barcode) && normName(f.name) === normName(food.name) && sameNutrition(f, food));
  if (twin) return front(twin, { ...food, id: twin.id });
  return { list: [food, ...list], saved: food };
}

function addWithFreshId(list: MyFood[], food: MyFood, barcode: string) {
  let id = `${food.id}-${barcode}`;
  for (let n = 2; list.some((f) => f.id === id); n++) id = `${food.id}-${barcode}-${n}`;
  const saved = { ...food, id };
  return { list: [saved, ...list], saved };
}

/**
 * Try to keep a scanned food in My foods. The food can always be logged; `confirmed` is set only when
 * the save went through, so callers never mark an unrelated saved food as recently used.
 */
export async function trySaveMyFood(
  save: (food: MyFood) => Promise<MyFood>,
  food: MyFood,
): Promise<{ food: MyFood; confirmed?: MyFood; error?: unknown }> {
  try {
    const confirmed = await save(food);
    return { food: confirmed, confirmed };
  } catch (error) {
    return { food, error };
  }
}

export function upsertMyFood(list: MyFood[], food: MyFood): MyFood[] {
  return planMyFoodSave(list, food).list;
}

export type { ManualSource };
