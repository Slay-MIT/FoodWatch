import { RECIPES, type RecipeSlot, type RecipeTemplate } from './recipes';
import {
  ZERO,
  addFacts,
  availableGrams,
  roundFacts,
  scaleFacts,
  type MealType,
  type NutritionFacts,
  type PantryItem,
} from './types';

export type SuggestedIngredient = {
  role: string;
  itemId: string;
  name: string;
  grams: number;
  nutrition: NutritionFacts;
};

export type MealSuggestion = {
  recipeId: string;
  name: string;
  ingredients: SuggestedIngredient[];
  /** Required roles the pantry can't fill. Empty means it can be made right now. */
  missing: string[];
  /** Portion multiplier applied to the recipe's base serving (0.5 to 1.5). */
  portion: number;
  nutrition: NutritionFacts;
  /** True when the meal fits inside what's left of today's calories. */
  fitsRemaining: boolean | null;
  steps: string[];
  reasons: string[];
  score: number;
};

export type SuggestOptions = {
  /** What's left of today's goals, from the food log. null when no goal is set. */
  remaining?: NutritionFacts | null;
  mealType?: MealType;
  /** Upper bound for one meal, so a big remaining budget doesn't produce a 1,500 kcal plate. */
  maxMealCalories?: number;
  /** Also return recipes missing exactly one required ingredient. */
  includeAlmost?: boolean;
  /** Today's date as YYYY-MM-DD, for "use it up" ranking. Defaults to now. */
  today?: string;
  limit?: number;
  recipes?: RecipeTemplate[];
};

/** GUESS: these defaults should come from the user's settings later. */
const DEFAULT_MAX_MEAL_CALORIES: Record<MealType, number> = {
  breakfast: 550,
  lunch: 750,
  dinner: 800,
  snack: 300,
};
const MIN_PORTION = 0.5;
const MAX_PORTION = 1.5;
/** A slot can be filled by an item that has at least this share of the grams asked for. */
const MIN_FILL_SHARE = 0.5;

function daysUntil(date: string | undefined, today: string): number | null {
  if (!date) return null;
  const ms = Date.parse(date) - Date.parse(today);
  return Number.isNaN(ms) ? null : Math.round(ms / 86_400_000);
}

function itemNutrition(item: PantryItem, grams: number): NutritionFacts {
  return scaleFacts(item.per100g, grams / 100);
}

/** Pick the best pantry item for a slot: right tag, enough stock, soonest to expire, then closest tag. */
function pickItem(
  slot: RecipeSlot,
  pantry: PantryItem[],
  used: Set<string>,
  stock: Map<string, number>,
  today: string,
): PantryItem | undefined {
  const candidates = pantry.filter(
    (p) =>
      !used.has(p.id) &&
      p.tags.some((t) => slot.anyOf.includes(t)) &&
      (stock.get(p.id) ?? 0) >= slot.grams * MIN_FILL_SHARE,
  );
  candidates.sort((a, b) => {
    const da = daysUntil(a.expiresOn, today) ?? 9999;
    const db = daysUntil(b.expiresOn, today) ?? 9999;
    if (da !== db) return da - db;
    const ta = Math.min(...a.tags.map((t) => (slot.anyOf.indexOf(t) + 1000) % 1000));
    const tb = Math.min(...b.tags.map((t) => (slot.anyOf.indexOf(t) + 1000) % 1000));
    return ta - tb;
  });
  return candidates[0];
}

function fillName(template: string, ingredients: SuggestedIngredient[]): string {
  return template.replace(/\{(\w+)\}/g, (_, role: string) => {
    const hit = ingredients.find((i) => i.role === role);
    return hit ? hit.name : role.charAt(0).toUpperCase() + role.slice(1);
  });
}

