import type {SharedConditions} from '../analytics/RunConditions.svelte';
import {numberText as fmt} from './analyticsApi';

export type MealTotal={carbs:number|null;kcal:number|null;estimated:boolean;entries:number};
export type FoodDay=MealTotal & {date:string;complete:boolean;meals:Record<string,MealTotal>};
export type SectionChoice={offset:number;length?:number;batch:number;unknown:boolean};
export type SectionInfo={
  partial:boolean;failedRuns:number;
  offsetMeters:number;lengthMeters:number;endMeters:number;measuredRuns:number;sameRouteRuns:number;
  similarProfileRuns:number;eligibleRuns:number;loadedRuns:number;pendingRuns:number;batchSize:number;
  batch:number;nextBatch:number|null;retryBatch:number|null;allowUnknown:boolean
};
export type SectionResult={
  roleConfirmed?:boolean|null;
  weather?:{head:number|null;temp:number|null}|null;
  totalMeters:number|null;coverage:number|null;pulseCoverage:number|null;movingPace:number|null;
  stoppedSeconds:number|null;profile:number[]|null;sameRoute:boolean|null;similarProfile:boolean|null;
  routeCoverage:number|null
};
export type EvidenceRun={
  section?:SectionResult;
  id:string;date:string;name:string;type:string;intent:string;planStatus:string;
  distanceMeters:number|null;elevationGain:number|null;paceSecondsPerKm:number|null;avgHeartRate:number|null;
  rpe:number|null;feel:number|null;sleepSeconds:number|null;load:number|null;hrv:number|null;restingHeartRate:number|null;
  retained:string[];reason:string|null;food:[FoodDay,FoodDay]
};
export type EvidenceReport={ok:true;section?:SectionInfo;day:string;days:number;start:string;end:string;anchor:EvidenceRun;candidates:EvidenceRun[];
  nextPlan?:{date:string;distanceKm:number;intent:string}|null};
export type EvidenceFilters={
  sectionRoute?:boolean;
  metric:string; // avgHeartRate or paceSecondsPerKm
  exposure:1|2;
  meal:string; // 'all' for whole days, else meal code
  sleep:boolean;load:boolean;energy:boolean;weather:boolean;profile:boolean;allowUnknown:boolean;
};
export const initialFilters:EvidenceFilters={metric:'avgHeartRate',exposure:1,meal:'all',
  sleep:true,load:true,energy:false,weather:false,profile:false,allowUnknown:false};
export type EvidenceRow={
  run:EvidenceRun; carbs:number|null; kcal:number|null; // selected exposure carbs, whole exposure energy
  reason:string|null; // Croatian exclusion reason; null = included
  conditions?:SharedConditions;
  reasons?:string[];
};
export type EvidencePair={lower:EvidenceRow;higher:EvidenceRow;delta:number;carbGap:number}; // lower intake result minus higher
export type EvidenceResult={
  anchor:EvidenceRow;
  rows:EvidenceRow[]; // all candidates with their first rejection (relative to anchor), descending
  included:EvidenceRow[]; // one run per accepted previous date
  rejected:{reason:string;count:number}[]; // counts across rows
  meals:{key:string;current:number|null;reference:number|null;count:number}[]; // whole meal medians on included dates
  carbs:number|null; kcal:number|null; // medians of selected intake, whole energy in included
  delta:number|null; // anchor minus included median for selected performance, bpm or s/km
  pairs:EvidencePair[]; // historical only; lower intake minus higher
  pairMedian:number|null;
  pairDirection:'higher'|'lower'|null; // AFTER LESS carbs
  consistent:number; // largest count of meaningful differences in same direction
  pairSpan:number; // days
  pairRejected:{reason:string;count:number}[]; // all possible combinations between structurally matched dates with diaries
  pairExamples:{first:string;second:string;reason:string}[];
  pairCandidates:number; // number of dates before pairing
  weatherCandidates:EvidenceRun[]; // structurally eligible runs
  context:{label:string;current:number;reference:number;unit:string;count:number}[];
  explanation:string; // short result
  next:string; // practical next step
};


