import {macroAmount,comparisonNutrients,type Diary,type Energy,type Nutrients} from './nutritionApi';
import {matchMicronutrientReference,micronutrientReferences} from '../nutrition/micronutrientReferences';

type GoalMicro={name:string;unit:string;value:string|null;partial:boolean;estimated:boolean;food:string|null;supplements:string|null};
export type TrendDay=Omit<Diary,'entries'|'micronutrients'> & {goalMicros?:GoalMicro[];recordedKcal?:string|null;partialNutrients?:Partial<Nutrients>};
export type TrendBucket={date:string;end:string;days:TrendDay[]};
export type Grouping='day'|'week'|'month';

const macros=[
  {key:'protein',label:'Proteini',rule:'minimum'},
  {key:'carbs',label:'Ugljikohidrati',rule:'maximum'},
  {key:'fiber',label:'Vlakna',rule:'minimum'},
  {key:'fat',label:'Ukupne masti',rule:'neutral'},
  {key:'sugars',label:'Šećeri',rule:'maximum'},
  {key:'saturatedFat',label:'Zasićene masti',rule:'maximum'},
  {key:'addedSugars',label:'Dodani šećeri',rule:'maximum'},
] as const;
type MicroKey=keyof typeof micronutrientReferences;
const micros=(Object.keys(micronutrientReferences) as MicroKey[]).map(key=>({
  key,label:micronutrientReferences[key].name,rule:'neutral' as const,
}));
export const trendMetrics=[...macros,...micros];
export type TrendMetric=typeof trendMetrics[number];
export type TrendMetricKey=TrendMetric['key'];

export const isMicro=(key:TrendMetricKey):key is MicroKey=>Object.hasOwn(micronutrientReferences,key);
export const unitFor=(key:TrendMetricKey)=>isMicro(key)?micronutrientReferences[key].unit==='ug'?'µg':'mg':'g';
export const optIn=(key:TrendMetricKey)=>isMicro(key)||key==='addedSugars';
export const targetFor=(day:TrendDay,key:TrendMetricKey)=>
  reading(isMicro(key)?day.micronutrientGoals?.[key]:day.targets?.[key]);
export const visibleMetrics=(days:TrendDay[])=>trendMetrics.filter(({key})=>
  !optIn(key)||days.some(day=>(targetFor(day,key)??0)>0));

export function microReading(day:TrendDay,key:MicroKey){
  const target=targetFor(day,key);
  const empty={value:null,food:null,supplements:null,estimated:false,partial:false,target};
  if(target===null)return {...empty,reason:'Praćenje nije bilo uključeno'};
  const ref=micronutrientReferences[key];
  const matches=(day.goalMicros??[]).filter(m=>m.value!==null&&
    matchMicronutrientReference(m.name,String(m.value),m.unit)?.reference===ref);
  if(matches.length!==1)return {...empty,reason:matches.length?'Više zapisa za isti cilj':'Nema usporedivog podatka'};
  const row=matches[0];
  const convert=(n:string|null)=>n==null?null:matchMicronutrientReference(row.name,String(n),row.unit)?.amount??null;
  return {value:convert(row.value),food:convert(row.food),supplements:convert(row.supplements),
    estimated:row.estimated,partial:row.partial,target,reason:''};
}

export function reading(value:string|number|null|undefined):number|null{
  if(value==null||String(value).trim()==='')return null;
  const number=Number(value);
  return Number.isFinite(number)?number:null;
}

export function mean(values:(number|null)[]):number|null{
  const known=values.filter((value):value is number=>value!==null);
  return known.length?known.reduce((sum,value)=>sum+value,0)/known.length:null;
}

export function groupTrendDays(days:TrendDay[],grouping:Grouping):TrendBucket[]{
  const buckets=new Map<string,TrendBucket>();
  for(const day of days){
    const value=new Date(day.date+'T12:00:00Z');
    if(grouping==='week')value.setUTCDate(value.getUTCDate()-(value.getUTCDay()+6)%7);
    const key=grouping==='month'?day.date.slice(0,7):value.toISOString().slice(0,10);
    const bucket=buckets.get(key);
    if(bucket){bucket.days.push(day);bucket.end=day.date}
    else buckets.set(key,{date:day.date,end:day.date,days:[day]});
  }
  return [...buckets.values()];
}

