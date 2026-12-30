import {num,fromArchive,trimpRaw,type Interval,type PulseProfile} from '../overview/metrics.ts';
export type Range=[number,number];
export type AnalysisView='overview'|'laps'|'metrics'|'compare';
export type LapMode='watch'|'km'|'work'|'wind';
export type WorkBlock={startMeters:number;endMeters:number;seconds:number;pulse:number|null;pace:number|null;target?:number|null};
type Lap={distanceMeters:number;durationSeconds:number;avgHeartRate:number|null;power:number|null;elevationGain:number|null;cadenceSpm?:number|null};
type Summary={distanceMeters:number;durationSeconds:number}&Record<string,number|null|undefined>;
type Point={fraction:number;v:number|null;breakBefore?:boolean;lap?:number};
type Signal={title:string;unit:string;accent:string;digits:number;points:Point[];origin:string;inverted:boolean};
type Profile={max:number|null;rest:number|null;coefficients:PulseProfile['coefficients']|null;date:string;floors:(number|null)[]};
type Km={km:number;pace:number;cadenceSpm:number|null;verticalOscillation?:number|null;verticalRatio?:number|null}&Record<string,number|null|undefined>;
type Bin=[number,number,number|null,number|null,number|null,number|null,number|null];
export type Run={id:string;type:string;day:string;name:string;date:string;indoor:boolean;s:Summary;path:Range[];gpsState?:'recorded'|'no_gps'|'unavailable';
  gps?:{offset?:number|null;times:number[];fractions:number[];breaks:number[];meters:number};zones:number[];period:number|null;bins:Bin[];cadenceUnit?:'rpm'|'spm';km:Km[];laps:Lap[];
  unalignedLaps?:Lap[];hill:{points?:Array<number|null>;gaps?:number[]};weather:Record<string,number|undefined>};
export type Archive={runs:Run[];profile:Profile;created:string;skipped:number};
export const zoneColors=['#7792b0','#66bafb','#9ede84','#ffb667','#f77682'];
export const clamp=(n:number,min=0,max=1)=>Math.min(max,Math.max(min,n));
export const iso=(s:string)=>s.slice(0,10).split('-').reverse().join('.')+'.';
export const stamp=(r:Run)=>iso(r.date)+(r.date.length>=16?' · '+r.date.slice(11,16):'');
export function clock(n:number){
  if(!Number.isFinite(n)||n<0)return '—';
  const sec=Math.round(n),pad=(v:number)=>String(v).padStart(2,'0');
  return (sec>=3600?Math.floor(sec/3600)+':'+pad(Math.floor(sec/60)%60):Math.floor(sec/60))+':'+pad(sec%60);
}
const ok=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n);
const good=(n:unknown):n is number=>ok(n)&&n>0;
const sum=(values:number[])=>values.reduce((a,b)=>a+b,0);
const qualify=(total:number,v:number)=>Math.abs(total-v)<.002;
export const quality=(r:Run)=>r.bins.length?'Intervali':r.laps.length||r.unalignedLaps?.length?'Dionice':r.km.length?'Kilometri':'Sažetak';

// Use the same boundaries as route colouring. The archive keeps unaligned laps separate.
export function lapRanges({s,laps}:Run):Range[]{
  const matches=(a:number,b:number)=>good(b)&&Math.abs(a-b)<=Math.max(1,b*.001);
  const length=sum(laps.map(l=>l.distanceMeters));
  if(!laps.length||!laps.every(l=>good(l.distanceMeters)&&good(l.durationSeconds))||
    !matches(length,s.distanceMeters)||!matches(sum(laps.map(l=>l.durationSeconds)),s.durationSeconds))return [];
  let d=0;
  return laps.map(l=>{
    const from=d/length;
    d+=l.distanceMeters;
    return [from,d/length];
  });
}

