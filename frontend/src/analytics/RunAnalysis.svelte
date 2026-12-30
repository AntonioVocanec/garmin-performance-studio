<script lang="ts">
 import {onMount,untrack} from 'svelte';
 import './run-analysis.css';
 import './insights/insights.css';
 import RunCatalog from './insights/RunCatalog.svelte';
 import RunInsights from './insights/RunInsights.svelte';
 import Jump from './insights/Jump.svelte';
 import {guardPress} from '../lib/runEvidence';
 import {viewIsActive} from '../lib/dashboardViews';
 import {dailyRevision,onRemoteNutritionChange} from '../lib/dailyNutritionCache';
 import {analyseRun,analysisTarget} from '../lib/selectedRun';
 import {daily,useOverviewV1} from '../overview/day';
 import {dateText} from '../lib/runPerformance';
 import {zagrebToday} from '../lib/api';
 import {overviewTraining,workout} from '../lib/overviewTraining';
 import {diaryCarbContrast} from '../lib/diaryCarbContrast';
 import RunContext from './RunContext.svelte';
 import RunBackup from './RunBackup.svelte';
 import RunPurposeHistory from './RunPurposeHistory.svelte';
 import RunPurpose from './RunPurpose.svelte';
 import {createNotes} from '../lib/runNotes.svelte';
 import RunRetrospective from './RunRetrospective.svelte';
 const notes=createNotes();
 function modelNote(message:string){notes.model=message}
 import RunComparisonLink from './RunComparisonLink.svelte';
 import RunPersonalQuestions from './RunPersonalQuestions.svelte';
 import RunJourney from './RunJourney.svelte';
 import RunMonitor from './RunMonitor.svelte';
 import RunTrackingNotice from './RunTrackingNotice.svelte';
 import RunInquiry from './RunInquiry.svelte';
 import RunConditions,{type SharedConditions} from './RunConditions.svelte';
 import RunSimilarSession from './RunSimilarSession.svelte';
 import RunInterpretation from './RunInterpretation.svelte';
 import RunHeader from './RunHeader.svelte';
 import RunRecoveryContext, {type Sauna, type Fuel} from './RunRecoveryContext.svelte';
 import type {SourceStatus} from './RunConditions.svelte';
 import checkUrl from './runner-check.html?url&no-inline';
 let sources=$state.raw<SourceStatus|null>(null);
 function showSources(value:SourceStatus){sources=value}
 function showActivity(run:Run){
   if(location.hash==='#run-analysis'){
     history.replaceState({...history.state,returnToRun:{activityId:run.id,activityType:run.type,date:run.date}},'');
   }
   document.dispatchEvent(new CustomEvent('analytics:activity-select',{detail:run}));
 }
 import NutritionPatterns from './NutritionPatterns.svelte';
 import {analytics,dashboardSnapshot,hoursMinutes,numberText as fmt,selectedDate} from '../lib/analyticsApi';

 import RunFuel from './RunFuel.svelte';
 import {mealLabels} from '../lib/nutritionApi';
 import {carbContrast, bestComparison, shortDay,
   type Metric, type Food, type Run, type Context, type Group, type Usual} from '../lib/trainingFuel';

 type Workout={sauna?:Sauna;fuel?:Fuel;differentSegmentsDay?:string;similarSession?:import("../lib/runPerformance").SimilarSession;precedingLoad?:import("../lib/runStability").LoadWindow[];priorRuns?:number;longerRuns?:number;verdict?:string;start?:string;windowDays?:number;windowReason?:string;coverage?:Report['coverage'];planExcluded?:number;run:Run & {durationSeconds?:number|null};groups:Group[];mixed:boolean;method:string};
 type Report={date:string;latestRunDate?:string|null;start:string;windowDays:number;food:Food;usual?:Usual;runDayFood?:Food;context:Context;workouts:Workout[];
   coverage:{completeDays:number;expectedDays:number;selectedDayComplete:boolean}};

 let snapshotData=$state.raw(dashboardSnapshot);
 let date=$state(selectedDate()),revision=$state(dailyRevision()),sourceRefresh=$state(0),weatherRefresh=$state(0);
 let open=$state(true),report=$state<Report|null>(null), error=$state(false), retry=$state(0);
 let inquiry=$state<RunInquiry>();
 let prior=$state<RunPurposeHistory>();
 function reviewNames(ids:string[]){void prior?.focusRuns(ids)}
 let journey=$state<RunJourney>();
 let insight=$state.raw<SharedConditions|null>(null);
 let updating=$state(false);
 function acceptConditions(value:SharedConditions|null){insight=value}
 let period=$state('auto'),confirmed=$state(false);
 let id=$state('');
 let selectionDay=$state('');
 let treadmill=$state(false);
 const requestBelt=$derived(treadmill && selectionDay===date);
 const requested=$derived(selectionDay===date&&!!id);
 const selected=$derived(requested?report?.workouts.find(w=>w.run.id===id):report?.workouts[0]);
 // An updated report wraps the same run in a new object. Keep child requests keyed to scalar values.
 const runId=$derived(selected?.run.id??'');
 const runType=$derived(selected?.run.type);
 const reportDay=$derived(report?.date??'');
 const runSources=$derived(sources?.id===runId&&sources.day===reportDay&&sources.type===runType?sources:null);
 const inOverview=$derived(useOverviewV1() && !!runId && reportDay===date && $daily?.payload.date===reportDay &&
   overviewTraining($daily.payload,$daily.today).activities.some(w=>w.canAnalyse && w.id===String(runId)));
 const recent=$derived.by(()=>{
   if(snapshotData?.date!==date)return [];
   const normalized=snapshotData.normalized as {activities?:unknown;activity?:unknown;activitiesOnDate?:unknown}|undefined;
   if(!Array.isArray(normalized?.activities))return [];
   const all=normalized.activities.map(workout),seen=new Set<string>();
   const choices=all.filter(item=>{
     if(!item.canAnalyse||item.date===date||seen.has(item.id))return false;
     seen.add(item.id);
     return true;
   });
   // The current dashboard sends newest-first instants, including both offsets of a repeated hour.
   // Preserve it only for its matching head and daily slice; older/unprojected snapshots retain their local sort.
   const sameStart=(a:typeof all[number]|undefined,b:unknown)=>{
     const raw=b as {id?:unknown;date?:unknown}|null;
     return !!a?.id && raw?.id!=null && a.id===String(raw.id) && a.startStamp===raw.date;
   };
   const daily=normalized.activitiesOnDate,inDay=all.filter(item=>item.date===date);
   if(Array.isArray(daily)&&sameStart(all[0],normalized.activity)&&inDay.length===daily.length&&inDay.every((item,i)=>sameStart(item,daily[i])))return choices;
   return choices.sort((a,b)=>(b.date+b.time).localeCompare(a.date+a.time));
 });
 function pickRecent(select:HTMLSelectElement){
   const run=recent.find(r=>r.id===select.value);
   select.value='';
   if(run){
     analyseRun({activityId:run.id,activityType:run.type,date:run.date});
     window.dispatchEvent(new Event('dashboard:scroll-analysis'));
   }
 }
 function showInFlow(){
   window.dispatchEvent(new CustomEvent('overview:jump',{detail:{key:'tijek',date:reportDay,activityId:String(runId),nav:true}}));
 }
 let metric=$state('');
 const beltOff=$derived(selected?.run.type==='treadmill_running' && !requestBelt);
 const groups=$derived(beltOff?[]:selected?.groups??[]);
 const comparison=$derived(bestComparison(groups,metric));
 const coverage=$derived(selected?.coverage??report?.coverage);

 const nutrients=[['carbs','Ugljikohidrati'],['kcal','Energija']] as const;
 const reasonLabels:Record<string,string>={subtype:'vrsta treninga',distance:'udaljenost',ascent:'uspon',pulse:'puls',pace:'tempo',missingMeasurement:'nedostaje mjerenje',chronology:'redoslijed',duplicate:'duplikat',invalidId:'identifikator',invalidDate:'datum'};
 const healthNames:Record<string,string>={hrv:'Noćni HRV',restingHeartRate:'Puls u mirovanju',sleepSeconds:'Trajanje sna'};

 onMount(()=>{
   const panel=document.querySelector<HTMLDetailsElement>('#run-analysis-panel')!;
   const input=document.querySelector<HTMLInputElement>('#date')!;
   const events=new AbortController();
   const {signal}=events;
   let snapshot=dashboardSnapshot;
   // A continuation may publish a second snapshot with only unrelated sections changed.
   function runInputs(payload:typeof dashboardSnapshot){
    const data=payload?.normalized as Record<string,unknown>|undefined;
    return JSON.stringify([data?.activities,data?.runnaSchedule,data?.sleep,data?.hrv,
      data?.dailySummary,data?.energyHistory,data?.dailyTrends]);
   }
   let lastSource=performance.now();
   function sync(){
     if(!viewIsActive('performance'))return;
     open=panel.open;
     if(!open)return;
     const day=selectedDate();
     if(snapshot!==dashboardSnapshot && snapshot?.date===day && dashboardSnapshot?.date===day &&
        (!snapshot.generatedAt || snapshot.generatedAt!==dashboardSnapshot.generatedAt)){
       if(!(snapshot.continuation||snapshot.continuationDeferred)||performance.now()-lastSource>5000||runInputs(snapshot)!==runInputs(dashboardSnapshot)){
        sourceRefresh++;
        lastSource=performance.now();
       }
     }
     snapshot=snapshotData=dashboardSnapshot;
     date=day;
     revision=dailyRevision();
   }
   window.addEventListener('popstate',event=>{
     const prior=event.state?.returnToRun;
     if(location.hash==='#run-analysis'&&prior)analyseRun(prior);
     if(location.hash==='#nutrition-diary'&&event.state?.runDiaryDay)selectDay(event.state.runDiaryDay);
   },{signal});
   panel.addEventListener('toggle',sync,{signal});
   // Once the runner interacts with the analysis, late dashboard updates must
   // no longer scroll the deep link back to its heading between press and click.
   const stopAutoScroll=()=>window.dispatchEvent(new Event('dashboard:restore-scroll'));
   panel.addEventListener('pointerdown',stopAutoScroll,{signal,capture:true,passive:true});
   panel.addEventListener('keydown',stopAutoScroll,{signal,capture:true});
   panel.addEventListener('mousedown',event=>{
     // WebKit can focus the enclosing tab panel and scroll a pressed button
     // or disclosure out from under the pointer before the click arrives.
     if(event.button!==0||event.defaultPrevented||!(event.target instanceof Element))return;
     const control=event.target.closest<HTMLElement>('button,summary,a,input,select,textarea');
     if(!control?.matches('button:enabled,summary'))return;
     event.preventDefault();
     control.focus({preventScroll:true});
   },{signal});
   input.addEventListener('change',sync,{signal});
   window.addEventListener('dashboard:navigation',sync,{signal});
   window.addEventListener('analytics:dashboard',sync,{signal});
   const stopGuard=guardPress(panel);
   const stop=onRemoteNutritionChange(sync);
   sync();
   return ()=>{notes.cancelEarly();events.abort();stopGuard();stop()};
 });

 // Start the local summary while the wider food/training report loads. Never
 // speculate on an ambiguous day, a different day, or an indoor workout.
 $effect(()=>{
   if(!open||error||requestBelt||snapshotData?.date!==date){notes.cancelEarly();return}
   if(report)return;
   const activities=(snapshotData?.normalized as {activities?:unknown})?.activities;
   if(!Array.isArray(activities))return;
   const runs=activities.map(workout).filter(r=>r.date===date&&r.canAnalyse);
   const one=runs.length===1?runs[0]:null;
   if(one&&['running','trail_running','track_running'].includes(one.type)&&/^[1-9]\d{0,19}$/.test(one.id))
     notes.prime(date,one.id,sourceRefresh+revision+weatherRefresh);
   else notes.cancelEarly();
 });

 // The link in activity details can be clicked before this module is loaded.
 $effect(()=>{
   const target=$analysisTarget;
   if(!target||!open)return;
   const panel=document.getElementById('run-analysis-panel');
   if(target.date===date){
     notes.intake=panel?.dataset.openIntake==='1'?{id:target.activityId,day:target.date}:null;
     if(panel)delete panel.dataset.openIntake;
     if(id!==target.activityId)metric='';
     id=target.activityId;
     selectionDay=date;
     treadmill=false;
     analysisTarget.set(null);
   }else if(target.date!==selectedDate()){
     if(panel)delete panel.dataset.openIntake;
     notes.intake=null;
     analysisTarget.set(null);
   }
 });

 $effect(()=>{
   revision;sourceRefresh;retry;
   const day=date, belt=requestBelt;
   // Window changes must not unmount the same activity, its weather or an open comparison.
   const keep=untrack(()=>report?.date===day && report.workouts.length>0);
   if(!keep || !open)report=null;
   error=false;updating=!!keep && open;
   if(!open)return;
   const controller=new AbortController();
   const query=new URLSearchParams({day,window:period});
   if(confirmed)query.set('confirmed','true');
   if(belt)query.set('treadmill','true');
   void analytics<Report>('/training-nutrition?'+query,controller.signal).then(result=>{
     if(controller.signal.aborted)return;
     if(result.date!==day || (result.runDayFood && result.runDayFood.date!==day)){error=true;return;}
     for(const workout of result.workouts){
       for(const group of workout.groups){
         // Allow an older local server to supply its original v1 contract.
         if(!group.carbBasis)group.nutrition.carbs=diaryCarbContrast(group.nutrition.carbs,result.food,group.references);
       }
     }
     report=result;
     if(selectionDay!==day||!id){
       id=result.workouts[0]?.run.id??'';
       if(selectionDay!==day){treadmill=false;metric='';}
       selectionDay=day;
     }
   }).catch(()=>{if(!controller.signal.aborted)error=true})
     .finally(()=>{if(!controller.signal.aborted)updating=false});
   return ()=>controller.abort();
 });

 function changeRunDate(day:string){
   selectDay(day);
   window.dispatchEvent(new Event('dashboard:scroll-analysis'));
 }
 function selectDay(day:string){
   const input=document.querySelector<HTMLInputElement>('#date');
   if(input && input.value!==day){input.value=day;input.dispatchEvent(new Event('change',{bubbles:true}));}
 }
 function openDiary(day:string){
   const run=report?.workouts.find(w=>w.run.id===id)?.run;
   if(location.hash==='#run-analysis'&&run){
     history.replaceState({...history.state,returnToRun:{activityId:run.id,activityType:run.type,date:run.date}},'');
   }
   selectDay(day);
   if(window.location.hash!=='#nutrition-diary')window.location.hash='#nutrition-diary';
   if(location.hash==='#nutrition-diary')history.replaceState({...history.state,runDiaryDay:day},'');
 }
 function pace(value:number|null){
   if(value===null)return '—';
   const seconds=Math.round(value);
   return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')+' min/km';
 }
 function metricValue(value:number|string|null,unit:string){
   return value===null?'—':fmt(value,1)+' '+unit;
 }
 function position(value:number,paceMetric:boolean){
   return value<0?(paceMetric?'brži':'niži'):(paceMetric?'sporiji':'viši');
 }
 function title(group:Group){
   const paceMetric=group.metric==='paceSecondsPerKm';
   return paceMetric?'Tempo pri sličnom pulsu':'Puls pri sličnom tempu';
 }
 function contextValue(key:string,value:number|null,unit:string){
   return key==='sleepSeconds' ? hoursMinutes(value) : metricValue(value,unit);
 }
