import type {OverviewTraining} from '../lib/overviewTraining';
import {type Snapshot,fmt} from './day';
import {dayClock,sleepTimes,hhmm} from './signalsV1';
import type {PlanChoice} from './trainingV1';
import {sweatLoss} from './sweat';
import type {Card} from './presentation';
import {scopeOf,vaultReset} from './vault132';

export const options13={
  bb:['Od buđenja','Razlika prema medijanu','Zadnji uzorak','Minimum i maksimum'],
  hrv:['Razlika prema medijanu','Prosjek 7 dana','Status','Broj odstupanja'],
  loss:['Ukupno','Pokrivenost','Promjena','Posljednja aktivnost']
};
export const windows={wake:100,before:75,after:120,evening:1200};
export const minutes=(v:string)=>/^([01]\d|2[0-3]):[0-5]\d/.test(v)?Number(v.slice(0,2))*60+Number(v.slice(3,5)):null;
export function situation(s:Snapshot,t:OverviewTraining,plans:PlanChoice[],time:string,rest:boolean,limits=windows){
  const day=s.payload.date,clock=dayClock(day),now=minutes(time)??0;
  const upcoming=plans.filter(p=>!['matched','confirmed','needsReview','revoked'].includes(p.source?.link.state||'')&&
    p.time&&minutes(p.time)!=null&&minutes(p.time)!>=now).sort((a,b)=>a.time.localeCompare(b.time))[0];
  const next=upcoming?minutes(upcoming.time):null;
  const wake=s.payload.sources?.sleep?.freshness==='stale'?undefined:sleepTimes(s,clock)?.end;
  const since=wake?now-(minutes(hhmm(wake))??-1440):Infinity;
  const training=t.activities.filter(a=>!a.isSauna&&!['meditation','breathwork'].includes(a.type));
  const ends=training.filter(a=>a.seconds&&minutes(a.time)!=null)
    .map(a=>minutes(a.time)!+a.seconds!/60).filter(m=>m<=now);
  const recent=now-Math.max(...ends)<=limits.after;
  const key=day>s.today?'future':day<s.today?'past':
    next!=null&&next-now<=limits.before?'before':ends.length&&upcoming?'between':
    recent?'after':now>=limits.evening&&!upcoming?'evening':
    since>=0&&since<=limits.wake&&!training.length?'wake':
    rest&&!training.length&&t.available&&!t.partial?'rest':'day';
  const labels={future:'Plan dana',past:'Sažetak dana',day:'Tijekom dana',wake:'Nakon buđenja',before:'Prije treninga',after:'Nakon treninga',rest:'Dan odmora',between:'Između dva treninga',evening:'Večernji sažetak'};
  return {key,label:labels[key],upcoming,next,now,training}
}
export function arrange(order:Card[],key:string):Card[]{
  const priorities:Record<string,Card[]>={before:['trening','vrijeme'],after:['ciljevi','tijek'],between:['trening','ciljevi'],
    evening:['tjedan','trening'],rest:['mjerenja','tijek'],wake:['trening','mjerenja']};
  return Array.from(new Set<Card>(['sazetak',...priorities[key]??['trening','tjedan'],...order]));
}
export type Observation={rows:[string,number|null][];ml:number|null;steps:number|null;bb:number|null;partial:boolean;plans:string[];sleep:number|null;hrv:number|null};
const seen=new Map<string,Observation>();
vaultReset.subscribe(()=>seen.clear());
export function restoreSnapshot(key:string,value:Observation){
  seen.set(key,value);
  if(seen.size>14)seen.delete(seen.keys().next().value!);
}
export function observe(s:Snapshot,bb:number|null,ack=false,marked:string[]=[],sleep:number|null=null,hrv:number|null=null){
  const sweat=sweatLoss(s.payload),source=s.payload.sources?.activities,date=s.payload.date;
  const key=scopeOf(s)+'/'+date,old=seen.get(key),changes:string[]=[];
  const previous=new Map(old?.rows??[]);
  const valid=!s.payload.continuation&&!s.payload.continuationDeferred&&!!source?.ok&&sweat.valid&&!source.pending&&!sweat.incomplete&&!sweat.stale&&sweat.entries.every(e=>!!e.id);
  const rows=new Map(sweat.entries.map(e=>[e.id!,e.ml]));
  const current:Observation={rows:[...rows],ml:sweat.ml,partial:sweat.partial,steps:s.movement?.steps??null,bb,
    plans:[...new Set([...(old?.plans??[]),...marked])].slice(-50),sleep,hrv};
  if(valid&&ack)restoreSnapshot(key,current);
  if(old&&!ack){
    if(!valid)changes.push('Popis nije potvrđen. Uklanjanje aktivnosti nije utvrđeno.');
    else{
      for(const row of sweat.entries){
        const prev=previous.get(row.id!);
        if(prev!==row.ml)changes.push((prev===undefined?'Nova aktivnost':prev===null?'Naknadna procjena':'Ispravak')+' · '+row.name+' · '+fmt(row.ml,' ml'));
      }
      for(const [id,value] of old.rows)if(!rows.has(id))changes.push('Uklonjeno iz potpunog popisa · '+id+' · '+fmt(value,' ml'));
    }
    const names={steps:'Koraci',bb:'Body Battery',sleep:'San (min)',hrv:'Noćni HRV (ms)'};
    if(valid)for(const k of ['steps','bb','sleep','hrv'] as const)if(old[k]!=null&&current[k]!=null&&old[k]!==current[k])
      changes.push(names[k]+' · '+fmt(old[k])+' → '+fmt(current[k]));
  }
  return {valid,changes,current,key,marked:old?.plans??[],delta:valid&&!sweat.partial&&!old?.partial&&old?.ml!=null&&current.ml!=null?current.ml-old.ml:null}
}
