import type {OverviewTraining} from '../lib/overviewTraining';
import {type Snapshot,fmt} from './day';
import {dayClock,sleepTimes,hhmm} from './signalsV1';
import type {PlanChoice} from './trainingV1';
import {sweatLoss} from './sweat';
import type {Card} from './presentation';
import {writable} from 'svelte/store';

export const options13={
  bb:['Od buđenja','Razlika prema medijanu','Zadnji uzorak','Minimum i maksimum'],
  hrv:['Razlika prema medijanu','Prosjek 7 dana','Status','Broj odstupanja'],
  loss:['Ukupno','Pokrivenost','Promjena','Posljednja aktivnost']
};
export const windows={wake:100,before:75,after:120,evening:1200};
export const minutes=(v:string)=>/^([01]\d|2[0-3]):[0-5]\d/.test(v)?Number(v.slice(0,2))*60+Number(v.slice(3,5)):null;
export function situation(s:Snapshot,t:OverviewTraining,plans:PlanChoice[],time:string,rest:boolean){
  const day=s.payload.date,clock=dayClock(day),now=minutes(time)??0;
  const upcoming=plans.filter(p=>!['matched','confirmed','needsReview','revoked'].includes(p.source?.link.state||'')&&
    p.time&&minutes(p.time)!=null&&minutes(p.time)!>=now).sort((a,b)=>a.time.localeCompare(b.time))[0];
  const next=upcoming?minutes(upcoming.time):null;
  const wake=sleepTimes(s,clock)?.end;
  const since=wake?now-(minutes(hhmm(wake))??-1440):Infinity;
  const ends=t.activities.filter(a=>!a.isSauna&&a.seconds&&minutes(a.time)!=null)
    .map(a=>minutes(a.time)!+a.seconds!/60).filter(m=>m<=now);
  const recent=now-Math.max(...ends)<=windows.after;
  const key=day>s.today?'future':day<s.today?'past':
    next!=null&&next-now<=windows.before?'before':ends.length&&upcoming?'between':
    recent?'after':now>=windows.evening&&!upcoming?'evening':
    rest&&!ends.length&&t.available&&!t.partial?'rest':since>=0&&since<=windows.wake?'wake':'day';
  const labels={future:'Plan dana',past:'Sažetak dana',day:'Tijekom dana',wake:'Nakon buđenja',before:'Prije treninga',after:'Nakon treninga',rest:'Dan odmora',between:'Između dva treninga',evening:'Večernji sažetak'};
  return {key,label:labels[key],upcoming,next,now}
}
export function arrange(order:Card[],key:string):Card[]{
  const priorities:Record<string,Card[]>={before:['trening','vrijeme'],after:['ciljevi','tijek'],between:['trening','ciljevi'],
    evening:['tjedan','trening'],rest:['mjerenja','tijek'],wake:['trening','mjerenja']};
  return Array.from(new Set<Card>(['sazetak',...priorities[key]??['trening','tjedan'],...order]));
}
// Memory only. This installation serves a single profile. Never persist health snapshots to web storage.
type Observation={rows:Map<string,number|null>;ml:number|null;steps:number|null;bb:number|null};
const seen=new Map<string,Observation>();
export function observe(s:Snapshot,bb:number|null,ack=false){
  const sweat=sweatLoss(s.payload),source=s.payload.sources?.activities,date=s.payload.date;
  const old=seen.get(date),changes:string[]=[];
  const valid=!s.payload.continuation&&!s.payload.continuationDeferred&&!!source?.ok&&!source.pending&&!sweat.incomplete&&!sweat.stale&&sweat.entries.every(e=>!!e.id);
  const current={rows:new Map(sweat.entries.map(e=>[e.id!,e.ml])),ml:sweat.ml,steps:s.movement?.steps??null,bb};
  if(valid&&(ack||!old)){seen.set(date,current);if(seen.size>14)seen.delete(seen.keys().next().value!)}
  if(old&&!ack){
    if(!valid)changes.push('Popis nije potvrđen. Uklanjanje aktivnosti nije utvrđeno.');
    else{
      for(const row of sweat.entries){
        const prev=old.rows.get(row.id!);
        if(prev!==row.ml)changes.push((prev===undefined?'Nova aktivnost':prev===null?'Naknadna procjena':'Ispravak')+' · '+row.name+' · '+fmt(row.ml,' ml'));
      }
      for(const [id,value] of old.rows)if(!current.rows.has(id))changes.push('Uklonjeno iz potpunog popisa · '+id+' · '+fmt(value,' ml'));
    }
    for(const k of ['steps','bb'] as const)if(old[k]!=null&&current[k]!=null&&old[k]!==current[k])
      changes.push((k==='bb'?'Body Battery':'Koraci')+' · '+fmt(old[k])+' → '+fmt(current[k]));
  }
  return {valid,changes,delta:valid&&!sweat.partial&&old?.ml!=null&&current.ml!=null?current.ml-old.ml:null}
}
export const draftDays=writable<string[]>([]);
