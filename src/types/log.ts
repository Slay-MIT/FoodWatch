import type { Nutrients } from './nutrition';

export type Meal = 'breakfast' | 'lunch' | 'dinner' | 'snack';
export const MEALS: Meal[] = ['breakfast', 'lunch', 'dinner', 'snack'];
export const MEAL_LABELS: Record<Meal, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
  snack: 'Snack',
};

/** Where the nutrition numbers for a food came from. */
export type NutritionSource =
  | { kind: 'usda'; fdcId: number; description: string }
  | { kind: 'ai' }
  /** Standard serving table for Indian dishes (Katori Indian Food Dataset, CC BY 4.0). */
  | { kind: 'katori'; dish: string }
  /** Typed in or picked by the user: their own food, the built-in list, a barcode, or the pantry. */
  | { kind: 'manual'; from: ManualSource };

export type ManualSource = 'custom' | 'catalog' | 'barcode' | 'pantry';

/**
 * How much was eaten, for foods with no reliable weight: counted in servings, or measured in ml.
 * `per` is the nutrients of ONE serving (unit 'serving') or of 100 ml (unit 'ml'). There is no
 * gram conversion, so the amount can never be turned into grams. On such an item `grams` is 0.
 */
export type Measure = { unit: 'serving' | 'ml'; amount: number; per: Nutrients };

/**
 * Where an amount came from, kept apart from which food it is. Choosing a food never confirms its weight.
 *  ai-photo   the photo model's guess of the weight       standard  a database standard serving (USDA, Katori, built-in list)
 *  fallback   a default nobody sized (100 g, or the dish's typical serving); unverified
 *  saved      the serving saved with a custom food         package   the serving printed on the package
 *  entered    typed by the person                          confirmed the person checked an estimate and kept it
 *  measured   weighed or measured by the person            converted a known unit conversion (servings of a known weight)
 *  adjusted   an estimate scaled to a total weight         carried   a weight carried over from a food that was replaced
 * No numeric confidence is stored. Absent on items saved before this existed: their origin is unknown and not guessed.
 */
export type AmountOrigin = 'ai-photo' | 'standard' | 'fallback' | 'saved' | 'package' | 'entered' | 'confirmed' | 'measured' | 'converted' | 'adjusted' | 'carried';

/** A documented serving of this food (from the database, a label, the pantry or the person), the only source of serving units. */
export type ServingRef = {
  label: string;
  /** Size of one serving, in `unit`. */
  amount: number;
  unit: 'g' | 'ml';
  from: 'usda' | 'katori' | 'catalog' | 'saved' | 'package' | 'pantry';
  /** The database also has Small / Medium / Large versions of this serving. */
  sizes?: boolean;
};

/** The package size printed on the label, kept apart from the serving size. Never assumed to be one serving. */
export type PackageRef = { amount: number; unit: 'g' | 'ml' };

/** One food on the log, e.g. "Grilled chicken breast, 150 g". */
export type FoodItem = {
  id: string;
  name: string;
  grams: number;
  portion: string; // human description, e.g. "1 medium breast"
  /** Nutrients per 100 g, so the portion can be re-scaled when grams change. */
  per100g: Nutrients;
  source: NutritionSource;
  confidence: 'low' | 'medium' | 'high';
  /** Set only when the amount is not a weight (see Measure). Absent on every ordinary, gram-based food. */
  measure?: Measure;
  /** Where `grams` (or the measure amount) came from. See AmountOrigin. */
  amountOrigin?: AmountOrigin;
  /** The serving this food is known to have; the only unit besides g or ml that may be offered. */
  serving?: ServingRef;
  /** The package this food came in, when known. Only offered in the unit the food's numbers use. */
  package?: PackageRef;
};

/** One logged photo or manual entry, holding one or more foods. */
export type LogEntry = {
  id: string;
  date: string; // local day, YYYY-MM-DD
  time: string; // ISO timestamp
  meal: Meal;
  title: string;
  photoUri?: string;
  items: FoodItem[];
};

export type Goals = Nutrients;

export const DEFAULT_GOALS: Goals = {
  calories: 2200,
  protein: 140,
  carbs: 250,
  fat: 70,
  fiber: 30,
  sugar: 50,
  sodium: 2300,
};
