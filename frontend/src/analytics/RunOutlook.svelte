<script lang="ts">
 import {analytics,numberText as fmt} from '../lib/analyticsApi';
 import {pace,dateText,diff,percentile,names,type PerformanceData} from '../lib/runPerformance';
 let {plan,saved,refresh}:{plan:PerformanceData['plan'];saved:PerformanceData['saved'];refresh:()=>void}=$props();
 type Weather={date:string;low:number|null;high:number|null;rainChance:number|null};
 let weather=$state<Weather|null>(null),stale=$state(false),busy=$state(false),failed=$state('');
 const exp=$derived(plan?.expected);
 const paired=$derived((saved??[]).filter(r=>r.pace!=null&&r.pulse!=null));
 $effect(()=>{
  const day=plan?.day;
  const c=new AbortController();
  weather=null;
  if(day&&plan?.current)void fetch('/api/weather/forecast',{cache:'no-store',signal:c.signal})
    .then(r=>r.ok?r.json():null).then(d=>{
      if(!c.signal.aborted&&Array.isArray(d?.days)){
        weather=d.days.find((x:Weather)=>x.date===day)??null;
        stale=!!d.stale;
      }
    }).catch(()=>{});
  return ()=>c.abort();
 });
 async function record(){
  if(!plan||busy)return;
  busy=true;failed='';
  try{
   await analytics('/run-expectation',undefined,{revision:plan.revision});
   refresh();
  }catch{failed='Procjenu nije moguće spremiti. Provjeri je li plan promijenjen.'}
  finally{busy=false}
 }
</script>
{#if plan&&exp}
 <div class="forecast">
  <strong>Na sličnim treninzima · {exp.pace.n} datuma</strong>
  {#if exp.pace.center!=null&&exp.pulse.center!=null}
   <span>Ovo su tvoji raniji rezultati. Za tempo slijedi plan.</span>
   <div class="range">Tempo <b>{pace(exp.pace.low)} – {pace(exp.pace.high)} min/km</b></div>
   <div class="range">Puls <b>{fmt(exp.pulse.low)} – {fmt(exp.pulse.high)} bpm</b></div>
   <details><summary>Kako se računa raspon?</summary>
    <p>Prikazana je srednja polovica rezultata sličnih cijelih treninga, uključujući zagrijavanje i pauze. Medijan je {pace(exp.pace.center)} min/km i {fmt(exp.pulse.center)} bpm.</p>
    <small>Usporedni datumi · {exp.dates.map(dateText).join(' · ')}</small>
   </details>
  {:else}<small>Nema tri datuma s tempom i pulsom za ovu namjenu i duljinu.</small>{/if}
  {#if plan.current}
   <p>{#if weather}Bjelovar · {fmt(weather.low)} do {fmt(weather.high)} °C · mogućnost oborina {fmt(weather.rainChance)} % {stale?'· ranija prognoza':''}
   {:else}Dnevna prognoza za ovaj datum trenutačno nije dostupna.{/if}</p>
   {#if plan.saved&&plan.frozen}<b>Spremljeno prije treninga · {pace(plan.frozen.pace)} min/km i {fmt(plan.frozen.pulse)} bpm</b>
   {:else if plan.canSave&&exp.pace.center!=null}<button class="btn" disabled={busy} onclick={record}>Spremi procjenu prije treninga</button>
    <small>Nakon trčanja vidjet ćeš koliko su stvarni tempo i puls odstupali od te procjene.</small>{/if}
  {/if}
  {#if failed}<small role="alert">{failed}</small>{/if}
 </div>
{/if}
{#if saved?.length}
 <details>
  <summary>Provjera spremljenih procjena · {paired.length}/{saved.length}</summary>
  {#if paired.length>=3}
   <p>Medijan apsolutnih pogrešaka · {fmt(percentile(paired.map(r=>Math.abs(r.pace!))))} s/km · {fmt(percentile(paired.map(r=>Math.abs(r.pulse!))))} bpm.</p>
  {/if}
  {#each [...new Set(paired.map(r=>r.intent))] as intent}
   {@const group=paired.filter(r=>r.intent===intent)}
   <p><b>{names[intent]} · {group.length}</b></p>
   {#if group.length>=3}
    {#each ['pace','pulse'] as k}
     {@const offsets=group.map(r=>k==='pace'?r.pace!:r.pulse!)}
     <p>{k==='pace'?'Tempo':'Puls'} · tipična pogreška {fmt(percentile(offsets.map(v=>Math.abs(v))))} · medijan odstupanja {diff(percentile(offsets)!)} {k==='pace'?'s/km':'bpm'}.</p>
    {/each}
    <small>Plus znači sporiji tempo ili viši puls od procjene.</small>
   {:else}<small>Za izračun nedostaje još {3-group.length} od 3 izvedbe.</small>{/if}
  {/each}
  {#each saved as r}
   <p>{dateText(r.day)} · {names[r.intent]} {#if r.actual&&r.actual!==r.day}· izvedba {dateText(r.actual)}{/if} · {#if r.pace!=null&&r.pulse!=null}{diff(r.pace)} s/km · {diff(r.pulse)} bpm · {r.status==='linked'?'potvrđena veza':'jedinstveno podudaranje plana i aktivnosti'}
    {:else if r.status==='revoked'}Veza s treningom je opozvana.
    {:else if r.status==='missing'}Nedostaje pouzdan tempo ili puls.
    {:else if r.status==='changed'}Plan se promijenio.
    {:else if r.status==='unconfirmed'}Nema jednoznačne izvedbe.
    {:else}Čeka se izvedba.{/if}</p>
  {/each}
 </details>
{:else if saved===null}<small>Arhiva procjena nije dostupna.</small>{/if}
<style>
 .range{display:flex;flex-wrap:wrap;justify-content:space-between;gap:.3rem;font-variant-numeric:tabular-nums}
 .forecast{display:grid;min-width:0;gap:.45rem;border-block:1px solid var(--line);padding:.75rem 0}
 strong,summary{color:var(--cyan)}summary{cursor:pointer;padding:.55rem 0}p{margin:.35rem 0}small{color:var(--muted)}
 button{justify-self:start;max-width:100%;white-space:normal}
</style>
