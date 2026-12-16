<script lang="ts">
  import { onMount } from 'svelte';
  import { requestJson } from '../lib/api';
  import { viewIsActive } from '../lib/dashboardViews';
  import HillScore from './HillScore.svelte';
  import type { HillSnapshot } from './hillPersonal';
  import { dayLabel } from './hill';

  type Result = {
    snapshot: HillSnapshot|null, refreshing: boolean, stale: boolean, updated: string|null,
    message: string|null, progress: {done:number,total:number}|null, issues:string[], retryAfter:number
  };
  let report = $state.raw<Result>();
  let snapshot = $state.raw<HillSnapshot>();
  let busy = $state(false);
  let failed = $state(false);
  let wait = $state(0);
  let timer: number;
  let controller: AbortController | undefined;
  const stamp = new Intl.DateTimeFormat('hr-HR',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Zagreb'});
  const last = $derived(snapshot?.days.filter(d=>d.score!=null).at(-1));
  const pending = $derived(!failed && report?.refreshing);
  const visible = () => !document.hidden && viewIsActive('performance') &&
    document.querySelector<HTMLDetailsElement>('#hill-score-panel')?.open;

  async function load(force=false) {
    if (!visible() || busy) return;
    clearTimeout(timer);
    busy = true;
    const request = controller = new AbortController();
    try {
      const result = await requestJson<Result>('/api/analytics/hill-score'+(force?'?force=true':''),
        {signal:request.signal});
      if (request.signal.aborted) return;
      if (result.snapshot && (!result.snapshot.days?.length || !Array.isArray(result.snapshot.activities)))
        throw new Error('Invalid Hill Score response');
      if (result.snapshot && (!snapshot || result.updated !== report?.updated)) snapshot = result.snapshot;
      report = result;
      failed = false;
      wait = result.retryAfter;
    } catch {
      if (!request.signal.aborted) failed = true;
    } finally {
      if (controller === request) {
        busy = false;
        timer = window.setTimeout(()=>load(), pending ? 2400 : failed ? 30000 : 60000);
      }
    }
  }

  onMount(()=>{
    const panel = document.getElementById('hill-score-panel')!;
    const events = new AbortController();
    function stop() {
      clearTimeout(timer);
      controller?.abort();
      controller=undefined;
      busy=false;
    }
    const resume = () => visible() ? void load() : stop();
    document.addEventListener('visibilitychange',resume,{signal:events.signal});
    panel.addEventListener('toggle',resume,{signal:events.signal});
    for (const event of ['dashboard:navigation','online','pageshow'])
      window.addEventListener(event,resume,{signal:events.signal});
    const countdown = window.setInterval(()=>{ if (wait>0) wait--; },1000);
    resume();
    return ()=>{ events.abort(); stop(); clearInterval(countdown); };
  });
</script>

<div class="hill-sync">
  <div role="status">
    <strong>Garmin Connect</strong>
    {#if report?.updated} · {stamp.format(new Date(report.updated))}{/if}
    {#if failed}
      <p class="warning">Veza s aplikacijom nije dostupna. {snapshot ? 'Prikazujemo zadnje učitane podatke.' : 'Pokušat ćemo ponovno.'}</p>
    {:else if pending || (!report && busy)}
      <p>Osvježavam podatke…{#if report?.progress} Profili · {report.progress.done}/{report.progress.total}{/if}</p>
    {:else if report?.message || report?.stale}
      <p class="warning">{report.message ?? 'Osvježavanje je na čekanju.'} {snapshot?'Prikazujemo zadnje spremljene podatke.':''}</p>
    {:else if !snapshot}
      <p>Hill Score još nije dostupan.</p>
    {:else}
      <p>Automatski svakih 30 min · 90 dana do {dayLabel(snapshot.end,true)}</p>
    {/if}
    {#if report?.issues.length}<p class="warning">Nepotpuni izvori · {report.issues.join(', ')}</p>{/if}
    {#if snapshot && last && last.date!==snapshot.end}
      <p class="warning">Zadnji Hill Score · {last.score} na dan {dayLabel(last.date,true)}</p>
    {/if}
  </div>
  <button class="btn" disabled={busy || pending || wait>0} onclick={()=>load(true)}>
    Osvježi Hill Score{!pending && wait>0 ? ' ('+wait+' s)' : ''}
  </button>
</div>
{#if snapshot}
  {#key snapshot.end}
    <HillScore {snapshot} />
  {/key}
{/if}

<style>
  .hill-sync {display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;
    padding:14px 0;font-size:var(--text-detail);color:var(--muted)}
  strong {color:var(--text)}
  p {margin:3px 0 0}
  .warning {color:var(--amber)}
  button {min-height:44px}
</style>
