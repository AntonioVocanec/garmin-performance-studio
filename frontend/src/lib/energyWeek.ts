import {shift} from './analyticsApi';
import {dailyRead} from './dailyNutritionCache';
import {amount,comparison,expenditure} from './energyBalance';
import {nutritionApi,type Diary,type Energy} from './nutritionApi';
import {mean,type TrendDay} from './nutritionTrends';

type History={status:string;history:NonNullable<Energy['history']>};
type Summary=TrendDay & {recordedKcal?:string|null};
export type EnergyRange={days:Summary[];history:History['history'];failed:boolean};

// The end day's live diary and Garmin continuation already belong to NutritionShell.
export function readEnergyWeek(date:string,signal:AbortSignal,force:boolean){
  const range=new URLSearchParams({start:shift(date,-6),end:shift(date,-1)});
  return dailyRead<EnergyRange>('energy-week:'+date,signal,async shared=>{
    const [days,source]=await Promise.all([
      nutritionApi<Summary[]>('/analytics?'+range+'&summary=true','GET',undefined,shared).catch(()=>null),
      nutritionApi<History>('/trends/expenditure?'+range+'&sumComponents=true'+(force?'&force=true':''),'GET',undefined,shared).catch(()=>null)
    ]);
    return {days:days??[],history:source?.history??[],failed:!days || source?.status!=='available'};
  },data=>!data.failed,60_000,force);
}

export function weekSummary(diary:Diary,energy:Energy|null,today:string,range:EnergyRange) {
  const end=diary.date;
  const selected=energy?.date===end?energy:null;
  const days=Array.from({length:7},(_,i)=>{
    const date=shift(end,i-6);
    const day:Summary|undefined=date===end?diary:range.days.find(row=>row.date===date);
    const source=range.history.find(row=>row.date===date);
    const intake=amount(day?.recorded?day.recorded.nutrients.kcal:
      day && 'recordedKcal' in day?day.recordedKcal:day?.nutrients.kcal);
    const spent=date===end?expenditure(selected).total:amount(source?.totalCalories);
    const goal=amount(day?.targets.calories);
    const provisional=date>=today || (date===end?selected?.provisional || selected?.status==='partial':source?.provisional);
    const confirmed=!!day?.complete && !provisional;
    return {date,intake,spent,goal,balance:comparison(intake,spent).delta,confirmed,
      state:date===today?'Danas · dosad':date>today?'Budući dan':!day?'Bez dnevnika':
        provisional?'Djelomično':day.complete?'Potvrđeno':'Otvoreno'};
  });
  const comparable=days.flatMap(day=>day.confirmed && day.balance!==null?[day.balance]:[]);
  const values=(key:'intake'|'spent')=>days.flatMap(day=>day[key]===null?[]:[day[key]]);
  const intake=values('intake'),spent=values('spent');
  return {days,intake:mean(intake),spent:mean(spent),intakeDays:intake.length,spentDays:spent.length,
    cumulative:comparable.length?comparable.reduce((sum,n)=>sum+n,0):null,count:comparable.length,
    max:Math.max(1,...intake,...spent,...days.map(row=>row.goal??0))};
}