const reasonLabels:Record<string,string>={
  subtype:'Druga vrsta trčanja',treadmillOff:'Usporedba na traci nije uključena',
  treadmillUnknown:'Nepoznati uvjeti na traci',treadmillDifferent:'Različiti uvjeti na traci',
  missingMeasurement:'Nedostaje mjerenje aktivnosti',distance:'Razlika udaljenosti veća od 10 %',
  ascent:'Razlika uspona veća od 20 m',purpose:'Druga namjena treninga',
  unknownPurpose:'Nepotvrđena namjena treninga',
  sectionRole:'Različita namjena dionice',duplicateDate:'Datum već uključen',
  sectionIndoor:'Dionice su dostupne samo za trčanje na otvorenom',
  sectionShort:'Trčanje završava prije kraja dionice',sectionMissing:'Nema valjanog zapisa dionice',
  sectionCoverage:'Nedovoljno pokrivena udaljenost ili vrijeme',sectionPulse:'Nepotpun puls na dionici',
  sectionAltitude:'Nedostaje visinski zapis dionice',sectionAnchor:'Nedostaje valjana odabrana dionica',
  sectionPending:'Dionica još nije učitana'
};
export function middle(values:number[]){
  const sorted=[...values].sort((a,b)=>a-b);
  return sorted.length? (sorted[Math.floor((sorted.length-1)/2)]+sorted[Math.floor(sorted.length/2)])/2:null;
}
// Display rule, not a physiological threshold. Both tests matter near zero.
export function distinctCarbs(a:number,b:number){
  return Math.abs(a-b)+1e-8>=Math.max(5,0.1*(a+b)/2);
}
export function intake(run:EvidenceRun,filters:EvidenceFilters){
  const days=run.food.slice(0,filters.exposure);
  const kcal=days.length===filters.exposure&&days.every(d=>d?.complete&&d.entries>0&&d.kcal!=null&&!d.estimated)
    ?days.reduce((sum,d)=>sum+d.kcal!,0):null;
  let carbs=0,reason:string|null=null;
  for(let i=0;i<filters.exposure;i++){
    const food=run.food[i];
    const label=i===0?'Dan prije':'Dva dana prije';
    const part=filters.meal==='all'?food:food?.meals[filters.meal];
    if(!food?.entries)reason=label+' · nema unosa';
    else if(!food.complete)reason=label+' · nepotvrđen dnevnik';
    else if(!part?.entries)reason=label+' · obrok nije zabilježen';
    else if(part.carbs==null)reason=label+' · nedostaju UH';
    else if(part.estimated)reason=label+' · procijenjen unos';
    if(reason || part?.carbs==null)return {carbs:null,kcal,reason:reason??'Nepotpun unos'};
    carbs+=part.carbs;
  }
  return {carbs,kcal,reason};
}
export function structuralReason(run:EvidenceRun,unknown:boolean){
  if(!run.reason || (run.reason==='unknownPurpose' && unknown))return null;
  return reasonLabels[run.reason]??'Neusporedivo trčanje';
}
function observation(run:EvidenceRun,metric:string){
  return metric==='avgHeartRate'?run.avgHeartRate:run.paceSecondsPerKm;
}
const absent=(x:number|null|undefined)=>x==null||!Number.isFinite(x);
// Stops count on the active timer. A pace difference must also be present
// while moving before a section can contribute to a directional finding.
export function movingConfirms(delta:number,current?:number|null,reference?:number|null){
  return current!=null&&reference!=null&&Number.isFinite(current)&&Number.isFinite(reference)&&
    (current-reference)*Math.sign(delta)>=5-1e-8;
}
const within=(a:number,b:number,fraction:number)=>Math.abs(a-b)<=fraction*(a+b)/2+1e-8;
export function matchingReason(a:EvidenceRow,b:EvidenceRow,f:EvidenceFilters){
  return matchReasons(a,b,f)[0]??null;
}

