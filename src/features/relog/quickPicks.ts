import type { Submission } from '../../lib/submission';
import { MEAL_LABELS, type LogEntry, type Meal } from '../../types/log';
import { itemNutrients } from '../../lib/itemNutrition';
import { sumNutrients } from '../../types/nutrition';

/**
 * One-tap re-log suggestions for the Today screen and Add food: "yesterday's breakfast"
 * plus the meals you log most, ranked for the current time of day. Pure, so it's tested
 * without storage or React.
 */
export type QuickPick = {
  key: string;
  kind: 'yesterday' | 'recent';
  label: string;
  /** The logged meals this pick copies (yesterday's breakfast can be several). */
  entries: LogEntry[];
  /** Exactly what a tap adds: the sum of `entries`. */
  calories: number;
  /** Food names in the pick, for a compact preview. */
  foods: string[];
  /** Yesterday's meal with some of it already logged today ("Rest of yesterday's breakfast"). */
  partial?: boolean;
};

export type DayLog = { date: string; entries: LogEntry[] };

/** How many past days the "recent" picks look at. */
export const RECENT_DAYS = 14;

/**
 * Two logs of "the same meal" have the same foods in about the same amounts. Names are
 * compared case-insensitively and grams rounded to 5 g, so 148 g and 150 g of rice match.
 * Nutrition per 100 g is part of it too, so two products with the same name and weight but
 * different labels (two brands of "Protein bar, 60 g") are never treated as the same.
 */
export function mealSignature(e: LogEntry): string {
  return e.items
    .map((i) => {
      const n = i.measure?.per ?? i.per100g;
      const label = [n.calories, n.protein, n.carbs, n.fat].map((v) => Math.round(v ?? 0)).join('/');
      const amount = i.measure ? `${i.measure.amount}${i.measure.unit}` : String(Math.round(i.grams / 5) * 5);
      return `${i.name.trim().toLowerCase()}@${amount}#${label}`;
    })
    .sort()
    .join('|');
}

/**
 * The part of yesterday's slot not yet logged today. Count-based: each of today's entries
 * accounts for at most one of yesterday's matching entries, so two coffees yesterday and one
 * today leaves one coffee. Callers pass entries of one slot only (a dinner coffee doesn't
 * count against breakfast).
 */
export function remainingOfMeal(yesterday: LogEntry[], today: LogEntry[]): LogEntry[] {
  const available = new Map<string, number>();
  for (const e of today) {
    const sig = mealSignature(e);
    available.set(sig, (available.get(sig) ?? 0) + 1);
  }
  return yesterday.filter((e) => {
    const sig = mealSignature(e);
    const n = available.get(sig) ?? 0;
    if (n === 0) return true;
    available.set(sig, n - 1);
    return false;
  });
}

/**
 * The entries a tap saves: copies of the pick's entries with ids, day and time from one
 * Submission, filed under `meal`. The same Submission always gives the same entries, so a
 * retry after a failed save is recognised as the same save and can't add the meal twice.
 */
export function relogEntries(pick: Pick<QuickPick, 'entries'>, submission: Submission, meal: Meal): LogEntry[] {
  const many = pick.entries.length > 1;
  return pick.entries.map((e, n) => {
    const id = many ? `${submission.id}-${n}` : submission.id;
    return {
      ...e,
      id,
      date: submission.date,
      time: submission.time,
      meal,
      items: e.items.map((i, k) => ({ ...i, id: `${id}-i${k}` })),
    };
  });
}

function calories(entries: LogEntry[]): number {
  return sumNutrients(entries.flatMap((e) => e.items.map(itemNutrients))).calories;
}

const foodNames = (entries: LogEntry[]) => entries.flatMap((e) => e.items.map((i) => i.name));

function daysBetween(a: string, b: string): number {
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000);
}

/**
 * @param history past days (any order); days on or after `today` are ignored
 * @param today the day being logged to, YYYY-MM-DD
 * @param meal the meal slot right now (mealForTime)
 * @param loggedToday what's already on `today`, so yesterday's meal isn't offered twice
 */
export function quickPicks(
  history: DayLog[],
  opts: { today: string; meal: Meal; loggedToday?: LogEntry[]; limit?: number },
): QuickPick[] {
  const limit = opts.limit ?? 6;
  const past = history.filter((d) => d.date < opts.today && daysBetween(d.date, opts.today) <= RECENT_DAYS);
  const todaySlot = (opts.loggedToday ?? []).filter((e) => e.meal === opts.meal);
  const picks: QuickPick[] = [];
  const shown = new Set<string>();

  // 1. Yesterday's meal in this slot, as one tap: all of it, the rest of it if part is
  // already logged today, or nothing once it's all logged.
  const yesterday = past.find((d) => daysBetween(d.date, opts.today) === 1);
  const ySlot = (yesterday?.entries ?? []).filter((e) => e.meal === opts.meal && e.items.length);
  const rest = remainingOfMeal(ySlot, todaySlot);
  if (rest.length) {
    const partial = rest.length < ySlot.length;
    const slot = MEAL_LABELS[opts.meal].toLowerCase();
    picks.push({
      key: `yesterday-${opts.meal}`,
      kind: 'yesterday',
      label: partial ? `Rest of yesterday's ${slot}` : `Yesterday's ${slot}`,
      entries: rest,
      calories: calories(rest),
      foods: foodNames(rest),
      partial,
    });
    // A lone meal here would otherwise show again as a "recent" pick.
    if (rest.length === 1) shown.add(mealSignature(rest[0]));
  }

  // 2. Meals logged before, grouped by what's in them. Score: how often, how recently,
  // and a boost for meals usually eaten in this slot (oats at breakfast, not at dinner).
  // These stay available even when yesterday's meal is already logged, so a deliberate
  // second helping is always one tap away.
  type Group = { latest: LogEntry; latestAgo: number; count: number; inSlot: number };
  const groups = new Map<string, Group>();
  for (const day of past) {
    const ago = daysBetween(day.date, opts.today);
    for (const e of day.entries) {
      if (!e.items.length) continue;
      const sig = mealSignature(e);
      const g = groups.get(sig);
      if (!g) {
        groups.set(sig, { latest: e, latestAgo: ago, count: 1, inSlot: e.meal === opts.meal ? 1 : 0 });
        continue;
      }
      g.count++;
      if (e.meal === opts.meal) g.inSlot++;
      if (ago < g.latestAgo || (ago === g.latestAgo && e.time > g.latest.time)) {
        g.latest = e;
        g.latestAgo = ago;
      }
    }
  }
  const score = (g: Group) => g.count + 2 * g.inSlot + (RECENT_DAYS - g.latestAgo) / RECENT_DAYS;
  const ranked = [...groups.entries()]
    .filter(([sig]) => !shown.has(sig))
    .sort(([, a], [, b]) => score(b) - score(a) || a.latestAgo - b.latestAgo || a.latest.title.localeCompare(b.latest.title));
  for (const [sig, g] of ranked) {
    if (picks.length >= limit) break;
    picks.push({
      key: `recent-${sig}`,
      kind: 'recent',
      label: g.latest.title,
      entries: [g.latest],
      calories: calories([g.latest]),
      foods: foodNames([g.latest]),
    });
  }
  return picks;
}
