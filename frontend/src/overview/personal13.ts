import {shift,type Snapshot} from './day';

type Ref={low:number;high:number;median:number;days:number};
export function distribution(values:number[]):Ref|null{
  const a=values.filter(Number.isFinite).sort((a,b)=>a-b);
  if(a.length<7)return null;
  const p=(fraction:number)=>{const at=(a.length-1)*fraction,i=Math.floor(at);return a[i]+(a[Math.ceil(at)]-a[i])*(at-i)};
  return {low:p(.2),median:p(.5),high:p(.8),days:a.length};
}
export function trend(s:Snapshot,field:string,current:number|null){
  const day=s.payload.date, values=new Map<string,number>();
  const rows=s.payload.normalized.recoveryTrends;
  const source=s.payload.sources?.[({hrv:'hrv',restingHeartRate:'dailySummaries',sleepScore:'sleepHistory',sleepSeconds:'sleepHistory',stress:'stress'} as Record<string,string>)[field]];
  const stale=source?.freshness==='stale'||source?.ok===false||!!source?.pending;
  const conflicts=new Set<string>();
  const valid=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&
    (field==='sleepSeconds'?v>0&&v<=86400:field==='hrv'||field==='restingHeartRate'?v>0:v<=100);
  if(!stale&&Array.isArray(rows))for(const r of rows){
    if(typeof r?.date!=='string'||!/^\d{4}-\d\d-\d\d$/.test(r.date)||r.date>=day||!valid(r[field])||conflicts.has(r.date))continue;
    if(values.has(r.date)&&values.get(r.date)!==r[field]){values.delete(r.date);conflicts.add(r.date)}
    else values.set(r.date,r[field]);
  }
  if(valid(current))values.set(day,current);
  const scope=(end:string)=>{
    const start=shift(end,-28);
    return [...values].filter(([date])=>date>=start&&date<end).map(([,v])=>v)
  };
  const last=scope(day),ref=distribution(last);
  const recent=Array.from({length:7},(_,i)=>shift(day,i-6));
  const series=recent.map(d=>values.get(d)).filter(valid);
  const states=recent.map(d=>{
    const v=values.get(d),base=distribution(scope(d));
    return v==null||!base?null:v<base.low?-1:v>base.high?1:0
  });
  const dir=states[6],n=states.filter(x=>x!=null).length;
  let streak=0;
  if(dir)for(const state of [...states].reverse()){if(state!==dir)break;streak++}
  const out=states.filter(x=>x===1||x===-1).length;
  return {ref,stale,conflict:conflicts.size>0,partial:!!source?.partial,count:last.length,n,out,dir,streak,average:series.length?series.reduce((a,b)=>a+b)/series.length:null,
    description:stale?'Povijesni izvor nije osvježen.':dir==null?'Ograničena povijest · '+last.length+'/28 dana.':dir===0?'U rasponu · izvan njega '+out+' od '+n+' valjanih dana.':
    (dir<0?'Ispod':'Iznad')+' raspona '+states.filter(x=>x===dir).length+' od '+n+' valjanih dana u zadnjih 7. Niz · '+streak+(streak===1?' dan.':' dana.')};
}
export function coverageLabel(n:number){
  return n<7?'Nedovoljno podataka':n<14?'Početni osobni raspon':n<21?'Djelomična povijest':'Dobra pokrivenost';
}
// Dashboard arrays are immutable snapshots. Build the time index once per series,
// including dense days, instead of scanning the entire day at all 96 graph ticks.
type Pair=[number,number];
const indexes=new WeakMap<unknown[],Map<number,Pair[]>>();
function nearestLevel(points:unknown[],column:number,target:number){
  let index=indexes.get(points);
  if(!index){index=new Map();indexes.set(points,index)}
  let pairs=index.get(column);
  if(!pairs){
    pairs=[];
    for(const p of points){
      if(Array.isArray(p)&&Number.isFinite(p[column])&&Number.isFinite(p[1])&&p[1]>=0&&p[1]<=100)
        pairs.push([p[column],p[1]]);
    }
    pairs.sort((a,b)=>a[0]-b[0]);index.set(column,pairs);
  }
  let lo=0,hi=pairs.length;
  while(lo<hi){
    const mid=(lo+hi)>>>1;
    if(pairs[mid][0]<target)lo=mid+1;else hi=mid;
  }
  const a=pairs[lo-1],b=pairs[lo];
  const nearest=!a?b:!b||target-a[0]<=b[0]-target?a:b;
  return nearest&&Math.abs(nearest[0]-target)<=10?nearest[1]:null;
}
export function batteryComparison(s:Snapshot,time:string,elapsed?:number){
  const source=s.payload.normalized.overviewBatteryHistory;
  const empty={count:0,ref:null};
  const awake=elapsed!=null;
  if(!Array.isArray(source)||(!awake&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))||
    (awake&&(!Number.isFinite(elapsed)||elapsed<0)))return empty;
  const minute=elapsed??(+time.slice(0,2)*60+ +time.slice(3,5));
  const values=new Map<string,number>(),start=shift(s.payload.date,-28);
  for(const d of source){
    if(!d||typeof d.date!=='string'||d.date<start||d.date>=s.payload.date)continue;
    const points=Array.isArray(d.samples)?d.samples:d.levels;
    if(!Array.isArray(points))continue;
    const level=nearestLevel(points,awake?2:0,minute);
    if(level!=null)values.set(d.date,level);
  }
  return {count:values.size,ref:distribution([...values.values()])};
}
export function batteryAt(s:Snapshot,time:string){return batteryComparison(s,time).ref}
export function batteryBand(s:Snapshot,clock:{at:(time:string)=>number|null;position:(t:number)=>number},wake?:number){
  let line='',area='',prev:{x:number;top:number;bottom:number;t:number}|undefined;
  const dots:{x:number;y:number;high:number;low:number}[]=[];
  for(let m=0;m<1440;m+=15){
    const time=String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
    const t=clock.at(time);
    const r=t==null?null:batteryComparison(s,time,wake==null?undefined:(t-wake)/60000).ref;
    if(!r||t==null){prev=undefined;continue}
    const x=clock.position(t)*1000,top=100-r.high,bottom=100-r.low;
    dots.push({x,y:100-r.median,high:top,low:bottom});
    const cont=prev&&t-prev.t===900000;
    line+=(cont?'L':'M')+x+' '+(100-r.median);
    if(prev&&cont)area+='M'+prev.x+' '+prev.top+'L'+x+' '+top+'L'+x+' '+bottom+'L'+prev.x+' '+prev.bottom+'Z';
    prev={x,top,bottom,t};
  }
  return {line,area,dots};
}
