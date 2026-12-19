// Decides whether a logged day met its goals, and lays out a month grid.
// Pure functions, no React, so they are unit-tested in __tests__/goalStatus.test.ts.
//
// What counts as "goal met" (GUESS, to confirm with Shreyash):
// - Calories must land inside a window around the calorie goal. The window
//   depends on the onboarding goal: losing weight forgives eating less,
//   gaining forgives eating more.
// - Protein must reach at least 90% of the protein goal.
// - "Close" means calories are inside a wider window, or the calorie window
//   was hit but protein fell short.
// - A day with nothing logged is "empty", never "missed".
// - Every past day is judged against today's goals (goal history is not kept yet).

import type { Goals } from '../../types/log';
import type { Nutrients } from '../../types/nutrition';
import type { GoalKind } from '../onboarding/goals';

export type DayStatus = 'met' | 'close' | 'missed' | 'empty';

type Window = { min: number; max: number };

/** Calorie windows as a fraction of the calorie goal. */
export const CALORIE_WINDOWS: Record<GoalKind, { met: Window; close: Window }> = {
  maintain: { met: { min: 0.9, max: 1.1 }, close: { min: 0.8, max: 1.2 } },
  lose: { met: { min: 0.75, max: 1.05 }, close: { min: 0.6, max: 1.15 } },
  gain: { met: { min: 0.95, max: 1.15 }, close: { min: 0.85, max: 1.25 } },
};

export const PROTEIN_MIN = 0.9;

const inside = (r: number, w: Window) => r >= w.min && r <= w.max;

export function dayStatus(totals: Nutrients, goals: Goals, logged: boolean, goal: GoalKind = 'maintain'): DayStatus {
  if (!logged || goals.calories <= 0) return 'empty';
  const w = CALORIE_WINDOWS[goal];
  const ratio = totals.calories / goals.calories;
  const proteinOk = goals.protein <= 0 || totals.protein >= goals.protein * PROTEIN_MIN;
  if (inside(ratio, w.met)) return proteinOk ? 'met' : 'close';
  if (inside(ratio, w.close)) return 'close';
  return 'missed';
}

/** "YYYY-MM" key for the month holding a "YYYY-MM-DD" day. */
export const monthOf = (day: string) => day.slice(0, 7);

export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + by, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function daysInMonth(month: string): string[] {
  const [y, m] = month.split('-').map(Number);
  const n = new Date(y, m, 0).getDate();
  return Array.from({ length: n }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}

/**
 * Weeks of the month as rows of 7, padded with null before the 1st and after the
 * last day. weekStart 0 = Sunday (iOS default in the US), 1 = Monday.
 */
export function monthGrid(month: string, weekStart: 0 | 1 = 0): (string | null)[][] {
  const days = daysInMonth(month);
  const [y, m] = month.split('-').map(Number);
  const lead = (new Date(y, m - 1, 1).getDay() - weekStart + 7) % 7;
  const cells: (string | null)[] = [...Array<null>(lead).fill(null), ...days];
  while (cells.length % 7) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/**
 * Days in a row with goals met, counting back from `today`. Today only adds to
 * the streak once it is met; an unfinished today doesn't break it.
 */
export function currentStreak(statusOf: (day: string) => DayStatus | undefined, today: string, prevDay: (d: string) => string): number {
  let n = 0;
  let day = today;
  if (statusOf(day) === 'met') n++;
  day = prevDay(day);
  for (let i = 0; i < 366 && statusOf(day) === 'met'; i++) {
    n++;
    day = prevDay(day);
  }
  return n;
}
