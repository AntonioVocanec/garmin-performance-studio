<script lang="ts">
  import { onMount } from 'svelte';
  import { dashboardSnapshot, selectedDate } from '../lib/analyticsApi';
  import type { DashboardSource } from '../lib/api';
  import { fromDashboard, profileDays, withMeasuredProfiles } from './model';
  import { viewIsActive } from '../lib/dashboardViews';
  import { onRemoteNutritionChange } from '../lib/dailyNutritionCache';
  import Views from './Views.svelte';
  import DailyArchive from './DailyArchive.svelte';
  import type { Series } from './model';

  let showReadings = $state(false);
  let scopeBlocked = $state(false);
  let panelActive = $state(false);
  let end = $state(selectedDate());
  let snapshot = $state.raw(dashboardSnapshot);
  let current = $derived(snapshot?.date === end ? snapshot : null);
  let source = $derived((current?.sources as Record<string, DashboardSource> | undefined)?.dailySummaries);
  let pulse = $derived((current?.sources as Record<string, DashboardSource> | undefined)?.spo2);
  let note = $derived(!current ? 'Za odabrani datum još nema podataka.' :
    source?.pending ? 'Dnevni sažeci još se učitavaju.' :
    source?.ok === false ? 'Garminovi dnevni sažeci nisu dostupni.' :
    source?.freshness === 'stale' ? 'Prikazani su ranije spremljeni podaci.' :
    source?.partial ? 'Dnevni sažeci djelomično su dostupni.' :
    pulse?.pending ? 'Satni podaci još se učitavaju.' :
    pulse?.freshness === 'stale' ? 'Satni prikaz koristi ranije spremljene podatke.' :
    pulse?.ok === false ? 'Satni podaci trenutačno nisu dostupni.' : '');

  type ReportedDaily = {date:string; producer?:string; average?:number; minimum?:number; sleepAverage?:number;
    latest?:{timestampLocal:string;value:number}};
  type History = Pick<Series, 'analysis' | 'profiles'> & {ok:boolean; freshness?:string; partial?:boolean;
    _noSourceRead?:boolean; scopeAvailable?:boolean; measuredOnly?:boolean; measuredThrough?:string;
    localMeasurements?:{data:ReportedDaily[];hourlyAvailable?:boolean} | null};
  const pct=(v:number|undefined)=>typeof v==='number' && Number.isFinite(v) ? v+' %' : '–';
  let history = $state.raw<History | null>(null);
  const reported = $derived((history?.localMeasurements?.data??[]).filter(r=>r.date<=end));
  let loading = $state(true);
  let personal = $derived.by(() => {
    if(scopeBlocked)return {end,days:[],hours:[]} as Series;
    const base = fromDashboard(current, end);
    if(history?.measuredOnly)return withMeasuredProfiles(base,history,end);
    if (!history?.profiles || history.analysis?.end !== end) return base;
    return {...base, profiles:history.profiles, analysis:history.analysis, days:profileDays(base.days, history.profiles)};
  });

  let request: AbortController | undefined;
  let timer: number | undefined;
  let due = 0, pendingRevision=false;
  let nativeAllowed=false;
  let archiveDeadline:number|undefined;
  const active = () => !document.hidden && viewIsActive('performance') &&
    !!document.querySelector('#pulse-ox-panel[open]');
  function allowNative(day:string,scopeAvailable?:boolean) {
    if(day!==end)return;
    if(scopeAvailable===false){
      scopeBlocked=true;history=null;request?.abort();request=undefined;loading=false;
      clearTimeout(timer);clearTimeout(archiveDeadline);nativeAllowed=false;return;
    }
    if(scopeAvailable===true)scopeBlocked=false;
    if(nativeAllowed||scopeBlocked)return;
    clearTimeout(archiveDeadline);
    nativeAllowed=true;
    void load();
  }
  function waitForArchive() {
    clearTimeout(archiveDeadline);
    // Local storage gets the first paint. Slow or missing archive must not block native detail indefinitely.
    if(!nativeAllowed&&active())archiveDeadline=window.setTimeout(()=>allowNative(end),550);
  }
  function schedule() {
    clearTimeout(timer);
    if (active()) timer = window.setTimeout(() => load(), Math.max(1000, due - Date.now()));
  }
  async function load(force = false) {
    clearTimeout(timer);
    if (!active() || request || scopeBlocked && !force || !nativeAllowed && !force) return;
    if (!force && Date.now() < due) return schedule();
    const controller = new AbortController();
    request = controller;
    const {signal} = controller;
    const timeout = setTimeout(() => controller.abort(), 45000);
    try {
      const response = await fetch('/api/pulse-ox?date=' + encodeURIComponent(end) + (force ? '&force=true' : ''), {signal,cache:'no-store'});
      if (request !== controller) return;
      if (response.status === 401 || response.status === 403) history = null;
      const data: History = await response.json();
      if (request !== controller) return;
      if (data._noSourceRead && !data.ok) {
        if(data.scopeAvailable===false)scopeBlocked=true;
        history=null;
        return;
      }
      if (response.ok && !signal.aborted && data.ok && data.measuredOnly && data._noSourceRead &&
          Array.isArray(data.localMeasurements?.data)) {
        scopeBlocked=false;history=data;
        return;
      }
      if (!response.ok || signal.aborted || !data.ok || data.analysis?.end !== end ||
          !Array.isArray(data.analysis.earlier) || !Array.isArray(data.profiles) || !data.profiles.length) {
        throw new Error('Unavailable Pulse Ox history');
      }
      history = data;
    } catch {
      if (request === controller && history) history = {...history, freshness:'stale'};
    } finally {
      clearTimeout(timeout);
      if (request === controller) {
        request = undefined;
        loading = false;
        due = pendingRevision?0:Date.now()+300_000;
        pendingRevision=false;
        schedule();
      }
    }
  }

  onMount(() => {
    const sync = () => {
      panelActive = active();
      if (end !== selectedDate()) {
        request?.abort();
        request = undefined;
        due = 0;
        pendingRevision=false;
        loading = true;
        history = null;
        scopeBlocked=false;
        end = selectedDate();
        nativeAllowed=false;
      }
      snapshot = dashboardSnapshot;
      if(!panelActive){
        clearTimeout(timer);
        clearTimeout(archiveDeadline);
        request?.abort();
        request=undefined;
        return;
      }
      if(nativeAllowed)void load();else waitForArchive();
    };
    const input = document.getElementById('date')!;
    const panel = document.getElementById('pulse-ox-panel')!;
    document.addEventListener('visibilitychange', sync);
    panel.addEventListener('toggle', sync);
    input.addEventListener('change', sync);
    window.addEventListener('analytics:dashboard', sync);
    window.addEventListener('dashboard:navigation', sync);
    const stopSource=onRemoteNutritionChange(key=>{
      if(!active()||key!=='source:'+end)return;
      if(request)pendingRevision=true;
      else {due=0;if(nativeAllowed&&!scopeBlocked)void load();else waitForArchive();}
    });
    sync();
    return () => {
      stopSource();
      request?.abort();
      request = undefined;
      clearTimeout(timer);
      clearTimeout(archiveDeadline);
      document.removeEventListener('visibilitychange', sync);
      panel.removeEventListener('toggle', sync);
      input.removeEventListener('change', sync);
      window.removeEventListener('analytics:dashboard', sync);
      window.removeEventListener('dashboard:navigation', sync);
    };
  });