// The first reason drives the counts. Keep all other independently observable failures.
export function matchReasons(a:EvidenceRow,b:EvidenceRow,f:EvidenceFilters){
  const x=a.run,y=b.run;
  const reasons:string[]=[];
  if(x.type!==y.type)reasons.push(reasonLabels.subtype);
  if(x.intent!=='undecided'&&y.intent!=='undecided'&&x.intent!==y.intent)reasons.push(reasonLabels.purpose);
  if(x.distanceMeters==null||y.distanceMeters==null||x.paceSecondsPerKm==null||y.paceSecondsPerKm==null||
    x.avgHeartRate==null||y.avgHeartRate==null)reasons.push(reasonLabels.missingMeasurement);
  if(x.distanceMeters!=null&&y.distanceMeters!=null&&Math.abs(x.distanceMeters-y.distanceMeters)>x.distanceMeters*.1+1e-8)
    reasons.push(reasonLabels.distance);
  if(x.type!=='treadmill_running'){
    if(x.elevationGain==null||y.elevationGain==null)reasons.push('Nepoznat uspon');
    else if(Math.abs(x.elevationGain-y.elevationGain)>20)reasons.push(reasonLabels.ascent);
  }
  if(f.sectionRoute&&y.section&&y.section.sameRoute!==true)
    reasons.push(y.section.sameRoute===false?'Druga trasa dionice':'Trasa dionice nije potvrđena');
  if(f.sleep){
    if(x.sleepSeconds==null||y.sleepSeconds==null)reasons.push('Nepoznato trajanje sna');
    else if(x.retained.includes('sleepSeconds')||y.retained.includes('sleepSeconds'))reasons.push('San iz ranijeg očitanja');
    else if(Math.abs(x.sleepSeconds-y.sleepSeconds)>3600)reasons.push('Razlika sna veća od 1 h');
  }
  if(f.load){
    if(x.load==null||y.load==null)reasons.push('Nepoznato prethodno opterećenje');
    else if(!within(x.load,y.load,.2))reasons.push('Razlika opterećenja veća od 20 %');
  }
  if(f.energy){
    if(a.kcal==null||b.kcal==null)reasons.push('Nepotpuna ili procijenjena energija');
    else if(!within(a.kcal,b.kcal,.1))reasons.push('Razlika energije veća od 10 %');
  }
  if(f.weather){
    const c=a.conditions,d=b.conditions;
    if(!c||!d)reasons.push('Uvjeti nisu učitani');
    else if([c.temp,d.temp,c.head,d.head,c.cross,d.cross].some(absent))reasons.push('Nepotpuni uvjeti na ruti');
    else{
      if(Math.abs(c.temp!-d.temp!)>3)reasons.push('Razlika temperature veća od 3 °C');
      if(c.halfWind && d.halfWind && c.halfWind.some((v,i)=>Math.abs(v-d.halfWind![i])>3))
        reasons.push('Razlika vjetra po polovicama veća od 3 km/h');
      if(Math.abs(c.head!-d.head!)>3||Math.abs(c.cross!-d.cross!)>3)reasons.push('Razlika vjetra veća od 3 km/h');
    }
  }
  if(f.profile){
    const first=x.section?x.section.profile:a.conditions?.profile,second=y.section?y.section.profile:b.conditions?.profile;
    if(first?.length!==4||second?.length!==4||[...first,...second].some(absent))reasons.push('Nedostaje profil staze');
    else if(first.some((n,i)=>Math.abs(n-second[i])>1+1e-8))reasons.push('Različit profil staze');
  }
  if(f.metric==='avgHeartRate'){
    if(x.paceSecondsPerKm!=null&&y.paceSecondsPerKm!=null&&Math.abs(x.paceSecondsPerKm-y.paceSecondsPerKm)>10)
      reasons.push('Razlika tempa veća od 10 s/km');
    if(x.section||y.section){
      const m=x.section?.movingPace,n=y.section?.movingPace;
      if(m==null||n==null||!Number.isFinite(m)||!Number.isFinite(n))reasons.push('Nedostaje tempo u kretanju na dionici');
      else if(Math.abs(m-n)>10+1e-8)reasons.push('Razlika tempa u kretanju veća od 10 s/km');
    }
  }else if(x.avgHeartRate!=null&&y.avgHeartRate!=null&&Math.abs(x.avgHeartRate-y.avgHeartRate)>5)
    reasons.push('Razlika pulsa veća od 5 bpm');
  return reasons;
}
function summarize(reasons:string[]){
  const counts=new Map<string,number>();
  for(const reason of reasons)counts.set(reason,(counts.get(reason)??0)+1);
  return Array.from(counts,([reason,count])=>({reason,count})).sort((a,b)=>b.count-a.count);
}
function historicPairs(pool:EvidenceRow[],f:EvidenceFilters){
  const rejected:string[]=[],used=new Set<string>(),pairs:EvidencePair[]=[];
  const pairExamples:EvidenceResult['pairExamples']=[];
  const usedFood=new Set<string>();
  // Earlier evidence must not depend on today's result. Pair chronologically,
  // nearest eligible predecessor first, without optimizing for effect size.
  const sorted=[...pool].sort((a,b)=>a.run.date.localeCompare(b.run.date)||a.run.id.localeCompare(b.run.id));
  const distinct=new Map(sorted.map(row=>[row.run.date,row]));
  const rows=Array.from(distinct.values());
  for(const [i,current] of rows.entries()){
    for(let j=i-1;j>=0;j--){
      const prior=rows[j];
      const food=[current,prior].flatMap(row=>row.run.food.slice(0,f.exposure).map(d=>d.date));
      const reason=Date.parse(current.run.date)-Date.parse(prior.run.date)>7*86400000?'Razmak veći od 7 dana':
        new Set(food).size<food.length?'Dnevnici se preklapaju':
        matchingReason(current,prior,f) ??
        (!distinctCarbs(current.carbs!,prior.carbs!)?'Premala razlika UH':
          food.some(day=>usedFood.has(day))?'Dnevnik je već u paru':null);
      if(reason){
        rejected.push(reason);
        pairExamples.push({first:prior.run.date,second:current.run.date,reason});
        continue;
      }
      const [lower,higher]=current.carbs!<prior.carbs!?[current,prior]:[prior,current];
      const delta=observation(lower.run,f.metric)!-observation(higher.run,f.metric)!;
      pairs.push({lower,higher,delta,carbGap:higher.carbs!-lower.carbs!});
      used.add(current.run.date);used.add(prior.run.date);
      for(const day of food)usedFood.add(day);
    }
  }
  const threshold=f.metric==='avgHeartRate'?3:5;
  // Keep the measured pairs in the denominator, even when a stop explains
  // their difference. Do not select only the pairs with a favourable outcome.
  const confirmed=pairs.filter(({lower,higher,delta})=>f.metric==='avgHeartRate'||
    (!lower.run.section&&!higher.run.section)||
    movingConfirms(delta,lower.run.section?.movingPace,higher.run.section?.movingPace));
  const positive=confirmed.filter(p=>p.delta>=threshold).length;
  const negative=confirmed.filter(p=>p.delta<=-threshold).length;
  const consistent=Math.max(positive,negative);
  const dates=[...used].sort();
  const pairSpan=dates.length?(Date.parse(dates[dates.length-1])-Date.parse(dates[0]))/86400000:0;
  const pairDirection:EvidenceResult['pairDirection']=pairs.length>=5 && pairSpan>=14 &&
    consistent>=pairs.length*.8 && !f.allowUnknown ? (positive>negative?'higher':'lower'):null;
  return {pairs,consistent,pairSpan,pairDirection,pairMedian:middle(pairs.map(p=>p.delta)),
    pairExamples,pairRejected:summarize(rejected),pairCandidates:rows.length};
}

