import type {Recipe} from './nutritionApi';
import type {DiaryDay} from './trendComparison';
import {closed} from './trendComparison';
import {amount} from './energyBalance';
import type {dailyEnergy} from './nutritionTrends';

export const keys=['kcal','protein','carbs','fat','fiber'] as const;
export type Key=typeof keys[number];
type Point=ReturnType<typeof dailyEnergy>[number];
type Values<T> = Record<Key,T|null>;
type Intake={value:number;total:number;target:number|null;estimated:boolean};
export type Comparison=Intake & {delta:number;after:number;beforeGap:number|null;afterGap:number|null};
export type Option=Pick<Recipe,'id'|'iconId'|'category'|'name'> & Values<number> & {estimatedFiber:boolean};

export function portion(recipe:Recipe):Option {
  const {id,iconId,category,name,nutritionPerPortion:info,perPortion}=recipe;
  const values={} as Values<number>;
  // The trend diary uses reported carbohydrate amounts. Never subtract an EU-adjusted portion.
  for(const key of keys){
    values[key]=info?.partial[key]?null:amount(perPortion[key]);
  }
  const estimate=amount(info?.fiberInfo?.withReferences);
  const estimatedFiber=values.fiber===null&&estimate!==null;
  if(estimatedFiber)values.fiber=estimate;
  return {id,iconId,category,name,...values,estimatedFiber};
}

export function readMeal(day:DiaryDay|undefined,meal:string,point:Point|undefined){
  if(!day||!point||day.date!==point.date)return null;
  // trendDetails supplies recorded items only, including a fulfilled plan exactly once.
  const all=day.items??[];
  const entries=all.filter(r=>r.meal===meal);
  if(!entries.length)return null;
  const nutrients={} as Values<Intake>;
  for(const k of keys){
    const list=all.map(e=>amount(e.nutrients[k]));
    let total=amount(k==='kcal'?point.intake:day.nutrients[k]);
    let value=entries.reduce((a,e)=>a+(amount(e.nutrients[k])??0),0);
    const gaps=k==='fiber'?all.flatMap(e=>e.missingFiber??[]):[];
    if(gaps.length){
      total=amount(day.partialNutrients?.fiber??day.fiberInfo?.knownSum)??0;
    }
    const missing=list.some((v,i)=>v===null&&!(k==='fiber'&&all[i].missingFiber?.length));
    if(total===null||missing||gaps.some(g=>amount(g.reference?.fiber)===null)
       ||Math.abs(list.reduce<number>((a,v)=>a+(v??0),0)-total)>.01){
      nutrients[k]=null; continue;
    }
    if(gaps.length){
      for(const row of all){
        for(const g of row.missingFiber??[]){
          const extra=Number(g.reference!.fiber);
          total+=extra;
          if(row.meal===meal)value+=extra;
        }
      }
    }
    const target=amount(k==='kcal'?point.goal:day.targets?.[k]);
    nutrients[k]={value,total,target:target!==null&&target>0?target:null,estimated:gaps.length>0||all.some(r=>r.estimated)};
  }
  return {entries,nutrients,provisional:!!day.calorieGoalProvisional};
}

type Meal=ReturnType<typeof readMeal>;
export function quantity(meal:Meal,recipe:Option|null,mode:number){
  if(!meal||!recipe||recipe.kcal===null||recipe.protein===null)return null;
  if(mode===3){
    const p=meal.nutrients.protein;
    if(!p?.target||!recipe.protein)return null;
    const required=p.target-p.total+p.value;
    return required>0?required/recipe.protein:null;
  }
  const kcal=meal.nutrients.kcal?.value;
  return mode>0?mode:kcal&&recipe.kcal>0?kcal/recipe.kcal:null;
}
export function preview(meal:Meal,recipe:Option|null,q:number|null){
  if(!meal||!recipe||!q||!Number.isFinite(q))return null;
  const out={} as Values<Comparison>;
  for(const k of keys){
    const n=meal.nutrients[k], per=recipe[k];
    if(!n||per===null){out[k]=null;continue}
    const delta=per*q-n.value;
    const after=n.total+delta;
    out[k]={...n,after,delta:Math.abs(delta)<1e-8?0:delta,
     estimated:n.estimated||k==='fiber'&&recipe.estimatedFiber,
     beforeGap:n.target===null?null:n.target-n.total, afterGap:n.target===null?null:n.target-after};
  }
  return out;
}
export function replay(days:DiaryDay[],points:Point[],today:string,slot:string,recipe:Option|null,q:number|null){
  const dated=new Map(points.map(p=>[p.date,p]));
  const completed=days.filter(d=>closed(d,today));
  const rows=[];
  let hits=0,extra=0;
  for(const d of completed){
    if(d.calorieGoalProvisional)continue;
    const sim=preview(readMeal(d,slot,dated.get(d.date)),recipe,q);
    if(!sim?.protein||!sim.kcal)continue;
    const {protein,kcal}=sim;
    if(protein.beforeGap===null||protein.afterGap===null||kcal.beforeGap===null||kcal.afterGap===null)continue;
    const closer=Math.max(0,protein.beforeGap)-Math.max(0,protein.afterGap)>1e-7;
    const within=kcal.afterGap>=-1e-7;
    if(kcal.beforeGap>=-1e-7&&!within)extra++;
    if(protein.beforeGap>1e-7&&protein.afterGap<=1e-7)hits++;
    rows.push({date:d.date,protein,kcal,within,fit:closer&&within});
  }
  return {closed:completed.length,rows,fit:rows.filter(r=>r.fit).length,extra,hits};
}
