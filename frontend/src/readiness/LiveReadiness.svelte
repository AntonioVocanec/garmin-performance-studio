<script lang="ts">
  import { onMount } from 'svelte';
  import { requestJson } from '../lib/api';
  import { viewIsActive } from '../lib/dashboardViews';
  import { onRemoteNutritionChange } from '../lib/dailyNutritionCache';
  import TrainingReadiness from './TrainingReadiness.svelte';
  import { contextName, scoreArchive, type Archive, type LocalScores } from './readiness';

  type Result = {
    snapshot: Archive|null, refreshing: boolean, stale: boolean, message: string|null, retryAfter:number;
    snapshotSource?:string; scopeAvailable?:boolean; _noSourceRead?:boolean; localMeasurements?:LocalScores|null
  };
  let report = $state.raw<Result>();
  let snapshot = $state.raw<Archive>();
  let busy = $state(false);
  let failed = $state('');
  let wait = $state(0);
  let timer: number;
  let controller: AbortController | undefined;
  const pending = $derived(!failed && report?.refreshing);
  const localRows = $derived(report?.scopeAvailable===false ? [] : report?.localMeasurements?.data??[]);
  let history = $state(false);
  const recent = $derived(report?.scopeAvailable && report._noSourceRead && report.localMeasurements
    ? scoreArchive(report.localMeasurements) : null);
  const active = $derived(recent && (!snapshot || !history) ? recent : snapshot);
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
        failed = 'Dio podataka o spremnosti nije dostupan.';
        return;
      }
      if (result._noSourceRead && (!result.scopeAvailable || !result.snapshot)) {
        snapshot=undefined;
        history=false;
      }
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
    const unsubscribe=onRemoteNutritionChange(key=>{
      if(!visible()||key!=='source:'+document.querySelector<HTMLInputElement>('#date')?.value)return;
      // Only a confirmed MCP-local reader may replace its next timed check.
      if(report?._noSourceRead){stop();void load();}
    });
    document.addEventListener('visibilitychange',resume,{signal:events.signal});
    panel.addEventListener('toggle',resume,{signal:events.signal});
    for (const event of ['dashboard:navigation','online','pageshow'])
      window.addEventListener(event,resume,{signal:events.signal});
    const countdown = window.setInterval(()=>{ if (wait>0) wait--; },1000);
    resume();
    return ()=>{ unsubscribe(); events.abort(); stop(); clearInterval(countdown); };
  });
</script>

<div class="readiness-sync">
  <div role="status">
    {#if failed}
      <p class="warning">{failed} {snapshot ? 'Prikazujemo zadnje učitane podatke.' : 'Pokušat ćemo ponovno.'}</p>
    {:else if pending || (!report && busy)}
      <p>Osvježavam podatke o spremnosti…</p>
    {:else if report?.scopeAvailable===false}
      <p class="warning">Podaci o spremnosti trenutno nisu dostupni.</p>
    {:else if report?.stale && snapshot && report?.snapshotSource!=='legacy-local'}
      <p class="warning">Prikazujemo zadnje dostupne podatke.</p>
    {:else if !snapshot && !localRows.length && report}
      <p class="warning">Podaci o spremnosti trenutno nisu dostupni.</p>
    {:else if !snapshot && !recent && localRows.length}
      <p>Detaljna analiza trenutno nije dostupna.</p>
    {/if}
  </div>
{#if localRows.length}
  <details open={!snapshot && !recent} class="readiness-measurements">
    <summary>Mjerenja spremnosti</summary>
    {#each [...localRows].reverse() as day}
      <div class="readiness-day">
        <b>{new Date(day.date+'T12:00:00Z').toLocaleDateString('hr-HR',{timeZone:'Europe/Zagreb',day:'numeric',month:'long'})}</b>
        {#each day.readings as row}
          <span>{row.timestampLocal.slice(11,16)} {contextName(row.context)}: <strong>{row.score} / 100</strong></span>
        {/each}
      </div>
    {/each}
  </details>
{/if}
  <button class="btn" disabled={busy || pending || wait>0} onclick={()=>load(true)}>
    Osvježi spremnost{!pending && wait>0 ? ' ('+wait+' s)' : ''}
  </button>
</div>
{#if recent && snapshot}
  <div class="studio-source-tabs" role="group" aria-label="Izvor spremnosti">
    <button type="button" aria-pressed={!history} onclick={()=>history=false}>Očitanja</button>
    <button type="button" aria-pressed={history} onclick={()=>history=true}>Detaljna arhiva</button>
  </div>
{/if}
{#if active}
  {#key String(!!active.scoresOnly)+active.days[0].date}
    <TrainingReadiness archive={active}/>
  {/key}
{/if}

<style>
  .readiness-sync {display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:start;gap:0 var(--studio-ui-space-2,8px);
    padding:6px 0 4px;font-size:14px;color:var(--ui-soft)}
  .readiness-sync [role="status"] {grid-column:1/-1}
  .readiness-sync [role="status"]:empty {display:none}
  p {margin:0 0 8px}
  .warning {color:var(--amber)}
  .readiness-sync>button {grid-column:2;justify-self:end}
  .readiness-measurements {margin:0;min-width:0;grid-column:1}
  .readiness-measurements>summary {min-height:var(--studio-ui-touch,44px);padding:0 8px;align-content:center;overflow-wrap:anywhere;border-bottom:0}
  .readiness-measurements[open]>summary {border-bottom:1px solid var(--line)}
  .readiness-day {display:grid;gap:4px;padding:8px 0;border-bottom:1px solid var(--line)}
  .readiness-day span {font-size:14px;color:var(--muted)}
  button {min-height:var(--studio-ui-touch,44px)}
  button:focus-visible {outline:2px solid var(--ui-blue);outline-offset:2px}
</style>
