<script lang="ts">
 import {onMount,tick} from 'svelte';
 import {shortDay} from '../lib/trainingFuel';
 import {zagrebToday} from '../lib/api';
 import {numberText as fmt} from '../lib/analyticsApi';
 import {mealLabels} from '../lib/nutritionApi';
 import type {EvidenceFilters,EvidenceReport,EvidenceResult} from '../lib/runEvidence';
 import {tracking,pairConditions,check,titles,questionText,questionKey,weatherQuestion,enableSync,stopSync,
   refreshSync,addQuestion,removeQuestion,maximum,type Saved,type Question,type Conditions} from '../lib/runTracking';

 let {day,id,report,analysis,filters,conditions,loading,error,days,onOpen,onDays,onFilters,retry,showComparisons}:{
   day:string;id:string;report:EvidenceReport|null;analysis:EvidenceResult|null;filters:EvidenceFilters;
   conditions:Conditions;loading:boolean;error:boolean;days:number;
   onOpen:()=>void;onDays:(n:number)=>void;onFilters:(f:EvidenceFilters)=>void;retry:()=>void;showComparisons:()=>void;
 }=$props();
 let open=$state(false),question=$state<Question>('carbs');
 let choice=$state<HTMLSelectElement>();
 const active=$derived($tracking.questions.some(s=>s.id===id&&s.day===day));
 const later=$derived($tracking.questions.some(s=>s.day<day));
 const indoor=$derived(report?.anchor.type==='treadmill_running');
 const proposed=$derived<Saved>({id,day,question,filters:{...filters,allowUnknown:false},...(indoor?{treadmill:true}:{})});
 const validId=$derived(/^[1-9]\d{0,19}$/.test(id));
 const duplicate=$derived(validId&&$tracking.questions.some(s=>questionKey(s)===questionKey(proposed)));
 onMount(()=>{
   async function select(event:Event){
     const key=(event as CustomEvent<Question>).detail;
     if(!Object.hasOwn(titles,key)||(indoor&&weatherQuestion(key)))return;
     question=key;
     open=true;
     onOpen();
     await tick();
     choice?.focus({preventScroll:true});
     choice?.scrollIntoView({block:'center'});
   }
   window.addEventListener('run:track-question',select);
   return ()=>window.removeEventListener('run:track-question',select);
 });
