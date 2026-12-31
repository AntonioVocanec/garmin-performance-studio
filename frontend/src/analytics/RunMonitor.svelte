<script lang="ts">
 import {onMount,tick,untrack} from 'svelte';
 import {showMonitor} from '../lib/runTools';
 import {dateText,diff} from '../lib/runPerformance';
 import {changeLabel,factors,levels,monitor,pulseContrast,maxWatches,watchId,type Watch,type Item} from '../lib/runMonitor.svelte';
 let {choice,refresh,selected}:{choice?:Watch;refresh?:number;selected?:Pick<Watch,'day'|'activityId'>}=$props();
 const items=$derived(monitor.data?.items??[]);
 const relevant=$derived(items.filter(i=>i.watch.day===selected?.day&&i.watch.activityId===selected?.activityId));
 const active=$derived(choice&&items.find(i=>choice&&watchId(i.watch)===watchId(choice)));
 const changes=$derived(items.filter(i=>changeLabel(i)).length);
 const stale=$derived(items.filter(i=>i.stale).length);
 function reference(watch:Watch){
  const shared=items.some(i=>i.watch.day===watch.day&&i.watch.activityId!==watch.activityId);
  return dateText(watch.day)+(shared?' · Garmin #'+watch.activityId:'');
 }
 let confirmId=$state('');
 function confirm(watch:Watch){
  if(confirmId!==watchId(watch))return;
  confirmId='';
  void monitor.request('remove',watch);
 }
 const reasons:Record<string,string>={paired:'U paru',missing:'Nedovoljno mjerenja tempa ili pulsa',
   sensor:'Treba provjeriti zapis pulsa',task:'Drugačiji zadatak ili nedovoljno podataka za usporedbu',
   factor:'Nedostaju pouzdani podaci za odabrano pitanje',load:'Nedostaje prethodno opterećenje',
   limited:'Odabir parova nije potvrđen',unpaired:'Bez zasebnog para koji zadovoljava uvjete'};
 let heading=$state<HTMLElement>(),open=$state(false);
 export async function reveal(){
  open=true;
  await tick();
  heading?.focus({preventScroll:true});
  heading?.scrollIntoView({block:'start'});
 }
 onMount(()=>monitor.observe());
 let last=untrack(()=>refresh);
 $effect(()=>{
  if(refresh===last)return;
  last=refresh;
  untrack(()=>void monitor.request());
 });
</script>

