<script module lang="ts">
 let lastSelection:{date:string;id:string;treadmill:boolean}|null=null;
</script>

<script lang="ts">
 import {diaryCarbContrast} from '../lib/diaryCarbContrast';
 import RunInterpretation from './RunInterpretation.svelte';
 import WorkoutSummary from './WorkoutSummary.svelte';
 import NutritionPatterns from './NutritionPatterns.svelte';
 import {analytics,hoursMinutes,numberText as fmt,type PersonalReference} from '../lib/analyticsApi';

 type Amount={value:string|null;knownSum:string|null;covered:number;estimated:boolean};
 type Metric=Amount & {unit:string;total:number;recorded?:Amount};
 type Contribution={name:string;meal:string;kcal:string|null;carbs:string|null;estimated:boolean;carbsEstimated:boolean};
 type Food={targets:{carbs?:number|string|null};date:string;complete:boolean;entryCount:number;metrics:Record<string,Metric>;pending?:Record<string,number>;contributions?:Record<'kcal'|'carbs',Contribution[]>};
 type Run={id:string;name:string;date:string;type:string;isRun:boolean;paceSecondsPerKm:number|null;avgHeartRate:number|null;rpe:number|null};
 type Context={metrics:Record<string,{reference:PersonalReference}>;previousTraining:{date:string;load:number|null;activityCoverage:boolean;activityCount:number}};
 type Contrast={basis?:'recorded';current:Metric;reference:number|null;delta:number|null;availableDays:number;referenceDays:number;estimatedDays:number;reason?:string|null};
 type ContextContrast={reference:number|null;knownDates:number;totalDates:number;delta:number|null};
 type Group={metric:string;count:number;distinctDates:number;current:number|null;reference:number|null;delta:number|null;
   unit:string;status:string;threshold:number;mad:number|null;notable:boolean;direction:string|null;
   nutrition:Record<'kcal'|'carbs',Contrast>;contextComparison?:Record<'load'|'sleepSeconds',ContextContrast>;references:{run:Run;food:Food;context:Context;conditions?:{status?:string}|null}[]};
 type Workout={run:Run;groups:Group[];mixed:boolean;method:string};
 type Report={date:string;start:string;windowDays:number;food:Food;context:Context;workouts:Workout[];
   coverage:{completeDays:number;expectedDays:number;selectedDayComplete:boolean}};

 let {date,revision,sourceRefresh}:{date:string;revision:number;sourceRefresh:number}=$props();
 let open=$state(true),report=$state<Report|null>(null), error=$state(false), retry=$state(0);
 let id=$state(lastSelection?.id??'');
 let selectionDay=$state(lastSelection?.date??'');
 let treadmill=$state(lastSelection?.treadmill??false);
 const requestBelt=$derived(treadmill && selectionDay===date);
 const selected=$derived(report?.workouts.find(w=>w.run.id===id)??report?.workouts[0]);
 const primary=$derived(selected?.groups.find(g=>g.notable)??selected?.groups.find(g=>g.delta!==null));
 const nutrients=[['carbs','Ugljikohidrati'],['kcal','Energija']] as const;
 const dietReasons:Record<string,string>={
   empty_current_diary:'Prethodni dnevnik nema evidentiranih unosa.',
   unconfirmed_current_diary:'Prethodni dnevnik još nije potvrđen.',
   incomplete_current_nutrient:'Nedostaje potpuni zbroj za ovaj nutrijent.',
   no_usable_reference_diaries:'Nijedan referentni dnevnik nema potpuni potvrđeni zbroj.'
 };
 const mealNames:Record<string,string>={breakfast:'Doručak',lunch:'Ručak',dinner:'Večera',snack:'Međuobrok'};
 const healthNames:Record<string,string>={hrv:'Noćni HRV',restingHeartRate:'Puls u mirovanju',sleepSeconds:'Trajanje sna'};

 $effect(()=>{
   revision;sourceRefresh;retry;
   const day=date, belt=requestBelt;
   report=null;error=false;
   if(!open)return;
   const controller=new AbortController();
   const query=new URLSearchParams({day});
   if(belt)query.set('treadmill','true');
   void analytics<Report>('/training-nutrition?'+query,controller.signal).then(result=>{
     if(controller.signal.aborted)return;
     if(result.date!==day){error=true;return;}
     for(const workout of result.workouts){
       for(const group of workout.groups){
         group.nutrition.carbs=diaryCarbContrast(group.nutrition.carbs,result.food,group.references);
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

 $effect(()=>{
   if(selectionDay===date && id)lastSelection={date,id,treadmill};
 });

 function openDiary(day:string){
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
  {@const item=group.nutrition[key]}
  <div><dt>{label}</dt><dd>{@render foodMetric(item.current)}
   {#if key==='carbs' && report}
    {@const logged=item.current.recorded?.value}
    {@const target=Number(report.food.targets?.carbs)}
    {#if logged!=null && target>0}
     <small>Dnevni cilj {fmt(target)} g · prema dnevniku {fmt(Number(logged)/target*100,0)} % cilja.</small>
    {/if}
   {/if}
   {#if item.reference!==null}
   <small>{item.basis==='recorded'?'Medijan prema dnevnicima':key==='carbs'?'Referenca prema EU definiciji':'Referenca'} {metricValue(item.reference,item.current.unit)} · {item.availableDays} od {item.referenceDays} dnevnika{item.estimatedDays?(key==='carbs' && item.basis!=='recorded'?' · s preračunom ili procjenama':' · s procjenama'):''}</small>
   {/if}
   {#if item.delta!==null}
    <small>{item.delta===0?'Jednako referentnom medijanu':metricValue(Math.abs(item.delta),item.current.unit)+' '+(item.delta>0?'više':'manje')+' od medijana'}</small>

   {:else if item.reason==='no_usable_reference_diaries' && group.references.length===1}
    {@const ref=group.references[0]}
    <small>Za trčanje {ref.run.date} dnevnik od {ref.food.date} {ref.food.complete?'nema potpun unos za ovu usporedbu.':'još nije potvrđen.'}</small>
   {:else if item.reason==='no_usable_reference_diaries' && !item.referenceDays}
    <small>U ovom razdoblju nema referentnih trčanja.</small>
   {:else if item.reason}<small>{dietReasons[item.reason]}</small>{/if}
   {#if item.basis==='recorded' && item.availableDays>0}<small>Usporedba koristi grame kako su upisani. Izvori mogu različito računati vlakna.</small>{/if}
  </dd></div>
 {/each}
 </dl>
{/snippet}

<details class="panel analytics-panel nutrition-wide" id="nutrition-training-context" bind:open>
 <summary class="context-heading"><strong>Prehrana oko treninga</strong>
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>
 </summary>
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
     effort={selected.run.rpe===null?null:fmt(selected.run.rpe)}>
     {#snippet action()}<a href="#activity-details" onclick={()=>document.dispatchEvent(new CustomEvent('analytics:activity-select',{detail:selected!.run}))}>Otvori detalje aktivnosti</a>{/snippet}
   </WorkoutSummary>
   {#if selected.run.type==='treadmill_running'}
    <label class="belt"><input type="checkbox" checked={treadmill} onchange={ev=>{treadmill=ev.currentTarget.checked}}> Usporedi zabilježene treninge na traci</label>
    {#if treadmill}<p class="quiet">Nagib, kalibracija i identitet trake mogu biti nepotvrđeni.</p>{/if}
   {/if}
   <h4>Usporedba s prethodnih {report.windowDays} dana</h4>
   {#if selected.mixed}<p><strong>Mješovit rezultat</strong></p>{/if}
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
      <small>{group.count} trčanja · {group.distinctDates} različitih datuma{group.delta!==null&&group.distinctDates<3?' · malo usporedivih datuma':''}</small>
     </dd></div>
    {/each}
   </dl>
   {#each selected.groups as group (group.metric)}
    <RunInterpretation {group} carbTarget={report.food.targets?.carbs}/>
   {/each}
  {:else}
   <p>{report.coverage.selectedDayComplete?'Nema evidentiranog trčanja za taj dan.':'Arhiva za odabrani dan nije potvrđena kao potpuna. Nema dostupnog trčanja.'}</p>
  {/if}

  <h4>Prehrana prethodnog dana · {report.food.date}</h4>
  <p class="quiet">{report.food.complete?'Potvrđen dnevnik':'Nepotvrđen dnevnik'} · {report.food.entryCount} evidentiranih unosa</p>
  {#if primary}
   <p class="quiet">Usporedba prehrane · {title(primary).toLowerCase()}</p>
   {@render nutrition(primary)}
  {:else}
   <dl class="evidence">{#each nutrients as [key,label]}<div><dt>{label}</dt><dd>{@render foodMetric(report.food.metrics[key])}</dd></div>{/each}</dl>
  {/if}
  {#if report.food.pending && Object.keys(report.food.pending).length}
   <p class="quiet">Zasebno · planirane porcije {fmt(report.food.pending.planned??0)} · pripremljene {fmt(report.food.pending.prepared??0)}</p>
  {/if}
  {#if !report.food.complete || !report.food.entryCount || nutrients.some(([key])=>report!.food.metrics[key].value===null)}
   <a href="#nutrition-diary" onclick={()=>openDiary(report!.food.date)}>Otvori prethodni dnevnik</a>
  {/if}
  <p class="quiet">Prethodno opterećenje · {fmt(report.context.previousTraining.load)}{!report.context.previousTraining.activityCoverage?' · arhiva nepotpuna':''}
   {#if report.context.metrics.sleepSeconds.reference.current!==null} · San {contextValue('sleepSeconds',report.context.metrics.sleepSeconds.reference.current,'s')}{/if}</p>
  {#if primary?.contextComparison}
   {#each (['load','sleepSeconds'] as const) as key}
    {@const item=primary.contextComparison[key]}
    {#if item.delta!==null}
     {@const delta=item.delta}
     <p class="quiet">{key==='load'?'Prethodno opterećenje':'Trajanje sna'} ·
      {delta===0?'jednako medijanu':(key==='sleepSeconds' ? (Math.abs(delta)<30 ? '< 1 min' : hoursMinutes(Math.abs(delta))) : fmt(Math.abs(delta),2))+' '+(delta>0?'više':'manje')+' od medijana'}
      ({item.knownDates} od {item.totalDates} datuma).
     </p>
    {/if}
   {/each}
  {/if}
  <details>
   <summary>Referentna trčanja, dnevnik i pokrivenost</summary>
   <p>Prethodno razdoblje od {report.start} · {report.coverage.completeDays} od {report.coverage.expectedDays} dana s potvrđenom pokrivenošću arhive. Raniji trening istog dana ulazi kad je redoslijed poznat.</p>
   <p>Trasa, podloga i vrijeme mogu utjecati na ovu usporedbu. Podaci opisuju zabilježene razlike.</p>
   {#if report.food.contributions}
    {#each nutrients as [key,label]}
     {#if report.food.contributions[key].length}
      <h4>{label} · najveći poznati pojedinačni doprinosi</h4>
      <ul class="reference-list">{#each report.food.contributions[key] as item}
       <li>{mealNames[item.meal]??'Obrok'} · {item.name} · {metricValue(item[key],report.food.metrics[key].unit)}
        {item.estimated||(key==='carbs'&&item.carbsEstimated)?' · uključuje procjenu':''}</li>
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
    {#if group!==primary}{@render nutrition(group)}{/if}
    {#if group.references.length}<ul class="reference-list">{#each group.references as item (item.run.id)}
     <li><a href="#activity-details" onclick={()=>document.dispatchEvent(new CustomEvent('analytics:activity-select',{detail:item.run}))}>{item.run.name || 'Trčanje'}</a> · {item.run.date} · {pace(item.run.paceSecondsPerKm)} · {metricValue(item.run.avgHeartRate,'bpm')}
      <p class="quiet">Dnevnik {item.food.date} · {item.food.complete?'potvrđen':'nepotvrđen'} · energija {@render foodMetric(item.food.metrics.kcal)} · ugljikohidrati {@render foodMetric(item.food.metrics.carbs)}</p>
      {#if item.conditions?.status}<p class="quiet">Uvjeti na traci · {item.conditions.status==='confirmed'?'potvrđeni':item.conditions.status==='different'?'različiti':'djelomično poznati ili nepoznati'}</p>{/if}
     </li>
    {/each}</ul>{/if}
   {/each}{/if}
  </details>
  <NutritionPatterns {date} {revision} {sourceRefresh} subtype={selected?.run.type} treadmill={requestBelt}/>
 {/if}
</details>

<style>
 #nutrition-training-context {padding-block:.55rem;overflow-wrap:anywhere}
 #nutrition-training-context>.context-heading {display:flex;align-items:center;justify-content:space-between;gap:.5rem;min-height:48px;font-size:1.08rem;letter-spacing:-.015em;border:0}
 .context-heading svg {color:var(--cyan);flex:none}
 details[open]>.context-heading svg {transform:rotate(180deg)}
 .run-choice {margin:.75rem 0 0;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:.8rem}
 h4 {margin:1rem 0 .4rem}
 dt,small {font-size:var(--text-detail)}
 dd {font-size:1.06rem;font-weight:650}
 dd small {font-weight:400}
 label.belt {display:flex;align-items:center;gap:.45rem;margin-top:.5rem;min-height:44px}
 label.belt input {width:20px;min-height:20px}
 .reference-list {padding-inline-start:1.2rem}
 .reference-list p {margin:.2rem 0 .55rem}
 details details {margin-top:.7rem}
</style>
