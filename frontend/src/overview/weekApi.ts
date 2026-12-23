import type {DashboardPayload} from '../lib/api';
import {dailyRead} from '../lib/dailyNutritionCache';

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

// Share only concurrent reads. A changed source, profile or date is a different projection.
export function weekContext(payload:DashboardPayload) {
  const src=payload.sources;
  const evidence=[src?.activities,src?.runna,src?.runnaCalendar].map(v=>
    [v?.ok,v?.configured,v?.pending,v?.partial,v?.freshness,v?.fetchedAt,v?.count]);
  return JSON.stringify([payload.date,payload.normalized.overviewScope,evidence,
    src?.activities?.fetchedAt&&src?.runna?.fetchedAt?null:payload.generatedAt]);
}

// An opaque nonce is the only data shared across windows. Re-read each window's own projection.
const linkSignal='performance-studio.overview.link-change';
let dirty=false;
function publishChanges(){
  if(!dirty || document.hidden)return;
  dirty=false;
  window.dispatchEvent(new Event('overview:links-changed'));
}
if(typeof window!=='undefined'){
  window.addEventListener('storage',event=>{
    if(event.key!==linkSignal || !event.newValue)return;
    invalidateWeeks();
    dirty=true;
    if(!document.hidden)away=false;
    publishChanges();
  });
  let away=false;
  const resume=()=>{
    if(document.hidden)return;
    if(away){
      away=false;
      // A peer may not be able to publish a revision (write quota, isolated storage).
      // Its absence is not evidence that the week is unchanged. Active consumers
      // share the local read; repeated focus/visibility events are not new visits.
      if(!dirty){invalidateWeeks();dirty=true}
    }
    publishChanges();
  };
  window.addEventListener('blur',()=>{away=true});
  window.addEventListener('pagehide',()=>{away=true});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)away=true;else resume()});
  window.addEventListener('pageshow',resume);
  window.addEventListener('focus',resume);
}

let revision=0;
export function invalidateWeeks(){revision++}

export async function getOverviewWeek(start:string,signal:AbortSignal,context:string):Promise<OverviewWeek> {
  for (;;) {
    const version=revision;
    const week=await dailyRead('overview-week',signal,async shared=>readWeek(
      await fetch('/api/analytics/overview-week?start='+encodeURIComponent(start),{signal:shared,cache:'no-store'}),
      start
    ),()=>false,0,false,version+':'+start+':'+context);
    if(version===revision)return week;
  }
}

export async function saveOverviewLink(start: string, plan: WeekPlan, activityId: string,
  action: 'confirm' | 'revoke'): Promise<OverviewWeek> {
  const response=await fetch('/api/analytics/overview-links', {
    method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({start, planId: plan.id, revision: plan.revision, activityId,
      expectedVersion: plan.link.version, action})
  }).finally(invalidateWeeks);
  const updated=await readWeek(response,start);
  try{localStorage.setItem(linkSignal,crypto.getRandomValues(new Uint32Array(4)).join('-'))}catch{/* Peers without storage recheck their local week when resumed. */}
  return updated;
}
