import type {PersonalReference} from './analyticsApi';
import type {RunDetails} from '../analytics/RunContext.svelte';

export type Amount={value:string|null;knownSum:string|null;covered:number;estimated:boolean};
export type Metric=Amount & {unit:string;total:number;recorded?:Amount};
export type Contribution={name:string;meal:string;recordedCarbs?:string|null;kcal:string|null;carbs:string|null;estimated:boolean;carbsEstimated:boolean};
export type Food={targets?:{carbs?:number|string|null;calories?:number|string|null};calorieGoalProvisional?:boolean;date:string;complete:boolean;entryCount:number;metrics:Record<string,Metric>;pending?:Record<string,number>;contributions?:{recordedCarbs?:Contribution[]} & Record<'kcal'|'carbs',Contribution[]>};
export type Run=RunDetails & {distanceMeters?:number|null;id:string;name:string;date:string;type:string;isRun:boolean;paceSecondsPerKm:number|null;avgHeartRate:number|null;rpe:number|null};
export type Context={metrics:Record<string,{reference:PersonalReference}>;previousTraining:{date:string;load:number|null;activityCoverage:boolean;activityCount:number}};
export type Contrast={basis?:'recorded'|'eu';current:Metric;reference:number|null;delta:number|null;availableDays:number;referenceDays:number;estimatedDays:number;reason?:string|null};
export type ContextContrast={reference:number|null;knownDates:number;totalDates:number;delta:number|null};
export type Group={metric:string;count:number;distinctDates:number;current:number|null;reference:number|null;delta:number|null;
   unit:string;status:string;threshold:number;mad:number|null;notable:boolean;direction:string|null;
   samePurpose?:number;carbBasis?:'carbs'|'recordedCarbs';nutrition:Nutrition;contextComparison?:Record<'load'|'sleepSeconds',ContextContrast>;references:{run:Run;food:Food;context:Context;conditions?:{status?:string}|null}[]};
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
  return group.carbBasis==='recordedCarbs' && group.nutrition.recordedCarbs
    ?group.nutrition.recordedCarbs:group.nutrition.carbs;
}

// Select one coherent set of runs, without using the direction or size of the differences.
export function bestComparison(groups:Group[],primary?:Group){
  const ranked=groups.filter(g=>g.delta!=null).map(group=>{
    const usable=[carbContrast(group),group.nutrition.kcal].filter(n=>n.delta!=null);
    const coverage=usable.reduce((sum,n)=>sum+n.availableDays,0);
    return {group,coverage,metrics:usable.length};
  });
  return ranked.sort((a,b)=>b.metrics-a.metrics || b.coverage-a.coverage ||
    Number(b.group===primary)-Number(a.group===primary))[0]?.group;
}

export function missingDiary(food:Food,groups:Group[]){
  if(!food.entryCount || !food.complete || partial(food))return;
  // A run can appear in both groups. Only offer the most recent independent date to check.
  return groups.flatMap(group=>group.references)
    .filter(r=>r.food.date<food.date && (!r.food.entryCount || !r.food.complete || partial(r.food)))
    .sort((a,b)=>b.food.date.localeCompare(a.food.date))[0];
}
