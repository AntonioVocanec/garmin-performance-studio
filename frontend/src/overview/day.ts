import {writable} from 'svelte/store';
import type {DashboardPayload, JournalEntry, LifeEvent} from '../lib/api';
import type {overviewActivity} from '../lib/overviewActivity';

export type Concept = 'dan' | 'tijek' | 'trening';
export const variants = [
  {id:'dan', name:'Moj dan',key:'A'},
  {id:'tijek', name:'Tijek dana',key:'B'},
  {id:'trening', name:'Trening',key:'C'}
] as const;
// Historical layouts stay in source only. URL parameters must never reactivate them.
const legacyOverviewEnabled = false;
export function chosenConcept(): Concept | undefined {
  if (!legacyOverviewEnabled) return;
  const hint = new URLSearchParams(location.search).get('pregled') ?? document.documentElement.dataset.overviewPreview;
  return variants.find(v => v.id === hint)?.id;
}
export function useOverviewV1() {
  if (!legacyOverviewEnabled) return true;
  const choice = new URLSearchParams(location.search).get('pregled') ?? document.documentElement.dataset.overviewPreview;
  return choice !== 'klasicni' && !chosenConcept();
}

export type Snapshot = {
  payload: DashboardPayload;
  today: string;
  movement: ReturnType<typeof overviewActivity> | null;
  calories: {active:number|null;resting:number|null;total:number|null;isToday:boolean} | null;
  insight: {title:string;copy:string;hrv:string;status:string;sleepMedian:number|null;
    hrvMedian:number|null;restingMedian:number|null;week:boolean} | null;
};
export const daily = writable<Snapshot | null>(null);
export const forecast = writable<unknown>(null);
export const skin = writable<{date:string;currentDeviationC?:number|null;partial?:boolean} | null>(null);
export const checkIn = writable<{date:string;entry:JournalEntry|null;events?:LifeEvent[]} | null>(null);
export const archived = writable<{date:string;plans:{title:string;distanceKm:number|null;durationMinSeconds:number|null;durationMaxSeconds:number|null;lastSeen?:string|null}[]} | null>(null);

// Reuse locale formatters across signals, dates and frequently updated pointer labels.
const numbers=new Map<number,Intl.NumberFormat>();
function numberFormat(places:number) {
  let formatter=numbers.get(places);
  if(!formatter){
    formatter=new Intl.NumberFormat('hr-HR',{maximumFractionDigits:places});
    numbers.set(places,formatter);
  }
  return formatter;
}
export const fmt = (n: number | null | undefined, unit = '', places = 0) =>
  // At two decimal places, a measured distance below five metres is not zero.
  n != null && n > 0 && n < 0.005 && places === 2 && unit === ' km' ? '<'+numberFormat(2).format(0.01)+unit :
  n != null && Number.isFinite(n) ? numberFormat(places).format(n) + unit : '—';
export function duration(seconds: number | null) {
  if (seconds == null) return '—';
  if (seconds>0 && seconds<60) return fmt(seconds,' s');
  const minutes = Math.round(seconds/60);
  return minutes >= 60 ? Math.floor(minutes/60) + ' h ' + (minutes%60) + ' min' : minutes + ' min';
}
export function pace(seconds: number | null) {
  if (!seconds || seconds < 0) return '';
  const sec = Math.round(seconds);
  return Math.floor(sec/60) + ':' + String(sec%60).padStart(2,'0') + ' /km';
}
const weekdays=[false,true].map(long=>new Intl.DateTimeFormat('hr-HR',{
  timeZone:'Europe/Zagreb',weekday:long?'long':'short',day:'numeric',month:long?'long':'numeric'
}));
export const dateText = (date: string, long = false) => {
  const time=Date.parse(date+'T12:00Z');
  return Number.isFinite(time)?weekdays[Number(long)].format(time):'—';
};
export function changeDate(day: string) {
  const input = document.querySelector<HTMLInputElement>('#date');
  if (input && input.value !== day) {
    input.value = day;
    input.dispatchEvent(new Event('change', {bubbles:true}));
  }
}
export const shift = (date:string, count:number) =>
  new Date(Date.parse(date+'T12:00Z')+86400000*count).toISOString().slice(0,10);

export const progress = (value:number|null, goal:number|null) =>
  value == null || !goal ? 0 : Math.max(0,Math.min(100,value/goal*100));

export function trend(payload:DashboardPayload, key:string) {
  const rows = payload.normalized.recoveryTrends;
  const values = new Map<string,number>();
  if (Array.isArray(rows)) for (const row of rows) {
    if (row && typeof row.date === 'string' && Number.isFinite(row[key])) values.set(row.date,row[key]);
  }
  return Array.from({length:7},(_,i)=>values.get(shift(payload.date,i-6)) ?? null);
}
