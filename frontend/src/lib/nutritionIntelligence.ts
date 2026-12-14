import {amount} from './energyBalance';
import {dailyFiber,type FiberInfo} from './fiber';
import {keys,type Key} from './mealSwap';
import type {Diary,Lot,Recipe,Nutrients,MacroInfo} from './nutritionApi';

export type Priority='all'|'stock'|'time'|Key;
export const labels={kcal:'Energija',protein:'Proteini',carbs:'Ugljikohidrati',fat:'Masti',fiber:'Vlakna'};
export const priorities={all:'Dnevni ciljevi',...labels,stock:'Zalihe sastojaka',time:'Kraća priprema'};
type Input={nutrients:Nutrients;macroInfo?:MacroInfo;fiberInfo?:FiberInfo;partial?:Partial<Record<Key,boolean>>;estimated?:boolean};
type Reading={value:number|null;partial:boolean;estimated:boolean};
type Totals=Record<Key,Reading>;
export type HistoryDay=Input & Pick<Diary,'date'|'complete'|'targets'> & {
  training:boolean|null;items:(Input & {meal:string;recipeId:string|null})[]
};

function mapKeys<T>(fn:(key:Key)=>T){
  return Object.fromEntries(keys.map(k=>[k,fn(k)])) as Record<Key,T>;
}
export function values(source:Input):Totals{
  return mapKeys(key=>{
    const raw=source.nutrients[key];
    const estimated=!!(source.estimated||('photoEstimate' in source.nutrients&&source.nutrients.photoEstimate));
    if(key==='fiber'){
      const f=dailyFiber(source.fiberInfo,raw);
      return {value:amount(f.grams),partial:source.fiberInfo?f.partial:!!source.partial?.fiber,estimated:estimated||f.estimated};
    }
    const row=source.macroInfo?.[key];
    return {value:amount(row?row.value:raw),partial:!!(row?row.partial:source.partial?.[key]),
      estimated:estimated||!!(row?.estimated||row?.reported)};
  });
}
function sum(rows:Totals[]):Totals{
  return mapKeys(k=>{
    const known=rows.filter(r=>r[k].value!=null);
    return {value:known.length?known.reduce((n,r)=>n+r[k].value!,0):null,
      partial:known.length!==rows.length||rows.some(r=>r[k].partial),estimated:rows.some(r=>r[k].estimated)};
  });
}
export function goal(d:Pick<Diary,'targets'>,k:Key){
  return amount(d.targets[k==='kcal'?'calories':k]);
}
export function context(day:Diary,remove:string,focus:Priority){
  const entries=day.entries.filter(e=>!e.plan);
  const remaining=entries.filter(e=>e.id!==remove);
  const before=entries.length?sum(entries.map(values)):values(day.recorded??day);
  const base=sum(remaining.map(values));
  const targets=mapKeys(k=>goal(day,k));
  const eligible=keys.filter(k=>!!targets[k]&&(!remaining.length||base[k].value!=null&&!base[k].partial));
  return {entries,remaining,base,before,targets,focus,eligible};
}
type Context=ReturnType<typeof context>;
function recipeTotals(r:Recipe){
  return values({...r.nutritionPerPortion,nutrients:r.nutritionPerPortion?.nutrients??r.perPortion});
}
function multiply(portion:Totals,q:number){
  return mapKeys(k=>({...portion[k],value:portion[k].value==null?null:portion[k].value!*q}));
}
export function scaled(r:Recipe,q:number){return multiply(recipeTotals(r),q)}
function simulate(c:Context,portion:Totals,q:number){
  const added=multiply(portion,q);
  return c.remaining.length?sum([c.base,added]):added;
}
export function project(c:Context,r:Recipe,q:number){
  return simulate(c,recipeTotals(r),q);
}
function distance(c:Context,totals:Totals,fields:Key[]){
  return fields.reduce((loss,k)=>{
    const ratio=(totals[k].value??0)/c.targets[k]!;
    const weight=k===c.focus?5:k==='kcal'?2:1;
    return loss+weight*(k==='fiber'?Math.max(0,1-ratio):Math.abs(1-ratio));
  },0);
}
// Both alternatives use the same set of known values. No benefit for missing rows.
export function portionChoice(c:Context,r:Recipe){
  const portion=recipeTotals(r);
  const fields=c.eligible.filter(k=>portion[k].value!=null&&!portion[k].partial);
  const prior=distance(c,c.base,fields);
  const focusMissing=keys.some(k=>k===c.focus&&!fields.includes(k));
  let best=1,loss=Infinity;
  for(let n=1;n<=12;n++){
    const q=n/4, score=distance(c,simulate(c,portion,q),fields);
    if(score<loss-1e-8||Math.abs(score-loss)<1e-8&&Math.abs(q-1)<Math.abs(best-1)){
      best=q;loss=score;
    }
  }
  const reason=focusMissing?'Za odabrani prioritet nedostaje cilj ili potpun podatak.':
    !fields.length?'Nema usporedivih ciljeva.':
    prior-loss<=1e-8?'Nijedna porcija ne smanjuje odstupanje od ciljeva u preostalom dnevniku.':'';
  return {best:reason?null:best,fields,reason};
}

