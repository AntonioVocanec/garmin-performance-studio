<script lang="ts">
  import { onMount } from 'svelte';
  import { requestJson } from '../lib/api';
  import { viewIsActive } from '../lib/dashboardViews';
  import TrainingReadiness from './TrainingReadiness.svelte';
  import type { Archive } from './readiness';

  type Result = {
    snapshot: Archive|null, refreshing: boolean, stale: boolean, message: string|null, retryAfter:number;
    snapshotSource?:string; scopeAvailable?:boolean; _noSourceRead?:boolean; localMeasurements?:{data:Array<{date:string;producer?:string;readings:Array<{timestampLocal:string;context:string;score:number}>}>} | null
  };
  let report = $state.raw<Result>();
  let snapshot = $state.raw<Archive>();
  let busy = $state(false);
  let failed = $state('');
  let wait = $state(0);
  let timer: number;
  let controller: AbortController | undefined;
  const pending = $derived(!failed && report?.refreshing);
  const localRows = $derived(report?.localMeasurements?.data??[]);
  const contextName = (v:string)=>({AFTER_WAKEUP_RESET:'Budenje',AFTER_POST_EXERCISE_RESET:'Nakon aktivnosti',UPDATE_REALTIME_VARIABLES:'Tijekom dana'}[v]??v);
  const visible = () => !document.hidden && viewIsActive('performance') &&
    document.querySelector<HTMLDetailsElement>('#training-readiness-panel')?.open;

  async function load(force=false) {
    if (!visible() || busy) return;
    clearTimeout(timer);
    busy = true;
    const request = controller = new AbortController();
    try {
      const result = await requestJson<Result>('/api/analytics/training-readiness'+(force?'?force=true':''),
        {signal:request.signal});
      if (request.signal.aborted) return;
      if (result.snapshot && (result.snapshot.days?.length !== 90 || !Array.isArray(result.snapshot.runna?.upcoming) ||
          !result.snapshot.syncedAt || !result.snapshot.days.every(d=>Array.isArray(d?.readings) &&
            Array.isArray(d.work?.plans) && Array.isArray(d.work?.activities) && d.study?.food && Array.isArray(d.study.runs)))) {
        failed = 'Snimka spremnosti nije potpuna.';
        return;
      }
      if (result._noSourceRead && result.scopeAvailable===false) snapshot=undefined;
      else if (result.snapshot && result.snapshot.syncedAt !== snapshot?.syncedAt) snapshot = result.snapshot;
      report = result;
      failed = '';
      wait = result.retryAfter;
    } catch {
      if (!request.signal.aborted) failed = 'Veza s aplikacijom nije dostupna.';
    } finally {
      if (controller === request) {
        busy = false;
        timer = window.setTimeout(()=>load(), pending ? 2400 : failed ? 30000 : 60000);
      }
    }
  }

  onMount(()=>{
    const panel = document.getElementById('training-readiness-panel')!;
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

<div class="readiness-sync">
  <div role="status">
    {#if failed}
      <p class="warning">{failed} {snapshot ? 'Prikazujemo zadnje učitane podatke.' : 'Pokušat ćemo ponovno.'}</p>
    {:else if pending || (!report && busy)}
      <p>Osvježavam podatke o spremnosti…</p>
    {:else if !report?.snapshot && !report?.message}
      <p class="warning">Snimka spremnosti još nije dostupna. {snapshot ? 'Prikazujemo zadnje učitane podatke.' : ''}</p>
    {:else if report?.message || report?.stale || !snapshot}
      <p class="warning">{report?.message ?? 'Osvježavanje je na čekanju.'} {snapshot?'Prikazujemo zadnje spremljene podatke.':''}</p>
    {:else}
      <p>Automatsko osvježavanje svakih 30 min</p>
    {/if}
  </div>
  <button class="btn" disabled={busy || pending || wait>0} onclick={()=>load(true)}>
    Osvježi spremnost{!pending && wait>0 ? ' ('+wait+' s)' : ''}
  </button>
</div>
{#if localRows.length}
  <details open>
    <summary>Garmin · lokalne ocjene spremnosti</summary>
    <p>Izvorne lokalne ocjene; primarni tracker, UTC i puni faktori nisu potvrdeni.</p>
    {#each [...localRows].reverse() as day}
      <p><b>{day.date}</b> ({day.producer==='mcp'?'MCP':'Personal API'})
      {#each day.readings as row}
        · {row.timestampLocal.slice(11,16)} {contextName(row.context)}: {row.score} / 100
      {/each}</p>
    {/each}
  </details>
{/if}
{#if snapshot}
  {#if report?.snapshotSource==='legacy-local'}<p>Stariji lokalni zapis; profil nije potvrđen.</p>{/if}
  {#key snapshot.days[0].date}
    <TrainingReadiness archive={snapshot}/>
  {/key}
{/if}

<style>
  .readiness-sync {display:flex;align-items:center;justify-content:space-between;gap:var(--studio-ui-space-2,8px);flex-wrap:wrap;
    padding:12px 0;font-size:14px;color:#b0c6d0}
  p {margin:3px 0 0}
  .warning {color:var(--amber)}
  button {min-height:var(--studio-ui-touch,44px)}
  button:focus-visible {outline:2px solid #85deff;outline-offset:2px}
</style>
