<script lang="ts">
 import {untrack} from 'svelte';
 import {useNotes} from '../lib/runNotes.svelte';
 import {dateText,diff} from '../lib/runPerformance';
 import {factors,levels,type Watch} from '../lib/runMonitor.svelte';
 let {choice,refresh}:{choice?:Watch;refresh?:number}=$props();
 const monitor=useNotes().monitor;
 const active=$derived(monitor.data?.watch);
 const result=$derived(monitor.data?.result);
 const same=$derived(choice&&active&&choice.key===active.key&&choice.days===active.days&&
   choice.day===active.day&&choice.activityId===active.activityId);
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

{#snippet actions()}
 <div class="actions">
  <button class="btn" disabled={monitor.saving} onclick={()=>monitor.request(active)}>Provjeri sada</button>
  <button class="btn" disabled={monitor.saving} onclick={()=>monitor.request(null)}>Zaustavi automatsku provjeru</button>
 </div>
{/snippet}
{#if !choice}<div class="monitor-message" role="status">{monitor.message}</div>{/if}
{#if monitor.error}
  <p role="status">Ne mogu potvrditi stanje automatske provjere. <button class="btn" onclick={()=>monitor.request()}>Ponovno učitaj stanje</button></p>
{:else if choice&&monitor.data}
 <div class="opt">
  {#if same}
   <small>Automatska provjera je uključena. Rezultat je na vrhu Analize trčanja.</small>
   {@render actions()}
  {:else}
   <small>Lokalni poslužitelj provjerava jedno pitanje otprilike svakih 15 minuta, čak i kad zatvoriš preglednik. Rezultat vide svi uređaji povezani s ovim poslužiteljem.</small>
   {#if active}<small>Trenutačno se prati „{factors[active.key].label}” · {dateText(active.day)} · {active.days} dana.</small>{/if}
   <button class="btn" disabled={monitor.saving} onclick={()=>monitor.request(choice)}>{active?'Zamijeni praćeno pitanje':'Uključi automatsku provjeru'}</button>
  {/if}
 </div>
{:else if !choice&&active&&result}
 <details class="monitor">
  <summary>Automatska provjera · {factors[active.key].label}
   <small>{monitor.data?.stale?'Zadnji poznati rezultat':'Do '+dateText(result.through)} ·
    {result.level==='limited'||result.count==null?'Odabir parova nije potvrđen':result.count<3?result.count+' od 3 potrebna para':levels[result.level]+' · broj parova '+result.count}</small>
  </summary>
  <p>Polazno trčanje · {dateText(active.day)} Uspoređujemo slična trčanja u posljednjih {active.days} dana do {dateText(result.through)}, uključujući ona nakon polaznog datuma. Sam polazni datum izostavljamo.</p>
  <p>Broj parova pri uključivanju · {monitor.data?.initial??'nepotvrđeno'}. Pri zadnjoj provjeri · {result.count??'nepotvrđeno'}. Kako se razdoblje pomiče, parovi se mogu promijeniti.</p>
  {#if result.delta!=null&&result.level!=='limited'}
   <p>Medijan razlika pulsa {factors[active.key].when} · <strong>{diff(result.delta)} bpm</strong>. Povezanost ne dokazuje uzrok.</p>
   {#if result.level==='stable'}<small>Smjer ostaje i kad izostavimo bilo koji pojedini par.</small>{/if}
  {/if}
  <b>Nakon polaznog trčanja · do 7 zadnjih datuma na otvorenom</b>
  {#each result.recent as [day,reason,other]}
   <p>{dateText(day)} · {reasons[reason]}{other?' s '+dateText(other):''}</p>
  {:else}<p>Još nema kasnijih trčanja u ovom razdoblju.</p>{/each}
  <small>Zadnja provjera · {new Date(result.checked).toLocaleString('hr-HR')}</small>
  {@render actions()}
 </details>
{/if}
<style>
 .monitor-message:empty{position:absolute}
 .opt,.monitor{padding:.75rem;border:1px solid var(--line,#304650);border-radius:12px;overflow-wrap:anywhere}
 .opt,.actions{display:flex;gap:.6rem;flex-wrap:wrap;align-items:center}
 .actions{margin-top:.6rem}
 .btn{min-height:44px;max-width:100%;white-space:normal}
 summary{font-weight:700;cursor:pointer}
 small{display:block;color:var(--muted,#aec4cc);font-weight:400}
 p{margin:.65rem 0}
</style>
