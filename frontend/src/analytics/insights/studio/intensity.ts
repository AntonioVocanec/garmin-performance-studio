import {clock,gpsIntervals,zoneColors,type Run} from './data.ts';

export type Metric='hr'|'pace'|'power';
type GPS=NonNullable<Run['gps']>;
type Span={from:number;to:number;value:number|null};
type Segment=Span&{level:number};
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
const positive=(v:unknown):v is number=>finite(v)&&v>0;
const reading=(metric:Metric,v:number|null|undefined)=>
  finite(v)&&(metric==='power'?v>=0:metric==='hr'?v>=25&&v<=240:v>0)?v:null;

// Keep one source per metric. Never patch a missing measurement with a coarser average.
function* sources(run:Run,metric:Metric,gps:GPS){
  const {bins,period,laps,km,s}=run;
  const offset=gps.offset===undefined?0:gps.offset;
  if(positive(period)&&finite(offset)&&bins.length&&bins.every(([t],i)=>
      finite(t)&&t>=0&&(!i||t>=bins[i-1][0]+period))){
    const spans=bins.map(([t,,hr,speed,power])=>({
      from:t-offset,to:t+period-offset,
      value:reading(metric,metric==='hr'?hr:metric==='power'?power:positive(speed)?1000/speed:null)
    }));
    yield {spans,timed:true,source:'Intervali od '+period+' s · GPS vrijeme'};
  }
  // Match the completeness tolerances in reader.laps_for. Normalise tiny rounding differences.
  const matches=(a:number,b:number)=>positive(b)&&Math.abs(a-b)<=Math.max(1,b*.001);
  const length=laps.reduce((sum,l)=>sum+l.distanceMeters,0);
  if(laps.length&&laps.every(l=>positive(l.distanceMeters)&&positive(l.durationSeconds))&&
      matches(length,s.distanceMeters)&&matches(laps.reduce((sum,l)=>sum+l.durationSeconds,0),s.durationSeconds)){
    let d=0;
    const spans=laps.map(l=>{
      const from=d/length;
      d+=l.distanceMeters;
      return {from,to:d/length,value:reading(metric,metric==='hr'?l.avgHeartRate:
        metric==='power'?l.power:1000*l.durationSeconds/l.distanceMeters)};
    });
    yield {spans,timed:false,source:'Dionice sata · udio udaljenosti'};
  }
  const distance=s.distanceMeters/1000;
  if(positive(distance)&&km.length&&km.every((k,i)=>Number.isInteger(k.km)&&k.km>(km[i-1]?.km??0))){
    const spans=km.filter(k=>k.km<=distance&&(k.coverage===undefined||finite(k.coverage)&&k.coverage>=.95))
      .map(k=>({from:(k.km-1)/distance,to:k.km/distance,value:reading(metric,
        metric==='hr'?(k.pulseCoverage===undefined||finite(k.pulseCoverage)&&k.pulseCoverage>=.95?k.pulse:null):k[metric])}));
    yield {spans,timed:false,source:'Puni kilometri · udio udaljenosti'};
  }
  if(metric==='pace'&&positive(gps.meters)){
    const spans=Array.from(gpsIntervals(gps),({from,to,span,meters})=>({
      from,to,value:meters>=1?1000*span/meters:null
    }));
    yield {spans,timed:false,source:'Procjena iz GPS-a · oko 15 s'};
  }
}