export function buildSuggestion(
  recipe: RecipeTemplate,
  pantry: PantryItem[],
  opts: SuggestOptions = {},
): MealSuggestion {
  const today = opts.today ?? new Date().toISOString().slice(0, 10);
  const stock = new Map(pantry.map((p) => [p.id, availableGrams(p)]));
  const used = new Set<string>();
  const picks: { slot: RecipeSlot; item: PantryItem }[] = [];
  const missing: string[] = [];

  for (const slot of recipe.slots) {
    const item = pickItem(slot, pantry, used, stock, today);
    if (item) {
      used.add(item.id);
      picks.push({ slot, item });
    } else if (!slot.optional) {
      missing.push(slot.role);
    }
  }

  // Base serving: each slot's grams, capped by what's in stock.
  const baseGrams = picks.map(({ slot, item }) => Math.min(slot.grams, stock.get(item.id)!));
  const base = picks.reduce((acc, { item }, i) => addFacts(acc, itemNutrition(item, baseGrams[i])), ZERO);

  // Portion: scale to fit the calorie target, within stock and sane bounds.
  const mealType = opts.mealType ?? recipe.mealTypes[0];
  const cap = opts.maxMealCalories ?? DEFAULT_MAX_MEAL_CALORIES[mealType];
  const remaining = opts.remaining ?? null;
  const target = remaining ? Math.min(cap, Math.max(remaining.calories, 0)) : null;
  let portion = 1;
  if (target !== null && base.calories > 0) portion = target / base.calories;
  const stockLimit = Math.min(
    MAX_PORTION,
    ...picks.map(({ item }, i) => (baseGrams[i] > 0 ? stock.get(item.id)! / baseGrams[i] : MAX_PORTION)),
  );
  portion = Math.max(MIN_PORTION, Math.min(portion, stockLimit, MAX_PORTION));
  // Round down to a quarter serving so rounding never pushes a meal over the target.
  portion = Math.max(MIN_PORTION, Math.min(Math.floor(portion / 0.25 + 1e-9) * 0.25, stockLimit));

  const ingredients: SuggestedIngredient[] = picks.map(({ slot, item }, i) => {
    const grams = Math.round(baseGrams[i] * portion);
    return {
      role: slot.role,
      itemId: item.id,
      name: item.name,
      grams,
      nutrition: roundFacts(itemNutrition(item, grams)),
    };
  });
  const nutrition = roundFacts(
    ingredients.reduce((acc, ing, i) => addFacts(acc, itemNutrition(picks[i].item, ing.grams)), ZERO),
  );

  // Score: calorie fit, protein toward what's left, using up food that expires soon.
  const reasons: string[] = [];
  let score = 0;
  let fitsRemaining: boolean | null = null;
  if (remaining && target !== null) {
    fitsRemaining = nutrition.calories <= remaining.calories + 25;
    const calFit = target > 0 ? 1 - Math.min(1, Math.abs(nutrition.calories - target) / target) : 0;
    score += calFit * 40;
    if (!fitsRemaining) {
      score -= 30;
      reasons.push(`Over your remaining ${Math.round(remaining.calories)} kcal`);
    } else {
      reasons.push(`Fits your remaining ${Math.round(remaining.calories)} kcal`);
    }
    if (remaining.protein > 0) {
      const share = Math.min(1, nutrition.protein / remaining.protein);
      score += share * 30;
      if (share >= 0.4) reasons.push(`Covers ${Math.round(share * 100)}% of the protein you still need`);
    }
  } else {
    // No goal set: favour protein density.
    const density = nutrition.calories > 0 ? (nutrition.protein * 4) / nutrition.calories : 0;
    score += density * 70;
  }
  const expiring = picks
    .map(({ item }) => ({ item, d: daysUntil(item.expiresOn, today) }))
    .filter((x) => x.d !== null && x.d <= 3);
  if (expiring.length) {
    score += 10 * expiring.length;
    reasons.push(`Uses up ${expiring.map((x) => x.item.name).join(', ')} before it expires`);
  }
  const optionalSlots = recipe.slots.filter((s) => s.optional).length;
  const optionalFilled = picks.filter((p) => p.slot.optional).length;
  if (optionalSlots) score += (optionalFilled / optionalSlots) * 10;
  if (opts.mealType && recipe.mealTypes.includes(opts.mealType)) score += 10;
  score -= missing.length * 50;

  return {
    recipeId: recipe.id,
    name: fillName(recipe.name, ingredients),
    ingredients,
    missing,
    portion,
    nutrition,
    fitsRemaining,
    steps: recipe.steps,
    reasons,
    score: Math.round(score * 10) / 10,
  };
}

/** Meals the pantry can make now, best first. With includeAlmost, also ones missing one ingredient. */
export function suggestMeals(pantry: PantryItem[], opts: SuggestOptions = {}): MealSuggestion[] {
  const recipes = (opts.recipes ?? RECIPES).filter(
    (r) => !opts.mealType || r.mealTypes.includes(opts.mealType),
  );
  const maxMissing = opts.includeAlmost ? 1 : 0;
  return recipes
    .map((r) => buildSuggestion(r, pantry, opts))
    .filter((s) => s.missing.length <= maxMissing && s.ingredients.length > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, opts.limit ?? 10);
}

/** Remaining = goal minus eaten, floored at zero. */
export function remainingFrom(goal: NutritionFacts, eaten: NutritionFacts): NutritionFacts {
  const r = addFacts(goal, scaleFacts(eaten, -1));
  return {
    calories: Math.max(0, r.calories),
    protein: Math.max(0, r.protein),
    carbs: Math.max(0, r.carbs),
    fat: Math.max(0, r.fat),
    fiber: Math.max(0, r.fiber),
  };
}