</script>

{#snippet foodMetric(metric:Metric)}
 {#if metric.recorded}
  {@const recorded=metric.recorded}
  {#if recorded.value!==null}
   <strong>{metricValue(recorded.value,metric.unit)}</strong>
   <small>Ugljikohidrati upisani u {recorded.covered} od {metric.total} unosa.</small>
  {:else if recorded.knownSum!==null}
   Najmanje {metricValue(recorded.knownSum,metric.unit)} prema zapisima
   <small>Poznato za {recorded.covered} od {metric.total} unosa.</small>
  {:else}
   —
  {/if}
  {#if recorded.estimated}<small>Evidentirani zbroj uključuje procjenu.</small>{/if}
 {:else}
  {#if metric.value!==null}{metricValue(metric.value,metric.unit)}
  {:else if metric.knownSum!==null}Najmanje {metricValue(metric.knownSum,metric.unit)}
  {:else}—{/if}
  {#if metric.value===null && metric.total>0}<small> · poznato za {metric.covered} od {metric.total} unosa</small>{/if}
  {#if metric.estimated}<small> · uključuje procjenu</small>{/if}
 {/if}
{/snippet}


<div class="analysis" aria-busy={updating}>
 {#if open}
  <RunCatalog active={runId} revision={sourceRefresh}/>
  <div class="top-tools"><div class="switch" class:past={date!==zagrebToday()}>
   {#if recent.length}
    <select aria-label="Odaberi drugo trčanje" onchange={e=>pickRecent(e.currentTarget)}>
     <option value="">{date!==zagrebToday()?'Drugi datum':'Drugo trčanje'}</option>
     {#each recent as run (run.id)}
      <option value={run.id}>{dateText(run.date)} {run.time} · {run.name}</option>
     {/each}
    </select>
   {/if}
   <label class="picker">
    <span aria-hidden="true">
     <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
      <rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18"/>
     </svg>
     {dateText(date)}
    </span>
    <input aria-label="Datum pregleda" type="date" max={zagrebToday()} value={date} onchange={e=>{if(e.currentTarget.value&&e.currentTarget.validity.valid)changeRunDate(e.currentTarget.value);else e.currentTarget.value=date}}/>
   </label>
   {#if date!==zagrebToday()}<button class="btn" aria-label="Vrati se na danas" onclick={()=>changeRunDate(zagrebToday())}>Danas</button>{/if}
  </div>
   <RunMonitor refresh={revision+sourceRefresh+weatherRefresh}/>
  </div>
  <RunTrackingNotice {date} {revision} {sourceRefresh}/>
 {/if}
 {#if error&&report}<p role="alert">Obnova nije uspjela. Zadržani su prethodni podaci. <button class="btn" onclick={()=>retry++}>Pokušaj ponovno</button></p>{/if}
 {#if error&&!report}
  <p role="alert">Pregled trenutačno nije dostupan. <button class="btn" onclick={()=>retry++}>Pokušaj ponovno</button></p>
 {:else if open&&!report}
  <p role="status">Učitavanje lokalnih podataka…</p>
 {:else if open&&report}
  {#if report.workouts.length>1}
   <label class="run-choice">Taj dan <select aria-label="Odaberi trčanje" value={selected?.run.id??''} onchange={event=>{notes.intake=null;id=event.currentTarget.value;treadmill=false;metric=''}}>
    {#each report.workouts as workout (workout.run.id)}<option value={workout.run.id}>{workout.run.startedAt?workout.run.startedAt.slice(11,16)+' · ':''}{workout.run.name||'Trčanje'}</option>{/each}
   </select></label>
  {/if}
  {#if selected}
   {#key reportDay+'|'+runType+'|'+runId}
    <Jump run={selected.run} {beltOff}/>
    <RunInsights run={selected.run} revision={sourceRefresh+retry} weather={runSources?.current}
     inspect={(start,len)=>inquiry?.openInterval(start,len)} saved={()=>retry++}/>
   {/key}
   <div class="bridge-heading" id="kontekst">
    <div><span>Analiza izvedbe</span><h2>Kontekst treninga</h2></div>
   </div>
   <RunHeader run={selected.run} food={report.food} sources={runSources}
     tempo={pace(selected.run.paceSecondsPerKm)} pulse={metricValue(selected.run.avgHeartRate,'bpm')}>
     {#snippet action()}
      <a href="#activity-details" onclick={()=>showActivity(selected!.run)}>Otvori detalje aktivnosti</a>
      {#if inOverview}<a href="#day-flow" onclick={showInFlow}>Prikaži u Tijeku dana</a>{/if}
     {/snippet}
   </RunHeader>
   {#if selected.sauna && selected.fuel}
    {#key reportDay+'|'+runId}
     <RunRecoveryContext sauna={selected.sauna} fuel={selected.fuel} days={selected.windowDays??report.windowDays}
       pulse={selected.run.avgHeartRate} duration={selected.run.durationSeconds} rpe={selected.run.review?.rpe}/>
    {/key}
   {/if}
   {#if !beltOff}
    {#if requestBelt && !updating && selected.run.type==='treadmill_running' && selected.differentSegmentsDay}
     <p>Trening na traci od {shortDay(selected.differentSegmentsDay)} ima isti naziv, ali Garminove radne dionice se razlikuju.</p>
    {/if}
    {#if requestBelt && !updating && selected.run.type==='treadmill_running' && selected.similarSession && selected.run.distanceMeters}
     <RunSimilarSession activityId={selected.run.id} treadmill reload={()=>retry++} session={selected.similarSession} day={selected.run.date} km={selected.run.distanceMeters/1000} detailed={true}/>
    {/if}
    {#if requestBelt&&!updating&&selected.run.type==='treadmill_running'}
     <RunComparisonLink run={selected.run} peer={selected.similarSession}/>
    {/if}
    <RunInterpretation kilometers={journey?.kilometers()??null} showRange={k=>journey?.showRange(k)} recovery={report.context} loads={selected.precedingLoad} {reviewNames} refresh={sourceRefresh+revision+weatherRefresh} inspect={(start,len)=>inquiry?.openInterval(start,len)} showComparisons={()=>inquiry?.showComparisons()} showSections={()=>inquiry?.showSections()}
      priorRuns={selected.priorRuns} longerRuns={selected.longerRuns} days={selected.windowDays??report.windowDays} {openDiary} group={comparison} mixed={selected.mixed} run={selected.run} {insight}
      food={report.food} usual={report.usual} sleep={report.context.metrics.sleepSeconds.retained?null:report.context.metrics.sleepSeconds.reference.current}
      load={report.context.previousTraining.load} covered={report.context.previousTraining.activityCoverage}/>
   {/if}
   {#if !beltOff}
    <section class="ra-card ra-reference" aria-label="Tempo i puls">
  <div class="comparison-header">
   {#if selected && report}<h4>Usporedba s prethodnih {selected.windowDays??report.windowDays} dana</h4>{/if}
  <label class="period">Usporedno razdoblje
   <select bind:value={period}>
    <option value="auto">Automatski</option>
    {#each [7,28,56,84] as days}<option value={String(days)}>{days} dana</option>{/each}
   </select>
  </label>
  </div>

    <label class="belt"><input type="checkbox" bind:checked={confirmed}/> Samo potvrđene namjene u sažetku</label>
    {#if confirmed&&(selected.run.plan?.intent==='undecided'||selected.run.plan?.status==='inferred')}<small>Potvrdi namjenu odabranog trčanja za strogu usporedbu.</small>{/if}
    {#if groups.length}
     <small class="scope">Puls ili tempo odaberi na kartici. Isti izbor koriste istraživanje i obrasci prehrane.</small>
     <div class="performance" role="group" aria-label="Odaberi pokazatelj za analizu UH">
      {#each groups as group (group.metric)}
       {@const partialIntent=group.samePurpose!=null&&group.samePurpose<group.count}
       <button type="button" aria-pressed={comparison===group} onclick={()=>metric=group.metric}>
        <span>{title(group)}</span>
        {#if group.delta===null}
         <strong>{group.status==='missingCurrent'?'Nedostaje aktualno mjerenje':'Nema prihvaćenih referenci'}</strong>
        {:else if Math.abs(group.delta)<.05}
         <strong>Jednak referenci</strong>
        {:else}
         <strong>{group.notable&&!partialIntent?'Osjetno ':''}{position(group.delta,group.metric==='paceSecondsPerKm')} · {metricValue(Math.abs(group.delta),group.unit)}</strong>
        {/if}
        {#if group.reference!=null}
         <small>{group.count} trčanja · {group.metric==='paceSecondsPerKm'?'Medijan '+pace(group.reference):'Prosjek '+metricValue(group.reference,'bpm')} · {group.distinctDates} {group.distinctDates===1?'datum':'datuma'}{group.distinctDates<3?' · mali uzorak':''}</small>
         {#if group.inferredCount}<small>Iz naziva prepoznato · {group.inferredCount}</small>{/if}
         {#if partialIntent}
          <small>Opisno · ista namjena potvrđena za {group.samePurpose} od {group.count} trčanja</small>
         {/if}
        {/if}
       </button>
      {/each}
     </div>
    {:else}
     <p>Nema usporedivih trčanja za odabrane uvjete.</p>
    {/if}
    {#if coverage}<small class="scope">Arhiva aktivnosti · {coverage.completeDays} od {coverage.expectedDays} dana. Razlike su opisne i ne dokazuju uzrok.</small>{/if}
    </section>
   {/if}
   <section class="ra-card ra-tools" aria-label="Detalji izvedbe">
   <h3>Izvedba i usporedbe</h3>
   {#key selected.run.id}
    {#if selected.run.plan && ['running','track_running','trail_running'].includes(selected.run.type)}
     <RunPurpose id={runId} day={reportDay} plan={selected.run.plan} total={selected.run.distanceMeters??0}
      refresh={sourceRefresh} changed={()=>sourceRefresh++} showPlan={()=>journey?.openPlan()}
      inspect={(start,len)=>inquiry?.openInterval(start,len)}/>
    {/if}
    {#if ['running','track_running','trail_running'].includes(selected.run.type)}
     <RunRetrospective day={reportDay} activityId={runId} refresh={revision+sourceRefresh+weatherRefresh} onInsight={modelNote}/>
    {/if}
    {#if ['running','track_running','trail_running'].includes(selected.run.type)&&(selected.run.distanceMeters??0)>=1000}
     <RunJourney {reviewNames} bind:this={journey} id={runId} day={reportDay} total={selected.run.distanceMeters!}
      intent={selected.run.plan?.intent??'undecided'} refresh={sourceRefresh}
      inspect={(start,len,options)=>inquiry?.openInterval(start,len,options)}/>
    {/if}
   {/key}
   {#key runId+reportDay}<RunPurposeHistory bind:this={prior} day={reportDay} refresh={sourceRefresh} changed={()=>sourceRefresh++}/>{/key}
   <RunBackup changed={()=>sourceRefresh++}/>
   </section>
   {#if !beltOff&&['running','track_running','trail_running'].includes(selected.run.type)}
   <section class="ra-card ra-weather" aria-label="Uvjeti i osobni čimbenici">
    <h3>Uvjeti i oporavak</h3>
   {#key reportDay+'|'+runType+'|'+runId}
    <RunConditions analysis day={reportDay} activityId={runId} activityType={runType??''} revision={sourceRefresh} onReport={acceptConditions} onSources={showSources}/>
   {/key}
    {#key runId}
     <RunPersonalQuestions day={reportDay} activityId={runId} refresh={revision+sourceRefresh} {openDiary} weatherChanged={()=>weatherRefresh++}/>
    {/key}
   </section>
   {/if}
   {#if selected.run.type==='treadmill_running'}
    <label class="belt"><input type="checkbox" checked={treadmill} onchange={ev=>{treadmill=ev.currentTarget.checked}}> Usporedi zabilježene treninge na traci</label>
    {#if treadmill}<p class="quiet">Nagib, kalibracija i identitet trake mogu biti nepotvrđeni.</p>{/if}
   {/if}
  {:else if requested}
   <p role="status">Odabrano trčanje nije dostupno za ovaj datum.</p>
   {#if report.workouts.length}<button class="btn" onclick={()=>{id=report!.workouts[0].run.id;metric='';treadmill=false}}>Prikaži dostupno trčanje</button>{/if}
  {:else}
   <p>{report.coverage.selectedDayComplete?'Nema evidentiranog trčanja za taj dan.':'Arhiva za odabrani dan nije potvrđena kao potpuna. Nema dostupnog trčanja.'}</p>
   {#if report.latestRunDate}
    <button class="btn" onclick={()=>changeRunDate(report!.latestRunDate!)}>Prikaži zadnje trčanje · {shortDay(report.latestRunDate)}</button>
   {/if}
   <p class="quiet">Za drugi dan odaberi datum uz ikonu kalendara u Analizi trčanja.</p>
  {/if}
 {/if}
 {#if open && updating && selected && !beltOff}<p role="status">Učitavanje novog razdoblja…</p>
 {/if}
 {#if open && report && !error}
  <section class="ra-card ra-food">
  <h3>Prehrana i praćenje</h3>
  {#if selected}
   {#if !beltOff}
    {#key selected.run.id}
     <RunInquiry {reviewNames} total={selected.run.distanceMeters??0} outdoor={["running","trail_running","track_running"].includes(selected.run.type)} bind:this={inquiry} day={reportDay} id={runId} treadmill={requestBelt}
       metric={metric||comparison?.metric||'avgHeartRate'} onMetric={next=>metric=next}
       {revision} {sourceRefresh} {insight} {openDiary}/>
    {/key}
   {/if}
   <div class="next">
    <a href="#nutrition-diary" onclick={()=>openDiary(report!.food.date)}>Otvori prethodni dnevnik</a>
    {#if comparison && period!=='84' && (selected.windowDays??report.windowDays)<84 && comparison.status!=='missingCurrent' &&
       (comparison.distinctDates<3 || carbContrast(comparison).availableDays<3)}
     <button class="btn widen" onclick={()=>period='84'}>Potraži slična trčanja do 84 dana unatrag</button>
    {/if}
   </div>
   <details class="intake">
    <summary>Dnevnik i izvori UH · {shortDay(report.food.date)} – {shortDay(report.date)}</summary>
    <RunFuel food={report.food} usual={report.usual} runDay={report.runDayFood} {openDiary}/>
   </details>
  {:else}
   <a href="#nutrition-diary" onclick={()=>openDiary(report!.food.date)}>Otvori prethodni dnevnik</a>
  {/if}
  <details class="ra-method">
   <summary>Referentna trčanja, dnevnik i pokrivenost</summary>
  {#if comparison}
   {@const item=carbContrast(comparison)}
   <h4>{title(comparison)}</h4>
   {#if comparison.reasons}
    <p>Razlozi isključenja u široj usporedbi · {Object.entries(comparison.reasons).filter(([,n])=>n>0).map(([k,n])=>(reasonLabels[k]??'ostalo')+' '+n).join(' · ')||'nema odbijenih'}</p>
   {/if}
   <p>{item.basis==='recorded'?'Medijan prema dnevnicima':'Medijan UH prema EU definiciji'} {metricValue(item.reference,'g')} · {item.availableDays} od {item.referenceDays} dnevnika{item.estimatedDays?' · uključuje procjene':''}</p>
   {#if item.basis==='recorded'}
    <p class="quiet">Uspoređujemo grame upisane u dnevnik. Izvori mogu različito računati vlakna.</p>
   {/if}
   {@const energy=comparison.nutrition.kcal}
   {#if energy.delta!=null}
    <p>Energija dan prije · {Math.abs(energy.delta)<.05?'jednaka medijanu':fmt(Math.abs(energy.delta))+' kcal '+(energy.delta>0?'više':'manje')} · medijan {fmt(energy.reference)} kcal ({energy.availableDays}/{energy.referenceDays} dnevnika){energy.estimatedDays||energy.current.estimated?' · uključuje procjene':''}</p>
   {/if}
   {#if period==='auto'}<p class="quiet">Automatski odabir traži po tri datuma za tempo i puls. Pri istoj pokrivenosti prednost ima razdoblje s više potpunih prethodnih dnevnika UH, do tri po pokazatelju. {selected?.windowReason==='diaryCoverage'?'Ovaj je prozor proširen zbog dnevnika.':''}</p>{/if}
   <p>Kartice za tempo i puls uključuju sva slična trčanja. Za zajedničku usporedbu UH i izvedbe za odabrani pokazatelj trebaju najmanje tri različita datuma s potpunim, potvrđenim unosom UH dan prije. Isti dnevnik broji se jednom, a trčanja istog dana čine jedan rezultat. Za dodatne uvjete i prethodne parove otvori „Istraži prehranu i izvedbu”.</p>
   <p>Šira usporedba svih sličnih trčanja od {selected?.start??report.start} · {coverage?.completeDays} od {coverage?.expectedDays} dana s potvrđenom pokrivenošću arhive. Raniji trening istog dana ulazi kad je redoslijed poznat.</p>
   <p>Isti Garmin podtip, udaljenost ±10 % i razlika uspona do 20 m (osim pri izričitoj usporedbi na traci). Za tempo dopuštamo razliku pulsa do 5 bpm, za puls razliku tempa do 10 s/km.</p>
   <p>Za isticanje trebaju tri referentna datuma, razlika od najmanje 5 s/km ili 3 bpm i više od medijana apsolutnih odstupanja. Uspoređujemo prosjeke cijelih treninga.</p>
   <p>Runna · povezuje se jedan plan s jednim trčanjem istog datuma uz odstupanje udaljenosti do 10 %. Nepoznata svrha ostaje označena. Isključeno po namjeni · {selected?.planExcluded??0}.</p>
   <p>Trasa, podloga i vrijeme mogu utjecati na ovu usporedbu. Podaci opisuju zabilježene razlike.</p>
  {/if}
   {#if report.food.contributions}
    {#each nutrients as [key,label]}
     {@const recorded=key==='carbs' && report.food.contributions.recordedCarbs}
     {@const entries=recorded || report.food.contributions[key]}
     {#if entries.length}
      <h4>{label} · najveći poznati pojedinačni doprinosi{recorded?' prema dnevniku':''}</h4>
      <ul class="reference-list">{#each entries as item}
       <li>{mealLabels[item.meal]??'Obrok'} · {item.name} · {metricValue(recorded?item.recordedCarbs??null:item[key],report.food.metrics[key].unit)}
        {item.estimated||(!recorded&&key==='carbs'&&item.carbsEstimated)?' · uključuje procjenu':''}</li>
      {/each}</ul>
     {/if}
    {/each}
   {/if}
   {#each Object.entries(report.context.metrics) as [key,metric]}
    <div>{healthNames[key]} · {contextValue(key,metric.reference.current,metric.reference.unit)}{metric.retained?' (ranije očitanje)':''} · osobni medijan {contextValue(key,metric.reference.median28d,metric.reference.unit)}</div>
   {/each}
   {#if comparison}
    {@const group=comparison}
    <p class="quiet">Referentna vrijednost {metricValue(group.reference,group.unit)} · {group.count} trčanja. Medijan apsolutnih odstupanja {metricValue(group.mad,group.unit)}.</p>
    {#if group.samePurpose!=null}
     <p>Trčanja iste potvrđene namjene · {group.samePurpose}/{group.count}. Ostalima namjena nije potvrđena.</p>
    {/if}
    {#if group.references.length}<ul class="reference-list">{#each group.references as item (item.run.id)}
     <li><a href="#activity-details" onclick={()=>document.dispatchEvent(new CustomEvent('analytics:activity-select',{detail:item.run}))}>{item.run.name || 'Trčanje'}</a> · {item.run.date} · {pace(item.run.paceSecondsPerKm)} · {metricValue(item.run.avgHeartRate,'bpm')}
      <RunContext run={item.run} compact/>
      <p class="quiet">Dnevnik {item.food.date} · {item.food.complete?'potvrđen':'nepotvrđen'}{#if item.food.entryCount} · energija {@render foodMetric(item.food.metrics.kcal)} · ugljikohidrati {@render foodMetric(item.food.metrics.carbs)}{:else} · nema unosa{/if}</p>
      {#if item.conditions?.status}<p class="quiet">Uvjeti na traci · {item.conditions.status==='confirmed'?'potvrđeni':item.conditions.status==='different'?'različiti':'djelomično poznati ili nepoznati'}</p>{/if}
     </li>
    {/each}</ul>{/if}
   {/if}
  </details>
  <NutritionPatterns metric={comparison?.metric??(metric||'avgHeartRate')} onMetric={(next:string)=>metric=next} {date} {revision} {sourceRefresh} subtype={runType} treadmill={requestBelt}/>
  </section>
 {/if}
 {#if open}
  <details class="analysis-help">
   <summary>Pomoć i primjeri</summary>
   <p>Četiri izmišljena treninga za vježbu čitanja rezultata. Odgovori ostaju na ovom uređaju.</p>
   <a href={checkUrl} target="_blank" rel="noopener noreferrer">Provjeri razumljivost na četiri primjera ↗</a>
   <a href={checkUrl} download="provjera-trcanja.html">Preuzmi primjere za drugog trkača</a>
  </details>
 {/if}
</div>

<style>
 .comparison-header,.next{display:flex;align-items:center;justify-content:space-between;gap:.35rem 1rem;flex-wrap:wrap}
 .comparison-header h4{margin:0}
 .next{font-size:var(--studio-ui-text-detail,var(--text-detail));margin:0 0 .4rem}
 .next a{display:inline-flex;align-items:center;min-height:var(--studio-ui-touch,44px);font-weight:600}
 .period {display:flex;align-items:center;justify-content:space-between;gap:.45rem;flex-wrap:wrap;font-size:var(--studio-ui-text-detail,var(--text-detail));color:var(--muted);margin:0}
 .period select {width:auto;min-height:var(--studio-ui-touch,44px);max-width:100%}
 .switch{display:flex;align-items:center;gap:.45rem;flex-wrap:wrap;font-size:var(--studio-ui-text-detail,var(--text-detail))}
 .switch .picker{position:relative;display:grid;align-items:center;min-width:0;width:8.7rem}
 .switch .picker span{display:flex;align-items:center;justify-content:center;gap:.38rem;min-height:var(--studio-ui-touch,44px);border:1px solid var(--line);border-radius:.6rem;background:var(--bg);color:var(--text);font-variant-numeric:tabular-nums}
 .switch .picker svg{color:var(--cyan)}
 .switch .picker input{position:absolute;inset:0;width:100%;height:100%;max-width:100%;opacity:0;cursor:pointer}
 .switch .picker:focus-within span{visibility:hidden}
 .switch .picker input:focus{opacity:1}
 .switch :is(input,select,button){min-height:var(--studio-ui-touch,44px);min-width:0;max-width:100%;width:auto;font:inherit}
 .switch select{flex:1 1 7rem;max-width:min(100%,21rem)}
 .switch input{color-scheme:dark;background:var(--bg);color:var(--text);border-radius:.6rem;border:1px solid var(--line);padding:.35rem .5rem}
 .switch button{color:var(--cyan);padding:.4rem .6rem}
 @media(max-width:500px){
   .switch{gap:.3rem}
   .switch select{flex:1 1 5rem;padding-inline:.35rem!important}
   .switch .picker{width:7.8rem}
   .switch input{padding-inline:.22rem}
   .switch button{padding-inline:.42rem}
   .switch.past select{flex-basis:3.8rem}
   .analysis :global(.workout .action a){font-size:var(--studio-ui-text-detail,var(--text-detail))}
 }
 .run-choice {margin:.75rem 0 0;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:.8rem}
 h4 {margin:1rem 0 .4rem}
 .performance{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.5rem;margin-top:.5rem}
 .performance button{display:flex;flex-direction:column;align-items:flex-start;text-align:left;gap:.22rem;padding:.65rem .8rem;min-width:0;white-space:normal;overflow-wrap:anywhere;line-height:1.4;background:var(--surface);border:1px solid var(--line);border-radius:.7rem;cursor:pointer}
 .performance button[aria-pressed=true]{border-color:var(--cyan);background:color-mix(in srgb,var(--cyan) 7%,var(--surface));box-shadow:inset 0 -2px var(--cyan)}
 .performance button[aria-pressed=true] span{color:var(--cyan)}
 .performance button:hover{border-color:var(--cyan)}
 .performance span,.performance small{font-size:var(--studio-ui-text-detail,var(--text-detail));color:var(--muted)}
 .performance span{font-weight:600}
 .performance strong{font-size:1.06rem;color:var(--text)}
 .widen{white-space:normal;min-height:var(--studio-ui-touch,44px)}
 @media(max-width:520px){.performance button{padding:.6rem}.performance strong{font-size:1rem}}
 label.belt {display:flex;align-items:center;gap:.45rem;margin-top:.5rem;min-height:var(--studio-ui-touch,44px)}
 label.belt input {width:20px;min-height:20px}
 .reference-list {padding-inline-start:1.2rem}
 .reference-list p {margin:.2rem 0 .55rem}
 .analysis>details {margin-top:.7rem}
</style>
