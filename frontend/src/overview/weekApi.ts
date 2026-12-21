/** Day keys are local calendar dates in Zagreb. Activity IDs never cross JSON as numbers. */
export type WeekCoverage = 'complete' | 'partial' | 'missing' | 'stale' | 'future';
export type WeekLink = {
  basis?: 'report';
  state: 'none' | 'matched' | 'confirmed' | 'needsReview' | 'revoked';
  activityId: string | null;
  version: number;
  candidates: string[];
  /** Neighbouring-day choices are not part of this day's activity totals. */
  associated?: WeekActivity[];
};
export type WeekPlan = {
  id: string;
  revision: string;
  date: string;
  start: string | null;
  allDay: boolean;
  title: string;
  description: string;
  distanceKm: number | null;
  intervalDistanceKm: number | null;
  distanceStatus: string;
  planSource?: 'completedInstructions';
  durationRangeSeconds: [number, number] | null;
  durationSeconds: number | null;
  runnaUrl: string | null;
  lastSeen: string;
  archived: boolean;
  changed: boolean;
  previousKm: number | null;
  link: WeekLink;
};
export type WeekActivity = {
  id: string;
  date: string;
  name: string;
  type: string;
  isRun: boolean;
  isSauna: boolean;
  /** A confirmed neighbouring plan lies outside this visible week. No outside distances are included. */
  linkedToAdjacentPlan?: boolean;
  distanceMeters: number | null;
  durationSeconds: number | null;
  elapsedSeconds?: number | null;
  paceSecondsPerKm: number | null;
  avgHeartRate: number | null;
  trainingLoad: number | null;
  elevationGain: number | null;
  averagePower?: number | null;
  calories?: number | null;
};
export type WeekDay = {
  date: string;
  plans: WeekPlan[];
  activities: WeekActivity[];
  planCoverage: WeekCoverage;
  activityCoverage: WeekCoverage;
};
export type WeekTotals = {
  plannedKm: number | null;
  actualKm: number | null;
  remainingKm: number | null;
  completed: number | null;
  planned: number | null;
  seconds: number | null;
  partial: boolean;
};
export type OverviewWeek = {
  start: string;
  end: string;
  today: string;
  days: WeekDay[];
  totals: WeekTotals;
};

async function readWeek(response: Response, start: string): Promise<OverviewWeek> {
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.ok || data.start !== start || !data.totals ||
    !Array.isArray(data.days) || data.days.length !== 7 ||
    !data.days.every((d: WeekDay, i: number) => d?.date ===
      new Date(Date.parse(start + 'T12:00Z') + i * 86400000).toISOString().slice(0, 10)
      && Array.isArray(d.plans) && Array.isArray(d.activities))) {
    const message = response.status === 409
      ? 'Plan ili veza su promijenjeni. Osvježi prikaz i ponovno provjeri odabir.'
      : 'Kalendar treninga trenutačno nije dostupan.';
    throw Object.assign(new Error(message), {status: response.status});
  }
  return data;
}

export async function getOverviewWeek(start: string, signal?: AbortSignal): Promise<OverviewWeek> {
  return readWeek(await fetch('/api/analytics/overview-week?start=' + encodeURIComponent(start), {
    signal, cache: 'no-store'
  }), start);
}

export async function saveOverviewLink(start: string, plan: WeekPlan, activityId: string,
  action: 'confirm' | 'revoke'): Promise<OverviewWeek> {
  return readWeek(await fetch('/api/analytics/overview-links', {
    method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({start, planId: plan.id, revision: plan.revision, activityId,
      expectedVersion: plan.link.version, action})
  }), start);
}