// Interval duration must belong to timer time. Distinguish an approximation from timed samples.
export function loadFrom(run:Run){
  const {s,bins,period,laps,km}=run,T=s.durationSeconds;
  const noPause=ok(s.elapsedSeconds)&&Math.abs(s.elapsedSeconds-T)<1;
  if(period&&noPause&&bins.length&&bins.every((b,i)=>b[0]===i*period&&good(b[2]))){
    const spans=bins.filter(b=>b[0]<T).map(b=>({seconds:Math.min(period,T-b[0]),bpm:b[2]!}));
    if(qualify(T,sum(spans.map(x=>x.seconds))))return {method:period+' s',spans};
  }
  if(laps.length&&laps.every(l=>good(l.avgHeartRate))&&qualify(T,sum(laps.map(l=>l.durationSeconds)))){
    return {method:'Dionice sata',spans:laps.map(l=>({seconds:l.durationSeconds,bpm:l.avgHeartRate!}))};
  }
  if(noPause&&km.length&&km.every((k,i)=>k.km===i+1&&good(k.pulse)&&good(k.pace))&&good(s.avgHeartRate)){
    const spans=km.map(k=>({seconds:k.pace,bpm:k.pulse!}));
    const tail=T-sum(spans.map(x=>x.seconds));
    if(tail>=0&&tail<=T*.2&&s.distanceMeters-km.length*1000<1000){
      if(tail>0)spans.push({seconds:tail,bpm:s.avgHeartRate});
      return {method:tail>0?'Kilometri i prosjek za ostatak':'Kilometri',spans};
    }
  }
  const spans:Interval[]=good(s.avgHeartRate)?[{seconds:T,bpm:s.avgHeartRate}]:[];
  return {method:spans.length?'Prosjek cijelog trčanja':'Nedostaje puls',spans};
}
export function calculations(run:Run,profile:Profile){
  const {max,rest,coefficients}=profile,{s}=run;
  const {method,spans}=loadFrom(run);
  const known=max&&rest&&coefficients&&(!s.maxHeartRate||s.maxHeartRate<=max)&&spans.every(x=>x.bpm<=max);
  const pulse=known?{max,rest,coefficients}:null;
  const effort=max?{max,correction:1,elevation:false as const}:undefined;
  const overview=fromArchive(s,{effort,load:pulse?{profile:pulse,intervals:spans}:undefined});
  const raw=pulse?trimpRaw(spans,s.durationSeconds,pulse):null;
  const mean=pulse&&s.avgHeartRate?trimpRaw([{bpm:s.avgHeartRate,seconds:s.durationSeconds}],s.durationSeconds,pulse):null;
  return {overview,method,raw,mean,parts:spans.length};
}
// RunDuel has already verified the full-kilometre cadence in steps/min.
export const validCadence=(v:unknown):v is number=>ok(v)&&v>=120&&v<=300;
export function stepFlight(cadence:number|null|undefined,gct:number|null|undefined){
  if(!validCadence(cadence)||!ok(gct)||gct<40||gct>800)return {ms:null,fraction:null};
  const step=60000/cadence;
  if(gct>step)return {ms:null,fraction:null};
  return {ms:step-gct,fraction:100*(step-gct)/step};
}
// Both halves require matching heart rate and signal across uninterrupted timer time.
function drift({bins,period,s}:Run,index:3|4){
  const total=s.durationSeconds;
  if(!good(period)||bins.length<6||!s.elapsedSeconds||Math.abs(s.elapsedSeconds-total)>=1||total<120
      ||bins.some((b,i)=>b[0]!==i*period))return null;
  const halves=[0,1].map(half=>{
    const from=half*total/2,to=from+total/2;
    let heart=0,signal=0,covered=0;
    for(const b of bins){
      const seconds=Math.min(to,b[0]+period)-Math.max(from,b[0]),h=b[2],v=b[index];
      if(seconds<=0||!good(h)||!good(v))continue;
      heart+=h*seconds; signal+=v*seconds;covered+=seconds;
    }
    return heart&&Math.abs(covered-total/2)<.01?signal/heart:null;
  });
  return halves[0]&&halves[1]?100*(1-halves[1]/halves[0]):null;
}
// Both the chart and the optional pace estimate use the same GPS edges and never join gaps.
export function* gpsIntervals(gps:NonNullable<Run['gps']>){
  const stops=new Set(gps.breaks);
  let anchor=0,broken=false;
  for(let i=1;i<gps.times.length;i++){
    if(stops.has(i)){anchor=i;broken=true;continue}
    const span=gps.times[i]-gps.times[anchor];
    if(span<15&&i+1!==gps.times.length&&!stops.has(i+1))continue;
    if(span>0){
      const from=gps.fractions[anchor],to=gps.fractions[i];
      yield {from,to,span,meters:(to-from)*gps.meters,broken};
      anchor=i;broken=false;
    }
  }
}
export function makeModel(run:Run,profile:Profile,wind?:{km:number;head:number|null}[]){
  const {s,bins,period,km,laps,hill}=run;
  const distance=s.distanceMeters/1000,duration=s.durationSeconds,pace=duration/distance;
  const math=calculations(run,profile);
  const signals:Record<string,Signal>={},thresholds:Record<string,number[]>={};
  if(profile.floors.every(ok)&&profile.floors.length===5)thresholds.hr=profile.floors.slice(1);
  const zone=(k:string,v:number)=>thresholds[k].filter(n=>n<=v).length;
  const mint='#78e5cb',lime='#b8ef85',pink='#ff7e8d',blue='#78c9ff',orange='#ffc171',purple='#c1a0ff';
  const label=good(period)?period+' s':'Intervali',kilometer='Po punom kilometru',lapLabel='Prosjek po dionici sata';
  const direct=lapRanges(run);
  const perLap=(extract:(l:Lap)=>number|null)=>direct.map(([a,b],lap)=>({
    fraction:(a+b)/2,lap,v:extract(laps[lap]),breakBefore:true
  }));
  const lapPulse=(l:Lap)=>good(l.avgHeartRate)&&l.avgHeartRate>=25&&l.avgHeartRate<=240?l.avgHeartRate:null;
  const lapPower=(l:Lap)=>ok(l.power)&&l.power>=0?l.power:null;
  const binGaps:Range[]=[];
  if(good(period)&&bins.length){
    let end=0,from=0;
    for(const bin of bins){
      const to=clamp(bin[1]/s.distanceMeters);
      if(bin[0]>end)binGaps.push([from,to]);
      end=bin[0]+period;from=to;
    }
    if(end<duration-.002)binGaps.push([from,1]);
  }
  const add=(key:string,title:string,unit:string,accent:string,origin:string,points:Point[],digits=0)=>{
    if(!points.some(p=>ok(p.v)))return;
    signals[key]={title,unit,accent,origin,points,digits,inverted:unit==='/km'};
  };
  const perKm=(extract:(b:Km)=>number|null|undefined)=>km.map((b,i)=>({
    fraction:clamp((b.km-.5)/distance),v:extract(b)??null,breakBefore:i>0&&km[i-1].km!==b.km-1
  }));
  const timePoints=(extract:(b:Bin,i:number)=>number|null|undefined)=>bins.map((b,i)=>({
    fraction:clamp(b[1]/s.distanceMeters),v:extract(b,i)??null,breakBefore:i>0&&(!good(period)||bins[i-1][0]+period!==b[0])
  }));
  const timed=(key:string,title:string,unit:string,tone:string,bin:(b:Bin)=>number|null,split:(b:Km)=>number|null|undefined,
    lap:(l:Lap)=>number|null,digits=0,prefix='')=>{
    if(bins.length)add(key,title,unit,tone,prefix+label,timePoints(bin),digits);
    if(!signals[key])add(key,title,unit,tone,prefix+kilometer,perKm(split),digits);
    if(!signals[key])add(key,title,unit,tone,prefix+lapLabel,perLap(lap),digits);
  };
  timed('hr','Puls','bpm',pink,b=>b[2],b=>b.pulse,lapPulse);
  timed('pace','Tempo','/km',lime,b=>good(b[3])?1000/b[3]:null,b=>b.pace,l=>1000*l.durationSeconds/l.distanceMeters);
  timed('power','Snaga','W',purple,b=>b[4],b=>b.power,lapPower);
  timed('cadence','Kadenca','spm',blue,b=>{
    if(!ok(b[6]))return null;
    const steps=run.cadenceUnit==='rpm'?2*b[6]:run.cadenceUnit==='spm'?b[6]:null;
    return steps!==null&&steps>=0&&steps<=300?steps:null;
  },b=>validCadence(b.cadenceSpm)?b.cadenceSpm:null,
    l=>ok(l.cadenceSpm)&&l.cadenceSpm>=0&&l.cadenceSpm<=300?l.cadenceSpm:null);
  function derivedMetric(from:string,key:string,title:string,unit:string,color:string,fn:(v:number)=>number|null,digits=1){
    const sig=signals[from];
    if(sig)add(key,title,unit,color,'Izvedeno · '+sig.origin,sig.points.map(p=>({...p,v:p.v===null?null:fn(p.v)})),digits);
  }
  if(profile.max)derivedMetric('hr','hrp','Udio HRmax','%',pink,v=>v*100/profile.max!);
  derivedMetric('pace','speed','Brzina','km/h',mint,v=>v>0?3600/v:null);
  add('height','Visina','m',orange,label,timePoints(b=>b[5]),1);
  add('stride','Duljina koraka','m',mint,kilometer,perKm(b=>b.strideLength),2);
  add('gct','Dodir s tlom','ms',purple,kilometer,perKm(b=>b.groundContactTime));
  add('verticalOscillation','Vertikalna oscilacija','cm',lime,kilometer,perKm(b=>good(b.verticalOscillation)?b.verticalOscillation:null),1);
  add('verticalRatio','Vertikalni omjer','%',orange,kilometer,perKm(b=>good(b.verticalRatio)?b.verticalRatio:null),1);
  const flight=(b:Km)=>stepFlight(b.cadenceSpm,b.groundContactTime);
  add('flight','Vrijeme leta','ms',lime,'Iz kadence i dodira · '+kilometer,perKm(b=>flight(b).ms));
  add('flightRatio','Udio leta','%',orange,'Iz kadence i dodira · '+kilometer,perKm(b=>flight(b).fraction),1);
  const head=wind?.filter(b=>Number.isInteger(b.km)&&b.km>=1&&b.km<=distance);
  add('head','Čeoni vjetar','km/h',blue,kilometer,head?head.map((b,i)=>({
    fraction:(b.km-.5)/distance,v:ok(b.head)?b.head:null,breakBefore:i>0&&head[i-1].km!==b.km-1
  })):perKm(b=>b.head),1);
  add('ascent','Uspon','m',orange,kilometer,perKm(b=>b.ascent),1);
  add('moving','Tempo u kretanju','/km',mint,kilometer,perKm(b=>b.moving));
  add('stopped','Stajanje','s',orange,kilometer,perKm(b=>b.stopped),1);
  if(hill.points?.length){
    const h=hill.points,gaps=new Set(hill.gaps);
    const points=h.map((v,i)=>({fraction:clamp(i*.1/distance),v,breakBefore:gaps.has(i)}));
    add('relative','Relativna visina','m',orange,'Hill · 100 m',points,1);
    add('grade','Nagib','%',lime,'Iz visinske razlike na 100 m',points.map((p,i)=>({...p,
      v:i>0&&!p.breakBefore&&p.v!==null&&h[i-1]!==null?p.v-h[i-1]!:null})),1);
  }
  if(bins.length){
    const vertical=timePoints((b,i)=>{
      const prev=bins[i-1];
      if(!prev||!period||prev[0]+period!==b[0]||b[5]===null||prev[5]===null)return null;
      return (b[5]-prev[5])*3600/period;
    });
    add('vam','Vertikalna brzina','m/h',blue,'Promjena visine · '+label,vertical);
    if(good(period)&&60%period===0)add('rolling','Pomični tempo','/km',blue,'Prosjek zadnjih 60 s',timePoints((b,i)=>{
      const size=60/period,rows=bins.slice(Math.max(0,i-size+1),i+1);
      if(rows.length!==size||b[0]+period>(s.elapsedSeconds??duration)+.002
        ||!rows.every((p,j)=>p[0]===rows[0][0]+j*period&&good(p[3])))return null;
      return size*1000/sum(rows.map(p=>p[3]!));
    }));
  }
  function ratio(key:string,title:string,unit:string,tone:string,fn:(spd:number,power:number,hr:number)=>number|null){
    const extract=(p:number|null|undefined,w:number|null|undefined,h:number|null|undefined)=>fn(p??0,w??0,h??0);
    timed(key,title,unit,tone,b=>extract(b[3],b[4],b[2]),
      b=>extract(good(b.pace)?1000/b.pace:0,b.power,b.pulse),
      l=>extract(l.distanceMeters/l.durationSeconds,lapPower(l),lapPulse(l)),2,'Izvedeno · ');
  }
  ratio('perBeat','Metri po otkucaju','m/otk.',blue,(v,w,h)=>v>0&&h>0?60*v/h:null);
  ratio('perW','Brzina po vatu','m/min/W',lime,(v,w)=>v>0&&w>0?60*v/w:null);
  ratio('perHr','Snaga po pulsu','W/bpm',orange,(v,w,h)=>w>0&&h>0?w/h:null);
  if(s.powerPerKg&&s.power){
    const factor=s.powerPerKg/s.power;
    derivedMetric('power','relativePower','Relativna snaga','W/kg',purple,w=>w*factor,2);
    ratio('re','Učinkovitost trčanja','kg/N',mint,(v,w)=>v>0&&w>0?v/(w*factor):null);
  }
  const kmLaps=km.filter(b=>good(b.pace)&&Number.isInteger(b.km)&&b.km>=1&&b.km<=distance).map(b=>({distanceMeters:1000,durationSeconds:b.pace,avgHeartRate:b.pulse??null,power:b.power??null,elevationGain:b.ascent??null,km:b.km}));
  const kmRanges=kmLaps.map(b=>[clamp((b.km-1)/distance),clamp(b.km/distance)] as Range);
  const ranges=direct.length?direct:kmRanges;
  const rows=direct.length?laps:kmLaps;
  // Timeline anchors use only ordered observations. No synthetic metric samples are generated.
  const knots=[[0,0]];
  function knot(f:number,t:number){
    const a=knots.at(-1)!;
    if(f>a[0]&&t>a[1]&&f<1&&t<1)knots.push([f,t]);
  }
  if(period&&bins.length&&Math.abs((s.elapsedSeconds??duration)-duration)<1){
    for(const b of bins)knot(b[1]/s.distanceMeters,(b[0]+period)/duration);
  }else if(direct.length){
    let t=0;
    for(const [i,l] of laps.entries()){t+=l.durationSeconds;knot(direct[i][1],t/duration)}
  }else{
    let t=0;
    for(const [i,b] of km.entries()){
      if(b.km!==i+1||!good(b.pace))break;
      t+=b.pace;knot(b.km/distance,t/duration);
    }
  }
  knots.push([1,1]);
  function convert(f:number,timeToDistance=false){
    if(f<=0||f>=1)return clamp(f);
    const c=timeToDistance?1:0;
    let lo=1,hi=knots.length-1;
    while(lo<hi){const mid=(lo+hi)>>1;if(knots[mid][c]<f)lo=mid+1;else hi=mid}
    const a=knots[lo-1],b=knots[lo],t=(f-a[c])/(b[c]-a[c]||1);
    return clamp(a[1-c]+t*(b[1-c]-a[1-c]));
  }
  if(period&&bins.length&&hill.points?.length&&Math.abs((s.elapsedSeconds??0)-duration)<1){
    const heights=hill.points,gaps=new Set(hill.gaps);
    const adjusted=heights.map((height,i)=>{
      const prior=heights[i-1];
      const f=clamp((i-.5)*.1/distance);
      const empty={fraction:f,v:null};
      if(i===0||gaps.has(i)||height===null||prior===null||i*.1>distance+1e-8
        ||binGaps.some(([a,b])=>a<i*.1/distance&&b>(i-1)*.1/distance))return empty;
      const slope=(height-prior)/100;
      if(Math.abs(slope)>.45)return empty;
      const cost=155.4*slope**5-30.4*slope**4-43.3*slope**3+46.3*slope**2+19.5*slope+3.6;
      const seconds=(convert(i*.1/distance)-convert((i-1)*.1/distance))*duration;
      return seconds>0&&cost>0?{fraction:f,v:seconds*10*3.6/cost}:empty;
    });
    add('gap','Tempo prema nagibu','/km',orange,'Procjena · Hill i intervali od '+period+' s',adjusted);
  }
  // GPS elapsed time and time on the running watch are distinct, especially across pauses.
  // Leave the original timer transform above intact for load, grade, splits and pace.
  const gps=run.gps;
  const axisDuration=gps?.times.at(-1)??duration;
  function axisConvert(f:number,inverse=false){
    if(!gps)return convert(f,inverse);
    if(f<=0||f>=1)return clamp(f);
    const x=inverse?gps.times:gps.fractions,y=inverse?gps.fractions:gps.times;
    const target=inverse?f*axisDuration:f;
    let a=0,b=x.length-1;
    while(a+1<b){const mid=(a+b)>>1;if(x[mid]<target)a=mid;else b=mid}
    const v=(target-x[a])/(x[b]-x[a]||1);
    return clamp((y[a]+v*(y[b]-y[a]))/(inverse?1:axisDuration));
  }
  const gpsGap=(f:number)=>!!gps?.breaks.some(i=>gps.fractions[i-1]<f&&f<gps.fractions[i]);
  if(gps){
    const points:Point[]=[];
    for(const {from,to,span,meters,broken} of gpsIntervals(gps)){
      points.push({fraction:(from+to)/2,v:3.6*meters/span,breakBefore:broken});
    }
    add('gpsSpeed','GPS brzina','km/h',mint,'Iz GPS točaka · oko 15 s',points,1);
  }
  function nearest(k:string,f:number):Point{
    const points=signals[k].points;
    let lo=0,hi=points.length-1;
    if(points[0].lap!==undefined){
      // Unequal laps belong to their full distance interval, not to the nearest midpoint.
      while(lo<hi){const mid=(lo+hi)>>1;if(direct[mid][1]<=f)lo=mid+1;else hi=mid}
      return points[lo];
    }
    while(lo<hi){const mid=(lo+hi)>>1;if(points[mid].fraction<f)lo=mid+1;else hi=mid}
    const p=points[lo>0&&f-points[lo-1].fraction<points[lo].fraction-f?lo-1:lo];
    if(k==='gpsSpeed')return gpsGap(f)?{fraction:f,v:null}:p;
    if(!bins.length||signals[k].origin.includes(kilometer)||['grade','relative','gap'].includes(k)){
      const radius=['relative','grade','gap'].includes(k) ? .0501 : .5001;
      if(Math.abs(p.fraction-f)*distance>radius)return {fraction:f,v:null};
    }else if(binGaps.some(([a,b])=>a<f&&f<b))return {fraction:f,v:null};
    return p;
  }
  function display(k:string,v:number|null,axis=false){
    if(v===null||!Number.isFinite(v))return '—';
    const sig=signals[k];
    if(k==='head'&&v>=.05)return '+'+num(v,sig.digits);
    return sig.inverted?clock(v):num(v,sig.digits);
  }
  const mainKeys=['pace','hr','power','height','relative','cadence','gpsSpeed'].filter(k=>signals[k]);
  const groups=[
    ['puls','Puls','heart',pink,['hr','hrp','perBeat']],
    ['tempo','Tempo i brzina','pace',lime,['pace','speed','gpsSpeed','moving','rolling','gap','stopped']],
    ['snaga','Snaga','power',purple,['power','relativePower','perW','perHr','re']],
    ['visina','Visina i uspon','height',orange,['height','relative','grade','ascent','vam']],
    ['dinamika','Dinamika trčanja','run',blue,['cadence','stride','gct','verticalOscillation','verticalRatio','flight','flightRatio']],
    ['uvjeti','Uvjeti','time',mint,['head']]
  ] as const;
  return {run,profile,math,paceDrift:drift(run,3),powerDrift:drift(run,4),signals,thresholds,nearest,convert,axisConvert,axisDuration,gpsGap,distance,duration,display,zone,pace,mainKeys,ranges,rows,kmLaps,kmRanges,watchRanges:direct,
    groups:groups.map(([id,name,icon,accent,options])=>({id,name,icon,accent,options:options.filter(k=>signals[k])}))};
}
export type Model=ReturnType<typeof makeModel>;

