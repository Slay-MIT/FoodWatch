/**
 * The only file in the pantry feature that touches the food log and settings.
 * If the base app's function names or shapes change, update them here.
 */
import { mealForTime } from '../../lib/dates';
import { useMemo } from 'react';
import { dayNutrients, getDayTotals, logMeal, useDayEntries } from '../../lib/logStore';
import type { Submission } from '../../lib/submission';
import { loadSettings } from '../../lib/settings';
import { getDayGoals, useDayBudget } from '../health';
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
  // Same budget as Today: the stored goal plus any Apple Health adjustment, added once.
  const goals = getDayGoals(todayISO());
  if (!goals || !goals.calories) return null;
  const eaten = await getDayTotals(todayISO());
  return remainingFrom(goals, eaten);
}

/**
 * Live version of getRemainingToday for screens: updates the moment a meal is logged
 * or edited anywhere, without re-reading storage.
 */
export function useRemainingToday(): NutritionFacts | null {
  const date = todayISO();
  const entries = useDayEntries(date);
  // Same budget as Today (useDayBudget), so "left for today" matches on both screens.
  const { goals } = useDayBudget(date);
  return useMemo(() => (entries && goals.calories ? remainingFrom(goals, dayNutrients(entries)) : null), [entries, goals]);
}

export async function logSuggestedMeal(name: string, facts: NutritionFacts, meal: MealType, submission: Submission): Promise<{ id: string }> {
  const saved = await logMeal(name, facts, meal, submission);
  return { id: saved.id };
}

/** Meal by clock time; the same rule the food log uses (see mealForTime). */
export function mealTypeNow(date = new Date()): MealType {
  return mealForTime(date);
}

/** USDA foods for the add-item search, with nutrition per 100 g (the table built into the app; instant, offline). */
export function searchFoodDatabase(query: string): { id: string; name: string; per100g: NutritionFacts }[] {
  const matches = searchUsdaList(query);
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
