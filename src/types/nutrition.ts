/**
 * Shared nutrition type used across FoodWatch (photo log, pantry, suggestions).
 * calories in kcal; protein, carbs, fat, fiber in grams.
 */
export type NutritionFacts = {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
};

/** NutritionFacts plus the extra nutrients the photo log tracks. sugar in grams, sodium in milligrams. */
export type Nutrients = NutritionFacts & {
  sugar: number;
  sodium: number;
};

export const ZERO_NUTRIENTS: Nutrients = {
  calories: 0,
  protein: 0,
  carbs: 0,
  fat: 0,
  fiber: 0,
  sugar: 0,
  sodium: 0,
};

const KEYS = Object.keys(ZERO_NUTRIENTS) as (keyof Nutrients)[];

export function addNutrients(a: Nutrients, b: Nutrients): Nutrients {
  const out = { ...ZERO_NUTRIENTS };
  for (const k of KEYS) out[k] = (a[k] ?? 0) + (b[k] ?? 0);
  return out;
}

export function scaleNutrients(n: Nutrients, factor: number): Nutrients {
  const out = { ...ZERO_NUTRIENTS };
  for (const k of KEYS) out[k] = (n[k] ?? 0) * factor;
  return out;
}

export function sumNutrients(list: Nutrients[]): Nutrients {
  return list.reduce(addNutrients, { ...ZERO_NUTRIENTS });
}
