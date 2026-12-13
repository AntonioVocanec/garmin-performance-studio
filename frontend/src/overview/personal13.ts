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
  const valid=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&
    (field==='sleepSeconds'?v>0&&v<=86400:field==='hrv'||field==='restingHeartRate'?v>0:v<=100);
  if(Array.isArray(rows))for(const r of rows){
    if(typeof r?.date==='string'&&r.date<day&&valid(r[field]))values.set(r.date,r[field]);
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
  return {ref,count:last.length,n,out,dir,streak,average:series.length?series.reduce((a,b)=>a+b)/series.length:null,
    description:dir==null?'Ograničena povijest · '+last.length+'/28 dana.':dir===0?'U rasponu · izvan njega '+out+' od '+n+' valjanih dana.':
    (dir<0?'Ispod':'Iznad')+' raspona '+states.filter(x=>x===dir).length+' od '+n+' valjanih dana u zadnjih 7. Niz · '+streak+(streak===1?' dan.':' dana.')};
}
export function batteryAt(s:Snapshot,time:string){
  const source=s.payload.normalized.overviewBatteryHistory;
  if(!Array.isArray(source)||!/^\d\d:\d\d$/.test(time))return null;
  const minute=+time.slice(0,2)*60+ +time.slice(3,5);
  const values=new Map<string,number>(),start=shift(s.payload.date,-28);
  for(const d of source){
    if(!d||d.date<start||d.date>=s.payload.date||!Array.isArray(d.levels))continue;
    const i=Math.floor(minute/15);
    const hit=d.levels.slice(Math.max(0,i-1),i+2).filter((p:unknown)=>Array.isArray(p)&&Number.isFinite(p[0])&&Number.isFinite(p[1])&&Math.abs(p[0]-minute)<=10)
      .sort((a:number[],b:number[])=>Math.abs(a[0]-minute)-Math.abs(b[0]-minute))[0];
    if(hit)values.set(d.date,hit[1])
  }
  return distribution([...values.values()])
}
export function batteryBand(s:Snapshot,clock:{at:(time:string)=>number|null;position:(t:number)=>number}){
  let line='',area='',prev:{x:number;top:number;bottom:number;t:number}|undefined;
  for(let m=0;m<1440;m+=15){
    const time=String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
    const r=batteryAt(s,time),t=clock.at(time);
    if(!r||t==null){prev=undefined;continue}
    const x=clock.position(t)*1000,top=100-r.high,bottom=100-r.low;
    const cont=prev&&t-prev.t===900000;
    line+=(cont?'L':'M')+x+' '+(100-r.median);
    if(prev&&cont)area+='M'+prev.x+' '+prev.top+'L'+x+' '+top+'L'+x+' '+bottom+'L'+prev.x+' '+prev.bottom+'Z';
    prev={x,top,bottom,t};
  }
  return {line,area};
}
