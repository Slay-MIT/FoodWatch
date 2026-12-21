export { activityBaseline, effectiveBudget, type Budget, type HealthWorkout } from './budget';
export { activityText } from './activityText';

/** Calendar and Trends judge history against the stored goal, not Today's adjusted budget. */
export const BASE_GOAL_NOTE = "Days here are compared with your base goal. Apple Health activity isn't added to past days.";
export { healthKitAvailable } from './healthKit';
export {
  getDayGoals,
  loadHealth,
  setHealthAdjust,
  setHealthEnabled,
  useDayBudget,
  useHealthDay,
  useHealthStatus,
  type DayReading,
  type HealthState,
  type HealthStatus,
} from './healthStore';
export { HealthSettings } from './HealthSettings';
export { WorkoutsCard } from './WorkoutsCard';
