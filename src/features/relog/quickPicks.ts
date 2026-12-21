import { MEAL_LABELS, type LogEntry, type Meal } from '../../types/log';
import { scaleNutrients, sumNutrients } from '../../types/nutrition';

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
  calories: number;
};

export type DayLog = { date: string; entries: LogEntry[] };

/** How many past days the "recent" picks look at. */
export const RECENT_DAYS = 14;

/**
 * Two logs of "the same meal" have the same foods in about the same amounts. Names are
 * compared case-insensitively and grams rounded to 5 g, so 148 g and 150 g of rice match.
 */
export function mealSignature(e: LogEntry): string {
  return e.items
    .map((i) => `${i.name.trim().toLowerCase()}@${Math.round(i.grams / 5) * 5}`)
    .sort()
    .join('|');
}

function calories(entries: LogEntry[]): number {
  return sumNutrients(entries.flatMap((e) => e.items.map((i) => scaleNutrients(i.per100g, i.grams / 100)))).calories;
}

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
  const todaySigs = new Set((opts.loggedToday ?? []).filter((e) => e.meal === opts.meal).map(mealSignature));
  const picks: QuickPick[] = [];
  const shown = new Set<string>();

  // 1. Yesterday's meal in this slot, as one tap, unless it's already logged today.
  const yesterday = past.find((d) => daysBetween(d.date, opts.today) === 1);
  const ySlot = (yesterday?.entries ?? []).filter((e) => e.meal === opts.meal && e.items.length);
  if (ySlot.length && !ySlot.every((e) => todaySigs.has(mealSignature(e)))) {
    picks.push({
      key: `yesterday-${opts.meal}`,
      kind: 'yesterday',
      label: `Yesterday's ${MEAL_LABELS[opts.meal].toLowerCase()}`,
      entries: ySlot,
      calories: calories(ySlot),
    });
    // A lone meal here would otherwise show again as a "recent" pick.
    if (ySlot.length === 1) shown.add(mealSignature(ySlot[0]));
  }

  // 2. Meals logged before, grouped by what's in them. Score: how often, how recently,
  // and a boost for meals usually eaten in this slot (oats at breakfast, not at dinner).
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
    picks.push({ key: `recent-${sig}`, kind: 'recent', label: g.latest.title, entries: [g.latest], calories: calories([g.latest]) });
  }
  return picks;
}
