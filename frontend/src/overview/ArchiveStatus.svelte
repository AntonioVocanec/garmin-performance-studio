<script lang="ts">
  import type {Snapshot} from './day';
  import {scopeOf} from './vault132';
  import {archiveStatus,archiveWorking,archiveInterrupted} from './archive132';
  let {s}:{s:Snapshot}=$props();
  const report=$derived($archiveStatus);
  const fields=[['sleepSeconds','San'],['hrv','HRV'],['restingHeartRate','Puls u mirovanju'],['stress','Stres']];
</script>
<section data-archive-status aria-live="polite">
  <h3>Garmin · arhiva 90 dana</h3>
  {#if !scopeOf(s)||s.today!==s.payload.date}
    <p>Automatska provjera dostupna je na današnjem datumu uz potvrđen profil.</p>
  {:else if $archiveInterrupted}
    <p>Provjera arhive je prekinuta. Nastavit će se nakon uspostave veze.</p>
  {:else if report}
    <p><strong>{report.days}/90 dana provjereno</strong> · {report.start} – {report.end}</p>
    <p>{#if $archiveWorking}Dopunjavam povijest…
       {:else if report.state==='limited'}Garmin je ograničio dohvat. Nastavak nakon stanke.
       {:else if report.state==='failed'}Provjera je prekinuta. Nastavit će se nakon uspostave veze.
       {:else if report.pending}Preostalo provjera izvora po danu · {report.pending}. Nastavak je automatski.
       {:else}Svi izvori provjereni. Dani bez mjerenja ostaju prazni.{/if}</p>
    <p>Potvrđeni dani bez mjerenja</p>
    {#each fields as [key,title]}<span class="missing">{title} · {report.empty[key]??'—'}</span>{/each}
  {:else}<p>Čekam provjeru arhive i vezu s aplikacijom.</p>{/if}
</section>
<style>
  .missing{display:inline-block;margin:0 12px 6px 0;font-size:14px}
  section{border-top:1px solid var(--divider);margin-top:16px}
</style>
