import type {HealthHistory} from '../lib/analyticsApi';
import type {Snapshot} from './day';
import {dateText,shift} from './day';
import {archiveField,plot,reading,row,type ArchiveKey,type Dot,type Reference,type Series,type Clock} from './signalsV1';

const zagrebDate=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Zagreb',dateStyle:'short'});
function eligibleLegacy(s:Snapshot,date:unknown,proof:Record<string,unknown>) {
  const stamp=proof.fetchedAt;
  return s.payload.normalized.legacyChartReadAllowed!==false&&typeof date==='string'&&
    /^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date&&
    typeof stamp==='string'&&/(Z|[+-]\d\d:\d\d)$/i.test(stamp)&&Number.isFinite(Date.parse(stamp))&&
    Date.parse(stamp)<=Date.now()&&zagrebDate.format(Date.parse(stamp))>=date;
}

export function dailyRows(s:Snapshot,key:ArchiveKey,span:number,current:number|null,archive:HealthHistory|null) {
  const local=new Map<string,{v:number;legacy:boolean}>();
  const field=archiveField[key];
  const end=s.payload.date;
  const start=shift(end,1-span);
  const recent=s.payload.normalized.recoveryTrends;
  if(Array.isArray(recent))for(const entry of recent){
    const r=row(entry),v=reading(key,r[field]);
    if(typeof r.date==='string'&&v!=null)local.set(r.date,{v,legacy:false});
  }
  const retained=s.payload.normalized.legacyRecoveryTrends;
  if(Array.isArray(retained))for(const entry of retained){
    const r=row(entry),v=reading(key,r[field]),date=r.date;
    const evidence=row(row(r.observations)[field]);
    if(typeof date==='string'&&date>=start&&date<=end&&v!=null&&
       evidence.profileBound===false&&eligibleLegacy(s,date,evidence)&&!local.has(date))
      local.set(date,{v,legacy:true});
  }
  // An explicit history fetch updates the archive independently of the dashboard.
  // Use the observation's own timestamp: a completed request may retain an older
  // value for days where Garmin supplied nothing. Keep today's live value below.
  if(archive?.ok&&archive.start===start&&archive.end===end&&archive.coverage?.[field]){
    const snapshot=Date.parse(s.payload.generatedAt);
    for(const entry of archive.rows) {
      const r=row(entry),v=reading(key,r[field]),date=r.date;
      if(typeof date!=='string'||date<start||date>end||v==null)continue;
      const proof=row(row(r.observations)[field]);
      const fetched=proof.fetchedAt,legacy=proof.profileBound===false;
      if(legacy&&!eligibleLegacy(s,date,proof))continue;
      const newer=typeof fetched==='string'&&/(Z|[+-]\d\d:\d\d)$/i.test(fetched)&&Date.parse(fetched)>=snapshot;
      const existing=local.get(date);
      // A newer timestamp in an unbound legacy table cannot displace a bound
      // source measurement. A verified bound history row may replace legacy.
      if(!existing||(!legacy&&(existing.legacy||date<end&&newer)))
        local.set(date,{v,legacy});
    }
  }
  return Array.from({length:span},(_,i)=>{
    const date=shift(start,i);
    const remembered=local.get(date);
    const selected=date===end&&current!=null?{v:current,legacy:false}:
      date===end&&span===1&&!remembered?.legacy?null:remembered;
    return {t:i,v:selected?.v??null,legacy:selected?.legacy===true,label:dateText(date),date};
  });
}

export function chart(rows:(Dot&{legacy?:boolean})[],key:ArchiveKey,ref:Reference,gap:number) {
  const vals=rows.flatMap(d=>d.v==null?[]:[d.v]);
  const all=vals.concat(ref?[ref.low,ref.high]:[]);
  const low=all.length?Math.min(...all):0,high=all.length?Math.max(...all):1;
  const margin=Math.max(key==='sleep'?600:2,(high-low)*.22);
  const min=Math.max(0,low-margin),max=key==='bb'||key==='stress'?Math.min(100,high+margin):high+margin;
  const ratio=(v:number)=>100*(v-min)/(max-min||1);
  const start=rows[0].t,length=rows.at(-1)!.t-start;
  const x=(t:number)=>length?600*(t-start)/length:300;
  const y=(v:number)=>145-ratio(v)*1.3;
  const graph=plot(gap===Infinity?rows.filter(p=>p.v!==null):rows,x,y,gap);
  const currentProfile=rows.flatMap(d=>d.v==null||d.legacy===true?[]:[d.v]);
  return {x,y,ratio,graph,vals,mean:currentProfile.length?currentProfile.reduce((sum,v)=>sum+v,0)/currentProfile.length:null};
}

export function seriesRows(trace:Series,clock:Clock) {
  return trace.points.map(p=>({...p,label:clock.label(p.t),date:clock.date}));
}

export function spark(dots:Dot[],gap:number) {
  if(gap===Infinity)dots=dots.filter(p=>p.v!==null);
  const vals=dots.flatMap(p=>p.v==null?[]:[p.v]);
  if(vals.length<2)return null;
  const min=Math.min(...vals),max=Math.max(...vals),start=dots[0].t;
  return plot(dots,t=>2+(t-start)*96/(dots.at(-1)!.t-start||1),
    v=>min===max?17:29-(v-min)*25/(max-min),gap);
}
