import type {Snapshot} from './day';
import {shift} from './day';
import {dayClock,hhmm,row,series,sleepTimes} from './signalsV1';
import {persist,saved,scopeOf} from './vault132';

type Point=[number,number];
export type LocalDay={date:string;wake?:number;points:Point[]};
type Sample=[number|null,number,number|null];
const slot='battery/28';
export async function collect(s:Snapshot,active:()=>boolean){
  const scope=scopeOf(s),date=s.payload.date;
  if(!scope||date>s.today||s.payload.continuation||s.payload.continuationDeferred)return [];
  const clock=dayClock(date),stream=series(s,clock,'bb');
  const start=shift(s.today,-28);
  const wake=s.payload.sources?.sleep?.freshness==='stale'?undefined:sleepTimes(s,clock)?.end;
  const fresh=date>=start&&!stream.stale&&!stream.partial&&stream.observed.length>0&&
    s.payload.sources?.[stream.origin]?.ok===true;
  for(let n=0;n<2;n++){
    const prev=await saved<LocalDay[]>(scope,slot);
    const days=(prev?.value??[]).filter(d=>d.date>=start&&d.date<=s.today);
    if(!active()||!fresh)return days;
    const old=days.find(x=>x.date===date);
    const points=new Map(old?.points);
    for(const {t,v} of stream.observed)points.set(t,v);
    const next:LocalDay={date,wake:wake??old?.wake,points:[...points].sort((a,b)=>a[0]-b[0])};
    if(JSON.stringify(old)===JSON.stringify(next)&&prev?.value.length===days.length)return days;
    const result=[...days.filter(d=>d.date!==date),next];
    try{await persist(scope,slot,result,prev?.token??null);return result}
    catch(e){if(n||!active())throw e}
  }
  return [];
}

// Supplement the reference only. Today's curve and the last live point always come from Garmin.
export function withLocal(s:Snapshot,days:LocalDay[]){
  const source=s.payload.normalized.overviewBatteryHistory;
  if(!days.length||!Array.isArray(source)||s.payload.sources?.bodyBattery?.freshness==='stale')return s;
  const rows=new Map(source.filter(d=>d?.date).map(d=>[d.date,d]));
  const start=shift(s.payload.date,-28);
  let added=false;
  for(const d of days){
    if(d.date<start||d.date>=s.payload.date)continue;
    const existing=rows.get(d.date);
    const samples=[...(existing?.samples??existing?.levels??[])].filter(Array.isArray) as Sample[];
    const taken=new Set(samples.map(p=>p[0]));
    const elapsed=new Set(samples.map(p=>p[2]));
    const clock=dayClock(d.date);
    const wake=existing?.wakeAt??d.wake;
    for(const [stamp,level] of d.points){
      if(stamp<clock.start||stamp>=clock.end||!Number.isFinite(stamp)||!Number.isFinite(level)||level<0||level>100)continue;
      const label=hhmm(stamp);
      const minute=clock.at(label)==null?null:Number(label.slice(0,2))*60+Number(label.slice(3));
      const delta=wake==null?null:Math.round((stamp-wake)/60)/1000;
      if(minute==null?(delta==null||elapsed.has(delta)):taken.has(minute))continue;
      added=true;samples.push([minute,level,delta]);taken.add(minute);elapsed.add(delta);
    }
    rows.set(d.date,{...existing,date:d.date,samples});
  }
  if(!added)return s;
  return {...s,payload:{...s.payload,normalized:{...s.payload.normalized,overviewBatteryHistory:[...rows.values()]}}};
}

export function dailyLevel(s:Snapshot){
  const d=row(s.payload.normalized.dailySummary);
  const v=d.bodyBatteryLatest,src=s.payload.sources?.dailySummaries;
  return d.date===s.payload.date&&src?.ok===true&&src.freshness!=='stale'&&typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=100?v:null;
}
