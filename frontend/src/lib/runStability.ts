import type {Link} from '../analytics/RunTransitions.svelte';
import type {Lap} from '../analytics/RunRepeats.svelte';
import type {Group,Run,Food} from './trainingFuel';
import {median} from './runVerdict';
import {previousWork,type Point} from './runPositions';

// Check whether a difference survives omission of each independent observation.
// Removing the most distant value is included explicitly, including ties by input order.
export function sensitivity(values:number[],estimate:(rows:number[])=>number=median){
 if(values.length<3)return null;
 const center=estimate(values);
 const middle=median(values);
 const omit=values.map((_,i)=>estimate(values.filter((_,j)=>i!==j)));
 const distances=values.map(v=>Math.abs(v-middle));
 return {center,min:Math.min(...omit),max:Math.max(...omit),
   trimmed:omit[distances.indexOf(Math.max(...distances))],
   changes:Math.min(center,...omit)<0&&Math.max(center,...omit)>0};
}

export function recoveryTest(rows:Link[],work:Lap[],all:Link[],point:Point){
 const mark=point===30?'hr30':'hr60';
 const half=Math.floor(rows.length/2);
 const prepared=rows.flatMap((x,i)=>{
   const lap=work[x.fast-1];
   if(!lap||lap.seconds<point||x.nextStart==null||x[mark]==null||x.off>5)return [];
   const prior=previousWork(work,all,x.fast);
   return [{i,fast:x.off< -5,start:x.nextStart,end:x[mark]!,rise:x[mark]!-x.nextStart,
     seconds:prior.seconds,meters:prior.meters}];
 });
 type Sample=typeof prepared;
 function compare(sample:Sample){
   const a=sample.filter(x=>x.fast),b=sample.filter(x=>!x.fast);
   if(!a.length||!b.length)return null;
   const difference=(key:'start'|'end'|'rise'|'seconds')=>median(a.map(r=>r[key]))-median(b.map(r=>r[key]));
   return {a:a.length,b:b.length,start:difference('start'),end:difference('end'),rise:difference('rise'),
     work:difference('seconds')};
 }
 const total=compare(prepared);
 const early=compare(prepared.filter(x=>x.i<half));
 const late=compare(prepared.filter(x=>x.i>=rows.length-half));
 const similar=prepared.filter(x=>prepared.some(y=>x.fast!==y.fast&&x.seconds>0&&x.meters>0&&
   Math.abs(x.seconds-y.seconds)<=.1*Math.max(x.seconds,y.seconds)&&
   Math.abs(x.meters-y.meters)<=.1*Math.max(x.meters,y.meters)));
 const reduced=prepared.map(x=>compare(prepared.filter(y=>x!==y)));
 const center=prepared.length?median(prepared.map(x=>x.end)):0;
 const extreme=prepared.slice().sort((x,y)=>Math.abs(y.end-center)-Math.abs(x.end-center))[0];
 const trimmed=compare(prepared.filter(x=>x!==extreme));
 const valid=reduced.flatMap(x=>x?[x.end]:[]);
 const matched=compare(similar);
 const estimates=[early,late,matched,...reduced].flatMap(x=>x?[x.end]:[]);
 const unstable=!!total&&Math.min(total.end,...estimates)<0&&Math.max(total.end,...estimates)>0;
 const tied=!!total&&estimates.some(v=>(v===0)!==(total.end===0));
 return {total,early,late,matched,trimmed,unstable,tied,half,
   missing:rows.filter(x=>x.off<=5).length-prepared.length,
   fragile:valid.length!==prepared.length,
   range:valid.length?[Math.min(...valid),Math.max(...valid)]:null};
}

export function completeIntake(food:Food,key:'carbs'|'kcal'){
 const metric=food.metrics[key];
 const value=metric?.recorded??metric;
 if(!food.complete||!food.entryCount||value?.value==null||value.estimated||value.covered!==food.entryCount)return null;
 return Number.isFinite(Number(value.value))?Number(value.value):null;
}

export type LoadWindow={hours:number;count:number|null;load:number|null};

// Preserve the whole-run estimator. Every date has one vote, even on double days.
export function dayTest(group:Group|undefined,run:Run,current:Food){
 const intent=run.plan?.intent;
 if(!group||group.current==null||!intent||intent==='undecided')return null;
 const pace=group.metric==='paceSecondsPerKm';
 const aggregate=(a:number[])=>pace?median(a):a.reduce((s,v)=>s+v,0)/a.length;
 const dates=new Map<string,{values:number[];complete:boolean;grams:number|null}>();
 for(const {run:r,food,conditions} of group.references){
   const value=pace?r.paceSecondsPerKm:r.avgHeartRate;
   if(value==null||r.date>=run.date||r.id===run.id||r.plan?.intent!==intent||r.type!==run.type||
      (run.type==='treadmill_running'&&conditions?.status!=='confirmed'))continue;
   const d=dates.get(r.date)??{values:[],complete:true,grams:completeIntake(food,'carbs')};
   d.values.push(group.current-value);
   d.complete=d.complete&&food.date<current.date&&completeIntake(food,'carbs')!=null;
   dates.set(r.date,d);
 }
 const rows=[...dates.values()];
 const full=rows.filter(r=>r.complete).map(r=>aggregate(r.values));
 const all=rows.map(r=>aggregate(r.values));
 const check=sensitivity(all,aggregate);
 const strict=completeIntake(current,'carbs')!=null?sensitivity(full,aggregate):null;
 const estimates=[check,strict].flatMap(c=>c?[c.min,c.center,c.max]:[]);
 const conflict=estimates.some(v=>v<0)&&estimates.some(v=>v>0);
 const tied=!conflict&&estimates.includes(0)&&estimates.some(v=>v!==0);
 const history=rows.filter(r=>r.complete&&r.grams!=null).sort((a,b)=>a.grams!-b.grams!);
 // Stable separation of the lower and upper intake thirds, descriptive only.
 const k=Math.floor(history.length/3);
 const pattern=(()=>{
   if(k<3)return null;
   const lower=history[k-1].grams!,upper=history[history.length-k].grams!;
   if(lower>=upper)return null;
   const a=history.filter(r=>r.grams!<=lower).map(r=>aggregate(r.values));
   const b=history.filter(r=>r.grams!>=upper).map(r=>aggregate(r.values));
   const diff=median(b)-median(a);
   const threshold=group.threshold;
   if(!Number.isFinite(threshold)||Math.abs(diff)<threshold)return null;
   const holds=(x:number)=>Math.sign(x)===Math.sign(diff)&&Math.abs(x)>=threshold;
   if(!a.every((_,i)=>holds(median(b)-median(a.filter((_,j)=>i!==j))))||
      !b.every((_,i)=>holds(median(b.filter((_,j)=>i!==j))-median(a))))return null;
   return {lower,upper,diff,n:a.length,m:b.length};
 })();
 return {check,strict,conflict,tied,pattern,n:all.length,full:full.length,unit:pace?'s/km':'bpm'};
}