function contextFor(anchor:EvidenceRow,rows:EvidenceRow[]){
  const result:EvidenceResult['context']=[];
  function append(label:string,unit:string,read:(row:EvidenceRow)=>number|null|undefined){
    const current=read(anchor);
    const values=rows.map(read).filter((n):n is number=>n!=null&&Number.isFinite(n));
    const reference=middle(values);
    if(current!=null&&reference!=null)result.push({label,unit,current,reference,count:values.length});
  }
  append('San','h',({run:r})=>r.sleepSeconds==null||r.retained.includes('sleepSeconds')?null:r.sleepSeconds/3600);
  append('Opterećenje','bod.',r=>r.run.load);
  append('Noćni HRV','ms',({run:r})=>r.retained.includes('hrv')?null:r.hrv);
  append('Puls u mirovanju','bpm',({run:r})=>r.retained.includes('restingHeartRate')?null:r.restingHeartRate);
  append('Napor','/10',r=>r.run.rpe);
  append('Uspon','m',r=>r.run.elevationGain);
  append('Temperatura','°C',r=>r.conditions?.temp);
  append('Vlaga','%',r=>r.conditions?.humidity);
  append('Vjetar u prsa (+) ili u leđa (−)','km/h',r=>r.conditions?.head);
  append('Bočni vjetar','km/h',r=>r.conditions?.cross);
  append('Promjena pulsa pri sličnom tempu','bpm',r=>r.conditions?.similarPace?r.conditions.pulseDelta:null);
  return result;
}

