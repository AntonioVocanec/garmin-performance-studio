<script lang="ts">
 import PulseInterpretation from './PulseInterpretation.svelte';
 import WorkoutSummary from './WorkoutSummary.svelte';
 import NutritionPatterns from "./NutritionPatterns.svelte";
 import {analytics, shift, numberText as fmt} from '../lib/analyticsApi';
 import {fmtMicronutrient,nutritionApi, type Energy, type MicronutrientTotal} from '../lib/nutritionApi';
 import {dailyEnergy, type TrendDay} from '../lib/nutritionTrends';
 import {comparisonDayNutrients, type RecoveryContext} from '../lib/nutritionRecovery';

 let {date, energy, history, revision, sourceRefresh}: {
   date:string; energy:Energy|null; history:NonNullable<Energy['history']>;
   revision:number; sourceRefresh:number;
 }=$props();
 let open=$state(true), data=$state<RecoveryContext|null>(null), error=$state(''), retry=$state(0);
 let extra=$state<NonNullable<Energy['history']>>([]);
 let selectedId=$state('');
 let lastRefresh=0;
 const prior=$derived(shift(date,-1));
 const selected=$derived(data?.rows.find(row=>row.date===date));
 const workout=$derived(selected?.workouts.find(item=>item.id===selectedId)??selected?.workouts[0]);
 const pulseMatches=$derived(workout?.pulseMatches??[]);
 const pulseDelta=$derived(Math.round(Math.abs(workout?.pulseDelta??0)));
 const paceDelta=$derived(Math.round(Math.abs(workout?.paceDelta??0)));
 const spending=$derived([...extra,...history].filter(item=>item.totalCalories!==null&&item.totalCalories>0));
 const energyBefore=$derived(selected?dailyEnergy([selected.before],spending,energy)[0]:undefined);
 const dateFormat=new Intl.DateTimeFormat('hr-HR',{dateStyle:'medium',timeZone:'UTC'});
 const dayLabel=(day:string)=>dateFormat.format(new Date(day+'T12:00:00Z'));
 const comparisonDates=$derived(dayLabel(shift(date,-7))+' – '+dayLabel(shift(date,-1)));
 const signed=(value:number|null|undefined)=>value==null?'—':(value>0?'+':'')+fmt(value);
 function pace(value:number) {
   const seconds=Math.round(value);
   return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')+' min/km';
 }

 function legacyPulseGroup(run:NonNullable<typeof workout>,matches:typeof pulseMatches) {
   const median=(values:number[])=>{
     const sorted=[...values].sort((a,b)=>a-b);
     const mid=Math.floor(sorted.length/2);
     return sorted.length%2?sorted[mid]:(sorted[mid-1]+sorted[mid])/2;
   };
   const center=median(matches.map(item=>item.pulse));
   const mad=median(matches.map(item=>Math.abs(item.pulse-center)));
   const distinctDates=new Set(matches.map(item=>item.date)).size;
   const magnitude=Math.abs(run.pulseDelta??0);
   return {current:run.pulse,reference:run.pulseReference,delta:run.pulseDelta,
     count:matches.length,distinctDates,mad,threshold:3,notable:distinctDates>=3 && magnitude>=3 && magnitude>mad};
 }

 $effect(()=>{
   revision; sourceRefresh; retry;
   const query=new URLSearchParams({start:date,end:date});
   if(!open)return;
   const request=new AbortController();
   data=null;
   error='';
   selectedId='';
   void analytics<RecoveryContext>('/nutrition-recovery?'+query,request.signal)
     .then(result=>{if(!request.signal.aborted)data=result})
     .catch(()=>{if(!request.signal.aborted)error='Podaci o prehrani i izvedbi trenutačno nisu dostupni.'});
   return()=>request.abort();
 });

 $effect(()=>{
   const refresh=sourceRefresh;
   retry;
   const first=prior;
   extra=[];
   if(!open||history.some(item=>item.date===first))return;
   const request=new AbortController();
   const query=new URLSearchParams({start:first,end:first});
   if(refresh!==lastRefresh)query.set('force','true');
   lastRefresh=refresh;
   void nutritionApi<{history:NonNullable<Energy['history']>}>('/trends/expenditure?'+query,'GET',undefined,request.signal)
     .then(result=>{if(!request.signal.aborted)extra=result.history})
     .catch(()=>{});
   return()=>request.abort();
 });
