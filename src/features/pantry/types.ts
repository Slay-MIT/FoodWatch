import type { NutritionFacts } from '../../types/nutrition';

export type { NutritionFacts };

export const ZERO: NutritionFacts = { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 };

export function addFacts(a: NutritionFacts, b: NutritionFacts): NutritionFacts {
  return {
    calories: a.calories + b.calories,
    protein: a.protein + b.protein,
    carbs: a.carbs + b.carbs,
    fat: a.fat + b.fat,
    fiber: a.fiber + b.fiber,
  };
}

export function scaleFacts(a: NutritionFacts, factor: number): NutritionFacts {
  return {
    calories: a.calories * factor,
    protein: a.protein * factor,
    carbs: a.carbs * factor,
    fat: a.fat * factor,
    fiber: a.fiber * factor,
  };
}

export function roundFacts(a: NutritionFacts): NutritionFacts {
  const r1 = (n: number) => Math.round(n * 10) / 10;
  return {
    calories: Math.round(a.calories),
    protein: r1(a.protein),
    carbs: r1(a.carbs),
    fat: r1(a.fat),
    fiber: r1(a.fiber),
  };
}

/** How a pantry quantity is counted. Liquids are treated as 1 ml = 1 g. */
export type Unit = 'g' | 'ml' | 'pcs';

/** Roles a food can play in a meal. Recipes ask for roles, so tofu or chicken can fill a protein slot. */
export type FoodTag =
  | 'leanProtein'
  | 'protein'
  | 'egg'
  | 'dairy'
  | 'yogurt'
  | 'cheese'
  | 'grain'
  | 'oats'
  | 'bread'
  | 'tortilla'
  | 'pasta'
  | 'rice'
  | 'potato'
  | 'legume'
  | 'vegetable'
  | 'leafyGreen'
  | 'fruit'
  | 'fat'
  | 'nut'
  | 'sauce';

export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack';

export type PantryItem = {
  id: string;
  name: string;
  quantity: number;
  unit: Unit;
  /** Needed when unit is 'pcs', e.g. one egg is about 50 g. */
  gramsPerPiece?: number;
  /** Nutrition per 100 g (or 100 ml). */
  per100g: NutritionFacts;
  tags: FoodTag[];
  /** ISO date (YYYY-MM-DD). Items expiring soon are used first. */
  expiresOn?: string;
  /** Set when the item came from the built-in catalog. */
  catalogId?: string;
};

export function availableGrams(item: PantryItem): number {
  if (item.unit === 'pcs') return item.quantity * (item.gramsPerPiece ?? 100);
  return item.quantity;
}
