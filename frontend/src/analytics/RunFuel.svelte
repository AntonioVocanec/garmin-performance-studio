<script lang="ts">
 import {numberText as fmt} from '../lib/analyticsApi';
 import {mealLabels} from '../lib/nutritionApi';
 import {logged, partial, shortDay, type Food, type Usual, type Metric} from '../lib/trainingFuel';

 let {food,usual,runDay,openDiary}:{
   food:Food;usual?:Usual;runDay?:Food;openDiary:(date:string)=>void;
 }=$props();

 const nutrients=[['carbs','Ugljikohidrati'],['kcal','Energija']] as const;
 const source=$derived(food.contributions?.recordedCarbs?.[0]);
 const pending=$derived((food.pending?.planned??0)+(food.pending?.prepared??0));
 const baseline=$derived(usual?.nutrition);
 function amount(metric:Metric){
   const value=logged(metric);
   const full=value.covered>=metric.total && value.value!=null;
   const number=full?value.value:value.knownSum;
   if(number==null || !value.covered)return '—';
   return (full?'':'Najmanje ')+fmt(number)+' '+metric.unit;
 }
 function status(day:Food){
   if(!day.entryCount)return 'Nema evidentiranih unosa';
   if(!day.complete)return 'Dnevnik još nije potvrđen';
   if(partial(day))return 'Nepotpuni podaci o unosu';
   return 'Potvrđen dnevnik';
 }
</script>