</script>

{#snippet macros(day:TrendDay)}
 {#each comparisonDayNutrients(day) as item}
   <div><dt>{item.label}</dt><dd>{fmt(item.value)} / {fmt(item.target)} g{item.estimated?' · procjena':''}</dd></div>
 {/each}
{/snippet}

{#snippet micronutrients(items:MicronutrientTotal[])}
 <details><summary>Vitamini i minerali prethodnog dana</summary>
   {#if items.length}
     <ul>{#each items as item}
       <li>{item.name} · {item.partial?'najmanje ':''}{fmtMicronutrient(item.value)} {item.unit==='ug'?'µg':item.unit}{item.estimated?' · procjena':''}</li>
     {/each}</ul>
   {:else}<p class="quiet">Nema zapisanih vrijednosti.</p>{/if}
 </details>
{/snippet}

<details class="panel analytics-panel nutrition-wide" id="nutrition-training-context" bind:open>
 <summary><strong>Prehrana i izvedba treninga</strong></summary>
 {#if error}
   <p role="status">{error}</p><button class="btn" onclick={()=>retry++}>Pokušaj ponovno</button>
 {:else if open&&!data}
   <p role="status">Učitavam prehranu i izvedbu…</p>
 {/if}
 {#if selected}
   <div class="performance-days">
     <article>
       <header><h4>Prehrana prethodnog dana</h4><time datetime={selected.before.date}>{dayLabel(selected.before.date)}</time></header>
       {#if !selected.before.complete}<p class="quiet">Dnevnik nije potvrđen kao potpun.</p>{/if}
       <dl>
         <div><dt>Unos / cilj</dt><dd>{fmt(energyBefore?.intake,0)} / {fmt(selected.before.targets.calories,0)} kcal</dd></div>
         <div><dt>Odstupanje od cilja</dt><dd>{signed(energyBefore?.budget)} kcal</dd></div>
         <div><dt>Garminova ukupna potrošnja</dt><dd>{fmt(energyBefore?.expenditure,0)} kcal</dd></div>
         <div><dt>Procijenjena bilanca</dt><dd>{signed(energyBefore?.balance)} kcal</dd></div>
         {@render macros(selected.before)}
       </dl>
       {@render micronutrients(data?.micronutrientsBefore??[])}
     </article>
     <article>
       <header><h4>Izvedba sljedećeg dana</h4><time datetime={selected.date}>{dayLabel(selected.date)}</time></header>
       {#if selected.workouts.length>1}
         <label>Trening <select aria-label="Odaberi trening" value={workout?.id} onchange={event=>selectedId=event.currentTarget.value}>
           {#each selected.workouts as item (item.id)}<option value={item.id}>{item.name||'Trening'}</option>{/each}
         </select></label>
       {/if}
       {#if workout}
         <WorkoutSummary name={workout.name||'Trening'} date={selected.date}
           tempo={workout.isRun && workout.pace!==null?pace(workout.pace):null}
           pulse={workout.pulse===null?null:fmt(workout.pulse)+' otk./min'}
           effort={workout.rpe===null?null:fmt(workout.rpe,1)}/>
         <dl>
           <div><dt>Zbroj opterećenja</dt><dd>{fmt(selected.load,1)}{selected.workouts.length>1?' · više aktivnosti':''}</dd></div>
         </dl>
         {#if workout.isRun}
           <p class="quiet">Trening {dayLabel(selected.date)} · usporedba s prethodnih 7 dana ({comparisonDates})</p>
         {/if}
         {#if pulseMatches.length}
           <p>Pri sličnom tempu na odabranom treningu puls je bio
             {pulseDelta===0?'približno isti':fmt(pulseDelta,0)+' otk./min '+((workout.pulseDelta??0)<0?'niži':'viši')}
             {#if pulseMatches.length===1}{pulseDelta===0?'kao':'nego'} na jednom usporedivom trčanju
             {:else}{pulseDelta===0?'kao prosjek':'od prosjeka'} usporedivih trčanja{/if}
             ({fmt(workout.pulseReference,0)} otk./min).
           </p>
           <PulseInterpretation group={legacyPulseGroup(workout,pulseMatches)}/>
           {#key workout.id}
             <details>
               <summary>Usporediva trčanja ({pulseMatches.length})</summary>
               <p class="quiet">Isti tip trčanja, tempo unutar 10 s/km, udaljenost unutar 10 % i uspon unutar 20 m.</p>
               <div class="reference-list">
                 {#each pulseMatches as match (match.id)}
                   <div>
                     <strong>{dayLabel(match.date)}</strong> · {pace(match.pace)} · {fmt(match.pulse)} otk./min
                     <p>Prehrana {dayLabel(match.before.date)} · {fmt(match.before.nutrients.kcal,0)} kcal</p>
                     {#if !match.before.complete}<p class="quiet">Dnevnik nije potvrđen kao potpun.</p>{/if}
                     <dl>{@render macros(match.before)}</dl>
                   </div>
                 {/each}
               </div>
             </details>
           {/key}
         {:else if workout.isRun}<p class="quiet">U tom razdoblju nema usporedivih trčanja za puls pri sličnom tempu.</p>{/if}
         {#if selected.workouts.length>1}
           <details><summary>Opterećenje po aktivnosti</summary>
             <p class="quiet">Zbroj Garminovih ocjena za aktivnosti zabilježene tog dana.</p>
             <dl>{#each selected.workouts as item (item.id)}
               <div><dt>{item.name||'Trening'}</dt><dd>{fmt(item.load,1)}</dd></div>
             {/each}</dl>
           </details>
         {/if}
         {#if workout.referencePace!==null}
           <p>Pri sličnom pulsu na odabranom treningu tempo je bio
             {paceDelta===0?'približno isti':fmt(paceDelta,0)+' s/km '+((workout.paceDelta??0)<0?'brži':'sporiji')}
             {#if workout.referenceCount===1}{paceDelta===0?'kao':'nego'} na jednom usporedivom trčanju
             {:else}{paceDelta===0?'kao medijan':'od medijana'} usporedivih trčanja{/if}
             ({pace(workout.referencePace)} · broj usporedbi {workout.referenceCount}).
           </p>
         {:else if workout.isRun}<p class="quiet">U tom razdoblju nema usporedivih trčanja za tempo pri sličnom pulsu.</p>{/if}
       {:else}
         <p class="quiet">{selected.activityCoverage?'Dan bez zabilježenog treninga.':'Nema potpune Garminove povijesti treninga za taj dan.'}</p>
       {/if}
     </article>
   </div>
 {/if}
</details>

<style>
 .performance-days {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr));gap:.75rem;margin-top:1rem}
 article {border:1px solid var(--line);border-radius:.7rem;padding:.85rem;min-width:0;overflow-wrap:anywhere}
 h4 {margin:0}
 time {color:var(--muted);font-size:var(--text-detail)}
 dl {margin:.75rem 0}
 dl div {display:flex;justify-content:space-between;align-items:baseline;gap:.5rem;padding:.32rem 0}
 dd {margin:0;text-align:end;flex-shrink:0;font-variant-numeric:tabular-nums}
 article details, article select {margin-top:.5rem}
 .reference-list>div {border-top:1px solid var(--line);padding:.65rem 0}
 .reference-list p {margin:.3rem 0}
</style>

<NutritionPatterns {date} {revision} {sourceRefresh}/>
