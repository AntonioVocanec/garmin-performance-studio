<script lang="ts">
  import { onMount } from 'svelte';
  import { zagrebToday } from '../lib/api';
  import { viewIsActive } from '../lib/dashboardViews';
  import { guardPress } from '../lib/runEvidence';
  import { onRemoteNutritionChange } from '../lib/dailyNutritionCache';
  import HealthStatus from './HealthStatus.svelte';
  import LegacyNightHrv from './LegacyNightHrv.svelte';
  import type { LegacyNightHistory } from './legacyHistory';
  import { ids, type Report } from './model';
  import {metrics,fmt} from './demo';
  import Icon from './Icon.svelte';

  type Snapshot = {through:string; fetchedAt:string; latestFetchedAt?:string; days:Report[]; stale:boolean; measuredOnly?:boolean; localMeasurements?:Snapshot | null; legacyNightHrv?:LegacyNightHistory | null};
  let snapshot = $state.raw<Snapshot | null>(null);
  const interval = 300_000;
  const lastMeasured = (data?:Snapshot | null) =>
    data?.days.filter(row=>ids.some(id=>row.readings[id].value!==null)).at(-1)?.date ?? '';
  const stamp = new Intl.DateTimeFormat('hr-HR',{timeZone:'Europe/Zagreb',dateStyle:'short',timeStyle:'short'});
  const dateLabel = (iso:string)=>new Date(iso+'T12:00Z').toLocaleDateString('hr-HR',{timeZone:'Europe/Zagreb'});
  let showLocal = $state<boolean>();
  const extra = $derived(snapshot && !snapshot.measuredOnly && snapshot.localMeasurements &&
    valid(snapshot.localMeasurements,snapshot.through) && snapshot.localMeasurements.measuredOnly
      ? snapshot.localMeasurements : null);
  const localNewer = $derived(lastMeasured(extra)>lastMeasured(snapshot));
  const shown = $derived(extra && (showLocal ?? localNewer) ? extra : snapshot);
  const lastDay = $derived(lastMeasured(shown));
  let legacy = $state.raw<LegacyNightHistory|null>(null);
  let busy = $state(false);
  let message = $state('');
  let refresh = $state<() => void>(()=>{});

  function valid(data:Snapshot, through:string) {
    return data.through===through && Number.isFinite(Date.parse(data.fetchedAt))
      && Array.isArray(data.days) && [56,90,365].includes(data.days.length) && data.days.every((day,i)=>
        Date.parse(day.date)===Date.parse(through)-(data.days.length-1-i)*86400000 &&
        ids.every(id=>day.readings?.[id]?.status));
  }

  onMount(()=>{
    const input = document.querySelector<HTMLInputElement>('#date')!;
    const panel = document.querySelector<HTMLDetailsElement>('#health-status-panel')!;
    const listeners = new AbortController();
    const options = {signal:listeners.signal};
    // A shift shorter than a tall metric row can still move a click to its neighbour.
    const stopGuard = guardPress(panel, 5);
    // Keep WebKit from scrolling the enclosing tab under the pointer on mouse down.
    panel.addEventListener('mousedown',event=>{
      if (event.button!==0 || event.defaultPrevented || !(event.target instanceof Element)) return;
      const control = event.target.closest<HTMLElement>('button:enabled,summary');
      if (!control) return;
      event.preventDefault();
      control.focus({preventScroll:true});
    },options);
    let pending:AbortController | null = null;
    let through = '';
    let timer:number | undefined;
    let due = 0, pendingRevision=false;
    const active = () => !document.hidden && viewIsActive('performance') && panel.open;
    function cancel() {
      clearTimeout(timer);
      pending?.abort();
      pending=null;
      pendingRevision=false;
      busy=false;
    }
    function schedule() {
      clearTimeout(timer);
      if (active()) timer=window.setTimeout(()=>void load(),Math.max(1000,due-Date.now()));
    }
    async function load(force=false) {
      if (!active()) { cancel(); return; }
      const target = input.value || zagrebToday();
      if (target!==through) {
        cancel();
        snapshot=null;
        legacy=null;
        through=target;
        showLocal=undefined;
        message='';
        due=0;
      }
      if (target>zagrebToday()) {
        message='Za buduću noć još nema mjerenja.';
        due=Date.now()+interval;
        schedule();
        return;
      }
      if (pending) return;
      if (!force && Date.now()<due) { schedule(); return; }
      clearTimeout(timer);
      const controller = new AbortController();
      pending=controller;
      busy=true;
      const deadline=window.setTimeout(()=>controller.abort(),45000);
      let wait = 60_000;
      try {
        const response = await fetch('/api/health-status?date='+encodeURIComponent(target)+(force?'&force=true':''),
          {signal:controller.signal,cache:'no-store'});
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (pending!==controller) return;
        wait = Math.max(wait, (Number(data.retryAfter)||0)*1000);
        legacy=data.legacyNightHrv?.through===target && data.legacyNightHrv.source==='legacy-local' && data.legacyNightHrv.profileBound===false ? data.legacyNightHrv:null;
        if (!data.ok) {
          if (data._noSourceRead && !data.scopeAvailable) {
            snapshot=null;
            legacy=null;
            message='Lokalna mjerenja nisu dostupna za odabrani profil.';
          } else if (data._noSourceRead) {
            snapshot=null;
            message=legacy?'Ranije spremljeni nocni HRV dostupan je zasebno.':'Za odabrano razdoblje jos nema lokalnih mjerenja.';
          } else if (data.status===401) {
            snapshot=null;
            message='Potrebno je obnoviti Garmin Connect sesiju.';
          } else if (data.status===429) message='Garmin privremeno ograničava dohvat.';
          else throw new Error();
        } else {
          if (!valid(data,target)) throw new Error();
          snapshot=data;
          message=data.stale && !data.latestFetchedAt && !data.measuredOnly?'Dio povijesti nije osvježen. Prikazani su zadnji dostupni podaci.':'';
          if (!data.stale) wait=interval;
        }
      } catch {
        if (pending===controller) message='Osvježavanje Garminovih podataka nije uspjelo.';
      } finally {
        clearTimeout(deadline);
        if (pending===controller) {
          pending=null;
          busy=false;
          due=pendingRevision?0:Date.now()+wait;
          pendingRevision=false;
          schedule();
        }
      }
    }
    const resume=()=>void load();
    const reconnect=()=>{due=0; resume();};
    refresh=()=>void load(true);
    const stopSource=onRemoteNutritionChange(key=>{
      if(!active() || key!=='source:'+input.value)return;
      if(pending)pendingRevision=true;
      else reconnect();
    });
    input.addEventListener('change',resume,options);
    panel.addEventListener('toggle',reconnect,options);
    document.querySelector('#refresh')?.addEventListener('click',refresh,options);
    window.addEventListener('dashboard:navigation',resume,options);
    document.addEventListener('visibilitychange',resume,options);
    window.addEventListener('pageshow',resume,options);
    window.addEventListener('online',reconnect,options);
    resume();
    return ()=>{listeners.abort();stopSource();stopGuard();cancel();};
  });
