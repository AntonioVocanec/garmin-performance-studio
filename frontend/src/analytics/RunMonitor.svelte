<script lang="ts">
 import {untrack} from 'svelte';
 import {useNotes} from '../lib/runNotes.svelte';
 import {dateText,diff} from '../lib/runPerformance';
 import {changeLabel,factors,levels,pulseContrast,maxWatches,watchId,type Watch} from '../lib/runMonitor.svelte';
 let {choice,refresh}:{choice?:Watch;refresh?:number}=$props();
 const monitor=useNotes().monitor;
 const items=$derived(monitor.data?.items??[]);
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
 $effect(()=>{
  if(choice)return;
  refresh;
  const sync=()=>{if(!document.hidden)void monitor.request()};
  untrack(()=>void monitor.request());
  const timer=setInterval(sync,180000);
  document.addEventListener('visibilitychange',sync);
  return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',sync)};
 });
</script>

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
{#if !choice}<div class="monitor-message" role="status">{monitor.message}</div>{/if}
{#if monitor.error}
 <p role="status">Ne mogu potvrditi stanje automatske provjere. <button class="btn" onclick={()=>monitor.request()}>Ponovno učitaj stanje</button></p>
{:else if choice&&monitor.data}
 <div class="opt">
  {#if active}
   <small>Automatska provjera je uključena. Rezultat je na vrhu Analize trčanja.</small>
   {@render actions(active.watch)}
   {#if monitor.message.startsWith('Provjera je')||monitor.message.startsWith('Neke provjere')}
    <small role="status">{monitor.message}</small>
   {/if}
  {:else if items.length>=maxWatches}
   <small>Pratiš svih {maxWatches} pitanja. Za dodavanje novog zaustavi jedno u odjeljku „Automatske provjere” na vrhu analize.</small>
  {:else}
   <small>Lokalni poslužitelj provjerava do {maxWatches} pitanja otprilike svakih 15 minuta, čak i kad zatvoriš preglednik. Rezultate vide svi uređaji povezani s ovim poslužiteljem.</small>
   <small>Polazno trčanje · {reference(choice)} · {choice.days} dana</small>
   <button class="btn" disabled={monitor.saving} onclick={()=>monitor.request('add',choice)}>{items.length?'Dodaj pitanje za praćenje':'Uključi automatsku provjeru'}</button>
  {/if}
 </div>
{:else if !choice&&items.length}
 <details class="monitor">
  <summary>Automatske provjere · {items.length}/{maxWatches}
   {#if items.length===1}<small>{factors[items[0].watch.key].label}</small>{/if}
   {#if changes}<small class="update">Zadnje promjene · {changes}</small>{/if}
   {#if stale}<small>Prikazani raniji rezultati · {stale}</small>{/if}
  </summary>
  <p>Za svako pitanje uspoređujemo slična trčanja do datuma provjere, uključujući ona nakon polaznog trčanja. Polazni datum izostavljamo. Kako se razdoblje pomiče, parovi se mogu promijeniti.</p>
  {#if items.length>1}<button class="btn" disabled={monitor.saving} onclick={()=>monitor.request('refresh')}>Provjeri sva pitanja</button>{/if}
  {#each items as item (watchId(item.watch))}
   {@const watch=item.watch}
   {@const result=item.result}
   {@const change=changeLabel(item)}
   <details class="watch">
    <summary>{factors[watch.key].label}
     <small>Polazno trčanje · {reference(watch)} · {watch.days} dana</small>
     <small>{item.stale?'Zadnji poznati rezultat':'Do '+dateText(result.through)} ·
      {result.level==='limited'||result.count==null?'Odabir parova nije potvrđen':result.count<3?result.count+' od 3 potrebna para':levels[result.level]+' · broj parova '+result.count}</small>
     {#if change}<small class="update">{change}</small>{/if}
    </summary>
    {#if result.delta!=null&&result.level!=='limited'&&result.count!=null&&result.count>=3}
     <p>{pulseContrast[watch.key]} · medijan · <strong>{diff(result.delta)} bpm</strong>. Povezanost ne dokazuje uzrok.</p>
     {#if result.level==='stable'}<small>Smjer ostaje i kad izostavimo bilo koji pojedini par.</small>{/if}
    {/if}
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
 </details>
{/if}
<style>
 .watch{margin-top:.7rem;border-top:1px solid var(--line,#304650)}
 .update{color:var(--accent,#66dff4);font-weight:600}
 .monitor-message:empty{position:absolute}
 .opt,.monitor{padding:.75rem;border:1px solid var(--line,#304650);border-radius:var(--studio-ui-radius-card,14px);overflow-wrap:anywhere}
 .opt,.actions{display:flex;gap:.6rem;flex-wrap:wrap;align-items:center}
 .actions{margin-top:.6rem}
 .btn{min-height:var(--studio-ui-touch,44px);max-width:100%;white-space:normal}
 summary{font-weight:700;cursor:pointer;padding-block:.6rem;min-height:var(--studio-ui-touch,44px)}
 small{display:block;color:var(--muted,#aec4cc);font-weight:400}
 p{margin:.65rem 0}
</style>
