<script lang="ts">
 import {hoursMinutes,numberText as fmt} from '../lib/analyticsApi';
 import {carbContrast,linkedPerformance,logged,shortDay,type Group,type Food,type Usual,type Run,type ContextContrast} from '../lib/trainingFuel';

 import RunConclusion from './RunConclusion.svelte';
 import {distinctCarbs} from '../lib/runEvidence';
 import type {SharedConditions} from './RunConditions.svelte';

 let {active,kilometers,showRange,recovery,loads,reviewNames,refresh,inspect,showComparisons,showSections,priorRuns,longerRuns,days,openDiary,group,food,usual,sleep,load,covered,mixed,run,insight}:{
   active:boolean;kilometers:import('../lib/runProgression').Journey|null;showRange:(key:'pulse'|'pace')=>void;
   recovery:import('../lib/trainingFuel').Context;loads?:import('../lib/runStability').LoadWindow[];
   reviewNames:(ids:string[])=>void;refresh:number;inspect:(start:number,len:number)=>void;
   showSections:()=>void;priorRuns?:number;longerRuns?:number;days:number;openDiary:(day:string)=>void;
   showComparisons:()=>void;run:Run;insight:SharedConditions|null;group?:Group;food:Food;usual?:Usual;sleep:number|null;
   load:number|null;covered:boolean;mixed:boolean;
 }=$props();
 const pace=$derived(group?.metric==='paceSecondsPerKm');
 const context=$derived(group?.contextComparison);
 const matched=$derived(group && carbContrast(group));
 const diary=$derived(food.metrics.carbs);
 const daily=$derived(diary.recorded?usual?.nutrition.recordedCarbs:usual?.nutrition.carbs);
 const validDay=$derived(Boolean(food.complete && food.entryCount && logged(diary).value!=null &&
   logged(diary).covered===food.entryCount));
 const comparable=$derived(group?.delta!=null && matched?.delta!=null && matched.availableDays>=3);
 // The ordinary baseline is descriptive only. Never pool it with matched runs.
 const baseline=$derived(!validDay?undefined:comparable?matched:
   (daily?.delta!=null && daily.availableDays>=3?daily:undefined));
 const amount=$derived(baseline?.basis==='eu'?diary:logged(diary));
 const estimated=$derived(Boolean(amount.estimated || baseline?.estimatedDays));
 const below=$derived(baseline?.delta!=null && baseline.delta<=-.05);
 const above=$derived(baseline?.delta!=null && baseline.delta>=.05);
 const contrast=$derived(baseline?.reference!=null && amount.value!=null && distinctCarbs(Number(amount.value),baseline.reference));
 const halves=$derived(insight?.activityId===run.id?insight:null);
 const slower=$derived(pace?'sporiji tempo':'viši puls');
 const faster=$derived(pace?'brži tempo':'niži puls');
 const linked=$derived(group && linkedPerformance(group,food,run));
 const issues=$derived.by(()=>{
   const items=new Map<string,string>();
   for(const {food:d} of group?.references??[]){
     if(d.date>=food.date)continue;
     const c=logged(d.metrics.carbs);
     const reason=!d.entryCount?'bez unosa':!d.complete?'nepotvrđen':c.value==null||c.covered!==d.entryCount?'nepotpuni UH':c.estimated?'procjena':'';
     if(reason)items.set(d.date,reason);
   }
   return Array.from(items).sort(([a],[b])=>b.localeCompare(a));
 });
 const headline=$derived.by(()=>{
   if(!food.entryCount)return 'Nema zapisa o unosu UH dan prije trčanja';
   if(!food.complete)return 'Prethodni dnevnik još nije potvrđen.';
   if(!validDay)return 'Nedostaje potpuni zbroj UH';
   if(!baseline)return 'Još nema dovoljno dnevnika za usporedbu UH';
   if(!contrast)return 'Unos UH blizu medijana';
   if(!comparable || !linked?.notable || estimated){
     const vs=comparable?'prije sličnih trčanja':'u tvojim dnevnicima';
     return (below?'Unos UH ispod medijana':above?'Unos UH iznad medijana':'Unos UH na razini medijana')+' '+vs;
   }
   const result=linked.delta>0?slower:faster;
   return (below?'Manje UH':above?'Više UH':'Podjednako UH')+' i '+result;
 });
 function difference(key:'sleepSeconds'|'load',item:ContextContrast){
   const delta=item.delta;
   if(delta===null)return '';
   const value=key==='sleepSeconds'?(Math.abs(delta)<30?'< 1 min':hoursMinutes(Math.abs(delta))):fmt(Math.abs(delta),2);
   return (delta===0?'jednako medijanu':value+' '+(delta>0?'više':'manje')+' od medijana')+' ('+item.knownDates+'/'+item.totalDates+' datuma)';
 }
</script>

