import {numberText as fmt} from './analyticsApi';
export type N=number|null;
export const kinds={gel:'Gel',drink:'Napitak',water:'Voda',food:'Hrana'};
export const names:Record<string,string>={easy:'Lagano trčanje',recovery:'Oporavak',long:'Dužina',tempo:'Tempo',intervals:'Intervali',undecided:'Bez namjene'};
export const metrics={
 cadence:['Kadenca','koraka/min'],strideLength:['Korak','m'],power:['Snaga','W'],
 groundContactTime:['Dodir s tlom','ms'],head:['Vjetar u prsa ili u leđa','km/h'],ascent:['Uspon','m/km']
};
export type Metric=keyof typeof metrics;
export type Intake={minute:number;kind:keyof typeof kinds;carbs:number;ml:number};
type Sensor={status:'ok'|'check'|'incomplete'|'unknown';warnings:string[];expected:number;measured:number};
type PriorRun={bucket:number;activityId?:string;day?:string;km?:N;hours?:number;inferred?:boolean};
export type RunFacts={
 economy?:import('./runEconomy').Economy;
 startMs:N;sensor:Sensor;previousSensor:Sensor|null;
 splits:{matched:number;lower:number;higher:number;continuous:boolean;firstKm:N;lastKm:N}|null;
 longRun:PriorRun|null;previousLong:PriorRun|null;reference:{n:number;center:N};
 windows:{hours:number;load:N;count:N}[];bins:{hours:number;n:number;pulse:N}[];
};
export type Local={
 facts?:RunFacts;
 temperature?:N;humidity?:N;
 readiness?:{pulse?:number;pace?:number}&Partial<Record<'head'|'temp'|'humidity'|'load'|'carbs'|'sleep'|'climb',{n:number;present:boolean}>>;
 diagnostics?:Diagnostics;
 explanation?:Insight|null;
 activityId:string;day:string;updated?:string|null;duration:N;revision:N;events:Intake[];easy:number[];
 km:({km:number;elapsed:N;pace:N;pulse:N;coverage:number;pulseCoverage:N;stopped:N}&Partial<Record<Metric,N>>)[];
 work:{restReason?:'gap'|'boundary'|'samples'|'none'|null;number:number;pace:N;pulse:N;startHR:N;endHR:N;drop:N;rest:N;meters:number;target:N}[];
 fatigue:null|{structured:boolean;base?:number;end?:number;tested:number;event:{start:number;end:number;kind:string;pulse:number;pace:number}|null;
 changes:{key:Metric;first:N;delta:number;threshold:number}[]};
};
type Stat={value:N;n:number};
type Food={carbs:N;kcal:N};
export type PerformanceData={
 current?:boolean;today?:string;validation?:Validation[];
 samples?:Sample[];profiles?:Profile[];saved?:Prediction[]|null;
 day:string;days:number;first:string;start:string;
 plan:null|{revision:string;expected?:Estimate;current?:boolean;frozen?:{pace:number;pulse:number};canSave?:boolean;saved?:boolean;fast:boolean|null;day:string;title:string;intent:string;km:N;duration:number[]|null;similar:number;
   food:(Food&{date:string;complete:boolean;estimated:boolean})[];reference:(Food&{n:number})[];
   asOf:string|null;rolling:{hours:number;load:N}[];loads:{days:number;known:number;load:N}[]};
 runs:{id:string;type:string;name:string;date:string;km:number;stored:number;repeats:number;start:N;intent:string;pace:N;pulse:N}[];
 comparisons:{key:string;anchor:N;now:Stat;before:Stat;delta:N;trend:(Stat&{first:string})[]}[];
 error:{pace:Stat;pulse:Stat};
};
export function pace(n:N){
 if(n==null)return '—';
 return Math.floor(Math.round(n)/60)+':'+String(Math.round(n)%60).padStart(2,'0');
}
export const diff=(v:number,places=1)=>(v>0?'+':'')+fmt(v,places);
export const dateText=(day:string)=>day.split('-').reverse().join('.')+'.';
export const total=(items:Intake[],k:'ml'|'carbs')=>items.reduce((s,e)=>s+e[k],0);
export function kilometer(data:Local,e:Intake){
 const r=data.km.find(r=>r.elapsed!=null&&r.elapsed>=e.minute*60);
 if(!r)return null;
 const prev=data.km.find(x=>x.km===r.km-1);
 return r.km===1||prev?.elapsed!=null?r.km:null;
}
export function localReading(d:Local){
 const f=d.fatigue;
 const lines:string[]=[];
 if(f?.event){
   const c=f.changes.find(x=>x.first!=null&&Math.abs(x.delta)>=x.threshold);
   if(c)lines.push(metrics[c.key][0]+' se mijenja od '+c.first+'. km (razlika na kraju promatranog dijela '+diff(c.delta,2)+' '+metrics[c.key][1]+').');
 }
 if(d.events.length){
   const onset=f?.event?.start;
   const before=onset&&d.km.find(r=>r.km===onset-1)?.elapsed;
   lines.push('Tijekom treninga zabilježeno je '+fmt(total(d.events,'carbs'))+' g UH i '+fmt(total(d.events,'ml'))+' ml tekućine'+
    (before?' (prije promjene '+fmt(total(d.events.filter(e=>e.minute*60<before),'carbs'))+' g UH)':'')+'. To ne dokazuje uzrok promjene izvedbe.');
 }
 return lines.join(' ');
}

