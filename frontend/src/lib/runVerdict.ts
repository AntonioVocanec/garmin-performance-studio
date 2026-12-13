import type {Earlier,Fuel,Lap,Series} from '../analytics/RunRepeats.svelte';
import type {Link} from '../analytics/RunTransitions.svelte';
import {numberText as fmt} from './analyticsApi';

export type Mark='nextStart'|'hr30'|'hr60';
export const marks:Mark[]=['nextStart','hr30','hr60'];
export function median(values:number[]){
 const a=[...values].sort((a,b)=>a-b);
 return (a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2;
}
export function signed(n:number|null,places=2){
 return n==null?'—':(n>0?'+':'')+fmt(n,places);
}
export function transitionSets(links:Link[]){
 const map=new Map<string,Link[]>();
 for(const x of links){
  const key=JSON.stringify([x.goal,x.length,x.unit,x.easyGoal,x.easyLength,x.easyUnit]);
  if(!map.has(key))map.set(key,[]);
  map.get(key)!.push(x);
 }
 return [...map.values()];
}
export function gap(a:Link[],b:Link[],k:Mark){
 if(!a.length||!b.length||[...a,...b].some(x=>x[k]==null))return null;
 return median(a.map(x=>x[k]!))-median(b.map(x=>x[k]!));
}
export function order(rows:Link[]){
 const n=Math.floor(rows.length/2);
 const first=rows.slice(0,n),last=rows.slice(rows.length-n);
 const earlier=rows.filter(x=>x.off< -5),target=rows.filter(x=>Math.abs(x.off)<=5);
 const paired=rows.filter(x=>x.nextStart!=null&&x.hr60!=null).map(x=>x.hr60!-x.nextStart!);
 const byTime=marks.map(k=>n>=2?gap(last,first,k):null);
 const byPace=marks.map(k=>gap(earlier,target,k));
 return {n,byTime,byPace,paired:paired.length?median(paired):null,count:paired.length,
   earlyOnly:target.length>0&&target.every(x=>first.includes(x)),fastCount:earlier.length,goalCount:target.length};
}

type Joined={day:string;grams:number;start:number;half:number;minute:number;pace:number;hit:boolean|null;drop:number|null};
function join(day:string,lap:Lap|undefined,food:Fuel,key:'grams'|'two',short:boolean){
 const grams=food[key];
 const final=short?lap?.hr30:lap?.hr60;
 if(grams==null||!lap||lap.startHR==null||lap.hr30==null||final==null||!Number.isFinite(lap.pace))return null;
 return {day,grams,start:lap.startHR,half:lap.hr30,minute:final,pace:lap.pace,
   drop:lap.drop,hit:lap.target==null?null:Math.abs(lap.pace-lap.target)<=5};
}
function summary(rows:Joined[]){
 const med=(key:'grams'|'start'|'half'|'minute'|'pace')=>median(rows.map(r=>r[key]));
 return {n:rows.length,grams:med('grams'),start:med('start'),half:med('half'),minute:med('minute'),pace:med('pace'),
   hit:rows.every(r=>r.hit!=null)?rows.filter(r=>r.hit).length:null,
   drop:rows.every(r=>r.drop!=null)?median(rows.map(r=>r.drop!)):null};
}
export function intersection(history:Earlier[],lap:Lap,food:Fuel,day:string,two:boolean){
 const key=two?'two':'grams';
 const short=lap.seconds<60;
 const now=join(day,lap,food,key,short);
 const diaries=new Map<string,string[]>(),matched=new Set<string>(),logged=new Set<string>(),measured=new Set<string>();
 const included:Joined[]=[],omitted:{day:string;reason:string}[]=[];
 const seen=new Set<string>();
 for(const item of history){
   if(item.day>=day)continue;
   const candidate=item.work[lap.number-1];
   const valid=item.match==='same'&&candidate?.number===lap.number;
   const row=valid?join(item.day,candidate,item.food,key,short):null;
   if(valid){
     matched.add(item.day);
     if(item.food[key]!=null)logged.add(item.day);
     if(candidate.startHR!=null&&candidate.hr30!=null&&(short||candidate.hr60!=null)&&Number.isFinite(candidate.pace)){
       measured.add(item.day);
       if(item.food[key]==null)diaries.set(item.day,missingDiaries(item.food,two));
     }
   }
   if(row&&!seen.has(item.day)){included.push(row);seen.add(item.day);continue}
   const missing:string[]=[];
   if(!valid)missing.push(item.match==='different'?'drukčiji raspored':'nepotvrđen raspored');
   else{
     if(item.food[key]==null)missing.push(two?'nedostaje jedan ili oba dnevnika':'nepotpun dnevnik UH');
     if(candidate.startHR==null||candidate.hr30==null||(!short&&candidate.hr60==null))missing.push(candidate.seconds<(short?30:60)?'prekratka dionica':'nedostaje puls');
     if(!Number.isFinite(candidate.pace))missing.push('nedostaje tempo');
   }
   omitted.push({day:item.day,reason:missing.join(' · ')||'datum već zastupljen'});
 }
 const sorted=[...included].sort((a,b)=>a.grams-b.grams);
 // Thirds by intake only. Never separate equal totals or select by performance.
 const third=Math.floor(sorted.length/3);
 const groups=[];
 if(third>=3){
   const low=sorted[third-1].grams,high=sorted[sorted.length-third].grams;
   const parts=[sorted.filter(r=>r.grams<=low),sorted.filter(r=>r.grams>low&&r.grams<high),sorted.filter(r=>r.grams>=high)];
   if(parts.every(part=>part.length>=3))groups.push(...parts.map(summary));
 }
 const missing=[...new Set([...diaries].filter(([d])=>!seen.has(d)).flatMap(([,days])=>days))];
 return {included,omitted,now,groups,short,missing,matched:matched.size,logged:logged.size,measured:measured.size,reference:included.length>=3?summary(included):null};
}

export function taskChoices(series:Series){
 const choices:{numbers:number[]}[]=[...series.trends];
 const covered=new Set(choices.flatMap(t=>t.numbers));
 const additional=new Map<string,number[]>();
 for(const lap of series.work){
  if(covered.has(lap.number)||!lap.planned||!lap.unit)continue;
  const key=JSON.stringify([lap.unit,lap.planned,lap.target]);
  const numbers=additional.get(key)??[];
  numbers.push(lap.number);additional.set(key,numbers);
 }
 return choices.concat([...additional.values()].map(numbers=>({numbers})));
}

export function mainTask(series:Series,group=-1){
 const links=transitionSets(series.links??[]).sort((a,b)=>b.length-a.length);
 const options=taskChoices(series);
 const selected=options[group]??(!links.length&&options.length>1?options[0]:undefined);
 const focus=selected?links.find(set=>selected.numbers.includes(set[0].fast)):links[0];
 const fast=focus?.[0];
 const task=fast?series.work.filter(r=>r.target===fast.goal&&r.planned===fast.length&&r.unit===fast.unit):[];
 const targeted=series.work.filter(r=>r.target!=null);
 const chosen=selected?targeted.filter(r=>selected.numbers.includes(r.number)):task.length?task:targeted;
 const hits=chosen.filter(x=>Math.abs(x.pace-x.target!)<=5).length;
 const trend=series.trends[group]??series.trends.find(x=>x.numbers[0]===chosen[0]?.number);
 const pattern=trend?.pattern;
 const run=pattern?.streaks.filter(x=>x.count>=2).sort((a,b)=>b.count-a.count)[0];
 return {focus,sets:links.length,chosen,hits,run,pattern,fast:!!task.length};
}

export const issue:Record<string,string>={
 limited:'Privremeno ograničenje broja zahtjeva.',busy:'Usluga trenutačno nije dostupna.',
 timeout:'Isteklo je vrijeme čekanja odgovora.',identity:'Zapis pripada drugom treningu.',
 missing:'Nema upotrebljivih mjerenja ili zapisa.',mismatch:'Plan odstupa od zapisa sa sata.',
 partial:'Zapis nije potpun.',stale:'Dostupan je samo zastarjeli zapis.',
 unavailable:'Izvor nije dostupan.',skipped:'Dohvat je preskočen zbog različitog rasporeda.'
};

// Each earlier date contributes at most once to the same transition.
// Orient all deltas fast recovery minus on-target, regardless of which day was fast.
export function positionPairs(links:Link[],history:Earlier[],day:string,work:Lap[]){
 return links.flatMap(x=>{
  const seconds=work[x.fast-1]?.seconds;
  const checkpoint=seconds<60?'hr30':'hr60';
  if(seconds<30||x[checkpoint]==null||x.nextStart==null||x.hr30==null||Math.abs(x.nextOff)>5||x.off>5)return [];
  const seen=new Set<string>();
  const pairs=history.flatMap(r=>{
   if(r.day>=day||seen.has(r.day)||r.match!=='same')return [];
   const y=r.links?.find(l=>l.fast===x.fast&&l.easy===x.easy&&l.goal===x.goal&&l.easyGoal===x.easyGoal);
   if(!y||y.nextStart==null||y.hr30==null||y[checkpoint]==null||y.off>5||Math.abs(y.nextOff)>5||
     Math.abs(x.nextPace-y.nextPace)>5||(x.off< -5)===(y.off< -5))return [];
   seen.add(r.day);
   const sign=x.off< -5?1:-1;
   return [{day:r.day,delta:sign*(x[checkpoint]!-y[checkpoint]!),start:sign*(x.nextStart!-y.nextStart),
     half:sign*(x.hr30!-y.hr30),pace:sign*(x.nextPace-y.nextPace)}];
  });
  return pairs.length?[{easy:x.easy,fast:x.fast,second:checkpoint==='hr30'?30:60,pairs,
    difference:median(pairs.map(p=>p.delta))}]:[];
 });
}
export function missingDiaries(food:Fuel,two:boolean){
 if((two?food.two:food.grams)!=null)return [];
 return [food.grams==null?food.day:null,two&&food.secondGrams==null?food.secondDay:null].filter((x):x is string=>!!x);
}
