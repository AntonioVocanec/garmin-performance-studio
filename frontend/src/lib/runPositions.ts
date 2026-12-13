import type {Earlier,Lap} from '../analytics/RunRepeats.svelte';
import type {Link} from '../analytics/RunTransitions.svelte';
import {median} from './runVerdict';

export type Point=30|60;
export function previousWork(work:Lap[],links:Link[],number:number){
 const prior=work.filter(r=>r.number<number);
 const easy=new Set(links.map(l=>l.easy));
 const active=prior.filter(r=>easy.has(r.number));
 const effort=prior.filter(r=>!easy.has(r.number));
 const sum=(rows:Lap[],key:'meters'|'seconds'|'rest')=>rows.reduce((s,r)=>s+(r[key]??0),0);
 const seconds=sum(effort,'seconds'),meters=sum(effort,'meters');
 const pulses=effort.flatMap(r=>r.pulse==null?[]:[r.pulse]);
 return {seconds,meters,pace:meters>0?seconds*1000/meters:null,
   pulse:pulses.length===effort.length&&pulses.length?median(pulses):null,
   count:effort.length,active:sum(active,'seconds'),rest:sum(prior,'rest'),
   last:prior.at(-1),entries:prior.map(r=>({lap:r,easy:easy.has(r.number)}))};
}

function reasons(x:Link,y:Link,now:Lap,then:Lap,point:Point){
 const issues:string[]=[];
 if(x.off>5||y.off>5)issues.push('oporavak sporiji od cilja');
 else if((x.off< -5)===(y.off< -5))issues.push('isti raspon tempa oporavka');
 if(Math.abs(x.nextOff)>5||Math.abs(y.nextOff)>5)issues.push('brza dionica izvan cilja');
 if(Math.abs(x.nextPace-y.nextPace)>5)issues.push('razlika tempa veća od 5 s/km');
 if(now.seconds<point||then.seconds<point)issues.push('dionica kraća od '+point+' s');
 if(x.nextStart==null||y.nextStart==null)issues.push('nedostaje početni puls');
 if(now.seconds>=30&&then.seconds>=30&&(x.hr30==null||y.hr30==null))issues.push('nedostaje puls na 30 s');
 if(point===60&&now.seconds>=60&&then.seconds>=60&&(x.hr60==null||y.hr60==null))issues.push('nedostaje puls na 60 s');
 return issues;
}

// A day is counted once per position and checkpoint. The sign always follows
// faster recovery minus on-target, independent of which run was opened.
export function comparePositions(links:Link[],history:Earlier[],day:string,work:Lap[],point:Point){
 const positions=links.map(x=>{
  const seen=new Set<string>();
  const records=history.filter(r=>r.day<day).map(r=>{
   const y=r.match==='same'?r.links?.find(l=>l.fast===x.fast&&l.easy===x.easy&&l.goal===x.goal&&l.easyGoal===x.easyGoal):undefined;
   const now=work[x.fast-1],then=r.work[x.fast-1];
   const issues=r.match==='different'?['drukčiji raspored']:r.match!=='same'?['nepotvrđen raspored']:
     !y||!now||!then?['nedostaje prijelaz na istom mjestu']:reasons(x,y,now,then,point);
   if(!issues.length&&seen.has(r.day))issues.push('datum već zastupljen');
   if(issues.length||!y)return {r,y,issues,pair:null};
   seen.add(r.day);
   const sign=x.off< -5?1:-1;
   const k=point===30?'hr30':'hr60';
   return {r,y,issues,pair:{day:r.day,id:r.id,delta:sign*(x[k]!-y[k]!),start:sign*(x.nextStart!-y.nextStart!),
     half:sign*(x.hr30!-y.hr30!),pace:sign*(x.nextPace-y.nextPace)}};
  });
  const pairs=records.flatMap(r=>r.pair?[r.pair]:[]);
  return {x,records,pairs,difference:pairs.length?median(pairs.map(p=>p.delta)):null};
 });
 const matched=positions.filter(p=>p.difference!=null);
 const ids=new Set(matched.flatMap(p=>p.pairs.map(row=>row.id)));
 return {positions,matched,ids:ids.size,delta:matched.length?median(matched.map(p=>p.difference!)):null};
}
