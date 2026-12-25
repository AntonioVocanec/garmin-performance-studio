<script lang="ts">
 import {untrack} from 'svelte';
 import History from './History.svelte';
 import {legacyReports,type LegacyNightHistory} from './legacyHistory';
 import {dateLabel,fmt} from './demo';
 let {history}:{history:LegacyNightHistory}=$props();
 const reports=$derived(legacyReports(history));
 let selected=$state(untrack(()=>Math.max(0,legacyReports(history).map(r=>r.readings.hrv.value!==null).lastIndexOf(true))));
 let days=$state(28);
 const current=$derived(reports[selected]);
 const available=$derived(reports.filter(r=>r.readings.hrv.value!==null).length);
</script>
{#if reports.length && current}
 <section class="night-report legacy-hrv" aria-label="Ranije spremljeni noćni HRV">
  <h3>Ranije spremljeni noćni HRV</h3>
  <p>Izvor: ranija lokalna Garmin arhiva. Izvorni profil tih zapisa nije ponovno potvrđen.</p>
  <div class="hs-window" role="group" aria-label="Razdoblje ranijeg HRV-a">
   {#each [7,28,90,365] as n}<button type="button" aria-pressed={days===n} onclick={()=>days=n}>{n} noći</button>{/each}
  </div>
  <p><b>{available} od 365 noći</b> – {dateLabel(current.date)}: {fmt('hrv',current.readings.hrv.value)}{current.readings.hrv.value===null?'':' ms'}</p>
  <History nights={reports} current={current.readings.hrv} {selected} metric="hrv" {days} choose={i=>selected=i}/>
 </section>
{/if}
<style>
 .legacy-hrv{padding:16px;border:1px solid var(--line);border-radius:var(--studio-ui-radius-card,14px);margin:12px}
 .legacy-hrv h3{margin:0 0 6px}
 .legacy-hrv p{margin:6px 0;color:var(--muted)}
 .legacy-hrv .hs-window{flex-wrap:wrap}
</style>