export function evidenceFor(report:EvidenceReport,f:EvidenceFilters,weather:Record<string,SharedConditions>):EvidenceResult{
  const make=(run:EvidenceRun)=>{
    const values=intake(run,f);
    const structural=structuralReason(run,f.allowUnknown);
    return {run,...values,conditions:run.section?undefined:weather[run.id],reason:structural??values.reason,
      reasons:[structural,values.reason].filter((r):r is string=>!!r)};
  };
  const anchor=make(report.anchor);
  const candidates=report.candidates.filter(r=>r.date<report.day&&r.id!==report.anchor.id);
  const weatherCandidates=report.section?[]:candidates.filter(r=>!structuralReason(r,f.allowUnknown) && r.type!=='treadmill_running');
  const pool=candidates.map(make);
  const accepted:EvidenceRow[]=[];
  const rows=pool.map(candidate=>{
    const reasons=candidate.reasons.slice();
    if(anchor.reason)reasons.push('Odabrano trčanje · '+anchor.reason);
    if(!candidate.run.section || !candidate.run.reason || candidate.run.reason==='unknownPurpose')
      reasons.push(...matchReasons(anchor,candidate,f));
    let reason:string|null=reasons[0]??null;
    if(!reason && f.exposure===2 && candidate.run.food[0].date===anchor.run.food[1].date)reason='Dnevnik se preklapa s odabranim';
    if(!reason && accepted.some(r=>r.run.date===candidate.run.date))reason='Datum već uključen';
    if(!reason && f.exposure===2 && accepted.some(r=>r.run.food[1].date===candidate.run.food[0].date))reason='Dnevnik već uključen';
    if(reason)reasons.push(reason);
    const row={...candidate,reason,reasons:[...new Set(reasons)]};
    if(!reason)accepted.push(row);
    return row;
  });
  const rejected=summarize(rows.flatMap(r=>r.reason?[r.reason]:[]));
  const history=historicPairs(pool.filter(row=>!row.reason && (!f.sectionRoute||row.run.section?.sameRoute===true) && (f.exposure===1 || row.run.food[0].date!==anchor.run.food[1].date)),f);
  const carbs=middle(accepted.map(r=>r.carbs!));
  const energy=accepted.flatMap(r=>r.kcal==null?[]:[r.kcal]);
  const kcal=energy.length===accepted.length?middle(energy):null;
  const pulse=f.metric==='avgHeartRate';
  const ref=middle(accepted.map(r=>observation(r.run,f.metric)!));
  const current=observation(anchor.run,f.metric);
  const delta=ref==null||current==null?null:current-ref;
  const keys=new Set([anchor,...accepted].flatMap(row=>row.run.food.slice(0,f.exposure).flatMap(d=>Object.keys(d.meals))));
  const meals=Array.from(keys,key=>{
    const opts={...f,meal:key};
    const values=accepted.flatMap(r=>{const n=intake(r.run,opts).carbs;return n==null?[]:[n]});
    return {key,current:intake(anchor.run,opts).carbs,reference:middle(values),count:values.length};
  });
  let explanation='',next='';
  if(anchor.reason){
    explanation='Odabrano trčanje · '+anchor.reason+'.';
    next=report.section && report.anchor.reason?'Promijeni granice dionice ili se vrati na cijela trčanja.':'Provjeri izvorne zapise za odabrane dane. Za procjenu nisu korištene zamjenske nule.';
  }else if(delta==null || carbs==null || anchor.carbs==null){
    explanation='Nema ranijeg trčanja koje zadovoljava sve odabrane uvjete.';
    next='Pogledaj razloge isključenja. Promijeni jedan filtar i provjeri koji se treninzi vraćaju u usporedbu.';
  }else{
    const diff=anchor.carbs-carbs;
    const spread=middle(accepted.map(row=>Math.abs(observation(row.run,f.metric)!-ref!)))??0;
    const strong=accepted.length>=3&&!f.allowUnknown&&Math.abs(delta)>spread&&Math.abs(delta)>=(pulse?3:5);
    const contrast=distinctCarbs(anchor.carbs,carbs);
    const moving=report.section&&!pulse?accepted.map(r=>r.run.section?.movingPace):[];
    const movingMedian=moving.every((n):n is number=>n!=null&&Number.isFinite(n))?middle(moving):null;
    const perf=Math.abs(delta)<.05?(pulse?'jednak puls':'jednak tempo'):
      fmt(Math.abs(delta))+(pulse?' bpm '+(delta>0?'viši puls':'niži puls'):' s/km '+(delta>0?'sporiji tempo':'brži tempo'));
    const nutrition=contrast?fmt(Math.abs(diff))+' g '+(diff>0?'više':'manje')+' UH':'sličan unos UH';
    explanation='U odnosu na medijan odabranih datuma bilježiš '+nutrition+' i '+perf+'.';
    if(f.allowUnknown)next='Uključene su i moguće nepotvrđene namjene. Rezultat je samo opisni. Ponovi bez te opcije.';
    else if(accepted.length<3)next='Mali uzorak. Za isticanje odstupanja potrebna su barem tri različita referentna datuma.';
    else if(report.section&&!pulse&&Math.abs(delta)>=5&&!movingConfirms(delta,anchor.run.section?.movingPace,movingMedian))
      next='Tempo u kretanju ne potvrđuje razliku od barem 5 s/km u istom smjeru. Provjeri zaustavljanja na dionici.';
    else if(!contrast)next='Ovdje nema izražene razlike u UH. Provjeri san, opterećenje i uvjete na ruti.';
    else if(!strong)next='Promjena izvedbe ne prelazi prag i uobičajeno rasipanje rezultata. Usporedi i sljedeće slično trčanje.';
    else if(delta>0&&diff<0)next='Niži unos prati slabiju izvedbu. Provjeri vidiš li isti smjer u ranijim parovima i uz sličnu energiju.';
    else if(delta>0)next='Ovaj dnevnik ne podupire pretpostavku o manjem unosu UH. Pregledaj druge razlike među treninzima.';
    else next='U ovom primjeru nema pada izvedbe. Provjeri ponavlja li se razlika u ranijim parovima.';
  }
  if(report.section && (accepted.some(row=>row.run.section?.roleConfirmed!==true)||
     history.pairs.some(pair=>pair.lower.run.section?.roleConfirmed!==true||pair.higher.run.section?.roleConfirmed!==true))){
    history.pairDirection=null;
    if(accepted.length>=3&&!anchor.reason)
      next='Namjena dijelova plana nije potvrđena na svim datumima. Usporedba je samo opisna.';
  }
  if(report.section?.partial){
    history.pairDirection=null;
    if(!report.anchor.reason){
      if(report.section.pendingRuns||report.section.failedRuns)
        next='Rezultat je privremen. Učitaj preostale dionice ili ponovi dohvat prije tumačenja.';
      else next+=' Neke dionice nemaju dovoljno kvalitetan zapis.';
    }
  }
  return {anchor,rows,included:accepted,rejected,meals,carbs,kcal,delta,...history,weatherCandidates,
    context:contextFor(anchor,accepted),explanation,next};
}

 // WebKit can move the scroll container back to the initial fragment while
 // a mouse button is down. Only recover a stationary press lost to that jump.