export type Sample={date:string;km:number;duration:N;climb:N;head:N;intent:string;pace:number;pulse:number};
export type Shift={key:string;first:N;delta:number};
export type Profile={intent:string;items:{date:string;km:number;changes:Shift[];before:N;during:N}[]};
export type Range={n:number;center:N;low:N;high:N};
export type Estimate={dates:string[];pace:Range;pulse:Range};
type Miss={error:number;bias:number};
export type Validation={intent:string;n:number;pace:Miss;pulse:Miss};
export type Prediction={actual?:string;intent:string;day:string;status:string;pace:N;pulse:N};
export type Match={stable?:boolean;key:'pulse'|'pace';delta:number;threshold:number;n:number;dates:string[];center:number;low:number;high:number};
export type Insight={comparisons?:Record<string,{current:number;center:number;threshold:number;n:number}>;main:Match;other:Match|null;conflict:boolean;intervals:boolean;
 factors:{key:string;delta:number;n:number;contrast:N;count:number;control:number}[]};
export const factors:Record<string,[string,string]>={climb:['veći uspon','m/km'],head:['jači vjetar u prsa ili slabiji u leđa','km/h'],
 sleep:['kraći san','min'],load:['veće opterećenje dan prije',''],carbs:['manje UH dan prije','g']};
export function interpretation(e:Insight){
 const m=e.main;
 const measure=m.key==='pulse'?'puls':'tempo';
 const unit=m.key==='pulse'?' bpm':' s/km';
 const intro=e.intervals?'Na istom protokolu':'U odnosu na '+m.n+' sličnih datuma';
 const matched=m.key==='pulse'?'pri sličnom tempu':'pri sličnom pulsu';
 const note=intro+' '+matched+' '+measure+' odstupa '+diff(m.delta)+unit+'. ';
 if(e.conflict)return note+'Usporedbe tempa i pulsa daju različite smjerove. Provjeri usporedne datume.';
 if(Math.abs(m.delta)<m.threshold)return note+'Razlika je ispod praga za izdvajanje.';
 if(m.delta<0)return note+(m.key==='pace'?'Trčao si brže od svog medijana.':'Puls je bio niži od tvog medijana.');
 const first=e.factors[0];
 if(!first)return note+'Dostupna mjerenja ne izdvajaju jasan prateći čimbenik.';
 const repeat=first.contrast!=null&&first.contrast>=m.threshold;
 return note+(repeat?'U ranijim usporedbama ponavlja se i ':'Prvo provjeri ')+factors[first.key][0]+
 ' ('+diff(first.delta)+' '+factors[first.key][1]+'). '+(repeat?'Povezanost ne dokazuje uzrok.':'Nema dovoljno dosljednih usporedbi za objašnjenje.');
}
export function percentile(values:number[],p=.5):N{
 if(!values.length)return null;
 const v=[...values].sort((a,b)=>a-b),i=(v.length-1)*p;
 return v[Math.floor(i)]+(v[Math.ceil(i)]-v[Math.floor(i)])*(i%1);
}
export function dated(values:{date:string;value:N}[]){
 const days=new Map<string,number[]>();
 for(const {date,value} of values)if(value!=null){
  if(!days.has(date))days.set(date,[]);
  days.get(date)!.push(value);
 }
 return [...days.values()].map(v=>percentile(v)!);
}
export function point(samples:Sample[],key:'pulse'|'pace',x:number):Range{
 const y=key==='pulse'?'pace':'pulse';
 const rows=dated(samples.filter(s=>Math.abs(s[key]-x)<=(key==='pulse'?3:6)).map(s=>({date:s.date,value:s[y]})));
 return {n:rows.length,center:rows.length>=3?percentile(rows):null,low:rows.length>=3?percentile(rows,.25):null,high:rows.length>=3?percentile(rows,.75):null};
}

