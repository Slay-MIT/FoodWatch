/**
 * The only file in the pantry feature that touches the food log and settings.
 * If the base app's function names or shapes change, update them here.
 */
import { getDayTotals, logMeal } from '../../lib/logStore';
import { getSettings, loadSettings } from '../../lib/settings';
import { searchUsdaList } from '../../lib/usda';
import type { NutritionFacts } from '../../types/nutrition';
import { remainingFrom } from './suggest';
import type { MealType } from './types';

function todayISO(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** What's left of today's goals, or null when no calorie goal is set. */
export async function getRemainingToday(): Promise<NutritionFacts | null> {
  await loadSettings();
  const goals = getSettings().goals;
  if (!goals || !goals.calories) return null;
  const eaten = await getDayTotals(todayISO());
  return remainingFrom(goals, eaten);
}

export async function logSuggestedMeal(name: string, facts: NutritionFacts, meal: MealType): Promise<void> {
  await logMeal(name, facts, meal);
}

/**
 * Meal by clock time, as the user set it: before 11:00 breakfast, 12:00-15:00 lunch,
 * 18:30-23:30 dinner. Anything in between counts as a snack.
 */
export function mealTypeNow(date = new Date()): MealType {
  const m = date.getHours() * 60 + date.getMinutes();
  if (m < 11 * 60) return 'breakfast';
  if (m >= 12 * 60 && m < 15 * 60) return 'lunch';
  if (m >= 18 * 60 + 30 && m < 23 * 60 + 30) return 'dinner';
  return 'snack';
}

/** USDA foods for the add-item search, with nutrition per 100 g. */
export async function searchFoodDatabase(query: string): Promise<{ id: string; name: string; per100g: NutritionFacts }[]> {
  await loadSettings();
  const matches = await searchUsdaList(query, getSettings().usdaKey);
  return matches.map((m) => ({
    id: `usda-${m.fdcId}`,
    name: m.description,
    per100g: {
      calories: Math.round(m.per100g.calories),
      protein: Math.round(m.per100g.protein * 10) / 10,
      carbs: Math.round(m.per100g.carbs * 10) / 10,
      fat: Math.round(m.per100g.fat * 10) / 10,
      fiber: Math.round(m.per100g.fiber * 10) / 10,
    },
  }));
}
