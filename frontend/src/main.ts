import {analyseRun} from './lib/selectedRun';
import type { FirstView, InitialDashboard } from './startup';
import { mount } from 'svelte';
import App from './App.svelte';
import RefreshIndicator from './lib/RefreshIndicator.svelte';
import PanelNotice from './lib/PanelNotice.svelte';
import { initializeDashboardViews, viewIsActive, whenDashboardView } from './lib/dashboardViews';
import { watchDashboardDay } from './lib/dashboardDate';
import { getDashboard } from './lib/api';
import { forecastRequest } from './overview/trainingV1Forecast';
import { useOverviewV1 } from './overview/day';
import { startOverviewForecast } from './overview/forecast';

export function mountDashboard(initial: InitialDashboard, first: FirstView) {
  const root = document.getElementById('connectivity-root');
  const shell = document.querySelector<HTMLElement>('main.shell')!;
  const date = document.querySelector<HTMLInputElement>('#date')!;
  if (!root) throw new Error('Svelte dashboard root is missing.');
  date.value = initial.date;
  watchDashboardDay(date);
  if (initial.linkedRun) analyseRun(initial.linkedRun);
  mount(App, {target: root});
  const refreshRoot=document.getElementById("source-refresh-status-root");
  if(refreshRoot)mount(RefreshIndicator,{target:refreshRoot});
  initializeDashboardViews();
  // Share the first import with the click handler. A cancelled press never mounts a view or reads its data.
  const prepareView = (event: PointerEvent) => {
    if (!event.isPrimary || event.button !== 0 || !(event.target instanceof Element)) return;
    const tab = event.target.closest('[role="tab"]');
    if (!tab || tab.getAttribute('aria-selected') === 'true') return;
    if (tab.id === 'dashboard-tab-overview' && !first.overview) {
      first.overview = import('./overview/mount');
      void first.overview.catch(() => {});
    } else if (tab.id === 'dashboard-tab-lab' && !first.lab) {
      first.lab = import('./legacy/lab');
      void first.lab.catch(() => {});
    }
    if (tab.id === 'dashboard-tab-nutrition' && !first.nutrition) {
      first.nutrition = import('./nutrition/NutritionShell.svelte');
      void first.nutrition.catch(() => {});
    } else if (['dashboard-tab-overview', 'dashboard-tab-performance', 'dashboard-tab-lab'].includes(tab.id) && !first.dashboard) {
      first.dashboard = import('./legacy/dashboard');
      void first.dashboard.catch(() => {});
    }
    if (first.dashboard && first.nutrition && first.overview && first.lab) document.removeEventListener('pointerdown', prepareView);
  };
  document.addEventListener('pointerdown', prepareView);

  // A link may fire before navigation has finished importing the activity renderer.
  // Keep the selected run only until that destination renders, never across dates.
  let linkedRun: Record<string, unknown> | undefined;
  document.addEventListener('analytics:activity-select', event => {
    if ((viewIsActive('nutrition') || loading) && event instanceof CustomEvent && event.detail?.id) linkedRun = event.detail;
  });
  date.addEventListener('change', () => { linkedRun = undefined; });
  window.addEventListener('dashboard:navigation', () => {
    if (location.hash !== '#activity-details' || !viewIsActive('performance')) linkedRun = undefined;
  });
  function takeLinkedRun() {
    const run = linkedRun;
    linkedRun = undefined;
    return run;
  }

  function retryModule(anchor?: string) {
    // A failed native module can stay in the document's module map until reload.
    const url = new URL(location.href);
    if (anchor) url.hash = anchor;
    history.replaceState(anchor==='weather-summary'?{...history.state, weatherRetry:true}:history.state, '', url);
    location.reload();
  }

  function showModuleFailure(target: HTMLElement, anchor?: string) {
    if (document.getElementById('startup-status') && !viewIsActive('nutrition')) {
      window.dispatchEvent(new Event(viewIsActive('profile')?'profile:initial-error':'dashboard:initial-error'));
      return;
    }
    const holder = document.createElement('div');
    target.prepend(holder);
    mount(PanelNotice, {target: holder, props: {retry: () => retryModule(anchor)}});
  }

  let loading = false;
  let opening = initial;
  async function openDashboard() {
    if (['nutrition','profile'].includes(shell.dataset.activeView??'') || loading) return;
    loading = true;
    let changed = false;
    const requestedView = shell.dataset.activeView;
    const initialGate = !!document.getElementById('startup-status');
    if (opening.lab && viewIsActive('lab') && !opening.response) {
      // The archive has no selected-day dependency, including a date changed during import.
      opening = {...opening, date:date.value};
    } else if (!opening.response || opening.date !== date.value) {
      opening.controller.abort();
      const controller = new AbortController();
      opening = {date: date.value, controller, response: getDashboard(date.value, false, controller.signal)};
      void opening.response?.catch(() => {});
    }
    try {
      const [{startLegacyDashboard}, overview, lab] = await Promise.all([
        first.dashboard ??= import('./legacy/dashboard'),
        viewIsActive('overview') ? (first.overview ??= import('./overview/mount')) : null,
        viewIsActive('lab') ? (first.lab ??= import('./legacy/lab')) : null,
      ]);
      if (['nutrition','profile'].includes(shell.dataset.activeView??'') || opening.date !== date.value) {
        changed = opening.date !== date.value;
        opening.controller.abort();
        opening = {...opening, response:null};
        return;
      }
      if (shell.dataset.activeView !== requestedView) {
        changed = true;
        return;
      }
      startLegacyDashboard(opening, initialGate, takeLinkedRun, overview, lab, showModuleFailure);
      window.removeEventListener('dashboard:navigation', openDashboard);
    } catch {
      // Navigation while the old chunk was loading owns the next attempt, even if it failed.
      if (shell.dataset.activeView !== requestedView) {
        changed = true;
        if (!viewIsActive('nutrition')) return;
      }
      opening.controller.abort();
      opening = {...opening, response:null};
      if (changed) return;
      if (initialGate) window.dispatchEvent(new Event('dashboard:initial-error'));
      else {
        const notice = shell.querySelector<HTMLElement>('.dashboard-day-feedback')!;
        notice.hidden = false;
        notice.querySelector('[role=status]')!.textContent = 'Pregled se nije učitao.';
        const retry = notice.querySelector('button')!;
        retry.hidden = false;
        retry.onclick = () => retryModule();
      }
    } finally {
      loading = false;
      if (changed) void openDashboard();
    }
  }
  window.addEventListener('dashboard:navigation',openDashboard);
  void openDashboard();

  function mountOnOpen(
    view: Parameters<typeof viewIsActive>[0],
    id: string,
    load: () => Promise<(target: HTMLElement) => void>,
    afterFirstPaint = false,
  ) {
    // The navigation builds disclosure containers on their owning tab's first visit.
    whenDashboardView(view, () => {
      const target = document.getElementById(id);
      if (!target) return;
      const events = new AbortController();
      // The daily concepts use the forecast and workout assessment even in the compact layout.
      const visible = () => viewIsActive(view) && (id === 'weather-root' || id === 'training-decision-root' ||
        !target.closest('[hidden],details:not([open])'));
      let waiting = false;
      // Let the daily values paint before downloading optional overview panels.
      let firstPaintPending = afterFirstPaint && !!initial.response && !!document.getElementById('startup-status');
      if (firstPaintPending) {
        window.addEventListener('dashboard:initial-ready', () => {
          requestAnimationFrame(() => requestAnimationFrame(() => {
            firstPaintPending = false;
            void check();
          }));
        }, {once:true,signal:events.signal});
      }
      async function check() {
        if (firstPaintPending || waiting || !visible()) return;
        waiting = true;
        try {
          const initialize = await load();
          if (!visible()) return;
          initialize(target!);
          const anchor = document.getElementById(location.hash.slice(1));
          if (anchor && target!.contains(anchor)) window.dispatchEvent(new Event('dashboard:content-updated'));
          events.abort();
        } catch {
          events.abort();
          if (id === 'weather-root') {
            // The failed module owns the disclosure. Offer retry on the visible summary instead.
            const context = document.getElementById('overview-weather-context')!;
            const retry = document.querySelector<HTMLButtonElement>('#weather-toggle')!;
            context.textContent = 'Prikaz prognoze nije se učitao.';
            retry.removeAttribute('aria-expanded');
            retry.removeAttribute('aria-controls');
            retry.setAttribute('aria-describedby', context.id);
            retry.textContent = 'Ponovno učitaj stranicu';
            retry.onclick = () => retryModule('weather-summary');
            retry.disabled = false;
            forecastRequest.set({status:'module'});
            return;
          }
          if (view === 'nutrition') {
            if (first.diary) initial.controller.abort();
            window.dispatchEvent(new Event('nutrition:initial-error'));
          }
          showModuleFailure(target!, id === 'nutrition-root' ? 'nutrition-overview' : id);
        } finally {
          waiting = false;
        }
      }
      window.addEventListener('dashboard:navigation', check, {signal:events.signal});
      if (target.closest('details')) document.addEventListener('toggle', check, {capture:true, signal:events.signal});
      if (target.closest('.lab-recovery-panel')) window.addEventListener('dashboard:lab-panel', check, {signal:events.signal});
      void check();
    });
  }

  mountOnOpen('profile','user-profile-root',async()=>{
    const {default:component}=await import('./profile/UserProfile.svelte');
    return target=>{mount(component,{target});window.dispatchEvent(new Event('profile:initial-ready'));};
  });
  mountOnOpen('nutrition', 'nutrition-root', async () => {
    const {default: component} = await (first.nutrition ??= import('./nutrition/NutritionShell.svelte'));
    const openingDay = await first.diary;
    return target => {
      target.replaceChildren();
      mount(component, {target, props:{openingDay}});
      first.diary = null;
    };
  });
  if (useOverviewV1()) {
    whenDashboardView('overview', startOverviewForecast);
  } else {
    mountOnOpen('overview', 'weather-root', async () => {
      const {default: component} = await import('./WeatherForecast.svelte');
      return target => mount(component, {target});
    });
    mountOnOpen('overview', 'training-decision-root', async () => {
      const {default: component} = await import('./analytics/TrainingDecision.svelte');
      return target => mount(component, {target});
    }, true);
    mountOnOpen('overview', 'recovery-root', async () => {
      const {default: component} = await import('./analytics/RecoveryContext.svelte');
      return target => mount(component, {target, props:{view:"overview"}});
    }, true);
    mountOnOpen('overview', 'lab-recovery-panel-baseline', async () => {
      const {default: component} = await import('./analytics/HealthHistory.svelte');
      return target => mount(component, {target});
    });
  }
  mountOnOpen('performance', 'run-comparison-root', async () => {
    const {default: component} = await import('./analytics/RunComparison.svelte');
    return target => mount(component, {target});
  });
  mountOnOpen('performance', 'run-analysis-root', async () => {
    const {default: component} = await import('./analytics/RunAnalysis.svelte');
    return target => mount(component, {target});
  });
  mountOnOpen('performance', 'running-economy-root', async () => {
    const {default: component} = await import('./economy/ProfileEconomy.svelte');
    return target => mount(component, {target});
  });
  mountOnOpen('performance', 'pulse-ox-root', async () => {
    const {default: component} = await import('./pulseOx/Dashboard.svelte');
    return target => mount(component, {target});
  });
  mountOnOpen('performance', 'my-performance-root', async () => {
    const {default: component} = await import('./analytics/MyPerformance.svelte');
    return target => mount(component, {target});
  });
  mountOnOpen('performance', 'sleep-analysis-root', async () => {
    const {default: component} = await import('./analytics/SleepRecovery.svelte');
    return target => mount(component, {target});
  });
  mountOnOpen('performance', 'training-readiness-root', async () => {
    if (import.meta.env.MODE === 'readiness') {
      const [{default: component}, {archive}] = await Promise.all([
        import('./readiness/TrainingReadiness.svelte'), import('./readiness/source')
      ]);
      return target => mount(component, {target, props: {archive}});
    }
    const {default: component} = await import('./readiness/LiveReadiness.svelte');
    return target => mount(component, {target});
  });
  mountOnOpen('performance', 'hill-score-root', async () => {
    const {default: component} = await import('./analytics/HillLive.svelte');
    return target => mount(component, {target});
  });
  mountOnOpen('performance', 'health-status-root', async () => {
    const {default: component} = await import('./healthStatus/LiveHealthStatus.svelte');
    return target => mount(component, {target});
  });
  mountOnOpen('performance', 'activity-conditions-root', async () => {
    const {default: component} = await import('./analytics/ActivityConditions.svelte');
    return target => mount(component, {target});
  });
  mountOnOpen('performance', 'weekly-review', async () => {
    const {default: component} = await import('./analytics/TrainingResponse.svelte');
    return target => mount(component, {target});
  });
}