<section aria-label="Unos oko trčanja">
 <div class="line">
  <h4>Dan prije trčanja <time datetime={food.date}>{shortDay(food.date)}</time></h4>
 </div>
 {#if food.entryCount}
  <dl aria-label="Unos dan prije trčanja">
   {#each nutrients as [key,label]}
    {@const metric=food.metrics[key]}
    {@const comparison=key==='carbs' && metric.recorded?baseline?.recordedCarbs:baseline?.[key]}
    {@const n=comparison?.availableDays??0}
    <div>
     <dt>{label}</dt>
     <dd>
      <strong>{amount(metric)}</strong>
      {#if comparison?.delta!=null && n>=3}
       {@const delta=comparison.delta}
       <b>{Math.abs(delta)<.05?'Kao medijan':fmt(Math.abs(delta))+' '+metric.unit+(delta>0?' više':' manje')}</b>
      {/if}
     </dd>
     {#if comparison}
      <dd class="note">
       {#if n>=3 && comparison.reference!=null}Medijan {fmt(comparison.reference)} {metric.unit}{:else}Za medijan trebaju 3 dana{/if} · {n}/{comparison.referenceDays} dana
      </dd>
     {/if}
     {#if logged(metric).estimated || comparison?.estimatedDays}<dd class="note">Uključuje procjene</dd>{/if}
    </div>
   {/each}
  </dl>
  {#if source && Number(source.recordedCarbs)>0}
   <p>Najveći izvor ugljikohidrata · <b>{source.name}</b> · {fmt(source.recordedCarbs)} g{source.estimated?' (procjena)':''} · {(mealLabels[source.meal]??'Obrok').toLowerCase()}</p>
  {/if}
 {/if}
 {#if !food.entryCount || !food.complete || partial(food)}
  <p class="attention">{status(food)}. {#if !food.entryCount}Provjeri jesu li obroci upisani za pravi datum.{:else if !food.complete}Provjeri obroke i potvrdi dan ako je zapis potpun.{:else}Provjeri zapise bez količine ugljikohidrata ili energije.{/if}</p>
 {/if}
 {#if usual && food.entryCount}
  <p class="note">Usporedba s tvojim potvrđenim dnevnicima od {shortDay(usual.start)} do {shortDay(usual.end)} U medijan ulaze samo dani s potpunim zbrojem.</p>
 {/if}
 {#if food.entryCount && food.metrics.carbs.recorded}
  {@const carbs=food.metrics.carbs}
  <p class="note">Ugljikohidrati upisani u {carbs.recorded?.covered} od {food.entryCount} unosa.
   {#if carbs.value==null || carbs.covered!==food.entryCount}
    EU · {carbs.covered}/{food.entryCount} zapisa. Usporedba s ciljem izostavljena je jer zbroj nije potpun.
   {:else if Number(food.targets?.carbs)>0 && food.complete}
    Prema EU definiciji · {fmt(Number(carbs.value)/Number(food.targets?.carbs)*100,0)} % cilja od {fmt(food.targets?.carbs)} g{carbs.estimated?' (procjena)':''}.
   {/if}
  </p>
 {/if}
 {#if food.targets?.calories!=null && !food.calorieGoalProvisional}
  <p class="note">Energetski cilj za {shortDay(food.date)} · {fmt(food.targets.calories)} kcal</p>
 {/if}
 {#if pending}<p class="note">Planirane i pripremljene porcije nisu uračunate ({fmt(pending,3)}).</p>{/if}
 {#if runDay}
  <div class="line today">
   <h4>Dan treninga <time datetime={runDay.date}>{shortDay(runDay.date)}</time></h4>
   <a href="#nutrition-diary" onclick={()=>openDiary(runDay!.date)}>Otvori dnevnik za taj dan</a>
  </div>
  {#if runDay.entryCount}
   <ul aria-label="Unos na dan treninga">
    {#each [...nutrients,['protein','Proteini']] as [key,label]}
     {#if runDay.metrics[key]}
      <li>{label} <b>{amount(runDay.metrics[key])}</b>{logged(runDay.metrics[key]).estimated?' (procjena)':''}</li>
     {/if}
    {/each}
   </ul>
  {/if}
  <p class="note">{status(runDay)}. Dnevni zbroj ne razlikuje obroke prije i nakon trčanja.</p>
 {/if}
</section>

<style>
 section{margin:.8rem 0 1rem;border-block:1px solid var(--line);padding:.6rem 0 .9rem;container-type:inline-size}
 .line,ul,dd{display:flex;align-items:center;justify-content:space-between;gap:0 .8rem;flex-wrap:wrap}
 h4,p,dl,dd,ul{margin:0}
 h4{font-size:var(--studio-control);letter-spacing:-.01em}
 time{color:var(--mint);margin-inline-start:.35em;white-space:nowrap;font-size:.95em}
 a{display:inline-flex;align-items:center;min-height:var(--studio-ui-touch,44px);font-size:var(--studio-ui-text-detail,var(--text-detail));font-weight:600}
 dl{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.6rem;margin:.25rem 0 .6rem}
 dl div{background:color-mix(in srgb,var(--mint) 6%,var(--surface));border:1px solid color-mix(in srgb,var(--mint) 23%,var(--line));border-radius:var(--studio-ui-radius-card);padding:.7rem .9rem}
 dt,li,p{font-size:var(--studio-ui-text-detail,var(--text-detail));color:var(--muted)}
 dt{font-weight:600}
 dd{justify-content:flex-start;align-items:baseline;line-height:1.4}
 dd strong{font-size:clamp(var(--studio-section),3vw,var(--studio-number));letter-spacing:-.025em}
 dd b,time{color:var(--mint)}
 dd b{font-size:.92rem;font-weight:600}
 .note{font-size:var(--studio-ui-text-detail,var(--text-detail));color:var(--muted);margin-top:.25rem}
 .attention,b{color:var(--text)}
 .today{border-top:1px solid var(--line);padding-top:.4rem;margin-top:.75rem}
 ul{list-style:none;padding:0;justify-content:flex-start;column-gap:1.2rem}
 li b{font-size:var(--studio-control);margin-left:.15rem}
 @container(max-width:31rem){
  .line{align-items:flex-start;flex-direction:column}
  dl{grid-template-columns:minmax(0,1fr);gap:.45rem}
  dl div{padding:.55rem .75rem}
  ul{gap:.15rem .8rem}
 }
</style>
