import type {Journey,Key,Interval} from './runProgression';
import type {Group,Run} from './trainingFuel';
import type {Series} from '../analytics/RunRepeats.svelte';
import {median} from './runVerdict';

export type Check={windows?:{days:number;n:number;delta:number}[];n:number;confirmed:number;delta:number;strict:number|null;state:'stable'|'limited'|'partial'|'sensitive';
 low:number;high:number;consistent:number;changed:string[]};
export type Range={low:number;high:number;center:number;check:Check;dates:string[]};
export type Validation=Record<'pulse'|'pace',{tests:number;dates:number;inside:number;error:number|null}>;
export type Demand={unknownBlocks?:number;intent:string;fast:boolean|null;meters:number;count:number;spans:{
 days:number;current:number|null;center:number|null;dates:string[];check:Check|null;
 issues:{day:string;reason:string;forRun:string}[]}[]};
export const labels={stable:'Postojano',limited:'Malo potvrđenih podataka',partial:'Nepotpun uzorak',sensitive:'Osjetljivo na izbor treninga'};
export function band(w:Interval,key:Key){
 return key==='pace'||key==='pulse'?w.ranges?.[key]:undefined;
}
export function eventSummary(data:Journey|null){
 if(!data||data.step!==1000||data.section.partial)return;
 for(const key of ['pulse','pace'] as const){
  const start=data.firstDeparture[key];
  if(start==null)continue;
  const i=data.windows.findIndex(w=>w.startMeters===start);
  if(i<0||i+1>=data.windows.length)continue;
  const pair=data.windows.slice(i,i+2);
  if(pair.some(w=>w.delta[key]==null))continue;
  return {key,first:i+1,last:i+2,values:pair.map(w=>w.delta[key]!),
    solid:pair.every(w=>w.roleConfirmed===true&&band(w,key)?.check.state==='stable'&&band(w,key)!.check.delta>=(key==='pace'?5:3))};
 }
}

export function evidence(group:Group|undefined,run:Run){
 if(!group||group.current==null||!run.plan||run.plan.intent==='undecided')return;
 const pace=group.metric==='paceSecondsPerKm';
 const estimate=(a:number[])=>pace?median(a):a.reduce((s,n)=>s+n,0)/a.length;
 const dates=new Map<string,{values:number[];confirmed:number[]}>();
 for(const {run:r,conditions} of group.references){
  const value=pace?r.paceSecondsPerKm:r.avgHeartRate;
  if(r.date>=run.date||r.id===run.id||value==null||r.type!==run.type||r.plan?.intent!==run.plan.intent||
     (run.type==='treadmill_running'&&conditions?.status!=='confirmed'))continue;
  const d=dates.get(r.date)??{values:[],confirmed:[]};
  const v=group.current-value;
  d.values.push(v);
  if(r.plan?.status!=='inferred'&&run.plan.status!=='inferred')d.confirmed.push(v);
  dates.set(r.date,d);
 }
 const rows=[...dates].map(([day,x])=>({day,v:estimate(x.values),confirmed:x.confirmed.length?estimate(x.confirmed):null}));
 if(rows.length<3)return;
 const middle=estimate(rows.map(r=>r.v));
 const direction=(v:number)=>Math.abs(v)<(pace?5:3)?0:Math.sign(v);
 const skipped=rows.map(r=>estimate(rows.filter(x=>x!==r).map(x=>x.v)));
 const strict=rows.flatMap(r=>r.confirmed==null?[]:[r.confirmed]);
 const strictDelta=strict.length>=3?estimate(strict):null;
 const windows=[28,56,90].map(days=>{
   const subset=rows.filter(r=>Date.parse(run.date)-Date.parse(r.day)<=86400000*days);
   return {days,n:subset.length,delta:subset.length>=3?estimate(subset.map(r=>r.v)):null};
 });
 const changes=(v:number)=>direction(v)!==direction(middle);
 const changed=rows.filter((_,i)=>changes(skipped[i])).map(r=>r.day);
 const sensitive=changed.length>0||strictDelta!=null&&changes(strictDelta)||windows.some(w=>w.delta!=null&&changes(w.delta));
 const state:Check['state']=sensitive?'sensitive':strictDelta==null?'limited':'stable';
 return {state,changed,n:rows.length,strict:strict.length,strictDelta,middle,windows,unit:pace?'s/km':'bpm'};
}

export function quality(s:Series){
 if(!s.protocol)return [];
 const easy=new Set(s.links?.map(x=>x.easy));
 const tasks=new Map<string,Series['work']>();
 for(const r of s.work){
  if(easy.has(r.number)||!r.target||!r.planned||!r.unit||!r.pace)continue;
  const key=[r.unit,r.planned,r.target].join('/');
  const rows=tasks.get(key)??[];
  rows.push(r);tasks.set(key,rows);
 }
 return [...tasks.values()].filter(rows=>rows.length>=4).map(rows=>{
  const first=rows.slice(0,2);
  const target=rows[0].target!;
  const base=median(first.map(r=>r.pace));
  const baseline=first.every(r=>r.startHR!=null)?median(first.map(r=>r.startHR!)):null;
  const late=rows.slice(-2);
  const start=baseline!=null&&late.every(r=>r.startHR!=null)?median(late.map(r=>r.startHR!))-baseline:null;
  const delayed=(r:Series['work'][number])=>r.pace-target>5&&r.pace-base>=5;
  const index=rows.findIndex((r,i)=>i>=2&&delayed(r)&&rows[i+1]&&delayed(rows[i+1]));
  const elevated=rows.findIndex((r,i)=>i>=2&&baseline!=null&&r.startHR!=null&&r.startHR-baseline>=5&&
     rows[i+1]?.startHR!=null&&rows[i+1].startHR!-baseline>=5);
  return {target,n:rows.length,first:rows[0].number,last:rows.at(-1)!.number,start,
    pace:median(late.map(r=>r.pace))-base,slow:rows[index]?.number,high:rows[elevated]?.number};
 });
}