</script>
<details id="run-followup" bind:open ontoggle={event=>{if(event.currentTarget.open)onOpen()}}>
 <summary>Provjera na sljedećem trčanju{$tracking.questions.length?' · '+(active?'prati se':later?'usporedi':'spremljeno')+' ('+$tracking.questions.length+')':''}</summary>
 {#if open}
  {#each $tracking.questions as s (questionKey(s))}
   <article>
    <p><b>{questionText(s.question,s.filters.metric)}</b> · spremljeno za {s.day}.</p>
    {#if s.question==='carbs'}
     <small>{s.filters.exposure===1?'Dan prije':'Dva prethodna dana'} · {mealLabels[s.filters.meal]??'Svi obroci'}</small>
    {/if}
    {#if s.day===day&&id===s.id}
     <p>Prati se sljedećih 90 dana. Rezultati se prikazuju pri otvaranju analize i nakon osvježavanja.</p>
    {:else if s.day<day && report}
     {@const baseline=report.candidates.find(r=>r.id===s.id&&r.date===s.day)}
     {#if s.day<report.start && days===28}
      <button class="btn" onclick={()=>onDays(90)}>Provjeri prethodnih 90 dana</button>
     {:else if !baseline}
      <p>{s.day<report.start?'Raniji trening je izvan odabranog razdoblja.':'Trening za usporedbu nije pronađen u arhivi.'}</p>
     {:else}
      {@const outcome=check(s,baseline,report.anchor,{...conditions,...$pairConditions})}
      <p aria-live="polite">{outcome.message}</p>
      {#if outcome.state==='conditions'}
       <small>Otvori povijest provjera iznad analize da učitaš uvjete za ovaj par.</small>
      {/if}
     {/if}
    {/if}
    <button class="btn" onclick={()=>{onFilters({...s.filters});showComparisons()}}>Otvori spremljene filtre</button>
    <button class="btn" disabled={$tracking.busy} onclick={()=>removeQuestion(s)}>Ukloni praćenje</button>
   </article>
  {/each}
  {#if active&&!later&&day<zagrebToday()}
   <button class="btn" onclick={()=>window.dispatchEvent(new Event('run:check-through-today'))}>Provjeri do danas</button>
  {/if}
  {#if loading}<p role="status">Učitavanje usporedbe…</p>
  {:else if error}<button class="btn" onclick={retry}>Ponovi dohvat</button>
  {:else if analysis && report}
   {#if report.nextPlan}
    <p>Sljedeći sličan plan prema Runni · <b>{shortDay(report.nextPlan.date)} · {fmt(report.nextPlan.distanceKm)} km</b>. Usporedivost se provjerava nakon treninga.</p>
   {/if}
   {#if !validId}
    <p>Za ovaj zapis nedostaje valjana oznaka trčanja.</p>
   {:else if report.anchor.intent==='undecided'}
    <p>Za praćenje je potrebna potvrđena namjena oba treninga. Za ovaj datum namjena nije poznata.</p>
   {:else}
    <label>Što želiš provjeriti?
     <select bind:value={question} bind:this={choice}>
      {#each Object.entries(titles) as [k,title]}
       {#if !indoor||!weatherQuestion(k as Question)}<option value={k}>{title}</option>{/if}
      {/each}
     </select>
    </label>
    <p>{questionText(question,filters.metric)}?</p>
    <small>Uspoređuju se cijela trčanja poznate namjene uz odabrane filtre. Filtar čimbenika koji ispituješ izostavlja se. Uvjete na ruti učitavaš po izboru.</small>
    {#if question==='carbs' && analysis.anchor.reason}
     <p>Za praćenje UH potreban je potpun, potvrđen unos bez procjene.</p>
    {:else if duplicate}
     <p role="status">Ovo pitanje s odabranim filtrima već se prati.</p>
    {:else if $tracking.questions.length>=maximum}
     <p>Već se prati {maximum} pitanja. Ukloni staru provjeru za dodavanje nove.</p>
    {:else}
     <button class="btn" disabled={$tracking.busy} onclick={()=>addQuestion(proposed)}>Prati sljedeće slično trčanje</button>
    {/if}
   {/if}
  {/if}
  <div class="sync">
   {#if $tracking.sync}
    <small>Sinkronizacija je uključena. Promjene i brisanja vrijede na svim povezanim uređajima. Isključivanje zadržava postojeći popis na ovom uređaju i na poslužitelju.</small>
    <button class="btn" disabled={$tracking.busy} onclick={refreshSync}>Osvježi provjere</button>
    <button class="btn" disabled={$tracking.busy} onclick={stopSync}>Isključi sinkronizaciju</button>
   {:else}
    <small>Pitanja se spremaju samo u ovaj preglednik. Sinkronizacija spaja pitanja na uređajima koji koriste isti Studio. Šalju se datum, oznaka aktivnosti, pitanje i filtri. Vrijednosti iz dnevnika ostaju izvan postavki.</small>
    <button class="btn" disabled={$tracking.busy} onclick={enableSync}>Uključi sinkronizaciju provjera</button>
   {/if}
   {#if $tracking.busy}<small role="status">Usklađujem provjere…</small>{/if}
   {#if $tracking.error}<p role="alert">{$tracking.error}</p>{/if}
  </div>
 {/if}
</details>
<style>
 p{margin:.5rem 0}
 small,label{font-size:var(--text-detail);color:var(--muted)}
 small{display:block}
 label{display:grid;gap:.3rem;margin-top:.75rem;max-width:22rem}
 button{white-space:normal;margin:.6rem .4rem 0 0;min-height:44px;max-width:100%}
 article{padding:.25rem 0 .75rem;border-bottom:1px solid var(--line)}
 .sync{margin-top:1rem}
</style>
