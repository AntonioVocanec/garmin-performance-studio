import type {DashboardSource} from '../lib/api';
import {zagrebToday} from '../lib/api';
import {isRepresentationScope} from '../vo2/localArchive';
import {type Snapshot} from './day';
import {dayClock,numeric,row,reading} from './signalsV1';

type Row=Record<string,unknown>;
type Receipt={date:string;representationScope:string;recovery:Row;sources:Record<string,DashboardSource>};
export type IntradayUpdate={date:string;scope:string;receipt?:Receipt;unavailable?:boolean};
const histories=['bodyBatteryHistory','heartRateHistory','stressHistory'] as const;
const sourceNames=['bodyBattery','bodyBatteryIntraday','heartRate'] as const;
const fieldByHistory={bodyBatteryHistory:'level',heartRateHistory:'value',stressHistory:'value'} as const;
const streamByHistory={bodyBatteryHistory:'bb',heartRateHistory:'hr',stressHistory:'stress'} as const;
const scalarByHistory={
  bodyBatteryHistory:['bodyBattery','bodyBatteryCharged','bodyBatteryDrained'],
  heartRateHistory:['restingHeartRate','restingHeartRate7d'],stressHistory:[]
} as const;
const stamp=(v:unknown)=>typeof v==='string'&&/(?:Z|[+-]\d\d:\d\d)$/.test(v)&&Number.isFinite(Date.parse(v))?Date.parse(v):-Infinity;

export function scopeFor(s:Snapshot|null) {
  const value=s?.payload.normalized.overviewIntradayScope;
  return isRepresentationScope(value)?value:'';
}

function latest(history:Row, key:typeof histories[number], day:string) {
  if(history.date!==day||!Array.isArray(history.points))return -Infinity;
  const clock=dayClock(day);
  let result=-Infinity;
  for(const item of history.points){
    const p=row(item),t=p.timestamp;
    if(numeric(t)&&t>=clock.start&&t<clock.end&&reading(streamByHistory[key],p[fieldByHistory[key]])!=null)
      result=Math.max(result,t);
  }
  return result;
}

export function mergeIntraday(s:Snapshot, update:IntradayUpdate|null):Snapshot {
  if(!update||update.date!==s.payload.date||update.scope!==scopeFor(s)||s.payload.date!==s.today)return s;
  const old=row(s.payload.normalized.recovery);
  const recovery={...old},sources={...s.payload.sources};
  if(update.unavailable){
    // Definitive proof of a revoked/mismatched owner may not leave its
    // previously scoped intraday representation visible.
    for(const key of histories){delete recovery[key];for(const field of scalarByHistory[key])delete recovery[field]}
    for(const key of sourceNames)sources[key]={ok:false,count:0,partial:true,freshness:'unavailable'};
    delete recovery.stressLevel;sources.stress={ok:false,count:0,partial:true,freshness:'unavailable'};
  }else if(update.receipt){
    const r=update.receipt;
    if(r.representationScope!==update.scope||r.date!==update.date)return s;
    let changed=false;
    for(const key of histories){
      const current=row(old[key]),next=row(r.recovery[key]);
      const origin=key==='bodyBatteryHistory'?(next.latestSource==='bodyBattery'?'bodyBattery':'bodyBatteryIntraday'):
        key==='heartRateHistory'?'heartRate':'bodyBatteryIntraday';
      const source=r.sources[origin];
      const nextLast=latest(next,key,r.date),oldLast=latest(current,key,r.date);
      // An empty/older local response cannot erase newer genuine evidence
      // already on the opened day. Null stress samples stay gaps.
      if(source?.ok!==true||source.freshness==='unavailable'||nextLast===-Infinity||
         stamp(next.fetchedAt)===-Infinity||nextLast<oldLast||stamp(next.fetchedAt)<stamp(current.fetchedAt))continue;
      recovery[key]=next;sources[origin]=source;
      if(key==='bodyBatteryHistory'&&r.sources.bodyBattery?.ok)sources.bodyBattery=r.sources.bodyBattery;
      for(const field of scalarByHistory[key]){
        const value=r.recovery[field];
        if(numeric(value))recovery[field]=value;
      }
      changed=true;
    }
    // A daily average is not an intraday sample. Update independently of the
    // three series, with its own exact-date source timestamp and scope.
    const stress=r.sources.stress, avg=r.recovery.stressLevel;
    if(stress?.ok===true&&stress.freshness!=='unavailable'&&reading('stress',avg)!=null&&
       stamp(stress.fetchedAt)!==-Infinity&&stamp(stress.fetchedAt)>=stamp(sources.stress?.fetchedAt)){
      recovery.stressLevel=avg;sources.stress=stress;changed=true;
    }
    if(!changed)return s;
  }else return s;
  return {...s,payload:{...s.payload,sources,normalized:{...s.payload.normalized,recovery}}};
}

