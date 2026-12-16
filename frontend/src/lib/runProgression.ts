import {numberText as fmt} from './analyticsApi';
import type {SectionInfo} from './runEvidence';

export type Block={startMeters:number;endMeters:number;kind:string;targetPace?:number};
export type IntervalOptions={days:28|90;unknown:boolean;sameRoute:boolean;profile:boolean;metric:Key};
export type Plan={
 intent:string;status:string;title:string|null;source?:string;manual?:boolean;distanceKm?:number|null;
 suggestion?:string;evidence?:string;reason?:string;automaticIntent?:string;settingsUnavailable?:boolean;
};
export const purposes:Record<string,string>={easy:'Lagano trčanje',long:'Dužina',tempo:'Tempo trening',intervals:'Intervali',recovery:'Oporavak'};
export const roles:Record<string,string>={easy:'Lagani dio',long:'Dužina',warmup:'Zagrijavanje',steady:'Ujednačeni dio',
 fast:'Brzi blok',recovery:'Oporavak',cooldown:'Rastrčavanje',progression:'Progresija',mixed:'Prijelaz između blokova',distance:'Po udaljenosti'};
export const reasons:Record<string,string>={
 sectionMissing:'Zapis nije dostupan',sectionCoverage:'Nepotpun trag',sectionPulse:'Nepotpun puls',sectionAltitude:'Nedostaje visina',
 sectionShort:'Kraći trening',sectionPending:'Čeka dohvat',sectionAnchor:'Nepotpuna mjerenja odabrane dionice',sectionTail:'Ostatak kraći od 200 m',
 sectionRole:'Druga namjena bloka',sectionRoute:'Različita ili nepotvrđena trasa',sectionProfile:'Različit ili nepoznat profil',
 duplicateDate:'Datum već uključen',purpose:'Druga namjena treninga',unknownPurpose:'Nepotvrđena namjena',
 subtype:'Druga vrsta trčanja',ascent:'Razlika uspona veća od 20 m',noReferences:'Bez zajedničkih datuma'
};
export type Step=1000|2000|5000|'plan';
export type Key='pulse'|'pace'|'ascent'|'head';
export type Values=Record<Key|'movingPace'|'coverage'|'pulseCoverage'|'stoppedSeconds',number|null>;
export type Interval=Block&{ranges?:Partial<Record<'pace'|'pulse',import('./runBaseline').Range>>;tail:boolean;reason:string|null;current:Values;reference:Values;delta:Values;
 roleConfirmed:boolean|null;sameRouteRuns:number;similarProfileRuns:number;windDays:number};
export type Journey={validation?:import('./runBaseline').Validation|null;drift?:import('../analytics/RunIntakePairs.svelte').Drift|null;preview?:boolean;timing?:{anchorMs?:number;historyMs?:number;weatherMs?:number;sourceMs:number;calculationMs:number};relevant?:string[];ok:boolean;day:string;activityId:string;step:Step;days:number;totalMeters:number;wind:boolean;
 matchRoles:boolean;planAvailable:boolean;section:SectionInfo&{reusedRuns?:number;limitedRuns?:number;requestedRuns?:number;windNextBatch:number|null;windRetryBatch:number|null;windLoadedRuns:number};
 cohort:{id:string;date:string;totalMeters:number}[];excluded:{reason:string;count:number}[];windows:Interval[];
 firstDeparture:{pace:number|null;pulse:number|null};finalQuarter:Interval};
export const names:Record<Key,string>={pulse:'Puls',pace:'Tempo',ascent:'Uspon',head:'Vjetar'};
export const units:Record<Key,string>={pulse:'bpm',pace:'min/km',ascent:'m',head:'km/h'};
export function formatPace(seconds:number){
 const n=Math.round(seconds);
 return Math.floor(n/60)+':'+String(n%60).padStart(2,'0');
}
export function distance(m:number){return fmt(m/1000,3)}
export function extent(b:Block){return distance(b.startMeters)+'–'+distance(b.endMeters)+' km'}
import {windText} from './runWind';
export function value(key:Key,n:number|null){
 if(key==='head')return windText(n);
 if(n==null)return '—';
 return (key==='pace'?formatPace(n):fmt(n))+' '+units[key];
}
export function delta(key:Key,n:number|null){
 if(n==null)return '—';
 return (Math.abs(n)<.05?'0':(n>0?'+':'−')+fmt(Math.abs(n)))+' '+(key==='pace'?'s/km':units[key]);
}
export function description(plan:Plan){
 switch(plan.reason){
  case 'manyRuns':return 'Taj dan ima više trčanja. Jedan plan ne određuje kojem trčanju pripada.';
  case 'manyPlans':return 'Postoji više planiranih treninga za isti datum.';
  case 'distance':return 'Planirana i ostvarena udaljenost razlikuju se za više od 10 %.';
  case 'missingDistance':case 'invalidDistance':return 'Nema jednoznačne ukupne udaljenosti u planu.';
  case 'missing':return 'Za ovaj datum nema Runna plana.';
  case 'unclassified':return 'Iz dostupnih uputa nije moguće prepoznati vrstu treninga.';
  default:return 'Povezanost s planom nije potvrđena.';
 }
}
// Anonymous, bounded page-local samples. No activity identifiers, diary values or dates.
type Attempt={ms:number;long:boolean;outcome:'error'|'cancel'|'missing'|'ok';limited:boolean;cached?:boolean;initial:boolean};
const attempts:Attempt[]=[];
export function recordAttempt(attempt:Attempt){
 attempts.push(attempt);
 if(attempts.length>40)attempts.shift();
 const rows=attempts.filter(x=>x.long===attempt.long);
 const failures=rows.filter(x=>x.outcome==='error'||x.outcome==='missing');
 function duration(cached:boolean){
   const times=rows.filter(x=>x.initial&&x.outcome==='ok'&&x.cached===cached).map(x=>x.ms).sort((a,b)=>a-b);
   const i=Math.floor(times.length/2);
   return times.length?Math.round((times[i]+times[Math.floor((times.length-1)/2)])/2):null;
 }
 return {n:rows.length,long:attempt.long,failed:failures.length,last:failures.at(-1)?.ms,
   cancelled:rows.filter(x=>x.outcome==='cancel').length,limited:rows.filter(x=>x.limited).length,
   cached:duration(true),fresh:duration(false)};
}
export type JourneySample={first?:number;graph?:number;five?:number;all?:number;limited:boolean;reused:number;loaded:number;eligible:number};
const samples:JourneySample[]=[];
export function recordJourney(sample:JourneySample,continuation:boolean){
 if(!continuation||!samples.length)samples.push(sample);
 else samples[samples.length-1]=sample;
 if(samples.length>40)samples.shift();
 const timing=(k:'first'|'graph'|'five'|'all')=>{
  const a=samples.flatMap(s=>s[k]==null?[]:[s[k]!]).sort((a,b)=>a-b);
  const mid=Math.floor(a.length/2);
  return {n:a.length,ms:a.length?Math.round((a[mid]+a[Math.floor((a.length-1)/2)])/2):null};
 };
 return {n:samples.length,limited:samples.filter(s=>s.limited).length,first:timing('first'),graph:timing('graph'),five:timing('five'),all:timing('all')};
}