{#snippet status(item:Item)}
 {@const result=item.result}
 <small>{item.stale?'Zadnji poznati rezultat':'Do '+dateText(result.through)} ·
  {result.level==='limited'||result.count==null?'Odabir parova nije potvrđen':result.count<3?result.count+' od 3 potrebna para':levels[result.level]+' · broj parova '+result.count}</small>
{/snippet}
{#snippet difference(item:Item)}
 {@const result=item.result}
 {#if result.delta!=null&&result.level!=='limited'&&result.count!=null&&result.count>=3}
  <p>{pulseContrast[item.watch.key]} · medijan · <strong>{diff(result.delta)} bpm</strong>. Povezanost ne dokazuje uzrok.</p>
  {#if result.level==='stable'}<small>Smjer ostaje i kad izostavimo bilo koji pojedini par.</small>{/if}
 {/if}
{/snippet}
{#snippet manage()}
 <button class="btn" onclick={showMonitor}>Upravljaj provjerama</button>
{/snippet}
{#snippet retry()}
 <p role="status">Ne mogu potvrditi stanje automatske provjere. <button class="btn" onclick={()=>monitor.request()}>Ponovno učitaj stanje</button></p>
{/snippet}
{#snippet actions(watch:Watch)}
 <div class="actions">
  {#if confirmId===watchId(watch)}
   <small>Zaustaviti provjeru „{factors[watch.key].label}” za {reference(watch)} i razdoblje od {watch.days} dana?</small>
   <button class="btn" disabled={monitor.saving} onclick={()=>confirmId=''}>Odustani</button>
   <button class="btn" disabled={monitor.saving} onclick={()=>confirm(watch)}>Da, zaustavi</button>
  {:else}
   <button class="btn" disabled={monitor.saving} onclick={()=>monitor.request('refresh',watch)}>Provjeri sada</button>
   <button class="btn" disabled={monitor.saving} onclick={()=>confirmId=watchId(watch)}>Zaustavi automatsku provjeru</button>
  {/if}
 </div>
{/snippet}
{#if selected}
 {#if relevant.length&&!monitor.error}
  <details class="opt-result">
   <summary>Praćenje ovog trčanja · {relevant.length}</summary>
   {#each relevant as item (watchId(item.watch))}
    <strong>{factors[item.watch.key].label} · {item.watch.days} dana</strong>
    {@render status(item)}
    {@render difference(item)}
   {/each}
   {@render manage()}
  </details>
 {/if}
{:else if choice&&monitor.error}
 {@render retry()}
{:else if choice&&monitor.data}
 <div class="opt">
  {#if active}
   <small role="status">Automatska provjera je uključena.</small>
   {@render manage()}
  {:else if items.length>=maxWatches}
   <small>Pratiš svih {maxWatches} pitanja. Za dodavanje novog zaustavi jednu provjeru u Mojoj izvedbi.</small>
   {@render manage()}
  {:else}
   <small>Lokalni poslužitelj provjerava do {maxWatches} pitanja otprilike svakih 15 minuta, čak i kad zatvoriš preglednik. Rezultate vide svi uređaji povezani s ovim poslužiteljem.</small>
   <small>Polazno trčanje · {reference(choice)} · {choice.days} dana</small>
   <button class="btn" disabled={monitor.saving} onclick={()=>monitor.request('add',choice)}>{items.length?'Dodaj pitanje za praćenje':'Uključi automatsku provjeru'}</button>
  {/if}
 </div>
{:else if !choice}
 <details class="monitor" bind:open>
  <summary bind:this={heading}>Automatske provjere{monitor.data?' · '+items.length+'/'+maxWatches:''}
   {#if items.length===1}<small>{factors[items[0].watch.key].label}</small>{/if}
   {#if changes}<small class="update">Zadnje promjene · {changes}</small>{/if}
   {#if stale}<small>Prikazani raniji rezultati · {stale}</small>{/if}
  </summary>
  {#if monitor.message}<div role="status">{monitor.message}</div>{/if}
  {#if monitor.error}
   {@render retry()}
  {:else if !monitor.data}
   <p role="status">Učitavam provjere…</p>
  {:else if !items.length}
   <p>Za praćenje pitanja otvori <a href="#run-analysis">Analizu trčanja</a> i u Usporedbi odaberi „Osobni čimbenici”.</p>
  {:else}
  <p>Za svako pitanje uspoređujemo slična trčanja do datuma provjere, uključujući ona nakon polaznog trčanja. Polazni datum izostavljamo. Kako se razdoblje pomiče, parovi se mogu promijeniti.</p>
  {#if items.length>1}<button class="btn" disabled={monitor.saving} onclick={()=>monitor.request('refresh')}>Provjeri sva pitanja</button>{/if}
  {#each items as item (watchId(item.watch))}
   {@const watch=item.watch}
   {@const result=item.result}
   {@const change=changeLabel(item)}
   <details class="watch">
    <summary>{factors[watch.key].label}
     <small>Polazno trčanje · {reference(watch)} · {watch.days} dana</small>
     {@render status(item)}
     {#if change}<small class="update">{change}</small>{/if}
    </summary>
    {@render difference(item)}
    <p>Broj parova pri uključivanju · {item.initial??'nepotvrđeno'}. Pri zadnjoj provjeri · {result.count??'nepotvrđeno'}.</p>
    {#if change&&item.previous}
     <small>Prijašnji rezultat · {new Date(item.previous.checked).toLocaleDateString('hr-HR')} · {item.previous.level==='limited'?'odabir nije potvrđen':levels[item.previous.level]}</small>
    {/if}
    <b>Nakon polaznog trčanja · do 7 zadnjih datuma na otvorenom</b>
    {#each result.recent as [day,reason,other]}
     <p>{dateText(day)} · {reasons[reason]}{other?' s '+dateText(other):''}</p>
    {:else}<p>Još nema kasnijih trčanja u ovom razdoblju.</p>{/each}
    <small>Zadnja uspješna provjera · {new Date(result.checked).toLocaleString('hr-HR')}</small>
    {@render actions(watch)}
   </details>
  {/each}
  {/if}
 </details>
{/if}
<style>
 .watch{margin-top:.7rem;border-top:1px solid var(--line,var(--ui-edge))}
 .update{color:var(--accent,var(--ui-blue));font-weight:600}
 .opt-result{overflow-wrap:anywhere;min-width:0}
 .opt-result>strong{display:block;margin:.5rem 0 .25rem}
 .opt-result>.btn{margin-top:.5rem}
 .opt,.monitor{padding:.75rem;border:1px solid var(--line,var(--ui-edge));border-radius:var(--studio-ui-radius-card,14px);overflow-wrap:anywhere}
 .opt,.actions{display:flex;gap:.6rem;flex-wrap:wrap;align-items:center}
 .actions{margin-top:.6rem}
 .btn{min-height:var(--studio-ui-touch,44px);max-width:100%;white-space:normal}
 summary{font-weight:650;cursor:pointer;padding-block:.6rem;min-height:var(--studio-ui-touch,44px)}
 small{display:block;color:var(--muted,var(--ui-soft));font-weight:400}
 p{margin:.65rem 0}
</style>