</script>

<div class="hs-sync">
  <div role="status">
    {#if busy}<span>Osvježavam Health Status…</span>{/if}
    {#if message}<span class="hs-alert">{message}</span>{/if}
    {#if shown}
      {#if lastDay}<span>Zadnje mjerenje · <time datetime={lastDay}>{dateLabel(lastDay)}</time></span>{/if}
      {@const at=shown.latestFetchedAt ?? shown.fetchedAt}
      <span>{shown.latestFetchedAt?'Zadnji dohvat':shown.stale?'Podaci od':'Zadnja provjera'} · <time datetime={at}>{stamp.format(new Date(at))}</time></span>
      {#if shown.measuredOnly}
        <span>Noćna mjerenja bez osobnih granica. Garminova procjena za tu noć prikazuje se kad postane dostupna.</span>
      {:else if !shown.days.some(d=>d.outliers!==null)}<span>Nema Garmin Health Status zapisa za odabrano razdoblje.</span>{/if}
    {/if}
  </div>
  <button class="btn" disabled={busy} onclick={refresh}><Icon name="reset" size={16}/> Osvježi Health Status</button>
</div>
{#if shown}
  {#if extra && snapshot}
    <div class="studio-source-tabs" role="group" aria-label="Izvor noćnih mjerenja">
      <button type="button" aria-pressed={shown===snapshot} onclick={()=>showLocal=false}>Health Status</button>
      <button type="button" aria-pressed={shown===extra} onclick={()=>showLocal=true}>Noćna mjerenja</button>
    </div>
  {/if}
  {#key shown.through+String(!!shown.measuredOnly)}
    <HealthStatus history={shown.days} measuredOnly={!!shown.measuredOnly}/>
  {/key}
  {#if extra && shown!==extra}
    <details><summary>Dodatna lokalna Garmin mjerenja (bez osobnih granica)</summary>
      {#each extra.days.filter(d=>ids.some(id=>d.readings[id].value!==null)) as d}
        <p>{dateLabel(d.date)} ({d.producer==='mcp'?'MCP':'Personal API'}): {ids.filter(id=>d.readings[id].value!==null).map(id=>metrics[id].name+" "+fmt(id,d.readings[id].value)+" "+metrics[id].unit).join(" · ")}</p>
      {/each}
    </details>
  {/if}
{/if}

{#if legacy}
  {#key legacy.through}<LegacyNightHrv history={legacy}/>{/key}
{/if}

<style>
  .hs-sync {display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:var(--studio-ui-space-2,8px);padding:12px clamp(12px,2vw,26px);border-bottom:1px solid var(--line);font-size:14px;color:var(--muted)}
  .hs-sync div {display:grid;gap:4px}
  .hs-sync .btn {display:flex;align-items:center;gap:6px;min-height:var(--studio-ui-touch,44px)}
  .hs-alert {color:var(--amber)}
</style>