// Sweep measured spans over adjacent GPS fixes. Interpolate time only within one unbroken edge.
function project(gps:GPS,spans:Span[],timed:boolean){
  const axis=timed?gps.times:gps.fractions, f=gps.fractions, breaks=new Set(gps.breaks);
  const segments:Segment[]=[];
  function append(from:number,to:number,value:number|null){
    if(to<=from)return;
    const last=segments.at(-1);
    if(last&&last.to===from&&last.value===value)last.to=to;
    else segments.push({from,to,value,level:-1});
  }
  let j=0;
  for(let i=1;i<f.length;i++){
    const u=f[i-1],v=f[i],a=axis[i-1],b=axis[i];
    if(breaks.has(i)){append(u,v,null);continue}
    if(v===u)continue;
    const at=(x:number)=>x<=a?u:x>=b?v:timed?u+(v-u)*((x-a)/(b-a)):x;
    let start=u;
    while(j<spans.length&&spans[j].to<=a)j++;
    while(j<spans.length&&spans[j].from<b){
      const span=spans[j],from=at(span.from),to=at(span.to);
      append(start,from,null);
      append(from,to,span.value);
      start=to;
      if(span.to>b)break;
      j++;
    }
    append(start,v,null);
  }
  return segments;
}

// Boundaries are always ordered from lower to higher effort, hence descending s/km for pace.
// Weight by covered distance, independently of fix density and how intervals were split.
function quintiles(samples:(Segment&{value:number})[],coverage:number,sign:number){
  samples.sort((a,b)=>sign*(a.value-b.value));
  const limits:number[]=[];
  let total=0;
  for(const s of samples){
    total+=s.to-s.from;
    while(limits.length<4&&total/coverage+1e-12>=(limits.length+1)/5)limits.push(s.value);
  }
  return limits;
}

export function intensity(run:Run,metric:Metric,profile?:{floors:readonly (number|null)[]}|null){
  const gps=run.gps;
  if(!gps||run.indoor||run.gpsState&&run.gpsState!=='recorded')return null;
  const {times,fractions:f,breaks}=gps;
  if(f.length<2||times.length!==f.length||f[0]!==0||f.at(-1)!==1||times[0]!==0||
      f.some((x,i)=>!finite(x)||i>0&&x<f[i-1]||!finite(times[i])||i>0&&times[i]<=times[i-1])||
      breaks.some(i=>!Number.isInteger(i)||i<1||i>=f.length))return null;

  for(const {spans,timed,source} of sources(run,metric,gps)){
    const segments=project(gps,spans,timed);
    const samples=segments.filter((s):s is Segment&{value:number}=>s.value!==null);
    if(!samples.length)continue;
    const coverage=Math.min(1,samples.reduce((n,s)=>n+(s.to-s.from),0));
    const floors=profile?.floors??[];
    const zones=metric==='hr'&&floors.length===5&&floors.every((v,i)=>finite(v)&&v<=240&&
      (i===0?v>=0:v>=25&&v>floors[i-1]!));
    const sign=metric==='pace'?-1:1;
    const thresholds=zones?floors.slice(1) as number[]:quintiles(samples,coverage,sign);
    const bounds=zoneColors.map(()=>({min:Infinity,max:-Infinity}));
    for(const s of samples){
      // Profile floors are inclusive. Equal quantile cutoffs share one middle shade.
      const above=thresholds.filter(t=>sign*(s.value-t)>0).length;
      const equal=thresholds.filter(t=>s.value===t).length;
      s.level=above+(zones?equal:Math.floor(equal/2));
      const range=bounds[s.level];
      range.min=Math.min(range.min,s.value);
      range.max=Math.max(range.max,s.value);
    }
    const format=(v:number)=>metric==='pace'?clock(v):String(Math.round(v));
    const legend=bounds.map(({min,max},i)=>{
      if(zones)return !i?'< '+thresholds[0]:i===4?'≥ '+thresholds[3]:thresholds[i-1]+' – < '+thresholds[i];
      if(!finite(min))return '—';
      return format(min)===format(max)?format(min):format(min)+' – '+format(max);
    });
    return {segments,thresholds,colors:zoneColors,neutralColor:'#788790',source,coverage,legend,
      unit:metric==='pace'?'/km':metric==='hr'?'bpm':'W',
      basis:zones?'Zone pulsa iz profila':'Relativno po pokrivenoj udaljenosti · kvintili i izmjereni rasponi'};
  }
  return null;
}
export type Intensity=NonNullable<ReturnType<typeof intensity>>;
