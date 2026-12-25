<script lang="ts">
 import ActivityReview, {type Workout} from './ActivityReview.svelte';
 import {workoutTitle} from '../lib/workoutTitle';
 import {runnaTimestamp} from '../lib/overviewRunna';
 import {onMount,onDestroy} from 'svelte';
 import {analytics,hoursMinutes,selectedDate,numberText,type PersonalReference} from '../lib/analyticsApi';
 import {viewIsActive} from '../lib/dashboardViews';
 import {decisionAnchor} from '../lib/decisionAnchor';
 import {archived} from '../overview/day';

 type Metric={reference:PersonalReference;attemptStatus:string;retained:boolean;aligned?:boolean};
 type Load={load:number|null;restDays:number;duration:number|null};
 type Plan={title:string;distanceKm:number|null;durationMinSeconds:number|null;durationMaxSeconds:number|null;lastSeen?:string|null};
 type Report={
   anchorId:string|null;treadmill:boolean;nextReviewAt:string|null;date:string;mode:string;status:string;
   rules:string[];alternatives:string[];missing:{source:string;reason:string}[];
   calculatedAt:string;eligibleMetrics:string[];metrics:Record<string,Metric>;
   activities?:(Workout & {review:import('./WatchRating.svelte').WatchData})[];
   plans:Plan[];loads:Load[];
   longitudinal:{status:string;date?:string;findings:{metric:string;delta:number;unit:string}[]}|null;
 };
 const options:Record<string,string>={assess_symptoms:'Procijeni simptome prije razmatranja treninga. Za novu bol ili simptome bolesti potraži stručni savjet. Kod ozbiljnih simptoma, primjerice iznenadne jake boli u prsima ili naglih teškoća s disanjem, u Hrvatskoj nazovi 194 ili 112.',keep_rest:'Zadrži planirani odmor.',lighter:'Razmotri lakši intenzitet.',shorter:'Razmotri kraće trajanje.',rest:'Razmotri odmor.',check_feeling:'Provjeri kako se trenutačno osjećaš.',review_records:'Provjeri dostupne zapise i njihovu svježinu.',choose_intent:'Odaberi što planiraš.',user_choice:'Trajanje i intenzitet odaberi prema planu i stvarnom osjećaju.'};
 const labels:Record<string,string>={hrv:'Noćni HRV',restingHeartRate:'Puls u mirovanju',sleepSeconds:'Trajanje sna',feeling:'Osjećaj',intent:'Namjera',previous_training:'Prethodno opterećenje',paceSecondsPerKm:'Tempo',avgHeartRate:'Puls',averageCadence:'Kadenca',groundContactTime:'Kontakt s podlogom',verticalOscillation:'Vertikalna oscilacija',verticalRatio:'Vertikalni omjer',strideLength:'Duljina koraka',averagePower:'Snaga'};
 let opened=$state(false),day=$state(''),report=$state<Report|null>(null),error=$state('');
 let ctrl:AbortController|undefined;
 function metricValue(v:number|null,u:string){return u==='s'?hoursMinutes(v):v===null?'—':numberText(v)+' '+u}
 const dateLabel=(v:string)=>new Intl.DateTimeFormat('hr-HR',{timeZone:'Europe/Zagreb',dateStyle:'long'}).format(new Date(v+'T12:00:00Z'));
 function planDuration(min:number,max:number|null){
   if(max!==null && max!==min && max<=3600) return Math.round(min/60)+'–'+Math.round(max/60)+' min';
   const start=hoursMinutes(min).replace(/^0 h /,'');
   return max!==null && max!==min ? start+'–'+hoursMinutes(max) : start;
 }
 function unconfirmed(key:string,r:Report) {
   const m=r.metrics[key];
   return r.mode==='current' && m?.reference.current!=null && (m.retained ||
     r.missing.some(v=>v.source===key&&v.reason==='source_unconfirmed') ||
     (!r.eligibleMetrics.includes(key) && (m.reference.freshness!=='fresh'||m.attemptStatus!=='available')));
 }
 function readingText(key:string,m:Metric,r:Report) {
   const ref=m.reference;
   if(ref.current==null || m.aligned===false || (ref.date && ref.date!==r.date))
     return 'Nema mjerenja za '+labels[key].toLocaleLowerCase('hr-HR')+'.';
   const current=metricValue(ref.current,ref.unit);
   const name=labels[key];
   if(unconfirmed(key,r))return name+' · '+current+(ref.median28d==null?'':' (medijan '+metricValue(ref.median28d,ref.unit)+')')+'.';
   if(ref.median28d==null || !ref.position)return name+' je '+current+'. Za usporedbu još nema dovoljno mjerenja.';
   const median=metricValue(ref.median28d,ref.unit);
   const direction=ref.position==='within'?'u tvom uobičajenom rasponu':ref.position==='above'?'iznad tvog raspona':'ispod tvog raspona';
   if(key==='sleepSeconds'){
     const diff=Math.round((ref.current-ref.median28d)/60);
     const comparison=diff===0?'jednako tvom medijanu':hoursMinutes(Math.abs(diff)*60).replace(/^0 h /,'')+(diff>0?' dulje':' kraće')+' od medijana ('+median+')';
     return 'San je trajao '+current+', '+comparison+'.';
   }
   return name+' je '+current+', '+direction+' (medijan '+median+').';
 }
 let dirty=true, pending=$state(false);
 let queued:ReturnType<typeof setTimeout>|undefined, expiry:ReturnType<typeof setTimeout>|undefined;
 const visible=()=>opened&&viewIsActive('overview')&&document.visibilityState==='visible';
 function cancel(){
   ctrl?.abort();ctrl=undefined;clearTimeout(queued);clearTimeout(expiry);queued=expiry=undefined;
 }
 function queue(){
   if(dirty&&visible()&&queued===undefined)queued=setTimeout(()=>{queued=undefined;void load()},40);
 }
 function invalidate(clear=false){
   cancel();dirty=true;pending=true;error='';
   archived.set(null);
   if(clear)report=null;
   queue();
 }
 function navigate(){
   const d=selectedDate();
   if(day!==d){
     day=d;invalidate(true);
   }else queue();
 }
 async function load(){
   if(!visible()||!dirty)return;
   dirty=false;
   const c=new AbortController();ctrl=c;
   const d=day,a=$decisionAnchor,id=a?.id??null,belt=a?.treadmill??false;
   const started=performance.now();
   try{
     const r=await analytics<Report>('/training-decision',c.signal,{day:d,runnaOnly:true,workoutReview:true,anchor:id,treadmill:belt});
     if(c.signal.aborted||selectedDate()!==d||($decisionAnchor?.id??null)!==id||($decisionAnchor?.treadmill??false)!==belt)return;
     if(r.date!==d||r.anchorId!==id||r.treadmill!==belt)throw Error('Mismatched decision response');
     report=r;
     archived.set({date:r.date,plans:r.plans??[]});
     if(r.nextReviewAt){
       const delay=Date.parse(r.nextReviewAt)-Date.parse(r.calculatedAt)-(performance.now()-started);
       expiry=setTimeout(()=>invalidate(),Math.max(100,delay+50));
     }
   }catch{if(!c.signal.aborted){report=null;error='Procjena treninga trenutačno nije dostupna.'}}
   finally{if(!c.signal.aborted)pending=false}
 }
 onMount(()=>{
   const input=document.getElementById('date');
   let lastSnapshot:unknown=null;
   const snapshot=(e:Event)=>{
     const payload=(e as CustomEvent).detail;
     if(!payload||payload.date!==selectedDate()||payload===lastSnapshot)return;
     lastSnapshot=payload;invalidate();
   };
   navigate();
   const anchors=decisionAnchor.subscribe(()=>invalidate(true));
   const resume=()=>{if(document.visibilityState==='visible'){navigate();invalidate()}};
   input?.addEventListener('change',navigate);
   window.addEventListener('dashboard:navigation',navigate);
   window.addEventListener('analytics:dashboard',snapshot);
   window.addEventListener('analytics:archive-updated',snapshot);
   document.addEventListener('visibilitychange',resume);
   return ()=>{anchors();input?.removeEventListener('change',navigate);window.removeEventListener('dashboard:navigation',navigate);
     window.removeEventListener('analytics:dashboard',snapshot);window.removeEventListener('analytics:archive-updated',snapshot);document.removeEventListener('visibilitychange',resume)};
 });
 onDestroy(cancel);
