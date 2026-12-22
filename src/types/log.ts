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