export function nutrientSummary(days:TrendDay[],key:TrendMetricKey,diaryBasis=false){
  const values=days.map(day=>{
    if(isMicro(key)){
      const row=microReading(day,key);
      return {...row,reported:false,comparable:row.value!==null&&!row.partial};
    }
    if(optIn(key)&&targetFor(day,key)===null)
      return {value:null,target:null,partial:false,estimated:false,reported:false,comparable:false};
    const info=macroAmount(day,key);
    if(info)return {value:reading(info.value),target:reading(day.targets?.[key]),
      comparable:info.value!=null&&!info.partial&&!info.reported,reported:!!info.reported,
      partial:!!info.partial,estimated:!!info.estimated};
    const nutrition:Nutrients=key==='carbs'?comparisonNutrients(day):day.nutrients;
    const normalized=key==='carbs'&&diaryBasis?null:reading(nutrition[key]);
    const reported=normalized===null&&key==='carbs'?reading(day.nutrients.carbs):null;
    const partial=normalized===null&&reported===null?reading(day.partialNutrients?.[key]):null;
    return {value:normalized??reported??partial,target:reading(day.targets?.[key]),
      comparable:normalized!==null, reported:reported!==null||key==='carbs'&&partial!==null, partial:partial!==null,
      estimated:key==='fiber'?day.fiberInfo?.estimated===true:normalized!==null&&key==='carbs'&&day.carbComparison==='estimated'};
  });
  const comparable=values.flatMap(({value,target,comparable})=>!comparable||value===null||target===null?[]:[{value,target}]);
  return {
    value:mean(values.map(row=>row.value)),
    target:optIn(key)?mean(values.filter(row=>row.value!==null).map(row=>row.target))??mean(values.map(row=>row.target)):
      mean(comparable.map(row=>row.target))??mean(values.map(row=>row.target)),
    difference:mean(comparable.map(({value,target})=>value-target)),
    available:values.filter(row=>row.value!==null).length,
    compared:comparable.length,
    partial:values.filter(row=>row.partial).length,
    reported:values.filter(row=>row.reported).length,
    estimated:values.filter(row=>row.value!==null&&row.estimated).length,
  };
}

export function nutrientStatus(rule:TrendMetric['rule'],difference:number|null){
  if(difference===null)return {text:'',color:null};
  const rounded=Math.round(Math.abs(difference)*10)/10;
  if(rounded===0)return {text:'Na cilju',color:rule==='minimum'?'var(--ui-green)':null};
  if(rule==='minimum'&&difference>0)return {text:'Cilj dosegnut',color:'var(--ui-green)'};
  if(rule==='maximum'&&difference>0)return {text:'Iznad cilja',color:'var(--ui-rose)'};
  return {text:difference>0?'Iznad cilja':'Ispod cilja',color:null};
}

export function recordedIntake(day:TrendDay){
  // The summary sends an explicit null when all calories are still planned.
  return reading(day.recorded?day.recorded.nutrients.kcal:
    'recordedKcal' in day?day.recordedKcal:day.nutrients.kcal);
}

export function dailyEnergy(days:TrendDay[],history:NonNullable<Energy['history']>,selected:Energy|null,options?:{today?:string;recordedOnly:boolean}){
  const today=options?.today;
  const expenditure=new Map(history.map(row=>[row.date,row]));
  if(selected&&!expenditure.has(selected.date)){
    expenditure.set(selected.date,{date:selected.date,totalCalories:selected.totalCalories,provisional:selected.provisional});
  }
  return days.map(day=>{
    const intake=options?.recordedOnly?recordedIntake(day):reading(day.nutrients.kcal);
    const official=expenditure.get(day.date);
    const spent=reading(official?.totalCalories);
    const provisional=(today && day.date>=today)||official?.provisional||selected?.date===day.date&&(selected.provisional||selected.status==='partial');
    const target=reading(day.targets?.calories);
    return {
      date:day.date,intake,expenditure:spent,goal:target,
      state:day.date===today?'Danas · dosad':today && day.date>today?'Budući dan':
        provisional?'Djelomično':day.complete?'Potvrđeno':'Otvoreno',
      delta:intake!==null&&spent!==null?intake-spent:null,
      budget:day.complete&&intake!==null&&target!==null&&target>0?intake-target:null,
      balance:day.complete&&!provisional&&intake!==null&&spent!==null?intake-spent:null,
    };
  });
}

export function energyGoalSegments(ratio:number|null){
  const progress=Math.max(0,ratio??0);
  const scale=Math.max(1,progress);
  return {goal:Math.min(progress,1)/scale,excess:Math.max(progress-1,0)/scale};
}

export function summarizeEnergy(points:ReturnType<typeof dailyEnergy>,key:'budget'|'balance'){
  const values=points.map(point=>point[key]).filter(value=>value!==null);
  return {average:mean(values),available:values.length};
}

export function averageEnergy(points:ReturnType<typeof dailyEnergy>,grouped:TrendBucket[]){
  const byDay=new Map(points.map(point=>[point.date,point]));
  return grouped.map(bucket=>{
    const values=bucket.days.map(day=>byDay.get(day.date)!);
    return {date:bucket.date,end:bucket.end,
      intake:mean(values.map(day=>day.intake)),expenditure:mean(values.map(day=>day.expenditure)),
      budget:mean(values.map(day=>day.budget)),balance:mean(values.map(day=>day.balance))};
  });
}
