import type {LifeEvent} from '../lib/api';
import {isOverviewBike,type OverviewWorkout} from '../lib/overviewTraining';
import {fmt,duration,pace,type Snapshot} from './day';
import {hhmm,minute,nearest,row,sleepTimes,type Clock,type Dot} from './signalsV1';
import type {OverviewHealth} from '../lib/overviewHealth';

export const groups=[
  {label:'San i odmor',color:'var(--ui-violet)',icon:'moon'},
  {label:'Aktivnosti',color:'var(--ui-green)',icon:'run'},
  {label:'Dnevnik',color:'var(--ui-yellow)',icon:'pen'},
  {label:'Unosi',color:'var(--ui-blue)',icon:'drop'}
];
type Group=0|1|2|3;
export type FlowEntry={
  id:string;group:Group;icon:string;title:string;description:string;
  time:number|null;start:number|null;end:number|null;workout?:OverviewWorkout
};
const category:Record<string,string>={sauna:'Sauna',illness:'Bolest',travel:'Putovanje',alcohol:'Alkohol',
  caffeine:'Kofein',stress:'Stres',physical_load:'Fizičko opterećenje',recovery:'Oporavak',other:'Dnevni zapis'};
const sportIcon=(w:OverviewWorkout)=>w.isRun?'run':w.isSauna?'bolt':
  isOverviewBike(w.type)?'bike':/walk|hik/.test(w.type)?'walk':'watch';

function startAt(w:OverviewWorkout,clock:Clock){
  const stamp=String(row(w.activity).date??'');
  const at=/(Z|[+-]\d\d:?\d\d)$/i.test(stamp)?Date.parse(stamp):clock.at(stamp.slice(11));
  return at!=null&&at>=clock.start&&at<clock.end?at:null;
}
export function eventRows(s:Snapshot,clock:Clock,h:OverviewHealth,activities:OverviewWorkout[],events:LifeEvent[]){
  const entries:FlowEntry[]=[];
  if(s.payload.date!==clock.date||s.today<clock.date)return entries;
  const times=sleepTimes(s,clock);
  if(h.totalSeconds!=null) {
    entries.push({id:'sleep',group:0,icon:'moon',title:'Noćni san',
      description:[times?hhmm(times.start)+' – '+clock.label(times.end):'',duration(h.totalSeconds),
        h.sleepScore!=null?'Ocjena '+fmt(h.sleepScore,'/100'):''].filter(Boolean).join(' · '),
      time:times?.end??null,start:times?.start??null,end:times?.end??null});
  }
  const seen=new Set<string>();
  for(const [i,w] of activities.entries()){
    if(w.date!==clock.date||(w.id&&seen.has(w.id)))continue;
    if(w.id)seen.add(w.id);
    const start=startAt(w,clock);
    const end=start!=null&&w.seconds!=null&&w.seconds<=86400?start+1000*w.seconds:null;
    const desc=[w.km!=null?fmt(w.km,' km',2):'',w.seconds?duration(w.seconds):'',
      w.isRun?pace(w.pace):w.speed?fmt(w.speed,' km/h',1):'',w.heartRate?fmt(w.heartRate,' bpm'):'',
      w.calories!=null?fmt(w.calories,' kcal'):''];
    entries.push({id:'activity:'+(w.id||'row-'+i),workout:w,group:w.isSauna?0:1,icon:sportIcon(w),title:w.name,
      description:desc.filter(Boolean).join(' · '),time:start,start,end});
  }
  // Life events have an explicit occurrence time. The nutrition diary records
  // save times only, and the Garmin day total has no per-drink timestamps.
  for(const item of events){
    if(item.date!==clock.date||seen.has('journal:'+item.id))continue;
    seen.add('journal:'+item.id);
    const at=item.time?clock.at(item.time):null;
    const group=item.category==='recovery'||item.category==='sauna'?0:
      item.category==='alcohol'||item.category==='caffeine'?3:2;
    entries.push({id:'journal:'+item.id,group,icon:groups[group].icon,title:category[item.category]||'Dnevni zapis',
      description:[item.impact?'Utjecaj '+fmt(item.impact,'/5'):'',item.note].filter(Boolean).join(' · '),
      start:at,end:null,time:at});
  }
  return entries.sort((a,b)=>(a.time??Infinity)-(b.time??Infinity));
}

export function closestEventSample(times:Dot[],at:number|null) {
  if(at==null||!times.length)return null;
  const point=times[nearest(times,at)];
  return Math.abs(at-point.t)<=15*minute?point.t:null;
}

export function around(times:Dot[],event:FlowEntry) {
  const {start,end}=event;
  if(start==null||end==null||!event.workout)return [];
  const windows:[string,number,number,number][]=[
    ['Prije',start-30*minute,start-1,start],
    ['Tijekom',start,end,(start+end)/2],
    ['Poslije',end+1,end+30*minute,end],
  ];
  return windows.map(([label,from,to,center])=>{
    const candidates=times.filter(p=>p.t>=from&&p.t<=to);
    return {label,from,to,at:candidates.length?candidates[nearest(candidates,center)].t:null};
  });
}
