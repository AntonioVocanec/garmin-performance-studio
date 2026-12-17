import {fmt} from './nutritionApi';
import {expenditure} from './energyBalance';
import type {Energy} from './nutritionApi';
import {dailyEnergy,mean,type TrendDay} from './nutritionTrends';

// Trends already owns the dated diary summaries and Garmin's daily history.
// Use the selected day's live components when available, never the projected total.
export function weekSummary(days:TrendDay[],energy:Energy|null,today:string) {
  const total=expenditure(energy).total;
  const history=energy?.history??[];
  const source=energy && total!==null
    ? [...history.filter(row=>row.date!==energy.date),{date:energy.date,totalCalories:total,provisional:energy.provisional}]
    : history;
  const points=dailyEnergy(days,source,energy,{today,recordedOnly:true});
  return energySummary(points);
}

export function energySummary(points:ReturnType<typeof dailyEnergy>){
  const values=(key:'intake'|'expenditure'|'balance')=>points.flatMap(row=>row[key]===null?[]:[row[key]]);
  const intake=values('intake'),spent=values('expenditure'),balances=values('balance');
  return {points,intake:mean(intake),spent:mean(spent),intakeDays:intake.length,spentDays:spent.length,
    cumulative:balances.length?balances.reduce((sum,n)=>sum+n,0):null,count:balances.length};
}

export function dailyGap(average:number|null,kind:'balance'|'budget'){
  if(average===null)return 'Nema dovoljno podataka';
  const rounded=Math.round(Math.abs(average));
  if(!rounded)return kind==='balance'?'Unos i potrošnja su približno jednaki':'Unos je približno na cilju';
  const label=kind==='balance'?(average<0?'manje od potrošnje':'više od potrošnje'):(average<0?'ispod cilja':'iznad cilja');
  return fmt(rounded)+' kcal '+label+' dnevno';
}
