/** Local calendar day as YYYY-MM-DD. */
export function dayKey(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function shiftDay(key: string, days: number): string {
  const [y, m, d] = key.split('-').map(Number);
  return dayKey(new Date(y, m - 1, d + days));
}

export function dayLabel(key: string): string {
  const today = dayKey();
  if (key === today) return 'Today';
  if (key === shiftDay(today, -1)) return 'Yesterday';
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

/** The full date under "Today" / "Yesterday", e.g. "Sunday, December 20"; nothing for older days, whose label is already a date. */
export function longDate(key: string): string | undefined {
  const label = dayLabel(key);
  if (label !== 'Today' && label !== 'Yesterday') return undefined;
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
}

/**
 * Meal by clock time, as Shreyash set it: before 11:00 breakfast, 12:00-15:00 lunch,
 * 18:30-23:30 dinner, anything in between a snack. Used everywhere a meal is preselected
 * (photo log, manual log, pantry ideas) so they always agree.
 */
export function mealForTime(d: Date = new Date()): 'breakfast' | 'lunch' | 'dinner' | 'snack' {
  const m = d.getHours() * 60 + d.getMinutes();
  if (m < 11 * 60) return 'breakfast';
  if (m >= 12 * 60 && m < 15 * 60) return 'lunch';
  if (m >= 18 * 60 + 30 && m < 23 * 60 + 30) return 'dinner';
  return 'snack';
}
