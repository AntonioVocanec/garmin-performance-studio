import {trend} from './personal13';
import type {Snapshot} from './day';
import {shift, fmt, duration} from './day';
import {overviewHealth} from '../lib/overviewHealth';

export const streams=['bb','hr','stress'] as const;
export type Stream=(typeof streams)[number];
export const archivedKeys=['sleep','bb','hrv','rhr','stress'] as const;
export type ArchiveKey=(typeof archivedKeys)[number];
export type SignalKey=ArchiveKey|Stream|'steps'|'debt';
export const archiveField={sleep:'sleepSeconds',bb:'bodyBattery',hrv:'hrv',rhr:'restingHeartRate',stress:'stress'};
export const metadata={
  debt:{label:'Dug sna',icon:'moon',unit:'',color:'var(--ui-violet)'},
  sleep:{label:'San',icon:'moon',unit:'',color:'var(--ui-violet)'},
  bb:{label:'Body Battery',icon:'bolt',unit:'/100',color:'var(--ui-green)'},
  hrv:{label:'Noćni HRV',icon:'pulse',unit:'ms',color:'var(--ui-blue)'},
  rhr:{label:'Puls u mirovanju',icon:'heart',unit:'bpm',color:'var(--ui-rose)'},
  hr:{label:'Zadnji puls',icon:'heart',unit:'bpm',color:'var(--ui-rose)'},
  stress:{label:'Prosječni stres',icon:'pulse',unit:'/100',color:'var(--ui-yellow)'},
  steps:{label:'Koraci',icon:'walk',unit:'',color:'var(--ui-green)'}
};
export const isArchive=(key:SignalKey):key is ArchiveKey=>archivedKeys.some(x=>x===key);
export const isSignal=(key:unknown):key is SignalKey=>typeof key==='string' && Object.hasOwn(metadata,key);
type Row=Record<string,unknown>;
export const row=(v:unknown):Row=>typeof v==='object'&&v!==null&&!Array.isArray(v)?v as Row:{};
export const numeric=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
export const minute=60_000;
const zone='Europe/Zagreb';
const timezoneName=new Intl.DateTimeFormat('en-GB',{timeZone:zone,timeZoneName:'longOffset'});
const shortTime=new Intl.DateTimeFormat('hr-HR',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const zOffset=(at:number)=>timezoneName.formatToParts(at).find(p=>p.type==='timeZoneName')?.value.slice(3) || '+00:00';
export const hhmm=(at:number)=>shortTime.format(at);
const midnight=(date:string)=>Date.parse(date+'T00:00:00'+zOffset(Date.parse(date+'T00:00:00Z')-12*60*minute));

// Positions are elapsed time since Zagreb midnight. Keep both occurrences of a repeated hour.
// Reject nonexistent or ambiguous local timestamps if no UTC offset was recorded.
export function dayClock(date:string) {
  const start=midnight(date), end=midnight(shift(date,1));
  const offsets=[...new Set([zOffset(start),zOffset(end-1)])];
  const offsetsAt=(time:string)=>offsets.map(offset=>Date.parse(date+'T'+time+offset))
    .filter(x=>x>=start&&x<end&&hhmm(x)===time.slice(0,5));
  function at(time:string) {
    if(!/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?$/.test(time))return null;
    const valid=offsetsAt(time);
    return valid.length===1?valid[0]:null;
  }
  function label(stamp:number) {
    const time=hhmm(stamp);
    return offsets.length>1&&offsetsAt(time).length>1 ? time+' '+zOffset(stamp) : time;
  }
  function position(stamp:number) {return Math.min(1,Math.max(0,(stamp-start)/(end-start)))}
  return {date,start,end,at,label,position};
}
export type Clock=ReturnType<typeof dayClock>;
export type Dot={t:number,v:number|null};
export type Measured={t:number,v:number};

export function reading(key:SignalKey, v:unknown) {
  if(!numeric(v)||v<0)return null;
  if((key==='bb'||key==='stress')&&v>100)return null;
  if((key==='hr'||key==='rhr')&&v>300)return null;
  if((key==='hr'||key==='rhr'||key==='hrv')&&v===0)return null;
  if(key==='sleep'&&v>86400)return null;
  return v;
}

export function series(s:Snapshot,clock:Clock,key:Stream) {
  const n=s.payload.normalized;
  const recovery=row(n.recovery);
  const rec=row(recovery[{bb:'bodyBatteryHistory',hr:'heartRateHistory',stress:'stressHistory'}[key]]);
  const origin=key==='bb'?rec.latestSource==='bodyBatteryIntraday'?'bodyBatteryIntraday':'bodyBattery':
      key==='hr'?'heartRate':'bodyBatteryIntraday';
  const src=row(s.payload.sources?.[origin]);
  const selected=s.payload.ok&&clock.date===s.payload.date&&clock.date<=s.today&&rec.date===clock.date&&
    (recovery.date==null||recovery.date===clock.date);
  const freshness=rec.freshness??src.freshness;
  const usable=selected&&src.ok!==false&&src.configured!==false&&src.count!==0&&
    src.freshness!=='unavailable'&&freshness!=='unavailable';
  const map=new Map<number,number|null>();
  if(usable&&Array.isArray(rec.points)){
    for(const entry of rec.points) {
      const p=row(entry);
      const stamp=p.timestamp==null&&typeof p.time==='string'?clock.at(p.time):p.timestamp;
      if(!numeric(stamp)||stamp<clock.start||stamp>=clock.end)continue;
      const v=reading(key,key==='bb'?p.level:p.value);
      if(v!=null||!map.has(stamp))map.set(stamp,v);
    }
  }
  const points:Dot[]=[...map].sort(([a],[b])=>a-b).map(([t,v])=>({t,v}));
  const observed=points.filter((p):p is Measured=>p.v!=null);
  const intervals=points.slice(1).map((p,i)=>p.t-points[i].t).sort((a,b)=>a-b);
  const cadence=intervals.length?intervals[Math.floor(intervals.length/2)]:0;
  // Do not interpolate a skipped heartbeat/stress sample, or bridge gaps longer than 15 min.
  const gap=cadence?Math.min(15*minute,Math.max(minute,cadence*1.6)):15*minute;
  const tolerance=Math.min(7.5*minute,cadence/2);
  const partial=!!(src.partial||rec.partial||freshness==='partial');
  const gaps=observed.some((p,i)=>i>0&&p.t-observed[i-1].t>gap)||observed.length!==points.length;
  const stale=freshness==='stale'||src.freshness==='stale';
  return {key,points,observed,gap,tolerance,partial,gaps,stale,latest:observed.at(-1),origin};
}
export type Series=ReturnType<typeof series>;

export function nearest<T extends {t:number}>(points:T[],t:number) {
  let lo=0, hi=points.length;
  while(lo<hi) {
    const mid=(lo+hi)>>1;
    if(points[mid].t<t)lo=mid+1;else hi=mid;
  }
  return !lo?0:lo===points.length||t-points[lo-1].t<=points[lo].t-t?lo-1:lo;
}

export function near(data:Series,t:number|null,from=-Infinity,to=Infinity) {
  if(t==null||!data.points.length)return null;
  // Search inside this event phase. A closer sample just across its boundary
  // must not hide an eligible neighbour, nor be borrowed by the wrong phase.
  const i=nearest(data.points,Math.min(to,Math.max(from,t))),first=data.points[i];
  const dot=first.t<from?data.points[i+1]:first.t>to?data.points[i-1]:first;
  return dot?.v!=null&&dot.t>=from&&dot.t<=to&&Math.abs(dot.t-t)<=data.tolerance ? dot as Measured : null;
}

// Each contiguous segment has its own area fill. Isolated observations remain visible.
export function plot(dots:Dot[],x:(t:number)=>number,y:(v:number)=>number,gap:number,bottom=100) {
  const parts:{start:number,end:number,path:string}[]=[];
  const isolated:{x:number,y:number}[]=[];
  dots.forEach(({t,v},i)=>{
    if(v===null)return;
    const point=x(t),height=y(v);
    const cmd=point.toFixed(2)+' '+height.toFixed(2);
    if(!i||dots[i-1].v===null||t-dots[i-1].t>gap){
      parts.push({start:point,end:point,path:'M'+cmd});
      if(dots[i+1]?.v==null||dots[i+1].t-t>gap)isolated.push({x:point,y:height});
    }else{
      const seg=parts.at(-1)!;
      seg.path+='L'+cmd;
      seg.end=point;
    }
  });
  return {line:parts.map(p=>p.path).join(' '),fill:parts.map(p=>p.path+'V'+bottom+'H'+p.start+'Z').join(' '),isolated};
}

export function reference(s:Snapshot,key:SignalKey) {
  if(key==='bb'||!isArchive(key))return null;
  const result=trend(s,archiveField[key],null);
  if(result.stale)return null;
  if(result.ref)return {...result.ref,percent:60,partial:result.partial||result.conflict};
  if(result.conflict||result.partial)return null;
  if(key==='stress')return null;
  const base=row(s.payload.normalized.personalRecoveryBaseline);
  const r=row(base[{sleep:'sleep',hrv:'hrv',rhr:'restingHeartRate'}[key]]);
  if(r.date!==s.payload.date||r.sampleStatus==='insufficient'||!numeric(r.sampleDays)||r.sampleDays<7||r.sampleDays>28||!Number.isInteger(r.sampleDays)||r.freshness==='stale')return null;
  if(r.windowEnd!==shift(s.payload.date,-1)||r.windowStart!==shift(s.payload.date,-28))return null;
  const median=reading(key,r.median28d);
  if(median==null||!Array.isArray(r.typical))return null;
  const low=reading(key,r.typical[0]),high=reading(key,r.typical[1]);
  if(low==null||high==null||low>median||high<median)return null;
  return {median,low,high,days:r.sampleDays,percent:50,partial:false};
}
export type Reference=ReturnType<typeof reference>;

export function measureLabel(key:SignalKey,v:number|null,unit=true) {
  if(v==null)return '—';
  if(key==='sleep'||key==='debt')return duration(v);
  return fmt(v,unit?' '+metadata[key].unit:'',key==='steps'?0:1).trim();
}

export function comparison(key:SignalKey,v:number|null,base:Reference) {
  if(!base||v==null)return '';
  const d=v-base.median;
  if(!d)return 'Na osobnom medijanu';
  if(key==='sleep')return duration(Math.abs(d))+(d<0?' kraće':' dulje');
  return (d<0?'−':'+')+measureLabel(key,Math.abs(d))+' od medijana';
}

export function sleepDebt7(s:Snapshot){
  const day=s.payload.date,source=s.payload.sources?.sleepHistory;
  const empty={value:null as number|null,days:0,partial:true,stale:false};
  if(!s.payload.ok||day>s.today||source?.ok===false||source?.freshness==='unavailable')return empty;
  const raw=row(s.payload.normalized.sleepDebt).history;
  if(!Array.isArray(raw))return empty;
  const start=shift(day,-6),records=new Map<string,{need:number;credit:number}>(),conflicts=new Set<string>();
  for(const entry of raw){const item=row(entry),date=item.date,need=item.needSeconds,credit=item.creditedSleepSeconds;
    if(typeof date!=='string'||date<start||date>day||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!numeric(need)||need<=0||need>86400||!numeric(credit)||credit<0||credit>86400||conflicts.has(date))continue;
    const old=records.get(date);if(old&&(old.need!==need||old.credit!==credit)){records.delete(date);conflicts.add(date);continue}
    records.set(date,{need,credit});
  }
  let debt=0;for(const [,r] of [...records].sort(([a],[b])=>a.localeCompare(b)))debt=Math.max(0,debt+r.need-r.credit);
  return {value:records.size===7?debt:null,days:records.size,partial:records.size!==7||!!source?.partial,stale:source?.freshness==='stale'};
}

export function indicators(s:Snapshot) {
  const h=overviewHealth(s.payload.date,s.payload,null,s.today);
  const clock=dayClock(s.payload.date);
  const traces={bb:series(s,clock,'bb'),hr:series(s,clock,'hr'),stress:series(s,clock,'stress')};
  const values:Record<SignalKey,number|null>={
    sleep:h.totalSeconds,debt:sleepDebt7(s).value,bb:traces.bb.latest?.v??h.bodyBattery,hrv:h.hrvLastNight,rhr:h.restingHeartRate,
    steps:s.movement?.steps??null,hr:traces.hr.latest?.v??null,stress:h.stressLevel
  };
  return {h,clock,traces,values};
}

export function sleepTimes(s:Snapshot,clock:Clock) {
  const sleep=row(s.payload.normalized.sleep);
  const {startAt:start,endAt:end}=sleep;
  if(sleep.date!==clock.date||s.payload.sources?.sleep?.ok===false||!numeric(start)||!numeric(end)||
    end<clock.start||end>=clock.end||end<=start||end-start>25*60*minute)return null;
  return {start,end};
}

export function sliderKeys(e:KeyboardEvent,current:number,count:number,step:number) {
  const index:Record<string,number>={Home:0,End:count-1,ArrowLeft:current-1,ArrowDown:current-1,
    ArrowRight:current+1,ArrowUp:current+1,PageUp:current+step,PageDown:current-step};
  if(!Object.hasOwn(index,e.key))return null;
  e.preventDefault();e.stopPropagation();
  return Math.max(0,Math.min(count-1,index[e.key]));
}

export function eventFraction(e:PointerEvent&{currentTarget:HTMLDivElement}) {
  const rect=e.currentTarget.getBoundingClientRect();
  return Math.max(0, Math.min(1,(e.clientX-rect.left)/(rect.width||1)));
}
