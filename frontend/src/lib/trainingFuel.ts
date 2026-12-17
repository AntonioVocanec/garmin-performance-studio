import type {PersonalReference} from './analyticsApi';
import type {RunDetails} from '../analytics/RunContext.svelte';

export type Amount={value:string|null;knownSum:string|null;covered:number;estimated:boolean};
export type Metric=Amount & {unit:string;total:number;recorded?:Amount};
export type Contribution={name:string;meal:string;recordedCarbs?:string|null;kcal:string|null;carbs:string|null;estimated:boolean;carbsEstimated:boolean};
export type Food={targets?:{carbs?:number|string|null;calories?:number|string|null};calorieGoalProvisional?:boolean;date:string;complete:boolean;entryCount:number;metrics:Record<string,Metric>;pending?:Record<string,number>;contributions?:{recordedCarbs?:Contribution[]} & Record<'kcal'|'carbs',Contribution[]>};
export type Run=RunDetails & {startedAt?:string|null;distanceMeters?:number|null;id:string;name:string;date:string;type:string;isRun:boolean;paceSecondsPerKm:number|null;avgHeartRate:number|null;rpe:number|null};
export type Context={metrics:Record<string,{reference:PersonalReference;retained?:boolean}>;previousTraining:{date:string;load:number|null;activityCoverage:boolean;activityCount:number}};
export type Contrast={basis?:'recorded'|'eu';current:Metric;reference:number|null;delta:number|null;availableDays:number;referenceDays:number;estimatedDays:number;reason?:string|null};
export type ContextContrast={reference:number|null;knownDates:number;totalDates:number;delta:number|null};
export type Group={metric:string;count:number;distinctDates:number;current:number|null;reference:number|null;delta:number|null;
   unit:string;status:string;threshold:number;mad:number|null;notable:boolean;direction:string|null;
   reasons?:Record<string,number>;samePurpose?:number;inferredCount?:number;carbBasis?:'carbs'|'recordedCarbs';nutrition:Nutrition;contextComparison?:Record<'load'|'sleepSeconds',ContextContrast>;references:{run:Run;food:Food;context:Context;conditions?:{status?:string}|null}[]};
export type Nutrition={recordedCarbs?:Contrast} & Record<'kcal'|'carbs',Contrast>;
export type Usual={start:string;end:string;nutrition:Nutrition};

const dayFormat=new Intl.DateTimeFormat('hr-HR',{day:'numeric',month:'numeric',timeZone:'UTC'});
export function shortDay(day:string){
  return dayFormat.format(new Date(day+'T12:00Z'));
}

export function logged(metric:Metric) {
  return metric.recorded??metric;
}

export function partial(food:Food){
  return [food.metrics.carbs,food.metrics.kcal].some(metric=>
    logged(metric).value==null || logged(metric).covered<food.entryCount);
}

export function carbContrast(group:Group){
  const {recordedCarbs,carbs}=group.nutrition;
  // Keep the diary basis when coverage is tied. Never compare a logged amount
  // against an EU median or count a partial EU sum as a second daily intake.
  if(recordedCarbs && (carbs.delta==null ||
    (recordedCarbs.delta!=null && recordedCarbs.availableDays>=carbs.availableDays)))return recordedCarbs;
  return carbs;
}

// Choose by coverage, never by the direction of a result. An explicit choice
// also applies when that group lacks a diary or reference measurement.
export function bestComparison(groups:Group[],metric?:string){
  return groups.find(group=>group.metric===metric) ?? [...groups].sort((a,b)=>
    Number(b.delta!=null)-Number(a.delta!=null) ||
    carbContrast(b).availableDays-carbContrast(a).availableDays ||
    b.distinctDates-a.distinctDates)[0];
}

function median(values:number[]){
  const sorted=[...values].sort((a,b)=>a-b);
  return (sorted[Math.floor((sorted.length-1)/2)]+sorted[Math.floor(sorted.length/2)])/2;
}

// The overall performance comparison may include runs with no food diary.
// For the carbohydrate interpretation use exactly the dates behind its median,
// with one representative measurement per date, excluding the current diary.
export function linkedPerformance(group:Group,food:Food,run:Run){
  const carbs=carbContrast(group);
  if(group.current==null || group.delta==null || carbs.delta==null || carbs.availableDays<3)return;
  const pace=group.metric==='paceSecondsPerKm';
  const days=new Map<string,number[]>();
  const purpose=run.plan?.intent;
  if(!purpose || purpose==='undecided' || run.plan?.status==='inferred')return;
  for(const {run,food:prior,conditions} of group.references){
    if(run.plan?.intent!==purpose || run.plan.status==='inferred')continue;
    if(prior.date>=food.date || !prior.complete || !prior.entryCount)continue;
    if(run.type==='treadmill_running' && conditions?.status!=='confirmed')continue;
    const metric=prior.metrics.carbs;
    const amount=carbs.basis==='recorded'?metric.recorded:metric;
    const value=pace?run.paceSecondsPerKm:run.avgHeartRate;
    if(amount?.value==null || amount.covered!==prior.entryCount || value==null)continue;
    const list=days.get(prior.date)??[];
    list.push(value);
    days.set(prior.date,list);
  }
  if(days.size!==carbs.availableDays)return;
  const aggregate=(values:number[])=>pace?median(values):values.reduce((sum,v)=>sum+v,0)/values.length;
  const values=Array.from(days.values(),aggregate);
  const reference=aggregate(values);
  const center=median(values);
  const mad=median(values.map(v=>Math.abs(v-center)));
  const delta=group.current-reference;
  return {delta,notable:Math.abs(delta)>mad && Math.abs(delta)>=group.threshold};
}

export function missingDiary(food:Food,groups:Group[]){
  const usable=(f:Food)=>f.entryCount && f.complete && logged(f.metrics.carbs).value!=null &&
    logged(f.metrics.carbs).covered===f.entryCount;
  if(!usable(food))return;
  return groups.flatMap(group=>group.references)
    .filter(r=>r.food.date<food.date && !usable(r.food))
    .sort((a,b)=>b.food.date.localeCompare(a.food.date))[0];
}