</script>

<DailyArchive {end} active={panelActive} onready={allowNative}/>

{#if loading}
  <p role="status">Učitavam noćna mjerenja i visinu iz Garmin Connecta…</p>
{:else}
  {#if !history || history.partial || history.freshness === 'stale'}
    <p>{!history ? 'Osobna analiza trenutačno nije dostupna.' :
      history.measuredOnly ? 'Prikazana su lokalno spremljena Garmin mjerenja.' : history.freshness === 'stale' ? 'Prikazana je ranije spremljena analiza.' : 'Dostupan je dio Garminovih podataka.'}
      <button class="btn" onclick={() => load(true)}>Pokušaj ponovno</button>
    </p>
  {/if}
  {#if reported.length}
    <details open>
      <summary>Garmin · dnevni Pulse Ox (lokalna mjerenja)</summary>
      <p>Prosjek dana, minimum i prosjek tijekom spavanja razliciti su pokazatelji. {history?.localMeasurements?.hourlyAvailable?'Dostupna satna mjerenja prikazana su odvojeno; visina nije potvrdena.':'Satni profil i visina nisu ukljuceni.'}</p>
      {#each [...reported].reverse() as row}
        <p><b>{row.date}</b> ({row.producer==='mcp'?'MCP':'Personal API'}) · Dan {pct(row.average)} · Minimum {pct(row.minimum)} · San {pct(row.sleepAverage)}
          {#if row.latest} · Zadnje {pct(row.latest.value)} ({row.latest.timestampLocal.slice(11,16)}){/if}</p>
      {/each}
    </details>
  {/if}
  {#key end + (history ? 'history' : personal.profiles?.length ? 'day' : 'summary')}
    <Views bind:showReadings {personal} note={history && pulse?.ok === false && source?.ok ? '' : note}/>
  {/key}
{/if}