type DiaryIssue='empty'|'open'|'estimate'|'unknown'|null;
type Conditions={head:N;temp:N;humidity:N;sleep:N;km:number};
type Quality='ok'|'partial'|'missing'|'unverified';
export type RunOverview={
 earlier:{limited?:boolean;n:number;delta:N;lower:number;higher:number};
 days:{day:string;carbs:N;kcal:N;load:N;count:N;issue:DiaryIssue}[];
 quality:Quality;
 previous:null|Conditions&{day:string;pace:number;pulse:number;quality:Quality;n:number;lower:number;higher:number};
 weather:{limited?:boolean;key:'head'|'temp'|'humidity';known:number;n:number;gap:number;delta:N;up:number;down:number}[];
};
type PairPattern={periodSigns:number[];level:'insufficient'|'mixed'|'possible'|'repeated';minimum:number;sign:number;supporting:number;stable:boolean;matchedSleep:number;sleepSign:number};
type Observation=Partial<Conditions>&{activityId?:string;startMs?:N;measured?:number;expected?:number;diaryIssue?:DiaryIssue;secondIssue?:DiaryIssue;day:string;diary:string;second:string;carbs:N;two:N;during:N;load:N;pace:N;pulse:N;finish:N;onset:N};
type Peer={day:string;pace:N;pulse:N};
export type PairPeriod={n:number;delta:N;up:number;down:number};
export type SimilarSession={day:string;id:string;name:string;meters:number;pace:N;pulse:N;basis:'title'|'blocks';label:string;currentPace:N;currentPulse:N;segments:string|null;differentRecovery:boolean;differentStructure?:boolean;
 watchPair?:{current:number;previous:number;commonKm:number;type:string;structured:boolean}};
export type Diagnostics={
 differentSegmentsDay?:string;similarSession?:SimilarSession|null;
 pairingLimited?:boolean;
 overview?:RunOverview;
 excluded?:{day:string;reason:string}[];
 current:Observation;history:Observation[];
 parts:(PeerBlock&{peers:Peer[]})[];
 work:{restReason?:'gap'|'boundary'|'samples'|'none'|null;number:number;meters:number;target:number;pace:number;startHR:N;endHR:N;rest:N;floatSeconds:N;recovery:N;restKind:string|null;drop30:N;drop60:N;drop90:N;peers:(Peer&{same:boolean;number:number})[]}[];
 groups:{numbers:number[];first:N;delta:Record<string,number>}[];
 contrasts:{limited?:boolean;pattern?:PairPattern;key:string;outcome:string;delta:N;omitted?:Record<string,string>;periods?:PairPeriod[];pairs:{low:string;high:string;delta:number}[]}[];
};
type PeerBlock={kind:string;start:number;end:number;pace:N;pulse:N;target:N;n:number;miss:N;eased:boolean};

export type PhaseReading={meters:number;seconds:number;pace:N;pulse:N;pulseSource:'archiveWork'|'recordedSplit'|'weightedSplits'|null};
export type PhaseComparison={firstWork:number;secondWork:number;pairedWork:number;rows:{
 kind:'warmup'|'active'|'recovery'|'cooldown';number:number;after:number;
 first:PhaseReading|null;second:PhaseReading|null
}[]};
