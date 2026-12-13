<script lang="ts">
  import type {Snapshot} from './day';
  import {scopeOf} from './vault132';
  import {archiveStatus,archiveFailed,archiveWorking,archiveInterrupted} from './archive132';
  let {s}:{s:Snapshot}=$props();
  const report=$derived($archiveStatus);
  const timestamp=$derived(Date.parse(report?.latestSuccess??''));
  const when=new Intl.DateTimeFormat('hr-HR',{timeZone:'Europe/Zagreb',dateStyle:'short',timeStyle:'short'});
  const fields=[['sleepSeconds','San'],['hrv','HRV'],['restingHeartRate','Puls u mirovanju'],['stress','Stres']];
</script>
<section data-archive-status aria-live="polite">
  <h3>Garmin · arhiva 90 dana</h3>
  {#if !scopeOf(s)||s.today!==s.payload.date}
    <p>Automatska provjera dostupna je na današnjem datumu uz potvrđen profil.</p>
  {:else if $archiveInterrupted}
    <p>Provjera arhive je prekinuta. Nastavit će se nakon uspostave veze.</p>
  {:else if $archiveFailed&&!report}
    <p>Provjera nije uspjela. Ponovit će se za pet minuta.</p>
  {:else if report}
    <p><strong>{report.days}/90 dana provjereno</strong> · {report.start} – {report.end}</p>
    <p>{#if $archiveWorking}Dopunjavam povijest…
       {:else if report.state==='limited'}Garmin je ograničio dohvat. Nastavak nakon stanke.
       {:else if report.state==='failed'}Provjera nije uspjela. Sljedeći pokušaj za pet minuta.
       {:else if report.state==='waiting'}Čekam sljedeći dopušteni pokušaj. Preostalo provjera · {report.pending}.
       {:else if report.pending}Preostalo provjera izvora po danu · {report.pending}. Nastavak je automatski.
       {:else}Svi izvori provjereni. Dani bez mjerenja ostaju prazni.{/if}</p>
    {#if Number.isFinite(timestamp)}<p>Posljednji uspješan dohvat u arhivi · {when.format(timestamp)}</p>{/if}
    {#if report.state==='complete'}<p>Sljedeći dan provjerava se nakon ponoći kad je današnji Pregled otvoren i povezan.</p>{/if}
    <p>Provjereni dani po izvoru</p>
    {#each fields as [key,title]}
      <div class="missing">{title} · {report.confirmed?.[key]??(report.days===90?90:'—')}/90
        {#if report.empty[key]} · bez mjerenja {report.empty[key]}{/if}
      </div>
    {/each}
  {:else}<p>Čekam provjeru arhive i vezu s aplikacijom.</p>{/if}
</section>
<style>
  .missing{margin:0 0 6px;overflow-wrap:anywhere;font-size:14px}
  section{border-top:1px solid var(--divider);margin-top:16px}
</style>
