import {numberFormat} from './numberFormat';
import { requestJson } from './api';
export interface Range {start:string;end:string}
export interface HealthCoverage {label:string;unit:string;source:string;days:number;expectedDays:number;fetchedDays:number;availableStart:string|null;availableEnd:string|null;missingDates:string[];stale:boolean}
export interface HealthHistory {ok:true;start:string;end:string;rows:Record<string,unknown>[];coverage:Record<string,HealthCoverage>}
export const shift=(day:string,offset:number):string=>{const d=new Date(`${day}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+offset);return d.toISOString().slice(0,10)};
export const selectedDate=():string=>(document.getElementById('date') as HTMLInputElement).value;
export const numberText=(v:unknown,places=1):string=>v==null?'—':numberFormat(places).format(Number(v));
export function hoursMinutes(seconds: number | null): string {
  if (seconds === null) return '—';
  const roundedMinutes = Math.round(Math.abs(seconds)/60);
  const sign = seconds < 0 && roundedMinutes > 0 ? '−' : '';
  return `${sign}${Math.floor(roundedMinutes/60)} h ${roundedMinutes%60} min`;
}

export async function analytics<T>(path:string,signal?:AbortSignal,body?:unknown):Promise<T>{return requestJson<T>(`/api/analytics${path}`,{signal,...(body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})})}
export const healthHistory=(range:Range,metric:string,signal?:AbortSignal)=>analytics<HealthHistory>(`/health?${new URLSearchParams({...range,metrics:metric})}`,signal);
const meters = new Intl.NumberFormat('hr-HR',{minimumFractionDigits:2,maximumFractionDigits:2});
export const strideMeters = (value:unknown) => typeof value === 'number' && Number.isFinite(value) ? meters.format(value) : '—';
export interface PersonalReference {
  metric:'hrv'|'restingHeartRate'|'sleepSeconds'; date:string; unit:'ms'|'bpm'|'s'; current:number|null;
  windowStart:string; windowEnd:string; expectedDays:number; minimumDays:number; sampleDays:number; missingDays:number;
  median28d:number|null; typical:[number,number]|null; delta:number|null; absoluteDelta:number|null;
  relativePercent:number|null; position:'below'|'within'|'above'|null; sampleStatus:'sufficient'|'insufficient';
  currentStatus:'available'|'unavailable'; freshness:string; method:string;
}
export function referenceNote(r?:PersonalReference):string {
  if (!r) return '';
  const count = r.sampleStatus === 'insufficient'
    ? `Nedovoljno podataka · ${r.sampleDays} od potrebnih ${r.minimumDays} dana`
    : `Osobni medijan · ${r.sampleDays}/${r.expectedDays} dana`;
  return `${count} · ${r.windowStart} – ${r.windowEnd}${r.freshness==='stale'?' · posljednji poznati podatak':''}`;
}
export interface Contribution {reference?:PersonalReference;key:string;label:string;value:number|null;unit:string;date:string;source:string;fetchedAt:string|null;sampleDays:number;expectedDays:number;baselineDays:number;baseline:number|null;delta:number|null;note:string;partial:boolean}
export interface RecoveryContributions {date:string;summary:string;signals:Contribution[]}
export let dashboardSnapshot:Record<string,unknown>|null=null;
export function publishDashboard(payload:Record<string,unknown>):void{dashboardSnapshot=payload;window.dispatchEvent(new CustomEvent('analytics:dashboard',{detail:payload}))}