export function ingredients(r:Recipe,q:number,lots:Lot[]|null){
  type Part={name:string;unit:string;quantity:number;available:number|null;optional:boolean};
  const parts=new Map<string,Part>();
  if(!r.cookingIngredients?.length||r.cookingIngredients.length!==r.ingredients.length||!(Number(r.portions)>0))return [];
  for(const [i,p] of r.cookingIngredients.entries()){
    const food=r.ingredients[i].foodId;
    const id=JSON.stringify([food,p.unit,p.optional]);
    const records=lots?.filter(l=>l.food_id===food&&!l.batch_id&&l.unit===p.unit);
    const available=records?.length&&records.every(l=>amount(l.availableQuantity)!=null)?
      records.reduce((n,l)=>n+Number(l.availableQuantity),0):null;
    const row=parts.get(id)??{name:p.nameHr||p.name,unit:p.unit,quantity:0,optional:p.optional,available};
    row.quantity+=Number(p.quantity)*q/Number(r.portions);
    parts.set(id,row);
  }
  return [...parts.values()];
}
export function covered(r:Recipe,q:number,lots:Lot[]|null){
  const items=ingredients(r,q,lots).filter(p=>!p.optional);
  const ready=items.filter(p=>p.available!=null&&p.available+1e-8>=p.quantity).length;
  return {ready,total:items.length,ratio:items.length?ready/items.length:null};
}
export function ranked(c:Context,recipes:Recipe[],lots:Lot[]|null,auto:boolean){
  return recipes.map(recipe=>{
    const option=portionChoice(c,recipe);
    const q=auto&&option.best!=null?option.best:1;
    const after=project(c,recipe,q);
    const stock=covered(recipe,q,lots);
    const first=c.focus==='stock'?-(stock.ratio??-1):c.focus==='time'?(recipe.minutes??Infinity):
      keys.some(k=>c.focus===k&&!option.fields.includes(k))?1:0;
    const loss=distance(c,after,option.fields);
    return {recipe,q,option,first,loss,stock,added:scaled(recipe,q)};
  }).sort((a,b)=>a.first-b.first||Number(auto&&a.option.best===null)-Number(auto&&b.option.best===null)
    ||b.option.fields.length-a.option.fields.length||a.loss-b.loss||a.recipe.name.localeCompare(b.recipe.name,'hr'));
}

export function contributors(c:Context,k:Key){
  return c.entries.map(e=>({entry:e,metric:values(e)[k]})).filter(x=>x.metric.value!=null)
    .sort((a,b)=>b.metric.value!-a.metric.value!);
}

export function patterns(rows:HistoryDay[],k:Key,omit=''){
  const confirmed=rows.filter(d=>d.complete);
  const comparable=confirmed.flatMap(d=>{
    const target=goal(d,k),v=values(d)[k];
    if(!target||v.value==null||v.partial)return [];
    return [{...d,delta:v.value-target,estimated:v.estimated}];
  });
  const retained=comparable.filter(d=>d.date!==omit);
  const low=retained.filter(d=>d.delta< -1e-6);
  const typical=(days:typeof retained)=>days.length?days.reduce((a,d)=>a+d.delta,0)/days.length:null;
  const near=retained.filter(d=>d.items.length).sort((a,b)=>Math.abs(a.delta/goal(a,k)!)-Math.abs(b.delta/goal(b,k)!)).slice(0,3);
  const recipeIds=[...new Set(near.flatMap(d=>d.items.map(i=>i.recipeId).filter(Boolean)))];
  const meals=[...new Set(retained.flatMap(d=>d.items.map(i=>i.meal)))];
  const byMeal=meals.map(meal=>{
    function average(days:typeof low){
      if(!days.length)return null;
      let total=0;
      for(const d of days){
        for(const row of d.items.filter(i=>i.meal===meal)){
          const metric=values(row)[k];
          if(metric.value==null||metric.partial)return null;
          total+=metric.value;
        }
      }
      return total/days.length;
    }
    return {meal,low:average(low),other:average(retained.filter(d=>!low.includes(d)))};
  });
  const group=(training:boolean|null)=>{
    const days=retained.filter(d=>d.training===training);
    return {count:days.length,below:days.filter(d=>d.delta< -1e-6).length,mean:typical(days)};
  };
  return {confirmed,comparable,retained,low,byMeal,near,recipeIds,active:group(true),rest:group(false),unknown:group(null),
    mean:typical(retained),original:typical(comparable),estimates:retained.filter(d=>d.estimated).length};
}
