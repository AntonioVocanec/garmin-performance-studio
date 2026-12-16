<script lang="ts">
  import { onMount } from 'svelte';
  import { dashboardSnapshot, selectedDate } from '../lib/analyticsApi';
  import type { DashboardSource } from '../lib/api';
  import { fromDashboard } from './model';
  import Views from './Views.svelte';
  import type { Series } from './model';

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

  type History = Pick<Series, 'analysis' | 'profiles'> & {ok:boolean; freshness?:string; partial?:boolean};
  let history = $state.raw<History | null>(null);
  let loading = $state(true);
  let personal = $derived.by(() => {
    const base = fromDashboard(current, end);
    if (!history?.profiles || history.analysis?.end !== end) return base;
    const points = new Map(base.days.map(d => [d.date, d]));
    for (const p of history.profiles) {
      const samples = p.hours.flatMap(h => h.samples ?? []);
      const elevation = samples.length ? samples.reduce((sum, pair) => sum + pair[1], 0) / samples.length : null;
      points.set(p.date, {date:p.date, spo2:points.get(p.date)?.spo2 ?? p.average, elevation});
    }
    return {...base, profiles:history.profiles, analysis:history.analysis, days:[...points.values()]};
  });

  let request: AbortController | undefined;
  let requested = '';
  async function load(force = false) {
    const panel = document.getElementById('pulse-ox-panel');
    if (!panel || panel.closest('[hidden],details:not([open])') || (!force && requested === end)) return;
    request?.abort();
    request = new AbortController();
    const {signal} = request;
    requested = end;
    loading = true;
    const requestForDate = request;
    const timer = setTimeout(() => requestForDate.abort(), 45000);
    try {
      const response = await fetch('/api/pulse-ox?date=' + encodeURIComponent(end) + (force ? '&force=true' : ''), {signal,cache:'no-store'});
      const data: History = await response.json();
      if (response.ok && !signal.aborted && data.ok && data.analysis?.end === end &&
          Array.isArray(data.analysis.earlier) && Array.isArray(data.profiles) && data.profiles.length) history = data;
    } catch {
      // The selected day and daily trends can still be available from the dashboard.
    } finally {
      clearTimeout(timer);
      if (request === requestForDate) loading = false;
    }
  }

  onMount(() => {
    const sync = () => {
      if (end !== selectedDate()) {
        request?.abort();
        requested = '';
        history = null;
        end = selectedDate();
      }
      snapshot = dashboardSnapshot;
      void load();
    };
    const input = document.getElementById('date')!;
    const panel = document.getElementById('pulse-ox-panel')!;
    panel.addEventListener('toggle', sync);
    input.addEventListener('change', sync);
    window.addEventListener('analytics:dashboard', sync);
    window.addEventListener('dashboard:navigation', sync);
    sync();
    return () => {
      request?.abort();
      panel.removeEventListener('toggle', sync);
      input.removeEventListener('change', sync);
      window.removeEventListener('analytics:dashboard', sync);
      window.removeEventListener('dashboard:navigation', sync);
    };
  });
</script>

{#if loading}
  <p role="status">Učitavam noćna mjerenja i visinu iz Garmin Connecta…</p>
{:else}
  {#if !history || history.partial || history.freshness === 'stale'}
    <p>{!history ? 'Osobna analiza trenutačno nije dostupna.' :
      history.freshness === 'stale' ? 'Prikazana je ranije spremljena analiza.' : 'Dostupan je dio Garminovih podataka.'}
      <button class="btn" onclick={() => load(true)}>Pokušaj ponovno</button>
    </p>
  {/if}
  {#key end + Boolean(!history && personal.profiles?.length)}
    <Views {personal} note={history && pulse?.ok === false && source?.ok ? '' : note}/>
  {/key}
{/if}
