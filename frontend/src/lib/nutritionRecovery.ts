import type {MicronutrientTotal} from './nutritionApi';
import {comparisonNutrients} from './nutritionApi';
import {reading, type TrendDay, type dailyEnergy} from './nutritionTrends';

export type PulseMatch = {id:string;date:string;pace:number;pulse:number;before:TrendDay};
export type Work = {
  id:string; name:string|null; type:string|null; isRun:boolean; pace:number|null;
  pulse:number|null; distance:number|null; elevation:number|null; rpe:number|null;
  referencePace:number|null; referenceCount:number; paceDelta:number|null;
  load:number|null; pulseReference:number|null; pulseDelta:number|null; pulseMatches:PulseMatch[];
};
export type RecoveryDay = {
  date:string; before:TrendDay; load:number|null; activityCoverage:boolean; workouts:Work[];
};
export type RecoveryContext = {rows:RecoveryDay[]; micronutrientsBefore:MicronutrientTotal[]};
export const nutrients = [
  {key:'carbs',label:'Ugljikohidrati'}, {key:'protein',label:'Proteini'}, {key:'fiber',label:'Vlakna'},
] as const;

export function comparisonDayNutrients(day:TrendDay) {
  return nutrients.map(({key,label})=>({
    key,label, value:reading(key==='carbs'?comparisonNutrients(day)[key]:day.nutrients[key]),
    target:reading(day.targets[key]), estimated:key==='carbs'&&day.carbComparison==='estimated',
  }));
}
export type EnergyPoint = ReturnType<typeof dailyEnergy>[number];
export type Outcome = 'pace'|'pulse';
export type NutritionFactor = 'balance'|typeof nutrients[number]['key'];
export const MIN_GROUP_SIZE = 5;
export const BALANCE_MARGIN = 200;

export interface ComparisonPoint {
  row:RecoveryDay; workout:Work; value:number; nutrition:number; target:number|null; estimated:boolean;
}

const median=(values:number[])=>{
  const sorted=[...values].sort((a,b)=>a-b);
  const mid=Math.floor(sorted.length/2);
  return sorted.length%2 ? sorted[mid] : (sorted[mid-1]+sorted[mid])/2;
};

export function similarRun(reference:Work, workout:Work, outcome:Outcome = 'pace') {
  return reference.isRun&&workout.isRun&&reference.type===workout.type&&
    reference.distance!==null&&reference.distance>0&&workout.distance!==null&&
    Math.abs(workout.distance/reference.distance-1)<=0.1+1e-12&&
    reference.elevation!==null&&workout.elevation!==null&&Math.abs(reference.elevation-workout.elevation)<=20&&
    reference.pulse!==null&&workout.pulse!==null&&reference.pace!==null&&workout.pace!==null&&
    (outcome==='pace'?Math.abs(reference.pulse-workout.pulse)<=5:Math.abs(reference.pace-workout.pace)<=10);
}

export function compareRecovery(rows:RecoveryDay[], reference:Work, outcome:Outcome,
    factor:NutritionFactor, energy:Map<string,EnergyPoint>) {
  const definitions=factor==='balance'
    ? ['Procijenjeni deficit','Blizu ravnoteže','Procijenjeni suficit']
    : ['Ispod cilja','Cilj dosegnut ili premašen'];
  const groups=definitions.map(label=>({label,points:[] as ComparisonPoint[]}));
  for(const row of rows) {
    if(!row.activityCoverage||!row.before.complete)continue;
    // Keep at most one comparable run per calendar day so its prior intake is counted once.
    const [workout, other]=row.workouts.filter(item=>similarRun(reference,item,outcome));
    if(!workout||other)continue;
    const value=workout[outcome];
    if(value===null)continue;
    if(factor==='balance') {
      const balance=energy.get(row.before.date)?.balance;
      if(balance==null)continue;
      const group=balance < -BALANCE_MARGIN?0:balance > BALANCE_MARGIN?2:1;
      groups[group].points.push({row,workout,value,nutrition:balance,target:null,estimated:false});
    } else {
      const input=comparisonDayNutrients(row.before).find(item=>item.key===factor);
      if(input?.value==null||input.target==null||input.target<=0)continue;
      groups[input.value<input.target?0:1].points.push({
        row,workout,value,nutrition:input.value,target:input.target,estimated:input.estimated,
      });
    }
  }
  return groups.map(group=>{
    const values=group.points.map(point=>point.value);
    return {...group,center:values.length?median(values):null,min:values.length?Math.min(...values):null,
      max:values.length?Math.max(...values):null};
  });
}
