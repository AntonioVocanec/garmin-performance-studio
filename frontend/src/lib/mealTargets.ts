import type {MealTargets} from './nutritionApi';

export function dailyCalories(value:unknown):number|null {
  const calories=Number(value);
  return Number.isFinite(calories)&&calories>0?Math.round(calories):null;
}

export function mealCalories(targets:MealTargets|null|undefined, goal:number|null, enabled:string[]):Record<string,number> {
  if(!targets)return {};
  if(targets.mode==='kcal'){
    return Object.fromEntries(enabled.map(key=>[key,targets.amounts[key]??0]));
  }
  if(goal===null||enabled.reduce((sum,key)=>sum+(targets.amounts[key]??0),0)!==100)return {};

  const shares=enabled.map(key=>{
    const numerator=goal*(targets.amounts[key]??0);
    return {key, calories:Math.floor(numerator/100), remainder:numerator%100};
  });
  const unassigned=goal-shares.reduce((sum,share)=>sum+share.calories,0);
  // Give the remaining whole calories to the largest fractional shares.
  shares.sort((a,b)=>b.remainder-a.remainder);
  for(const share of shares.slice(0,unassigned))share.calories++;
  return Object.fromEntries(shares.map(({key,calories})=>[key,calories]));
}