function parse(raw:unknown,day:string):Receipt|null {
  const data=row(raw),recovery=row(data.recovery),sources=row(data.sources);
  if(data.ok!==true||data.date!==day||!isRepresentationScope(data.representationScope))return null;
  if(histories.some(key=>{
    const hist=row(recovery[key]);
    return !Array.isArray(hist.points)||hist.points.length>2000||
      (hist.date!==day&&!(key==='bodyBatteryHistory'&&hist.date==null&&hist.points.length===0));
  })||sourceNames.some(key=>typeof row(sources[key]).ok!=='boolean'))return null;
  return data as unknown as Receipt;
}

// This is strictly a local same-date read. Do not call getDashboard or the
// manual source-refresh POST from the minute clock.
export function watchIntraday(day:string,scope:string,show:(u:IntradayUpdate)=>void) {
  const life=new AbortController();
  let active:AbortController|undefined,etag:string|undefined,previous:Receipt|undefined;
  const visible=()=>navigator.onLine&&!document.hidden&&day===zagrebToday()&&
    (document.getElementById('date') as HTMLInputElement|null)?.value===day&&
    document.querySelector<HTMLElement>('main.shell')?.dataset.activeView==='overview';
  const unavailable=()=>{etag=undefined;previous=undefined;show({date:day,scope,unavailable:true})};
  async function check(){
    if(!visible()){active?.abort();active=undefined;return}
    if(active||life.signal.aborted)return;
    const job=active=new AbortController(),timeout=window.setTimeout(()=>job.abort(),10000);
    try{
      const response=await fetch('/api/overview-intraday?'+new URLSearchParams({day}),{
        signal:job.signal,cache:'no-store',headers:etag?{'If-None-Match':etag}:{}});
      if(job.signal.aborted||life.signal.aborted||!visible())return;
      if(response.status===503&&response.headers.get('X-Studio-Archive-Scope')==='unavailable'){
        unavailable();return;
      }
      if(response.status===304||!response.ok)return;
      const data=parse(await response.json(),day);
      if(job.signal.aborted||life.signal.aborted||!visible()||!data)return;
      if(data.representationScope!==scope){unavailable();return}
      const next=response.headers.get('ETag')||undefined;
      if(next&&next===etag)return;
      // The durable archive merges real samples and fences request-start
      // ordering. Also refuse a regressing receipt at the display boundary.
      if(previous&&histories.some(key=>{
        const old=row(previous!.recovery[key]),fresh=row(data.recovery[key]);
        const before=latest(old,key,day);
        return before!==-Infinity&&(latest(fresh,key,day)<before||stamp(fresh.fetchedAt)<stamp(old.fetchedAt));
      }))return;
      etag=next;previous=data;show({date:day,scope,receipt:data});
    }catch{ /* Network/file failure retains the last confirmed representation. */ }
    finally{clearTimeout(timeout);if(active===job)active=undefined}
  }
  const opts={signal:life.signal};
  window.addEventListener('dashboard:clock-minute',check,opts);
  window.addEventListener('dashboard:navigation',check,opts);
  window.addEventListener('online',check,opts);
  window.addEventListener('pageshow',check,opts);
  document.addEventListener('visibilitychange',check,opts);
  document.getElementById('date')?.addEventListener('change',check,opts);
  void check();
  return ()=>{life.abort();active?.abort()};
}
