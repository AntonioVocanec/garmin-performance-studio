import type {OverviewTraining} from '../lib/overviewTraining';
import {type Snapshot,fmt} from './day';
import {dayClock,sleepTimes,hhmm,minute} from './signalsV1';
import {minutesToRun} from './trainingV1Weather';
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
export function situation(s:Snapshot,t:OverviewTraining,plans:PlanChoice[],time:string,rest:boolean,limits=windows,observedAt?:number){
  const day=s.payload.date,clock=dayClock(day),now=minutes(time)??0;
  // A repeated local time cannot identify which side of a clock change this is.
  // The live header knows the actual instant; other callers can use an unambiguous local time.
  const instant=observedAt!==undefined && observedAt>=clock.start && observedAt<clock.end && hhmm(observedAt)===time?observedAt:clock.at(time);
  const due=plans.flatMap(p=>{
    if(instant===null || !p.time || ['matched','confirmed','needsReview','revoked'].includes(p.source?.link.state||''))return [];
    const left=minutesToRun(day,p.time,instant,p.startStamp);
    return left!==null && left>=0?[{plan:p,left}]:[];
  }).sort((a,b)=>a.left-b.left)[0];
  const upcoming=due?.plan, next=due?now+due.left:null;
  const wake=s.payload.sources?.sleep?.freshness==='stale'?undefined:sleepTimes(s,clock)?.end;
  const since=wake && instant!==null?Math.floor(instant/minute)-Math.floor(wake/minute):Infinity;
  const training=t.activities.filter(a=>!a.isSauna&&!['meditation','breathwork'].includes(a.type));
  const ends=training.flatMap(a=>{
    if(instant===null || !a.seconds || !a.time)return [];
    const delta=minutesToRun(day,a.time,instant,a.startStamp);
    if(delta===null)return [];
    const ended=delta+a.seconds/60;
    return ended<=0?[ended]:[];
  });
  const recent=-Math.max(...ends)<=limits.after;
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
