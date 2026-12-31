<script lang="ts">
 import {onMount,untrack,tick,flushSync} from 'svelte';
 import './run-analysis.css';
 import './insights/insights.css';
 import RunCatalog from './insights/RunCatalog.svelte';
 import RunInsights from './insights/RunInsights.svelte';
 import {showMonitor,showNutrition,showPurposes} from '../lib/runTools';
 import {guardPress} from '../lib/runEvidence';
 import {viewIsActive} from '../lib/dashboardViews';
 import {dailyRevision,onRemoteNutritionChange} from '../lib/dailyNutritionCache';
 import {analyseRun,analysisTarget} from '../lib/selectedRun';
 import {daily,useOverviewV1} from '../overview/day';
 import {overviewTraining,workout} from '../lib/overviewTraining';
 import {diaryCarbContrast} from '../lib/diaryCarbContrast';
 import RunContext from './RunContext.svelte';
 import RunBackup from './RunBackup.svelte';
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
 let sources=$state.raw<SourceStatus|null>(null);
 function showSources(value:SourceStatus){sources=value}
 function showActivity(run:Run){
   if(location.hash==='#run-analysis'){
     history.replaceState({...history.state,returnToRun:{activityId:run.id,activityType:run.type,date:run.date}},'');
   }
   document.dispatchEvent(new CustomEvent('analytics:activity-select',{detail:run}));
 }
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
 let archiveRefresh=$state(0),conditionsRefresh=$state(0);
 let open=$state(true),report=$state<Report|null>(null), error=$state(false), retry=$state(0);
 let inquiry=$state<RunInquiry>();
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
   // Completing a dashboard read is not a new sync. Nutrition, the selector
   // and the selected activity have different inputs, regardless of latency.
   function runInputs(payload:typeof dashboardSnapshot){
    const data=payload?.normalized as Record<string,unknown>|undefined;
    const activities=[data?.activities,data?.activitiesOnDate,data?.activity];
    const current=activities.flat().find(row=>row && typeof row==='object' && 'id' in row && String(row.id)===runId);
    return {
     archive:JSON.stringify(activities),
     conditions:JSON.stringify(current),
     context:JSON.stringify([data?.runnaSchedule,data?.sleep,data?.hrv,
       data?.dailySummary,data?.energyHistory,data?.dailyTrends])
    };
   }
   function sync(){
     // Studio also closes a panel when it hides the entire tool. That is navigation,
     // not a request to discard this run's zoom, selected range or local conditions.
     if(location.hash==='#nutrition-diary'||!viewIsActive('performance')||panel.closest('[data-nav-group]')?.hasAttribute('hidden'))return;
     open=panel.open;
     if(!open)return;
     const day=selectedDate();
     if(snapshot!==dashboardSnapshot && snapshot?.date===day && dashboardSnapshot?.date===day &&
        (!snapshot.generatedAt || snapshot.generatedAt!==dashboardSnapshot.generatedAt)){
       if(snapshot.continuation||snapshot.continuationDeferred){
        const before=runInputs(snapshot),after=runInputs(dashboardSnapshot);
        if(before.archive!==after.archive)archiveRefresh++;
        if(before.conditions!==after.conditions)conditionsRefresh++;
        if(before.archive!==after.archive||before.context!==after.context)sourceRefresh++;
       }else{
        // A new sync can bring FIT, GPS or weather even without a new summary.
        archiveRefresh++;conditionsRefresh++;sourceRefresh++;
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
   // Restore the compact selector's height before checking the pointer target.
   const stopGuard=guardPress(panel,5,()=>flushSync(checkScroll));
   const stop=onRemoteNutritionChange(sync);
   sync();
   window.addEventListener('run:purpose-changed',()=>sourceRefresh++,{signal});
   function checkScroll(){
    compact=!!frame&&frame.getBoundingClientRect().top<-48;
   }
   window.addEventListener('scroll',checkScroll,{signal,passive:true,capture:true});
   return ()=>{events.abort();stopGuard();stop()};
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

 function purposeChanged(){window.dispatchEvent(new Event('run:purpose-changed'))}
 function changeRunDate(day:string){
   selectDay(day);
   window.dispatchEvent(new Event('dashboard:scroll-analysis'));
 }
 function selectDay(day:string){
   const input=document.querySelector<HTMLInputElement>('#date');
   if(input && input.value!==day){input.value=day;input.dispatchEvent(new Event('change',{bubbles:true}));}
 }
 function openDiary(day:string){
   const run=selected?.run;
   if(location.hash==='#run-analysis'&&run){
     history.replaceState({...history.state,returnToRun:{activityId:run.id,activityType:run.type,date:run.date}},'');
   }
   if(window.location.hash!=='#nutrition-diary')window.location.hash='#nutrition-diary';
   selectDay(day);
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
 type View='overview'|'laps'|'metrics'|'compare';
 type LapMode='wind'|'watch'|'km'|'work'|'';
 type Mode='similar'|'journey'|'interval'|'questions'|'expected'|'direct';
 const tabs=[['overview','Pregled'],['laps','Dionice'],['metrics','Pokazatelji'],['compare','Usporedba']] as const;
 let view=$state<View>('overview'),mode=$state<Mode>('similar'),group=$state(''),lapMode=$state<LapMode>('');
 let loaded=$state(false),range=$state<[number,number]|null>(null);
 let visited=$state<Partial<Record<Mode,boolean>>>({});
 let compact=$state(false),settings=$state(false);
 let toolbar=$state<HTMLElement>(),frame=$state<HTMLElement>();
 const outdoor=$derived(['running','track_running','trail_running'].includes(runType??''));
 const hasJourney=$derived(outdoor&&(selected?.run.distanceMeters??0)>=1000);
 const summary=$derived(notes.summary?.id===runId&&notes.summary.day===reportDay?notes.summary:null);
 const work=$derived(summary?.work??[]);
 const hasRecovery=$derived(!!(selected?.sauna&&selected.fuel||report?.food.entryCount||report?.runDayFood?.entryCount||Object.values(report?.context.metrics??{}).some(m=>!m.retained&&m.reference.current!=null)||report?.context.previousTraining.load!=null));
 const fallback=$derived([
   ...(report?.workouts??[]).map(({run:r})=>({id:r.id,day:r.date,name:r.name||'Trčanje',date:r.startedAt??r.date,type:r.type})),
   ...recent.map(r=>({id:r.id,day:r.date,name:r.name,date:r.startStamp,type:r.type}))
 ]);
 const currentWeather=$derived(runSources?.current);
 const weather=$derived(currentWeather?.showKilometers?{...currentWeather,showKilometers:openWind}:currentWeather);
 const windSection=$derived(view==='laps'&&lapMode==='wind'&&!!currentWeather?.showKilometers);
 const half=$derived(insight?.activityId===runId?insight:null);
 const part=$derived.by(()=>{
   if(!range||!selected?.run.distanceMeters||!hasJourney)return;
   const start=Math.ceil(range[0]*selected.run.distanceMeters);
   const length=Math.floor(range[1]*selected.run.distanceMeters)-start;
   if(length>=1000)return {start,length};
 });
 let shown='';
 $effect(()=>{
   if(!runId)return;
   const key=reportDay+'|'+runType+'|'+runId;
   if(shown===key)return;
   shown=key;
   loaded=false;range=null;group='';lapMode='';visited={};mode='similar';view='overview';
   notes.model='';notes.pattern='';notes.carbs=false;
 });
 $effect(()=>{
   if(notes.intake?.id===runId&&notes.intake?.day===reportDay&&runId)openMode('similar');
 });
 $effect(()=>{
   if(view==='compare'&&!beltOff)visited[mode]=true;
 });
 function navigate(next:View,lap?:LapMode){
   if(lap!==undefined)lapMode=lap;
   view=next;
   if(frame && frame.getBoundingClientRect().top<0)frame.scrollIntoView({block:'start'});
 }
 async function openMode(next:Mode){
   mode=next;
   navigate('compare');
   await tick();
 }
 notes.activate=openMode;
 async function showBlocks(){
   await openMode('similar');
   const block=frame?.querySelector<HTMLDetailsElement>('.measured-blocks');
   if(block){block.open=true;block.querySelector('summary')?.focus();block.scrollIntoView({block:'center'})}
 }
 async function openWind(){
   const show=currentWeather?.showKilometers;
   if(!show)return;
   navigate('laps','wind');
   await tick();
   if(currentWeather?.showKilometers===show)show();
 }
 async function inspect(start:number,length:number,options?:import('../lib/runProgression').IntervalOptions){
   await openMode('interval');
   await inquiry?.openInterval(start,length,options);
 }
 async function historyRange(key?:'pace'|'pulse'){
   await openMode('journey');
   if(key)await journey?.showRange(key);else await journey?.openPlan();
 }
 function keys(e:KeyboardEvent){
   const i=tabs.findIndex(([key])=>key===view);
   const next=({ArrowLeft:(i+3)%4,ArrowRight:(i+1)%4,Home:0,End:3} as Record<string,number>)[e.key];
   if(next===undefined)return;
   e.preventDefault();
   navigate(tabs[next][0]);
   toolbar?.querySelectorAll<HTMLButtonElement>('[role=tab]')[next]?.focus({preventScroll:true});
 }
 function reviewNames(ids:string[]){showPurposes(ids)}
 function broader(){
   showNutrition({date,subtype:runType,treadmill:requestBelt,metric:comparison?.metric??(metric||'avgHeartRate')});
 }
 function signedDelta(n:number,unit:string){
   return (n>0?'+':n<0?'−':'')+fmt(Math.abs(n),1)+' '+unit;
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


<div class="analysis" aria-busy={updating} bind:this={frame}>
 {#if open}
  <div class="run-bar" bind:this={toolbar}>
   <RunCatalog active={runId} revision={archiveRefresh} day={date} {changeRunDate} {fallback} {compact}/>
   {#if selected}
    <div role="tablist" aria-label="Analiza trčanja" class="view-tabs">
     {#each tabs as [key,label]}
      <button role="tab" id={'run-tab-'+key} aria-selected={view===key} tabindex={view===key?0:-1}
       aria-controls="run-view" onclick={()=>navigate(key)} onkeydown={keys}>{label}</button>
     {/each}
    </div>
   {/if}
  </div>
 {/if}
 {#if error&&report}<p role="alert">Obnova nije uspjela. Zadržani su prethodni podaci. <button class="btn" onclick={()=>retry++}>Pokušaj ponovno</button></p>{/if}
 {#if error&&!report}
  <p role="alert">Pregled trenutačno nije dostupan. <button class="btn" onclick={()=>retry++}>Pokušaj ponovno</button></p>
 {:else if open&&!report}
  <p role="status">Učitavanje lokalnih podataka…</p>
 {:else if open&&report}
  {#if selected}
   {@const run=selected.run}
   <div role="tabpanel" tabindex="0" aria-labelledby={'run-tab-'+view} id="run-view">
    {#key reportDay+'|'+runType+'|'+runId}
     {#snippet observations()}
      <div class="summary-notes">
       {#if summary?.targets}
        <button onclick={()=>showBlocks()}>Odstupanje do 5 s/km od cilja · <b>{summary.hits} / {summary.targets}</b> <span>Izvedeni blokovi ↗</span></button>
       {/if}
       {#if half?.pulseDelta!=null && half.paceDelta!=null && currentWeather?.showKilometers}
        <button onclick={()=>{navigate('laps','wind')}}>Druga polovica · puls <b>{signedDelta(half.pulseDelta,'bpm')}</b> uz {half.similarPace?'sličan':'različit'} tempo <span>Usporedi polovice ↗</span></button>
       {:else if comparison?.notable && comparison.delta!=null && comparison.distinctDates>=3 && comparison.samePurpose===comparison.count}
        <button onclick={()=>openMode('similar')}>{title(comparison)} <b>{signedDelta(comparison.delta,comparison.unit)}</b> <span>{comparison.count} usporedivih trčanja ↗</span></button>
       {/if}
      </div>
     {/snippet}
     {#if !loaded && view==='overview'}
      <RunHeader {run} tempo={pace(run.paceSecondsPerKm)} pulse={metricValue(run.avgHeartRate,'bpm')}/>
     {/if}
     <RunInsights {run} revision={archiveRefresh+retry} {weather} {inspect} saved={()=>retry++}
      {view} {navigate} {hasRecovery} {work} {observations} bind:range bind:group bind:loaded bind:lapMode/>
     {#if view==='overview'}
      <div class="meta-line">
       {#if !loaded}<RunContext {run} compact/>{:else if run.plan}<RunContext run={{plan:run.plan}} compact/>{/if}
       <div class="links">
        <a href="#activity-details" onclick={()=>showActivity(run)}>Detalji aktivnosti</a>
        {#if inOverview}<a href="#day-flow" onclick={showInFlow}>Prikaži u Tijeku dana</a>{/if}
       </div>
      </div>
      {#if run.plan&&outdoor}
       <RunPurpose id={runId} day={reportDay} plan={run.plan} total={run.distanceMeters??0}
        refresh={sourceRefresh} changed={purposeChanged} showPlan={()=>historyRange()} {inspect}/>
      {/if}
     {/if}
     <div hidden={view!=='overview'} class="monitor-result">
      <RunMonitor selected={{day:reportDay,activityId:runId}} refresh={revision+sourceRefresh+weatherRefresh}/>
     </div>
     {#if outdoor}
      <div class="ra-weather" hidden={!windSection && !(view==='metrics'&&(group==='uvjeti'||!loaded||runSources?.weather==='Nedostupno'&&!currentWeather?.readings)) && !(view==='laps'&&!loaded)}>
       <RunConditions analysis day={reportDay} activityId={runId} activityType={runType??''} revision={conditionsRefresh}
        onReport={acceptConditions} onSources={showSources} segmentsOnly={windSection} embedded={loaded}/>
      </div>
     {/if}
     {#if view==='metrics' && (group==='recovery'||!loaded) && hasRecovery}
      <div class="recovery">
       {#if selected.sauna && selected.fuel}
        <RunRecoveryContext sauna={selected.sauna} fuel={selected.fuel} days={selected.windowDays??report.windowDays}
          pulse={run.avgHeartRate} duration={run.durationSeconds} rpe={run.review?.rpe}/>
       {/if}
       <section class="ra-card">
        <h3>Priprema za trčanje</h3>
        <dl class="prep">
         {#each Object.entries(report.context.metrics) as [key,item]}
          {#if healthNames[key]&&!item.retained&&item.reference.current!=null}
           <div><dt>{healthNames[key]}</dt>
            <dd>{contextValue(key,item.reference.current,item.reference.unit)}
             {#if item.reference.median28d!=null}
              <small>Osobni medijan · {contextValue(key,item.reference.median28d,item.reference.unit)}</small>
             {/if}
            </dd>
           </div>
          {/if}
         {/each}
         {#if report.context.previousTraining.load!=null}
          <div><dt>Opterećenje dan prije</dt><dd>{fmt(report.context.previousTraining.load,0)}{report.context.previousTraining.activityCoverage?'':' · nepotpuno'}</dd></div>
         {/if}
         {#if report.food.entryCount}
          <div><dt>Ugljikohidrati dan prije</dt><dd>{@render foodMetric(report.food.metrics.carbs)}
            <small>{report.food.complete?'Potvrđen dnevnik':'Nepotvrđen dnevnik'}</small></dd></div>
         {/if}
        </dl>
        <div class="links">
         <a href="#nutrition-diary" onclick={()=>openDiary(report!.food.date)}>Otvori prethodni dnevnik · {shortDay(report.food.date)}</a>
         <button onclick={broader}>Obrasci prehrane ↗</button>
        </div>
        <details class="intake">
         <summary>Dnevnik i izvori UH · {shortDay(report.food.date)} – {shortDay(report.date)}</summary>
         <RunFuel food={report.food} usual={report.usual} runDay={report.runDayFood} {openDiary}/>
        </details>
       </section>
      </div>
     {/if}
    {/key}
    {#if view==='compare'}
     {#if run.type==='treadmill_running'}
      <label class="belt"><input type="checkbox" checked={treadmill} onchange={ev=>{treadmill=ev.currentTarget.checked}}> Usporedi zabilježene treninge na traci</label>
      {#if treadmill}<p class="quiet">Nagib, kalibracija i identitet trake mogu biti nepotvrđeni.</p>{/if}
     {/if}
     {#if !beltOff}
      <div class="comparison-bar">
       <label>Način usporedbe
        <select bind:value={mode} aria-label="Način usporedbe">
         <option value="similar">Slična trčanja · tempo i puls</option>
         <option value="direct">S drugim trčanjem</option>
         {#if hasJourney}<option value="journey">Ista dionica ranijih trčanja</option>{/if}
         <option value="interval">Dionice i spremljena pitanja</option>
         {#if outdoor}
          <option value="questions">Osobni čimbenici</option>
          <option value="expected">Očekivana izvedba</option>
         {/if}
        </select>
       </label>
       {#if part}
        <button class="btn" onclick={()=>inspect(part!.start,part!.length)}>Usporedi odabir · {fmt(part.start/1000,2)} – {fmt((part.start+part.length)/1000,2)} km</button>
       {/if}
      </div>
     {/if}
    {/if}
    {#if !beltOff}
     <div hidden={view!=='compare'||mode!=='direct'}>
      {#if view==='compare' && mode==='direct'}
       <section class="ra-card">
        <h3>Usporedi dva trčanja</h3>
        <p>Trčanje A je trenutačni odabir. U usporedbi odaberi drugo trčanje B. Razlike se računaju kao A − B.</p>
        <RunComparisonLink {run} peer={outdoor?summary?.peer:selected.similarSession}/>
       </section>
      {/if}
     </div>
     <div class="similar-runs" hidden={view!=='compare'||mode!=='similar'}>
      {#if view==='compare' && mode==='similar'}
       {#if requestBelt && !updating && run.type==='treadmill_running' && selected.differentSegmentsDay}
        <p>Trening na traci od {shortDay(selected.differentSegmentsDay)} ima isti naziv, ali Garminove radne dionice se razlikuju.</p>
       {/if}
       {#if requestBelt && !updating && run.type==='treadmill_running' && selected.similarSession && run.distanceMeters}
        <RunSimilarSession activityId={run.id} treadmill reload={()=>retry++} session={selected.similarSession} day={run.date} km={run.distanceMeters/1000} detailed={true}/>
       {/if}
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
     <small class="scope">Odabrano trčanje − referenca. Pozitivna razlika znači viši puls ili sporiji tempo.</small>
     <div class="performance" role="group" aria-label="Odaberi pokazatelj za usporedbu">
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
      <RunInterpretation active={!!visited.similar||!!visited.direct} kilometers={journey?.kilometers()??null} showRange={k=>historyRange(k)}
        recovery={report.context} loads={selected.precedingLoad} {reviewNames} refresh={sourceRefresh+revision+weatherRefresh}
        {inspect} showComparisons={async()=>{await openMode('interval');await inquiry?.showComparisons()}}
        showSections={async()=>{await openMode('interval');await inquiry?.showSections()}}
        priorRuns={selected.priorRuns} longerRuns={selected.longerRuns} days={selected.windowDays??report.windowDays} {openDiary} group={comparison} mixed={selected.mixed} {run} {insight}
        food={report.food} usual={report.usual} sleep={report.context.metrics.sleepSeconds?.retained?null:report.context.metrics.sleepSeconds?.reference.current??null}
        load={report.context.previousTraining.load} covered={report.context.previousTraining.activityCoverage}/>
      {#if view==='compare' && mode==='similar'}
       <section class="ra-card ra-food">
        <div class="next">
         <a href="#nutrition-diary" onclick={()=>openDiary(report!.food.date)}>Otvori prethodni dnevnik</a>
         <button class="btn" onclick={broader}>Obrasci prehrane</button>
         {#if comparison && period!=='84' && (selected.windowDays??report.windowDays)<84 && comparison.status!=='missingCurrent' &&
           (comparison.distinctDates<3 || carbContrast(comparison).availableDays<3)}
          <button class="btn widen" onclick={()=>period='84'}>Potraži slična trčanja do 84 dana unatrag</button>
         {/if}
        </div>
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
       </section>
      {/if}
     </div>
     {#key reportDay+'|'+runType+'|'+runId}
      {#if visited.journey && hasJourney}
       <section class="ra-card" hidden={view!=='compare'||mode!=='journey'} aria-label="Usporedba dionica">
        <RunJourney {reviewNames} bind:this={journey} id={runId} day={reportDay} total={run.distanceMeters!}
         intent={run.plan?.intent??'undecided'} refresh={sourceRefresh} {inspect}/>
       </section>
      {/if}
      {#if visited.interval}
       <section class="ra-card" hidden={view!=='compare'||mode!=='interval'} aria-label="Dionice i spremljena pitanja">
        <RunTrackingNotice {date} {revision} {sourceRefresh}/>
        <RunInquiry {reviewNames} total={run.distanceMeters??0} {outdoor} bind:this={inquiry} day={reportDay} id={runId} treadmill={requestBelt}
         metric={metric||comparison?.metric||'avgHeartRate'} onMetric={next=>metric=next}
         {revision} {sourceRefresh} {insight} {openDiary}/>
       </section>
      {/if}
      {#if outdoor&&visited.questions}
       <section class="ra-card" hidden={view!=='compare'||mode!=='questions'} aria-label="Osobni čimbenici">
        {#if notes.pattern}<p class="pattern-note">{notes.pattern}</p>{/if}
        <RunPersonalQuestions day={reportDay} activityId={runId} refresh={revision+sourceRefresh} {openDiary} weatherChanged={()=>weatherRefresh++}/>
       </section>
      {/if}
      {#if outdoor&&visited.expected}
       <section class="ra-card" hidden={view!=='compare'||mode!=='expected'} aria-label="Očekivana izvedba">
        {#if notes.model}<p class="model-note">{notes.model}</p>{/if}
        <RunRetrospective day={reportDay} activityId={runId} refresh={revision+sourceRefresh+weatherRefresh} onInsight={modelNote}/>
       </section>
      {/if}
     {/key}
    {/if}
   </div>
  {:else if requested}
   <p role="status">Odabrano trčanje nije dostupno za ovaj datum.</p>
   {#if report.workouts.length}<button class="btn" onclick={()=>{id=report!.workouts[0].run.id;metric='';treadmill=false}}>Prikaži dostupno trčanje</button>{/if}
  {:else}
   <RunTrackingNotice {date} {revision} {sourceRefresh}/>
   <p>{report.coverage.selectedDayComplete?'Nema evidentiranog trčanja za taj dan.':'Arhiva za odabrani dan nije potvrđena kao potpuna. Nema dostupnog trčanja.'}</p>
   {#if report.latestRunDate}
    <button class="btn" onclick={()=>changeRunDate(report!.latestRunDate!)}>Prikaži zadnje trčanje · {shortDay(report.latestRunDate)}</button>
   {/if}
   <p class="quiet">Za drugi dan promijeni datum ili odaberi trčanje iz arhive.</p>
  {/if}
 {/if}
 {#if open && updating && selected && !beltOff}<p role="status">Učitavanje novog razdoblja…</p>
 {/if}
 {#if open}
  <details class="tool-settings" bind:open={settings}>
   <summary>Postavke alata</summary>
   {#if settings}
    <div class="links">
     <button onclick={()=>showPurposes([])}>Povijest namjena</button>
     <button onclick={showMonitor}>Automatske provjere</button>
     <button onclick={broader}>Obrasci prehrane</button>
    </div>
    {#if report&&!hasRecovery}
     <a href="#nutrition-diary" onclick={()=>openDiary(report!.food.date)}>Otvori prethodni dnevnik · {shortDay(report.food.date)}</a>
    {/if}
    <RunBackup changed={purposeChanged}/>
   {/if}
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


 .run-bar{z-index:15;align-self:start;position:sticky;top:var(--run-sticky-top,0px);background:var(--bg);padding-block:6px;min-width:0}
 .view-tabs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px;padding:4px;border:1px solid var(--line);border-radius:14px;background:var(--surface);margin-top:7px}
 .view-tabs button{font:inherit;font-weight:600;letter-spacing:-.01em;border:0;border-radius:10px;padding:0 3px;color:var(--muted);background:none;line-height:1.2}
 .view-tabs button[aria-selected=true]{color:var(--mint);background:color-mix(in srgb,var(--mint) 12%,var(--surface));box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--mint) 30%,transparent)}
 .view-tabs button:hover{color:var(--text);background:color-mix(in srgb,var(--text) 8%,var(--surface))}
 #run-view{min-width:0}
 #run-view > :global(*),.similar-runs> :global(*){min-width:0;max-width:100%;box-sizing:border-box}
 .similar-runs,.recovery{display:grid;grid-template-columns:minmax(0,1fr);gap:var(--ra-gap)}
 .summary-notes,.links,.meta-line,.comparison-bar{display:flex;align-items:center;gap:6px 16px;flex-wrap:wrap}
 .links button,.summary-notes button{border:0;background:transparent;font:inherit;line-height:1.5;text-align:left;padding:4px 0}
 .links :is(a,button),.summary-notes span{font-size:14px;font-weight:600;color:var(--cyan)}
 .links a{min-height:44px;display:inline-flex;align-items:center}
 .summary-notes button{font-size:14px;color:var(--text)}
 .summary-notes b{font-size:15px;color:var(--mint)}
 .summary-notes span{margin-left:4px}
 .meta-line,.comparison-bar{justify-content:space-between;margin-block:8px}
 .comparison-bar label{flex:1 1 270px;min-width:0;display:flex;align-items:center;flex-wrap:wrap;gap:6px 16px;font-weight:600}
 .comparison-bar select{flex:1 1 230px;font-weight:500;max-width:100%}
 .comparison-bar{margin-bottom:16px}
 .prep{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr));gap:12px}
 .prep dt{color:var(--muted);font-size:14px}
 .prep dd{font-weight:620}
 .prep dd :global(small){display:block;font-weight:400;color:var(--muted)}
 .tool-settings>summary{font-size:14px;font-weight:600}
 @container run-view (max-width:540px){
  .view-tabs{gap:1px;padding:3px;grid-template-columns:.9fr .88fr 1.12fr 1.1fr}
  .view-tabs button{font-size:clamp(12px,3.8cqi,14px);padding:0;letter-spacing:-.03em}
  .summary-notes{gap:0}
  .links :is(a,button){font-size:13px}
 }
 @container run-view (max-width:290px){
  .view-tabs{grid-template-columns:1fr 1fr}
 }
</style>
