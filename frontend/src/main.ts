import type { InitialDashboard } from "./startup";
import { mount } from "svelte";
import App from "./App.svelte";
import WeatherForecast from "./WeatherForecast.svelte";
import { initializeDashboardViews, whenOutsideNutrition } from "./lib/dashboardViews";
import { startLegacyDashboard } from "./legacy/dashboard";
import HealthHistory from './analytics/HealthHistory.svelte';
import RecoveryContributions from './analytics/RecoveryContributions.svelte';
import RunComparison from './analytics/RunComparison.svelte';
import TrainingResponse from './analytics/TrainingResponse.svelte';
import './analytics/analytics.css';

export function mountDashboard(initial: InitialDashboard) {
  const connectivityRoot = document.getElementById("connectivity-root");
  if (!connectivityRoot) throw new Error("Svelte dashboard root is missing.");

  mount(App, { target: connectivityRoot });
  initializeDashboardViews();
  const weatherRoot = document.getElementById("weather-root");
  if (weatherRoot) whenOutsideNutrition(() => mount(WeatherForecast, { target: weatherRoot }));
  startLegacyDashboard(initial);
  const nutritionRoot = document.getElementById("nutrition-root");
  if (nutritionRoot) {
    const openNutrition = async () => {
      if (document.querySelector("main.shell")?.getAttribute("data-active-view") !== "nutrition") return;
      window.removeEventListener("dashboard:navigation", openNutrition);
      try {
        const {default: NutritionShell} = await import("./nutrition/NutritionShell.svelte");
        nutritionRoot.textContent = "";
        mount(NutritionShell, { target: nutritionRoot });
      } catch {
        window.dispatchEvent(new Event("nutrition:initial-error"));
        nutritionRoot.textContent = "Prehrana se nije učitala. Osvježi stranicu za ponovni pokušaj.";
        window.addEventListener("dashboard:navigation", openNutrition);
      }
    };
    window.addEventListener("dashboard:navigation", openNutrition);
    void openNutrition();
  }
  whenOutsideNutrition(() => {
    const historyRoot = document.createElement('div');
    document.getElementById('lab-recovery-panel-baseline')?.append(historyRoot);
    mount(HealthHistory, {target:historyRoot});
    const recoveryRoot = document.getElementById('recovery-root');
    if (recoveryRoot) mount(RecoveryContributions, {target:recoveryRoot});
    const compareRoot = document.createElement('div');
    document.getElementById('performance-trends')?.append(compareRoot);
    mount(RunComparison, {target:compareRoot});
    const responseRoot = document.createElement('div');
    document.getElementById('weekly-review')?.append(responseRoot);
    mount(TrainingResponse, {target:responseRoot});
  });
}
