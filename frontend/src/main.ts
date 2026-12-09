import type { InitialDashboard } from './startup';
import { mount } from 'svelte';
import App from './App.svelte';
import { initializeDashboardViews, whenDashboardView } from './lib/dashboardViews';
import { getDashboard } from './lib/api';
import './analytics/analytics.css';

export function mountDashboard(initial: InitialDashboard) {
  const root = document.getElementById('connectivity-root');
  const shell = document.querySelector<HTMLElement>('main.shell')!;
  const date = document.querySelector<HTMLInputElement>('#date')!;
  if (!root) throw new Error('Svelte dashboard root is missing.');
  date.value = initial.date;
  mount(App, {target: root});
  initializeDashboardViews();

  let loading = false;
  let opening = initial;
  async function openDashboard() {
    if (shell.dataset.activeView === 'nutrition' || loading) return;
    loading = true;
    let changed = false;
    const initialGate = !!opening.response && !!document.getElementById('startup-status');
    if (!opening.response || opening.date !== date.value) {
      opening.controller.abort();
      const controller = new AbortController();
      opening = {date: date.value, controller, response: getDashboard(date.value, false, controller.signal)};
      void opening.response?.catch(() => {});
    }
    try {
      const {startLegacyDashboard} = await import('./legacy/dashboard');
      if (shell.dataset.activeView === 'nutrition' || opening.date !== date.value) {
        changed = opening.date !== date.value;
        opening.controller.abort();
        opening = {...opening, response:null};
        return;
      }
      startLegacyDashboard(opening, initialGate);
      window.removeEventListener('dashboard:navigation', openDashboard);
    } catch {
      opening.controller.abort();
      opening = {...opening, response:null};
      if (initialGate) window.dispatchEvent(new Event('dashboard:initial-error'));
      else {
        const notice = shell.querySelector<HTMLElement>('.dashboard-day-feedback')!;
        notice.hidden = false;
        notice.querySelector('[role=status]')!.textContent = 'Pregled se nije učitao.';
        const retry = notice.querySelector('button')!;
        retry.hidden = false;
        retry.onclick = () => { notice.hidden = true; void openDashboard(); };
      }
    } finally {
      loading = false;
      if (changed) void openDashboard();
    }
  }
  window.addEventListener('dashboard:navigation',openDashboard);
  void openDashboard();

  const nutritionRoot = document.getElementById('nutrition-root');
  if (nutritionRoot) {
    const openNutrition = async () => {
      if (shell.dataset.activeView !== 'nutrition') return;
      window.removeEventListener('dashboard:navigation', openNutrition);
      try {
        const {default: NutritionShell} = await import('./nutrition/NutritionShell.svelte');
        nutritionRoot.textContent = '';
        mount(NutritionShell, {target: nutritionRoot});
      } catch {
        window.dispatchEvent(new Event('nutrition:initial-error'));
        nutritionRoot.textContent = 'Prehrana se nije učitala. Osvježi stranicu za ponovni pokušaj.';
        window.addEventListener('dashboard:navigation', openNutrition);
      }
    };
    window.addEventListener('dashboard:navigation', openNutrition);
    void openNutrition();
  }

  whenDashboardView('overview', async () => {
    const weather = document.getElementById('weather-root');
    const recovery = document.getElementById('recovery-root');
    const [forecast, contributions] = await Promise.all([import('./WeatherForecast.svelte'), import('./analytics/RecoveryContributions.svelte')]);
    whenDashboardView('overview', () => {
      if (weather) mount(forecast.default, {target:weather});
      if (recovery) mount(contributions.default, {target:recovery});
    });
  });
  whenDashboardView('lab', async () => {
    const history = await import('./analytics/HealthHistory.svelte');
    whenDashboardView('lab', () => {
      const target = document.createElement('div');
      document.getElementById('lab-recovery-panel-baseline')?.append(target);
      mount(history.default, {target});
    });
  });
  whenDashboardView('performance', async () => {
    const [comparison, response] = await Promise.all([import('./analytics/RunComparison.svelte'), import('./analytics/TrainingResponse.svelte')]);
    whenDashboardView('performance', () => {
      for (const [id, component] of [['performance-trends', comparison.default], ['weekly-review', response.default]] as const) {
        const target = document.createElement('div');
        document.getElementById(id)?.append(target);
        mount(component, {target});
      }
    });
  });
}
