<script lang="ts">
 import {onMount,tick} from 'svelte';
 import {shortDay} from '../lib/trainingFuel';
 import {zagrebToday} from '../lib/api';
 import {numberText as fmt} from '../lib/analyticsApi';
 import {mealLabels} from '../lib/nutritionApi';
 import type {EvidenceFilters,EvidenceReport,EvidenceResult,SectionChoice} from '../lib/runEvidence';
 import {tracking,pairConditions,check,titles,questionText,questionKey,weatherQuestion,enableSync,stopSync,
   refreshSync,addQuestion,removeQuestion,maximum,intervalLabel,measurementIssue,validSection,
   type SavedSection,type Saved,type Question,type Conditions} from '../lib/runTracking';

 let {day,id,report,analysis,filters,conditions,loading,error,days,onOpen,onDays,section,total,outdoor,restore,retry}:{
   day:string;id:string;report:EvidenceReport|null;analysis:EvidenceResult|null;filters:EvidenceFilters;
   conditions:Conditions;loading:boolean;error:boolean;days:number;
   onOpen:()=>void;onDays:(n:number)=>void;section:SectionChoice|null;total:number;outdoor:boolean;
   restore:(s:Saved)=>void;retry:()=>void;
 }=$props();
 let open=$state(false),question=$state<Question>('carbs');
 let choice=$state<HTMLSelectElement>();
 let consent=$state(false),weatherConsent=$state(false);
 const needsWeather=$derived(!!section&&(question==='heat'||question==='wind'));
 const active=$derived($tracking.questions.some(s=>s.id===id&&s.day===day));
 const later=$derived($tracking.questions.some(s=>s.day<day));
 const indoor=$derived(report?.anchor.type==='treadmill_running');
 const part=$derived<SavedSection|undefined>(section?{
   offsetMeters:section.offset,lengthMeters:section.length??Math.floor(total-section.offset),
   sameRoute:!!filters.sectionRoute
 }:undefined);
 const proposed=$derived<Saved>({id,day,question,filters:{...filters,allowUnknown:false},
   ...(part?{section:{...part,...(needsWeather?{weatherConsent:true}:{})}}:{}),...(indoor?{treadmill:true}:{})});
 const validId=$derived(/^[1-9]\d{0,19}$/.test(id));
 const duplicate=$derived(validId&&(!part||validSection(part)&&!weatherQuestion(question)&&!indoor)&&
   $tracking.questions.some(s=>questionKey(s)===questionKey(proposed)));
 const issue=$derived.by(()=>{
   if(!part||!report)return null;
   if(!validSection(part)||!outdoor||!report.section||part.offsetMeters!==report.section.offsetMeters||
     part.lengthMeters!==Math.floor(report.section.lengthMeters))return 'Za praćenje odaberi valjanu dionicu od najmanje 1 km.';
   const run=report.anchor;
   const invalid=measurementIssue(run,part);
   if(invalid)return 'Polazna dionica · '+invalid+'.';
   if(filters.profile&&run.section?.profile?.length!==4)return 'Nedostaje profil polazne dionice. Isključi filtar profila ili provjeri zapis.';
   if((question==='sleep'||filters.sleep)&&(run.sleepSeconds==null||run.retained.includes('sleepSeconds')))return 'Za odabrane uvjete nedostaje pouzdano mjerenje sna.';
   if((question==='load'||filters.load)&&run.load==null)return 'Za odabrane uvjete nedostaje opterećenje.';
   if(filters.energy&&analysis?.anchor.kcal==null)return 'Nedostaje potpun zapis energije za polaznu usporedbu.';
   if((question==='hrv'&&(run.hrv==null||run.retained.includes('hrv')))||
      (question==='rest'&&(run.restingHeartRate==null||run.retained.includes('restingHeartRate')))||
      (question==='effort'&&run.rpe==null))return 'Za odabrani čimbenik nedostaje pouzdan podatak polaznog trčanja.';
   return null;
 });
 function sameWindow(item:Saved){
   if(!item.section)return !part;
   return !!part&&item.section.offsetMeters===part.offsetMeters&&
     item.section.lengthMeters===part.lengthMeters&&report?.section?.lengthMeters===part.lengthMeters;
 }
 function canRestore(item:Saved){
   return !item.section||outdoor&&item.section.offsetMeters+item.section.lengthMeters<=total;
 }
 function save(){
   if(part&&(!consent||issue||(needsWeather&&!weatherConsent)))return;
   void addQuestion(proposed);
   consent=false;weatherConsent=false;
 }
 onMount(()=>{
   async function select(event:Event){
     const key=(event as CustomEvent<Question>).detail;
     if(!Object.hasOwn(titles,key)||(indoor&&weatherQuestion(key))||(part&&key==='drift'))return;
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
 <summary>{part?'Praćenje dionice':'Provjera na sljedećem trčanju'}{$tracking.questions.length?' · '+(active?'prati se':later?'usporedi':'spremljeno')+' ('+$tracking.questions.length+')':''}</summary>
 {#if open}
  {#each $tracking.questions as s (questionKey(s))}
   <article>
    <p><b>{questionText(s.question,s.filters.metric)}</b> · spremljeno za {s.day}.</p>
    <small>{intervalLabel(s.section)}{s.section?.sameRoute?' · podudarna trasa':''}{s.filters.profile?' · sličan profil':''}</small>
    {#if s.section?.weatherConsent}<small>Procjena vremena na dionici uključena je do uklanjanja pitanja.</small>{/if}
    {#if s.section&&s.question==='effort'}<small>Osjećaj napora odnosi se na cijelo trčanje.</small>{/if}
    {#if s.question==='carbs'}
     <small>{s.filters.exposure===1?'Dan prije':'Dva prethodna dana'} · {mealLabels[s.filters.meal]??'Svi obroci'}</small>
    {/if}
    {#if s.day===day&&id===s.id}
     <p>Prati se sljedećih 90 dana. Rezultati se prikazuju pri otvaranju analize i nakon osvježavanja.</p>
    {:else if s.day<day && report && !sameWindow(s)}
     <p>{canRestore(s)?'Za usporedbu otvori spremljene filtre.':'Na ovom trčanju nema dovoljno duge dionice na otvorenom.'}</p>
    {:else if s.day<day && report}
     {@const baseline=report.candidates.find(r=>r.id===s.id&&r.date===s.day)}
     {#if s.day<report.start && days===28}
      <button class="btn" onclick={()=>onDays(90)}>Provjeri prethodnih 90 dana</button>
     {:else if !baseline}
      <p>{s.day<report.start?'Raniji trening je izvan odabranog razdoblja.':'Trening za usporedbu nije pronađen u arhivi.'}</p>
     {:else}
      {@const outcome=check(s,baseline,report.anchor,{...conditions,...$pairConditions},true)}
      <p aria-live="polite">{outcome.message}</p>
      {#if outcome.state==='conditions'}
       <small>Otvori povijest provjera iznad analize da učitaš uvjete za ovaj par.</small>
      {/if}
     {/if}
    {/if}
    {#if canRestore(s)}<button class="btn" onclick={()=>restore(s)}>Otvori spremljene filtre</button>{/if}
    <button class="btn" disabled={$tracking.busy} onclick={()=>removeQuestion(s)}>Ukloni praćenje</button>
   </article>
  {/each}
  {#if active&&!later&&day<zagrebToday()}
   <button class="btn" onclick={()=>window.dispatchEvent(new Event('run:check-through-today'))}>Provjeri do danas</button>
  {/if}
  {#if loading}<p role="status">Učitavanje usporedbe…</p>
  {:else if error}<button class="btn" onclick={retry}>Ponovi dohvat</button>
  {:else if analysis && report}
   {#if report.nextPlan&&!part}
    <p>Sljedeći sličan plan prema Runni · <b>{shortDay(report.nextPlan.date)} · {fmt(report.nextPlan.distanceKm)} km</b>. Usporedivost se provjerava nakon treninga.</p>
   {/if}
   {#if !validId}
    <p>Za ovaj zapis nedostaje valjana oznaka trčanja.</p>
   {:else if report.anchor.intent==='undecided'}
    <p>Za praćenje je potrebna potvrđena namjena oba treninga. Za ovaj datum namjena nije poznata.</p>
   {:else}
    <label>Što želiš provjeriti?
     <select bind:value={question} bind:this={choice} onchange={()=>{weatherConsent=false;consent=false}}>
      {#each Object.entries(titles) as [k,title]}
       {#if !(indoor&&weatherQuestion(k as Question))&&!(part&&k==='drift')}<option value={k}>{title}</option>{/if}
      {/each}
     </select>
    </label>
    <p>{questionText(question,filters.metric)}?</p>
    {#if part}
     <p><b>{intervalLabel(part)}</b>{part.sameRoute?' · podudarna trasa':''}{filters.profile?' · sličan profil':''}</p>
     <small>Za idućih 90 dana spremamo iste granice u cijelim metrima od starta. Za usporedbu treba poznata namjena treninga. Bez potvrđene uloge dionice u planu rezultat ostaje opisan.</small>
     {#if question==='effort'}<small>Osjećaj napora opisuje cijelo trčanje, a tempo i puls samo odabranu dionicu.</small>{/if}
    {:else}
     <small>Uspoređuju se cijela trčanja poznate namjene uz odabrane filtre. Uvjete na ruti učitavaš po izboru.</small>
    {/if}
    <small>Filtar čimbenika koji ispituješ izostavlja se.</small>
    {#if issue}
     <p role="status">{issue}</p>
    {:else if question==='carbs' && analysis.anchor.reason}
     <p>Za praćenje UH potreban je potpun, potvrđen unos bez procjene.</p>
    {:else if duplicate}
     <p role="status">Ovo pitanje s odabranim filtrima već se prati.</p>
    {:else if $tracking.questions.length>=maximum}
     <p>Već se prati {maximum} pitanja. Ukloni staru provjeru za dodavanje nove.</p>
    {:else}
     {#if part}
      {#if needsWeather}
       <label class="consent"><input type="checkbox" bind:checked={weatherConsent} aria-label="Dopusti procjenu vremena na dionici"/>
        <span>Dopuštam da za ovu provjeru Open-Meteo automatski primi datume i područja zaokružena na 0,1°. GPS trag ostaje u Studiju. Uklanjanjem pitanja prestaje dohvat.</span>
       </label>
      {/if}
      <label class="consent"><input type="checkbox" bind:checked={consent} aria-label="Dopusti automatsku provjeru dionice"/>
       <span>Dopuštam da Studio pri otvaranju ili osvježavanju analize automatski učita Garminove zapise za ovu dionicu i prvu skupinu kasnijih trčanja. Dodatne zapise učitavam po izboru.</span>
      </label>
     {/if}
     <button class="btn" disabled={$tracking.busy||!!part&&!consent||needsWeather&&!weatherConsent} onclick={save}>{part?'Spremi praćenje dionice':'Prati sljedeće slično trčanje'}</button>
    {/if}
   {/if}
  {/if}
  <div class="sync">
   {#if $tracking.sync}
    <small>Sinkronizacija je uključena. Promjene i brisanja vrijede na svim povezanim uređajima. Isključivanje zadržava postojeći popis na ovom uređaju i na poslužitelju.</small>
    <button class="btn" disabled={$tracking.busy} onclick={refreshSync}>Osvježi provjere</button>
    <button class="btn" disabled={$tracking.busy} onclick={stopSync}>Isključi sinkronizaciju</button>
   {:else}
    <small>Pitanja se spremaju samo u ovaj preglednik. Sinkronizacija spaja pitanja na uređajima koji koriste isti Studio. Šalju se datum, oznaka aktivnosti, pitanje, filtri i granice dionice. I sinkronizirane dionice provjeravaju se automatski. Vrijednosti iz dnevnika ostaju izvan postavki.</small>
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
 .consent{grid-template-columns:1.2rem minmax(0,1fr);align-items:start;gap:.7rem;max-width:48rem;cursor:pointer}
 .consent input{width:1.1rem;height:1.1rem;min-height:1.1rem;accent-color:var(--cyan)}
 button{white-space:normal;margin:.6rem .4rem 0 0;min-height:44px;max-width:100%}
 article{padding:.25rem 0 .75rem;border-bottom:1px solid var(--line)}
 .sync{margin-top:1rem}
</style>
