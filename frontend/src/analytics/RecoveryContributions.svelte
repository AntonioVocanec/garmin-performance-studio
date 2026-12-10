<script lang="ts">
 import RecoveryContext from "./RecoveryContext.svelte";
 import {viewIsActive} from '../lib/dashboardViews';
 import {onMount} from 'svelte';
 import {dashboardSnapshot,hoursMinutes,referenceNote,numberText,selectedDate,type Contribution,type RecoveryContributions} from '../lib/analyticsApi';
 let data=$state<RecoveryContributions|null>(null);
 const display=(v:number|null,unit:string)=>unit==='s'?hoursMinutes(v):v===null?'—':`${numberText(v)} ${unit}`;
 function compactStatus(signal: Contribution) {
  if (signal.value === null) return 'Nema zapisa';
  if (signal.partial) return 'Djelomični podaci';
  if (signal.delta === 0) return 'Na medijanu';
  if (signal.delta !== null) return `${signal.delta > 0 ? '+' : '−'}${display(Math.abs(signal.delta), signal.unit)} prema bazi`;
  if (signal.expectedDays > 1) return `${signal.sampleDays}/${signal.expectedDays} dana`;
  if (['sleep','hrv','rhr'].includes(signal.key)) return 'Bez osobne usporedbe';
  return signal.key==='battery'?'Posljednje mjerenje':'Garminov zapis';
 }
 onMount(()=>{
  const update=(p:Record<string,unknown>|null)=>{if(!viewIsActive('overview'))return;data=p?.date===selectedDate()?((p?.normalized as Record<string,unknown>)?.recoveryContributions as RecoveryContributions)??null:null};
  const sync=()=>update(dashboardSnapshot);
  sync();window.addEventListener('dashboard:navigation',sync);
  const change=()=>{if(viewIsActive('overview'))data=null};const receive=(e:Event)=>update((e as CustomEvent<Record<string,unknown>>).detail);
  window.addEventListener('analytics:dashboard',receive);document.getElementById('date')?.addEventListener('change',change);
  return()=>{window.removeEventListener('dashboard:navigation',sync);window.removeEventListener('analytics:dashboard',receive);document.getElementById('date')?.removeEventListener('change',change)};
 });
</script>
<section id="recovery-contributions" class="recovery-contribution-panel" aria-labelledby="recovery-contribution-title">
 <header class="recovery-heading">
  <h3 id="recovery-contribution-title">Oporavak za odabrani dan</h3>
  {#if data}<span>{data.date} · {data.signals.filter(signal=>signal.value!==null).length}/{data.signals.length} dostupnih zapisa</span>{/if}
 </header>
 {#if !data}<p class="quiet">Čekam Garminove podatke za odabrani dan.</p>{/if}
 <div class="recovery-contributions-grid">
  {#each data?.signals??[] as signal (signal.key)}
   <details class="analytics-card recovery-contribution">
    <summary>
     <span class="contribution-label">{signal.label}</span>
     <strong class="contribution-value">{display(signal.value,signal.unit)}</strong>
     <small class:available={signal.value !== null}>{compactStatus(signal)}</small>
    </summary>
    <div class="contribution-detail">
    <p>{signal.note}</p>
    {#if signal.baseline!==null}
     <p>Osobni medijan {display(signal.baseline,signal.unit)} · {signal.baselineDays}/28 dana.</p>
     {#if signal.reference}<p class="quiet">{signal.reference.windowStart} – {signal.reference.windowEnd}{signal.reference.freshness==='stale'?' · posljednji poznati podatak':''}</p>{/if}
    {:else if signal.reference?.method}<p>{referenceNote(signal.reference)}</p>
    {:else if ['sleep','hrv','rhr'].includes(signal.key)}
     <p>Osobna baza obuhvaća {signal.baselineDays}/28 dana. Za usporedbu treba najmanje 7.</p>
    {/if}
    {#if signal.value===null}
     <p class="quiet">Nema zapisa za odabrani dan.</p>
    {:else if signal.expectedDays>1}
     <p class="quiet">{signal.sampleDays}/{signal.expectedDays} dana s podacima</p>
    {:else if signal.partial}
     <p class="quiet">Djelomični podaci</p>
    {/if}
     {#if signal.date!==data?.date}<p class="quiet">Datum zapisa · {signal.date}</p>{/if}
    </div>
   </details>
  {/each}
 </div>

</section>

<RecoveryContext view="overview"/>
