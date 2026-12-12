<script lang="ts">
 import {onMount} from 'svelte';
 import './run-analysis.css';
 import {viewIsActive} from '../lib/dashboardViews';
 import {dailyRevision,onRemoteNutritionChange} from '../lib/dailyNutritionCache';
 import {analysisTarget} from '../lib/selectedRun';
 import {diaryCarbContrast} from '../lib/diaryCarbContrast';
 import RunContext from './RunContext.svelte';
 import RunConditions from './RunConditions.svelte';
 import RunInterpretation from './RunInterpretation.svelte';
 import WorkoutSummary from './WorkoutSummary.svelte';
 import NutritionPatterns from './NutritionPatterns.svelte';
 import {analytics,dashboardSnapshot,hoursMinutes,numberText as fmt,selectedDate} from '../lib/analyticsApi';

 import RunFuel from './RunFuel.svelte';
 import {mealLabels} from '../lib/nutritionApi';
 import {carbContrast, bestComparison, missingDiary, shortDay,
   type Metric, type Food, type Run, type Context, type Group, type Usual} from '../lib/trainingFuel';

 type Workout={verdict?:string;start?:string;windowDays?:number;coverage?:Report['coverage'];planExcluded?:number;run:Run;groups:Group[];mixed:boolean;method:string};
 type Report={date:string;latestRunDate?:string|null;start:string;windowDays:number;food:Food;usual?:Usual;runDayFood?:Food;context:Context;workouts:Workout[];
   coverage:{completeDays:number;expectedDays:number;selectedDayComplete:boolean}};

 let date=$state(selectedDate()),revision=$state(dailyRevision()),sourceRefresh=$state(0);
 let open=$state(true),report=$state<Report|null>(null), error=$state(false), retry=$state(0);
 let patterns=$state<NutritionPatterns>();
 let period=$state('auto');
 let id=$state('');
 let selectionDay=$state('');
 let treadmill=$state(false);
 const requestBelt=$derived(treadmill && selectionDay===date);
 const selected=$derived(report?.workouts.find(w=>w.run.id===id)??report?.workouts[0]);
 const primary=$derived(selected?.groups.find(g=>g.notable)??selected?.groups.find(g=>g.delta!==null));
 const coverage=$derived(selected?.coverage??report?.coverage);
 const comparison=$derived(selected && bestComparison(selected.groups,primary));
 const missing=$derived(report && selected && missingDiary(report.food,selected.groups));
 const nutrients=[['carbs','Ugljikohidrati'],['kcal','Energija']] as const;
 const dietReasons:Record<string,string>={
   empty_current_diary:'Prethodni dnevnik nema evidentiranih unosa.',
   unconfirmed_current_diary:'Prethodni dnevnik još nije potvrđen.',
   incomplete_current_nutrient:'Nedostaje potpuni zbroj za ovaj nutrijent.',
   no_usable_reference_diaries:'Nijedan referentni dnevnik nema potpuni potvrđeni zbroj.'
 };
 const healthNames:Record<string,string>={hrv:'Noćni HRV',restingHeartRate:'Puls u mirovanju',sleepSeconds:'Trajanje sna'};

 onMount(()=>{
   const panel=document.querySelector<HTMLDetailsElement>('#run-analysis-panel')!;
   const input=document.querySelector<HTMLInputElement>('#date')!;
   const events=new AbortController();
   const {signal}=events;
   let snapshot=dashboardSnapshot;
   function sync(){
     if(!viewIsActive('performance'))return;
     open=panel.open;
     if(!open)return;
     const day=selectedDate();
     if(snapshot!==dashboardSnapshot && snapshot?.date===day && dashboardSnapshot?.date===day)sourceRefresh++;
     snapshot=dashboardSnapshot;
     date=day;
     revision=dailyRevision();
   }
   panel.addEventListener('toggle',sync,{signal});
   input.addEventListener('change',sync,{signal});
   window.addEventListener('dashboard:navigation',sync,{signal});
   window.addEventListener('analytics:dashboard',sync,{signal});
   const stop=onRemoteNutritionChange(sync);
   sync();
   return ()=>{events.abort();stop()};
 });

 // The link in activity details can be clicked before this module is loaded.
 $effect(()=>{
   const target=$analysisTarget;
   if(!target||!open)return;
   if(target.date===date){
     id=target.activityId;
     selectionDay=date;
     treadmill=false;
   }
   analysisTarget.set(null);
 });

 $effect(()=>{
   revision;sourceRefresh;retry;
   const day=date, belt=requestBelt;
   report=null;error=false;
   if(!open)return;
   const controller=new AbortController();
   const query=new URLSearchParams({day,window:period});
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
     if(selectionDay!==day||!result.workouts.some(w=>w.run.id===id)){
       id=result.workouts[0]?.run.id??'';
       if(selectionDay!==day)treadmill=false;
       selectionDay=day;
     }
   }).catch(()=>{if(!controller.signal.aborted)error=true});
   return ()=>controller.abort();
 });

 function selectDay(day:string){
   const input=document.querySelector<HTMLInputElement>('#date');
   if(input && input.value!==day){input.value=day;input.dispatchEvent(new Event('change',{bubbles:true}));}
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
  {#if metric.value!==null && (metric.estimated || Number(metric.value)!==Number(recorded.value))}
   <small>Usporedivi zbroj {metricValue(metric.value,metric.unit)}{metric.estimated?' · uključuje preračun ili procjenu':''}.</small>
  {/if}
 {:else}
  {#if metric.value!==null}{metricValue(metric.value,metric.unit)}
  {:else if metric.knownSum!==null}Najmanje {metricValue(metric.knownSum,metric.unit)}
  {:else}—{/if}
  {#if metric.value===null && metric.total>0}<small> · poznato za {metric.covered} od {metric.total} unosa</small>{/if}
  {#if metric.estimated}<small> · uključuje procjenu</small>{/if}
 {/if}
{/snippet}

{#snippet nutrition(group:Group)}
 <dl class="evidence">
 {#each nutrients as [key,label]}
  {@const item=key==='carbs'?carbContrast(group):group.nutrition.kcal}
  <div><dt>{label}</dt><dd>{@render foodMetric(item.current)}
   {#if key==='carbs' && report}
    {@const logged=item.current.recorded?.value}
    {#if group.carbBasis}
     <small>EU · {item.current.covered}/{item.current.total} unosa{item.current.value===null?' · nema potpunog zbroja':''}</small>
    {/if}
    {@const target=Number(report.food.targets?.carbs)}
    {#if logged!=null && target>0}
     <small>Cilj {fmt(target)} g · {item.current.value!=null?fmt(Number(item.current.value)/target*100,0)+' % po EU definiciji':fmt(Number(logged)/target*100,0)+' % prema dnevniku (različite definicije)'}.</small>
    {/if}
   {/if}
   {#if item.reference!==null}
   <small>{item.basis==='recorded'?'Medijan prema dnevnicima':key==='carbs'?'Referenca prema EU definiciji':'Referenca'} {metricValue(item.reference,item.current.unit)} · {item.availableDays} od {item.referenceDays} dnevnika{item.estimatedDays?(key==='carbs' && item.basis!=='recorded'?' · s preračunom ili procjenama':' · s procjenama'):''}</small>
   {/if}
   {#if item.delta!==null}
    <small>{item.delta===0?'Jednako referentnom medijanu':metricValue(Math.abs(item.delta),item.current.unit)+' '+(item.delta>0?'više':'manje')+' od medijana'}</small>

   {:else if item.reason==='no_usable_reference_diaries' && !item.referenceDays && group.references.length}
    <small>Ranija trčanja istog dana dijele ovaj dnevnik pa se ne broje kao dodatna usporedba.</small>
   {:else if item.reason==='no_usable_reference_diaries' && group.references.length===1}
    {@const ref=group.references[0]}
    <small>Za trčanje {ref.run.date} dnevnik od {ref.food.date} {ref.food.complete?'nema potpun unos za ovu usporedbu.':'još nije potvrđen.'}</small>
   {:else if item.reason==='no_usable_reference_diaries' && !item.referenceDays}
    <small>U ovom razdoblju nema referentnih trčanja.</small>
   {:else if item.reason}<small>{dietReasons[item.reason]}</small>{/if}
   {#if item.basis==='recorded'}<small>Usporedba koristi grame kako su upisani. Izvori mogu različito računati vlakna.</small>{/if}
  </dd></div>
 {/each}
 </dl>
{/snippet}

<div class="analysis">
 {#if error}
  <p role="alert">Pregled trenutačno nije dostupan. <button class="btn" onclick={()=>retry++}>Pokušaj ponovno</button></p>
 {:else if open&&!report}
  <p role="status">Učitavanje lokalnih podataka…</p>
 {:else if open&&report}
  {#if report.workouts.length>1}
   <label class="run-choice">Trčanje <select aria-label="Odaberi trčanje" value={selected?.run.id} onchange={event=>{id=event.currentTarget.value;treadmill=false}}>
    {#each report.workouts as workout (workout.run.id)}<option value={workout.run.id}>{workout.run.name||'Trčanje'}</option>{/each}
   </select></label>
  {/if}
  {#if selected}
   <WorkoutSummary name={selected.run.name || 'Trčanje'} date={report.date}
     tempo={pace(selected.run.paceSecondsPerKm)} pulse={metricValue(selected.run.avgHeartRate,'bpm')}
     effort={selected.run.review || selected.run.rpe===null?null:fmt(selected.run.rpe)}>
     {#snippet action()}<a href="#activity-details" onclick={()=>document.dispatchEvent(new CustomEvent('analytics:activity-select',{detail:selected!.run}))}>Otvori detalje aktivnosti</a>{/snippet}
   </WorkoutSummary>
   <RunContext run={selected.run}/>
   <RunConditions activityId={selected.run.id} activityType={selected.run.type} revision={sourceRefresh}/>
   {#if selected.run.type==='treadmill_running'}
    <label class="belt"><input type="checkbox" checked={treadmill} onchange={ev=>{treadmill=ev.currentTarget.checked}}> Usporedi zabilježene treninge na traci</label>
    {#if treadmill}<p class="quiet">Nagib, kalibracija i identitet trake mogu biti nepotvrđeni.</p>{/if}
   {/if}
   <RunFuel food={report.food} usual={report.usual} runDay={report.runDayFood} openDiary={selectDay}/>
  {:else}
   <p>{report.coverage.selectedDayComplete?'Nema evidentiranog trčanja za taj dan.':'Arhiva za odabrani dan nije potvrđena kao potpuna. Nema dostupnog trčanja.'}</p>
   {#if report.latestRunDate}
    <button class="btn" onclick={()=>selectDay(report!.latestRunDate!)}>Prikaži zadnje trčanje · {shortDay(report.latestRunDate)}</button>
   {:else}
    <p class="quiet">Odaberi datum trčanja na vrhu stranice za usporedbu s prehranom.</p>
   {/if}
  {/if}
 {/if}
 {#if open && (!report || selected)}
  <div class="comparison-header">
   {#if selected && report}<h4>Usporedba s prethodnih {selected.windowDays??report.windowDays} dana</h4>{/if}
  <label class="period">Usporedno razdoblje
   <select bind:value={period}>
    <option value="auto">Automatski</option>
    {#each [7,28,56,84] as days}<option value={String(days)}>{days} dana</option>{/each}
   </select>
  </label>
  </div>
 {/if}
 {#if open && report}
  {#if selected}
   <dl class="evidence performance">
    {#each selected.groups as group (group.metric)}
     <div><dt>{title(group)}</dt><dd>
      {#if group.delta===null}
       <strong>{group.status==='missingCurrent'?'Nedostaje aktualno mjerenje':'Nema prihvaćenih referenci'}</strong>
      {:else if group.delta===0}
       <strong>Jednak referenci</strong>
      {:else}
       <strong>{group.notable?'Osjetno ':''}{position(group.delta,group.metric==='paceSecondsPerKm')} · {metricValue(Math.abs(group.delta),group.unit)}</strong>
      {/if}
      {#if group.reference!=null}
       <small>{group.metric==='paceSecondsPerKm'?'Medijan '+pace(group.reference):'Prosjek '+metricValue(group.reference,'bpm')}</small>
      {/if}
      <small>Trčanja {group.count} · datuma {group.distinctDates}{group.delta!==null&&group.distinctDates<3?' · mali uzorak':''}</small>
      {#if group.nutrition.kcal.referenceDays}
       <small>Dnevnici · ugljikohidrati {carbContrast(group).availableDays}/{carbContrast(group).referenceDays} · energija {group.nutrition.kcal.availableDays}/{group.nutrition.kcal.referenceDays}</small>
      {/if}
     </dd></div>
    {/each}
   </dl>
   <RunInterpretation showComparisons={()=>patterns?.showComparisons()} {primary} verdict={selected.verdict??(selected.mixed?'mixed':undefined)} groups={selected.groups}
     comparisonMetric={comparison?.metric}
     carbs={comparison?carbContrast(comparison):undefined} energy={comparison?.nutrition.kcal}
     estimated={Boolean((comparison && carbContrast(comparison).basis==='recorded'?report.food.metrics.carbs.recorded?.estimated:report.food.metrics.carbs.estimated)||report.food.metrics.kcal.estimated)}
     sleep={report.context.metrics.sleepSeconds.reference.current} load={report.context.previousTraining.load}
     covered={report.context.previousTraining.activityCoverage}/>
   {#if missing}
    <p class="next">
     <span>Za trčanje {shortDay(missing.run.date)} {#if !missing.food.entryCount}nema unosa dan prije.{:else if !missing.food.complete}nedostaje potvrda prethodnog dnevnika.{:else}nedostaju podaci o unosu dan prije.{/if}</span>
     <a href="#nutrition-diary" onclick={()=>selectDay(missing!.food.date)}>Provjeri dnevnik za {shortDay(missing.food.date)}</a>
    </p>
   {/if}
   {#if period!=='auto' && period!=='84' && selected.groups.some(g=>g.distinctDates<3 && g.status!=='missingCurrent')}
    <button class="btn" onclick={()=>period='auto'}>Potraži slična trčanja do 84 dana unatrag</button>
   {/if}
  {:else}
   <a href="#nutrition-diary" onclick={()=>selectDay(report!.food.date)}>Otvori prethodni dnevnik</a>
  {/if}
  <details>
   <summary>Referentna trčanja, dnevnik i pokrivenost</summary>
  <h4>Prehrana prethodnog dana · {report.food.date}</h4>
  <p class="quiet">{report.food.complete?'Potvrđen dnevnik':'Nepotvrđen dnevnik'} · {report.food.entryCount} evidentiranih unosa</p>
  {#if !report.food.entryCount}
   <p class="quiet">Nema evidentiranih unosa.</p>
  {:else if comparison}
   <p class="quiet">Usporedba prehrane · {title(comparison).toLowerCase()}</p>
   {@render nutrition(comparison)}
  {:else}
   <dl class="evidence">{#each nutrients as [key,label]}<div><dt>{label}</dt><dd>{@render foodMetric(report.food.metrics[key])}</dd></div>{/each}</dl>
  {/if}
  {#if report.food.targets?.calories!=null && !report.food.calorieGoalProvisional}
   <p class="quiet">Energetski cilj za {shortDay(report.food.date)} · {fmt(report.food.targets.calories)} kcal</p>
  {/if}
  {#if report.food.pending && Object.keys(report.food.pending).length}
   <p class="quiet">Zasebno · planirane porcije {fmt(report.food.pending.planned??0)} · pripremljene {fmt(report.food.pending.prepared??0)}</p>
  {/if}
   {#if period==='auto'}<p class="quiet">Automatski odabir traži po tri datuma za tempo i puls. Ako ih nema dovoljno, prikazuje najkraće razdoblje s najboljom pokrivenošću.</p>{/if}
   <p>Za usporedbu unosa prije sličnih trčanja biramo skupinu s više usporedivih pokazatelja, zatim s više potpunih zbrojeva. Isti se dnevnik u skupini broji samo jednom.</p>
   <p>Prethodno razdoblje od {selected?.start??report.start} · {coverage?.completeDays} od {coverage?.expectedDays} dana s potvrđenom pokrivenošću arhive. Raniji trening istog dana ulazi kad je redoslijed poznat.</p>
   <p>Isti Garmin podtip, udaljenost ±10 % i razlika uspona do 20 m (osim pri izričitoj usporedbi na traci). Za tempo dopuštamo razliku pulsa do 5 bpm, za puls razliku tempa do 10 s/km.</p>
   <p>Za isticanje trebaju tri referentna datuma, razlika od najmanje 5 s/km ili 3 bpm i više od medijana apsolutnih odstupanja. Uspoređujemo prosjeke cijelih treninga.</p>
   <p>Runna · povezuje se jedan plan s jednim trčanjem istog datuma uz odstupanje udaljenosti do 10 %. Nepoznata svrha ostaje označena. Isključeno zbog različite poznate svrhe: {selected?.planExcluded??0}.</p>
   <p>Trasa, podloga i vrijeme mogu utjecati na ovu usporedbu. Podaci opisuju zabilježene razlike.</p>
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
    <div>{healthNames[key]} · {contextValue(key,metric.reference.current,metric.reference.unit)} · osobni medijan {contextValue(key,metric.reference.median28d,metric.reference.unit)}</div>
   {/each}
   {#if selected}{#each selected.groups as group (group.metric)}
    <h4>{title(group)}</h4>
    <p class="quiet">Referentna vrijednost {metricValue(group.reference,group.unit)} · {group.count} trčanja. Medijan apsolutnih odstupanja {metricValue(group.mad,group.unit)}.</p>
    {#if group.samePurpose!=null}
     <p>Trčanja iste prepoznate svrhe prema Runni: {group.samePurpose}/{group.count}. Ostalima svrha nije potvrđena.</p>
     {#each [group.nutrition.carbs,group.nutrition.recordedCarbs] as basis}
      {#if basis}<p>UH {basis.basis==='eu'?'po EU definiciji':'prema dnevniku'} · {basis.availableDays}/{basis.referenceDays} dnevnika{basis.reference!==null?' · medijan '+metricValue(basis.reference,'g'):''}{basis.estimatedDays?' · uključuje procjenu':''}</p>{/if}
     {/each}
    {/if}
    {#if report.food.entryCount && group!==comparison}{@render nutrition(group)}{/if}
    {#if group.references.length}<ul class="reference-list">{#each group.references as item (item.run.id)}
     <li><a href="#activity-details" onclick={()=>document.dispatchEvent(new CustomEvent('analytics:activity-select',{detail:item.run}))}>{item.run.name || 'Trčanje'}</a> · {item.run.date} · {pace(item.run.paceSecondsPerKm)} · {metricValue(item.run.avgHeartRate,'bpm')}
      <RunContext run={item.run} compact/>
      <p class="quiet">Dnevnik {item.food.date} · {item.food.complete?'potvrđen':'nepotvrđen'}{#if item.food.entryCount} · energija {@render foodMetric(item.food.metrics.kcal)} · ugljikohidrati {@render foodMetric(item.food.metrics.carbs)}{:else} · nema unosa{/if}</p>
      {#if item.conditions?.status}<p class="quiet">Uvjeti na traci · {item.conditions.status==='confirmed'?'potvrđeni':item.conditions.status==='different'?'različiti':'djelomično poznati ili nepoznati'}</p>{/if}
     </li>
    {/each}</ul>{/if}
   {/each}{/if}
  </details>
  <NutritionPatterns bind:this={patterns} {date} {revision} {sourceRefresh} subtype={selected?.run.type} treadmill={requestBelt}/>
 {/if}
</div>

<style>
 .analysis :global(.workout){margin:.2rem 0;padding:.3rem 0;gap:.2rem 1rem}
 .comparison-header,.next{display:flex;align-items:center;justify-content:space-between;gap:.35rem 1rem;flex-wrap:wrap}
 .comparison-header h4{margin:0}
 .next{font-size:var(--text-detail);margin:0 0 .4rem}
 .next a{display:inline-flex;align-items:center;min-height:44px;font-weight:600}
 .period {display:flex;align-items:center;justify-content:space-between;gap:.45rem;flex-wrap:wrap;font-size:var(--text-detail);color:var(--muted);margin:0}
 .period select {width:auto;min-height:44px;max-width:100%}
 .run-choice {margin:.75rem 0 0;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:.8rem}
 h4 {margin:1rem 0 .4rem}
 dt,small {font-size:var(--text-detail)}
 dd {font-size:1.06rem;font-weight:650}
 dd small {font-weight:400}
 label.belt {display:flex;align-items:center;gap:.45rem;margin-top:.5rem;min-height:44px}
 label.belt input {width:20px;min-height:20px}
 .reference-list {padding-inline-start:1.2rem}
 .reference-list p {margin:.2rem 0 .55rem}
 .analysis>details {margin-top:.7rem}
</style>
