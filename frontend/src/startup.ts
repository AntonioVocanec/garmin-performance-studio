import {isOverviewRunFragment,readOverviewRun} from './lib/overviewRunRoute';
import { getDashboard, zagrebToday } from "./lib/api";
import "./styles.css";
import "./nutrition/nutrition.css";

const today = zagrebToday();
const linkedRun = readOverviewRun(location.hash,today);
if (isOverviewRunFragment(location.hash)) history.replaceState(history.state,'','#run-analysis');
const date = linkedRun?.date ?? today;
const clock = document.querySelector<HTMLTimeElement>("#startup-date")!;
if (clock.dateTime !== date) {
  clock.dateTime = date;
  clock.textContent = new Intl.DateTimeFormat('hr-HR', {dateStyle:'full', timeZone:'Europe/Zagreb'}).format(new Date(date+'T12:00:00Z'));
}
const daily = document.documentElement.hasAttribute("data-daily-entry");
const status = document.getElementById("startup-status")!;
const controller = new AbortController();
const response = daily ? null : getDashboard(date, false, controller.signal);
if (!daily) status.dataset.waiting = "Čekamo odgovor poslužitelja za dnevni pregled.";
// The response may reject before the renderer is mounted.
void response?.catch(() => {});
const initial = { date, controller, response, linkedRun };
export type InitialDashboard = Omit<typeof initial, 'linkedRun'> & {linkedRun?: typeof linkedRun};

// Fetch only the selected renderer in parallel with navigation. Mounting still belongs to main.
const main = import("./main");
const firstView = {
  dashboard: daily ? null : import("./legacy/dashboard"),
  diary: daily && ["#nutrition-overview", "#nutrition-diary", "#view-nutrition"].includes(location.hash)
    ? import("./lib/nutritionApi").then(({prepareDiary}) => prepareDiary(date, controller))
    : null,
  nutrition: daily ? import("./nutrition/NutritionShell.svelte") : null,
};
export type FirstView = typeof firstView;
// The view owner handles errors, even when a chunk fails before main finishes loading.
for (const pending of Object.values(firstView)) void pending?.catch(() => {});
void main.then(({ mountDashboard }) => mountDashboard(initial, firstView)).catch(() => {
  controller.abort();
  window.dispatchEvent(new Event(daily ? "nutrition:initial-error" : "dashboard:initial-error"));
});