export function guardPress(panel:HTMLElement, minimumScroll?:number, afterRestore?:()=>void){
  let pending:AbortController|undefined;
  function down(e:PointerEvent){
   pending?.abort();
   if(!(e.target instanceof Element))return;
   const button=e.target.closest<HTMLElement>('button:enabled,summary,.personal-questions a[href="#nutrition-diary"],#run-analysis-root a.diary-check[href="#nutrition-diary"]');
   if(button?.tagName==='A'&&(e.altKey||e.ctrlKey||e.metaKey||e.shiftKey))return;
   if(!button||!panel.contains(button))return;
   const root=button.closest<HTMLElement>('#app-content');
   if(!root||e.pointerType!=='mouse'||!e.isPrimary||e.button!==0)return;
   const top=root.scrollTop,hash=location.hash;
   const controller=pending=new AbortController();
   const options={signal:controller.signal,capture:true};
   const cancel=()=>controller.abort();
   const moved=(end:PointerEvent)=>Math.hypot(end.clientX-e.clientX,end.clientY-e.clientY)>4;
   window.addEventListener('pointermove',ev=>{if(moved(ev))cancel()},options);
   window.addEventListener('pointerdown',cancel,options);
   window.addEventListener('blur',cancel,{signal:controller.signal});
   for(const name of ['pointercancel','wheel','keydown','hashchange'])window.addEventListener(name,cancel,options);
   window.addEventListener('pointerup',end=>{
     cancel();
     if(end.pointerId!==e.pointerId||end.button!==0||moved(end)||location.hash!==hash||
        button.contains(end.target as Node)||!button.isConnected||!button.getClientRects().length||
        Math.abs(root.scrollTop-top)<(minimumScroll ?? button.offsetHeight))return;
     // A genuine wheel or drag has already cancelled this listener.
     root.scrollTo({top,behavior:'instant'});
     if(afterRestore){
       afterRestore();
       // Scroll anchoring may compensate for the selector's height change.
       if(root.scrollTop!==top)root.scrollTo({top,behavior:'instant'});
     }
     const hit=document.elementFromPoint(end.clientX,end.clientY);
     if(hit&&button.contains(hit))button.click();
   },options);
  }
  panel.addEventListener('pointerdown',down,true);
  return ()=>{pending?.abort();panel.removeEventListener('pointerdown',down,true)};
 }