<aside aria-label="Zajedničko tumačenje">
 {#key run.id}
  <RunConclusion {active} {days} {kilometers} {showRange} {recovery} {loads} {food} {usual} {reviewNames} {run} {group} {refresh} {inspect} {openDiary} insight={halves}
    carbGap={contrast&&!estimated?baseline?.delta??null:null} matchedDays={comparable} eligible={!!linked&&comparable&&!estimated}/>
 {/key}
 {#if active}
 <details class="food-history">
  <summary>Usporedi prethodni dnevnik s ranijim unosima</summary>
  <div aria-live="polite" aria-atomic="true">
  <div class="fuel-label">Cijela trčanja · UH dan prije · {shortDay(food.date)} <span>{pace?'Tempo pri sličnom pulsu':'Puls pri sličnom tempu'}</span></div>
  <h4>{headline}</h4>
  {#if baseline?.reference!=null && baseline.delta!=null}
   <p><b>{fmt(amount.value)} g</b> · {#if above || below}<b>{fmt(Math.abs(baseline.delta))} g {above?'više':'manje'} od medijana</b>{:else}jednako medijanu{/if}
    ({fmt(baseline.reference)} g).
    {#if comparable}Uspoređeno s dnevnicima prije sličnih trčanja ({baseline.availableDays}/{baseline.referenceDays}).
    {:else}Potvrđeni dnevnici ({baseline.availableDays}/{baseline.referenceDays}), uključujući dane odmora.{/if}
    {#if estimated}Uključene su procjene.{/if}
    {#if baseline.basis==='eu'}Za oba iznosa korišten je potpuni EU zbroj.{/if}
   </p>
  {/if}
  {#if !validDay}
   <p>Provjeri obroke i količine u prethodnom dnevniku. Potvrdi dan kad su svi unosi potpuni.</p>
  {:else if group?.delta==null}
   <p>{group?.status==='missingCurrent'?'Nedostaje mjerenje za odabrani pokazatelj.':'Nema sličnih trčanja za odabrani pokazatelj.'} Povezanost s unosom UH zasad se ne može procijeniti.</p>
  {:else if !comparable}
   <p>{#if !matched?.referenceDays}Nema zasebnog prethodnog dnevnika za usporedbu.
      {:else if !matched.availableDays}Nema potpunih potvrđenih zapisa o UH prije sličnih trčanja ({matched.availableDays}/{matched.referenceDays}).
      {:else}Potpuni dnevnici prije sličnih trčanja · {matched.availableDays}/{matched.referenceDays}.{/if}
     Za usporedbu {pace?'tempa':'pulsa'} s unosom UH trebaju barem tri takva dnevnika.</p>
  {:else if !linked}
   <p>Nije potvrđena ista namjena i usporedivost svih trčanja s dnevnikom. Provjeri pojedinačne razloge u istraživanju.</p>
  {:else if estimated}
   <p>Procijenjeni unosi ograničavaju usporedbu. Provjeri njihove količine u dnevniku.</p>
  {:else if !contrast}
   <p>Razlika u UH premala je za isticanje. Provjeri i druge okolnosti.</p>
  {:else if !linked.notable}
   <p>{pace?'Tempo':'Puls'} ne odstupa dovoljno od sličnih trčanja da bi se izdvojila razlika uz ovaj unos UH.</p>
  {:else}
   <p>U odnosu na trčanja s tim dnevnicima {pace?'tempo je':'puls je'} <b>{fmt(Math.abs(linked.delta))} {group.unit} {pace?(linked.delta>0?'sporiji':'brži'):(linked.delta>0?'viši':'niži')}</b>.
   {#if linked.delta>0 && below}Niži unos UH vrijedi provjeriti na drugim sličnim trčanjima.{:else if linked.delta>0}Dnevnik ne upućuje na manji unos UH kao objašnjenje za {slower}.{:else}Provjeri ponavlja li se {faster} uz sličan unos.{/if}
   Jedna usporedba ne dokazuje uzrok.</p>
  {/if}
  {#if group && priorRuns!=null && !comparable && validDay}
   <p class="reading">U {days} dana · ranijih trčanja {priorRuns} · za usporedbu {pace?'tempa':'pulsa'} {group.references.filter(r=>r.run.date<run.date).length}.
    {#if baseline && !below && !estimated}Dnevnik ne upućuje na manji unos UH od uobičajenog.{/if}
    {#if group.delta!=null}
     {pace?'Tempo':'Puls'} {Math.abs(group.delta)<.05?'odgovara referenci':(pace?'je '+fmt(Math.abs(group.delta))+' s/km '+(group.delta>0?'sporiji':'brži'):'je '+fmt(Math.abs(group.delta))+' bpm '+(group.delta>0?'viši':'niži'))}.
     {#if group.distinctDates<3}Premalo datuma za pouzdan zaključak.{/if}
     {#if group.samePurpose!=null&&group.samePurpose<group.count}
      Samo opisna usporedba. Ista namjena potvrđena je za {group.samePurpose} od {group.count} ranijih trčanja.
     {/if}
    {/if}
   </p>
  {/if}
  {#if validDay && issues.length && !comparable}
   <div class="fix">{#each issues.slice(0,2) as [date,why]}
    <a href="#nutrition-diary" onclick={()=>openDiary(date)}>Provjeri dnevnik za {shortDay(date)} · {why}</a>
   {/each}</div>
  {/if}
  {#if mixed}<p class="limit">Mješovit rezultat · tempo i puls promijenili su se u suprotnim smjerovima.</p>{/if}
 </div>
 </details>
 {#if longerRuns && run.type!=='treadmill_running' && (run.distanceMeters??0)>=1000}
  <p class="limit">Duljih treninga iste namjene u tom razdoblju · {longerRuns}. Možeš usporediti jednake dionice iz Garminovih zapisa.</p>
  <button class="btn" onclick={showSections}>Usporedi dionice duljih trčanja</button>
 {/if}
 <button class="btn" onclick={showComparisons}>Provjeri ponavlja li se razlika</button>
 <details>
  <summary>San, opterećenje i promjena pulsa</summary>
  <p class="limit">Usporedba s medijanom prije sličnih trčanja u prethodnih {days} dana · {pace?'tempo pri sličnom pulsu':'puls pri sličnom tempu'}. Usporedba može uključiti datume s mjerenjima bez dnevnika prehrane.</p>
 <div class="context">
  <div>San uoči trčanja · {shortDay(run.date)} <b>{sleep==null?'Nema mjerenja':hoursMinutes(sleep)}</b>
   {#if sleep!=null && context?.sleepSeconds?.delta!=null}<small>{difference('sleepSeconds',context.sleepSeconds)}</small>
   {:else if sleep!=null}<small>Nema medijana za usporedbu sna.</small>{/if}
  </div>
  <div>Opterećenje dan prije · {shortDay(recovery.previousTraining.date||food.date)} <b>{load==null?'Nema mjerenja':fmt(load)}</b>
   {#if !covered}<small>Arhiva nije potpuna</small>
   {:else if load!=null && context?.load?.delta!=null}<small>{difference('load',context.load)}</small>
   {:else if load!=null}<small>Nema medijana za usporedbu opterećenja.</small>{/if}
  </div>
 </div>
  {#if halves?.pulseDelta!=null && halves.paceDelta!=null}
   <p>Druga polovica · puls {halves.pulseDelta>0?'+':''}{fmt(halves.pulseDelta)} bpm, tempo {halves.paceDelta>0?'+':''}{fmt(halves.paceDelta)} s/km.
    {halves.similarPace?'Tempo je bio sličan. Usporedi još vjetar i uspon.':'Tempo se razlikuje pa promjenu pulsa treba čitati zajedno s tempom.'}</p>
  {/if}
  <p class="limit">Za isticanje razlike UH tražimo barem 5 g i 10 % prosjeka obaju unosa. To je pravilo prikaza, bez procjene tvojih fizioloških potreba. Za procjenu drugih čimbenika otvori istraživanje.</p>
 </details>
 {/if}
</aside>
<style>
 aside{border:1px solid var(--line);background:var(--surface-hi);border-radius:.9rem;padding:clamp(.65rem,2vw,1.1rem);margin:.3rem 0}
 .food-history>summary{color:var(--cyan);font-weight:600}
 .fuel-label{display:flex;gap:.15rem .65rem;flex-wrap:wrap;justify-content:space-between;font-size:var(--studio-ui-text-detail,var(--text-detail));font-weight:650;color:var(--mint);margin-bottom:.22rem}
 .fuel-label span{color:var(--muted);font-weight:500}
 .fix{display:flex;flex-wrap:wrap;column-gap:1rem}
 .fix a{display:inline-flex;align-items:center;min-height:var(--studio-ui-touch,44px);font-size:var(--studio-ui-text-detail,var(--text-detail))}
 .reading{border-top:1px solid var(--line);padding-top:.5rem;font-size:var(--studio-ui-text-detail,var(--text-detail))}
 button+button{margin-inline-start:.25rem}
 button{max-width:98%;margin-top:.7rem;min-height:var(--studio-ui-touch,44px);white-space:normal;color:var(--cyan)}
 summary{cursor:pointer;min-height:var(--studio-ui-touch,44px);align-content:center;color:var(--muted);font-size:var(--studio-ui-text-detail,var(--text-detail))}
 h4,p{margin:0}h4{font-size:clamp(var(--studio-lead),2vw,var(--studio-section));line-height:1.35}p{margin-top:.35rem}
 .context{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,13rem),1fr));gap:.5rem;border-top:1px solid var(--line);margin:.7rem 0 0;padding-top:.7rem}
 small,.limit{display:block;color:var(--muted);font-size:var(--studio-ui-text-detail,var(--text-detail))}
</style>
