// Pure helpers for the Trends screen: which days a week or month covers, the
// averages shown under the chart, and a "nice" y-axis. No React, so they are
// unit-tested in __tests__/trends.test.ts.
//
// Choices (GUESS, to confirm with Shreyash):
// - Averages count only days with something logged. Today is left out while
//   it is still in progress, unless it is the only logged day in the period.
// - "Week" is the 7 days ending on the chosen day (today by default), so it is
//   never nearly empty on a Sunday. "Month" is the calendar month, to line up
//   with the calendar screen.
// - "vs last week/month" is only shown once the period has a finished day, so a
//   half-eaten today is never compared with a full week.

import { shiftDay } from '../../lib/dates';
import type { Goals } from '../../types/log';
import { ZERO_NUTRIENTS, sumNutrients, type Nutrients } from '../../types/nutrition';
import { daysInMonth, monthOf, shiftMonth } from '../calendar/goalStatus';

export type Range = 'week' | 'month';
export type Metric = 'calories' | 'protein' | 'carbs' | 'fat';
export const METRICS: Metric[] = ['calories', 'protein', 'carbs', 'fat'];
export const METRIC_LABEL: Record<Metric, string> = { calories: 'Calories', protein: 'Protein', carbs: 'Carbs', fat: 'Fat' };
export const METRIC_UNIT: Record<Metric, string> = { calories: 'kcal', protein: 'g', carbs: 'g', fat: 'g' };

/** kcal per gram, for the share of calories each macro brings. */
export const KCAL_PER_GRAM = { protein: 4, carbs: 4, fat: 9 } as const;

export type DayPoint = { day: string; totals: Nutrients; logged: boolean };

/** The days a period covers, oldest first: the 7 days ending on `anchor`, or the month holding it. */
export function periodDays(range: Range, anchor: string): string[] {
  if (range === 'month') return daysInMonth(monthOf(anchor));
  return Array.from({ length: 7 }, (_, i) => shiftDay(anchor, i - 6));
}

/** A day inside the week or month `by` periods away from the one holding `anchor`. */
export function shiftPeriod(range: Range, anchor: string, by: number): string {
  if (range === 'week') return shiftDay(anchor, 7 * by);
  return `${shiftMonth(monthOf(anchor), by)}-01`;
}

/** Days that count toward averages (see the rule at the top of this file). */
export function countedDays(points: DayPoint[], today: string): DayPoint[] {
  const logged = points.filter((p) => p.logged && p.day <= today);
  const done = logged.filter((p) => p.day < today);
  return done.length ? done : logged;
}

export type Summary = {
  /** Days counted toward the averages. */
  days: number;
  /** True when the only counted day is an unfinished today. */
  inProgressOnly: boolean;
  /** Average totals per counted day (zeros when no days). */
  avg: Nutrients;
  /** Highest and lowest counted day for each metric. */
  high: Record<Metric, DayPoint | undefined>;
  low: Record<Metric, DayPoint | undefined>;
};

export function summarize(points: DayPoint[], today: string): Summary {
  const used = countedDays(points, today);
  const total = sumNutrients(used.map((p) => p.totals));
  const avg = { ...ZERO_NUTRIENTS };
  if (used.length) for (const k of Object.keys(avg) as (keyof Nutrients)[]) avg[k] = total[k] / used.length;
  const high = {} as Summary['high'];
  const low = {} as Summary['low'];
  for (const m of METRICS) {
    high[m] = used.reduce<DayPoint | undefined>((b, p) => (!b || p.totals[m] > b.totals[m] ? p : b), undefined);
    low[m] = used.reduce<DayPoint | undefined>((b, p) => (!b || p.totals[m] < b.totals[m] ? p : b), undefined);
  }
  return { days: used.length, inProgressOnly: used.length > 0 && used.every((p) => p.day >= today), avg, high, low };
}

export type MacroShare = { protein: number; carbs: number; fat: number };

/** Share of calories from protein, carbs and fat (fractions summing to 1, or all 0). */
export function macroShare(n: Pick<Nutrients, 'protein' | 'carbs' | 'fat'>): MacroShare {
  const p = n.protein * KCAL_PER_GRAM.protein;
  const c = n.carbs * KCAL_PER_GRAM.carbs;
  const f = n.fat * KCAL_PER_GRAM.fat;
  const sum = p + c + f;
  if (sum <= 0) return { protein: 0, carbs: 0, fat: 0 };
  return { protein: p / sum, carbs: c / sum, fat: f / sum };
}

/** Change from the previous period's average; undefined if either has no finished logged day. */
export function changeFrom(current: Summary, previous: Summary, metric: Metric): number | undefined {
  if (!current.days || !previous.days || current.inProgressOnly || previous.inProgressOnly) return undefined;
  return current.avg[metric] - previous.avg[metric];
}

/**
 * Y axis that covers `max` (and the goal) with round tick values, e.g.
 * 2,340 kcal -> 0 / 1,000 / 2,000 / 3,000. Returns at least one step above 0.
 */
export function niceAxis(max: number, targetTicks = 3): { top: number; step: number; ticks: number[] } {
  const m = max > 0 ? max : 1;
  const raw = m / targetTicks;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const unit = [1, 2, 2.5, 5, 10].find((u) => u * pow >= raw)! * pow;
  const top = Math.ceil(m / unit) * unit;
  const ticks: number[] = [];
  for (let v = 0; v <= top + unit / 2; v += unit) ticks.push(Math.round(v * 1000) / 1000);
  return { top, step: unit, ticks };
}

/** Goal value for a metric. */
export const goalFor = (goals: Goals, m: Metric) => goals[m];
