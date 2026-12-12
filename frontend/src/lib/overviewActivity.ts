import type { DashboardSource } from './api';

type Movement = {
  date?: string | null;
  steps?: number | null;
  stepGoal?: number | null;
  moderateMinutes7d?: number | null;
  vigorousMinutes7d?: number | null;
  intensityDays7d?: number;
  intensityCompleteDays7d?: number;
  intensityGoalMinutes?: number | null;
};

const reading = (value: number | null | undefined) =>
  value != null && Number.isFinite(value) && value >= 0 ? value : null;

// Use the very same observations for the two goal rings and the coverage badge.
export function overviewActivity(day: string, recovery: Movement, summary: Movement, source?: DashboardSource) {
  const selected = (row: Movement) => row.date == null || row.date === day;
  const stepsData = selected(recovery) ? recovery : {};
  const daily = selected(summary) ? summary : {};
  const steps = reading(stepsData.steps) ?? reading(daily.steps);
  const stepGoal = reading(stepsData.stepGoal) || reading(daily.stepGoal);
  // The seven-day window may contain records even when the last day has no summary.
  const series = 'moderateMinutes7d' in daily || 'vigorousMinutes7d' in daily ? daily : stepsData;
  const days = series.intensityDays7d;
  const complete = series.intensityCompleteDays7d;
  const moderate = reading(series.moderateMinutes7d);
  const vigorous = reading(series.vigorousMinutes7d);
  const available = source?.ok !== false && source?.count !== 0 && (days == null || days > 0);
  const minutes = available && (moderate != null || vigorous != null)
    ? reading((moderate ?? 0) + 2 * (vigorous ?? 0)) : null;
  const partial = minutes != null && (moderate == null || vigorous == null || source?.partial === true ||
    (days != null && days < 7) || (complete != null && complete < 7));
  return {steps, stepGoal, minutes, goal: reading(daily.intensityGoalMinutes), partial, days, complete};
}