</script>
<details open class="panel analytics-panel decision" id="training-decision" ontoggle={(e)=>{opened=e.currentTarget.open;if(opened)navigate();invalidate()}}>
 <summary><strong>Trening za odabrani dan</strong></summary>
 {#if opened}
 <div class="decision-body" aria-busy={pending}>
  {#if pending && report}<small role="status">Osvježavam prikaz…</small>{/if}
  {#if day}<time class="decision-date" datetime={day}>{dateLabel(day)}</time>{/if}
  {#if report?.plans.length}
   <div class="plans" aria-label="Runna plan">
    {#each report.plans as p}
     {@const seen=runnaTimestamp(p.lastSeen)}
     <div class="plan">
      <small>Runna · lokalna arhiva{#if seen}{' · zadnji zapis '}<time datetime={p.lastSeen}>{seen}</time>{/if}</small>
      <strong>{workoutTitle(p.title)}</strong>
      {#if p.distanceKm!==null||p.durationMinSeconds!==null}
       <div class="plan-facts">
        {#if p.distanceKm!==null}<span>{numberText(p.distanceKm)} km</span>{/if}
        {#if p.durationMinSeconds!==null}<span>{planDuration(p.durationMinSeconds,p.durationMaxSeconds)}</span>{/if}
       </div>
      {/if}
     </div>
    {/each}
   </div>
  {:else if report}<p class="quiet">U lokalnoj arhivi nema Runna plana za ovaj datum.</p>
  {/if}
  {#if report?.activities?.length}
   <section aria-label="Odrađene aktivnosti"><h3>Odrađene aktivnosti</h3><div class="workouts">
    {#each report.activities as activity (report.date+':'+activity.id)}
     <ActivityReview workout={activity} day={report.date} initial={activity.review} revision={report.calculatedAt}/>
    {/each}
   </div></section>
  {/if}
  {#if error}<p role="alert" class="assessment">{error} <button class="secondary-button" onclick={()=>invalidate()}>Pokušaj ponovno</button></p>
  {:else if !report}<p role="status" class="quiet">Učitavanje lokalnih podataka…</p>
  {:else}
   {@const result=report}
   {@const older=Object.keys(result.metrics).filter(k=>unconfirmed(k,result))}
   <div class="assessment" data-outcome={report.status} aria-live="polite">
    {#if report.mode==='future'}
     <strong>Plan za odabrani dan</strong>
     <p>Mjerenja za taj dan tek slijede.</p>
    {:else}
     <strong>{report.mode==='retrospective'?'Sažetak prema sada dostupnim zapisima':'San, puls i opterećenje'}</strong>
     {#if report.rules.includes('reported_pain')||report.rules.includes('reported_ill')}
       <p>Prije treninga potrebna je dodatna procjena.</p>
     {/if}
     {#if Object.values(report.metrics).every(m=>m.reference.current==null)}
       <p>Za ovaj dan još nema mjerenja sna, pulsa i HRV-a.</p>
     {:else}
     {#each ['hrv','restingHeartRate','sleepSeconds'] as k}
       {#if report.metrics[k]}<p>{readingText(k,report.metrics[k],report)}</p>{/if}
     {/each}
     {/if}
     {#if report.loads.length}
      {@const prior=report.loads[0]}
      <p>{#if prior.load==null}Za prethodni dan nedostaje potpuno opterećenje.
        {:else if prior.restDays===1}Prethodni dan bio je bez aktivnosti.
        {:else}Opterećenje prethodnog dana · <b>{numberText(prior.load)}</b>{#if prior.duration!=null}{' · '+hoursMinutes(prior.duration).replace(/^0 h /,'')+' aktivnosti'}{/if}{/if}</p>
     {/if}
     {#if older.length}
       <p class="notice">Posljednje poznate vrijednosti · {older.map(k=>labels[k]).join(', ')}. Za novije podatke odaberi „Osvježi podatke” uz datum.</p>
     {/if}
     {#if ['assessment','conservative','rest'].includes(report.status)}
       <p class="advice">{report.alternatives.map(a=>options[a]).filter(Boolean).join(' ')}</p>
     {/if}
    {/if}
   </div>
   {#if $decisionAnchor}
    <section class="anchor">
     <strong>{$decisionAnchor.name}</strong>
     {#if report.longitudinal?.findings.length}
      {#each report.longitudinal.findings as f}<p>{labels[f.metric]??f.metric} · {numberText(f.delta)} {f.unit} · {report.longitudinal.date}</p>{/each}
     {:else}<p>Za odabrano polazište i datum nema dosljednog smjera.</p>{/if}
     <button class="secondary-button" onclick={()=>decisionAnchor.set(null)}>Ukloni odabir</button>
    </section>
   {/if}
   <nav aria-label="Povezani prikazi"><a href="#training-load">Opterećenje ↗</a><a href="#lab-recovery-panel-baseline">Osobni rasponi ↗</a></nav>
  {/if}
 </div>
 {/if}
</details>
<style>
 .decision{container-type:inline-size;margin-bottom:.75rem}
 .decision>summary{min-height:var(--studio-ui-touch,44px);align-content:center}
 .decision-body{display:grid;grid-template-columns:minmax(0,1fr);gap:.85rem;padding:1rem clamp(.8rem,3cqw,1.3rem) .6rem;line-height:1.55;overflow-wrap:anywhere}
 .decision-body[aria-busy=true] :is(.plans,.assessment,.workouts,.anchor){opacity:.6}
 .decision-body p,h3{margin:0}
 h3{font-size:1rem;margin-bottom:.65rem}
 .decision-date,.plan-facts,.assessment p,small{font-size:var(--studio-ui-text-detail,var(--text-detail));color:var(--muted);font-variant-numeric:tabular-nums}
 .plans,.workouts{display:grid;gap:.65rem;grid-template-columns:repeat(auto-fit,minmax(min(100%,19rem),1fr))}
 .plan{display:grid;align-items:center;gap:.25rem .75rem;padding:.75rem 1rem;border-radius:.7rem;border-left:3px solid var(--cyan);background:var(--surface-hi)}
 .plan small{color:var(--cyan);font-weight:650}
 .plan time{display:inline-block}
 .plan strong{font-size:1.15rem;line-height:1.3}
 .plan-facts,nav{display:flex;flex-wrap:wrap;gap:.2rem 1rem}
 .assessment{border-top:1px solid var(--line);padding-top:.85rem}
 .assessment p{margin-top:.25rem}
 .assessment p.notice{margin-top:.65rem;font-size:var(--text-caption);color:var(--amber)}
 .assessment b,.assessment .advice{color:var(--text)}
 nav a{display:inline-flex;align-items:center;color:var(--cyan);font-size:var(--studio-ui-text-detail,var(--text-detail));min-height:var(--studio-ui-touch,44px);text-decoration:none}
 nav a:hover,nav a:focus-visible{text-decoration:underline}
 @container (min-width:40rem){.plan{grid-template-columns:1fr auto}.plan small{grid-column:1/-1}}
</style>
