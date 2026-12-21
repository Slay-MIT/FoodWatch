// The one line under the calorie bar that says what Apple Health contributed today.
// Pure, so every state's wording is unit-tested. Wording stays neutral: iOS never says
// whether read access was denied (denied reads look like no data), so nothing here
// claims it was.

import type { Budget } from './budget';
import type { DayReading, HealthState } from './healthCore';

const n = (v: number) => Math.round(v).toLocaleString('en-US');

export function activityText(health: HealthState, reading: DayReading | undefined, budget: Budget): string | null {
  switch (health.status) {
    case 'off':
    case 'unsupported':
      return null;
    case 'no-entitlement':
      return "Apple Health isn't available in this install of FoodWatch.";
  }
  if (!reading) return null; // still reading: say nothing rather than guess
  const e = reading.energy;
  let text: string;
  if (e.status === 'error') text = "Couldn't read Apple Health just now. Your budget isn't adjusted.";
  else if (e.status === 'no-data') text = 'No activity data available for this day.';
  else text = `${n(e.kcal)} kcal active`;

  if (e.status !== 'measured') return text;
  const a = budget.adjustment;
  switch (a.kind) {
    case 'applied':
      return a.bonus > 0 ? `${text}, +${n(a.bonus)} added to your budget` : `${text}, not more than your goal already allows for`;
    case 'no-baseline':
      return `${text}. Budget not adjusted: ${a.reason === 'manual-goal' ? 'your goal was set by hand' : 'no usable setup profile'}`;
    default:
      return text;
  }
}
