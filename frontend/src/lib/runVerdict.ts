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
function join(day:string,lap:Lap|undefined,food:Fuel,key:'grams'|'two'){
 const grams=food[key];
 if(grams==null||!lap||lap.startHR==null||lap.hr30==null||lap.hr60==null||!Number.isFinite(lap.pace))return null;
 return {day,grams,start:lap.startHR,half:lap.hr30,minute:lap.hr60,pace:lap.pace,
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
 const now=join(day,lap,food,key);
 const included:Joined[]=[],omitted:{day:string;reason:string}[]=[];
 const seen=new Set<string>();
 for(const item of history){
   if(item.day>=day)continue;
   const candidate=item.work[lap.number-1];
   const valid=item.match==='same'&&candidate?.number===lap.number;
   const row=valid?join(item.day,candidate,item.food,key):null;
   if(row&&!seen.has(item.day)){included.push(row);seen.add(item.day);continue}
   const missing:string[]=[];
   if(!valid)missing.push(item.match==='different'?'drukčiji raspored':'nepotvrđen raspored');
   else{
     if(item.food[key]==null)missing.push(two?'nedostaje jedan ili oba dnevnika':'nepotpun dnevnik UH');
     if(candidate.startHR==null||candidate.hr30==null||candidate.hr60==null)missing.push('nedostaje puls');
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
 return {included,omitted,now,groups,reference:included.length>=3?summary(included):null};
}

export function mainTask(series:Series){
 const links=transitionSets(series.links??[]).sort((a,b)=>b.length-a.length);
 const focus=links[0];
 const fast=focus?.[0];
 const task=fast?series.work.filter(r=>r.target===fast.goal&&r.planned===fast.length&&r.unit===fast.unit):[];
 const targeted=series.work.filter(r=>r.target!=null);
 const chosen=task.length?task:targeted;
 const hits=chosen.filter(x=>Math.abs(x.pace-x.target!)<=5).length;
 const trend=series.trends.find(x=>x.numbers[0]===chosen[0]?.number);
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
