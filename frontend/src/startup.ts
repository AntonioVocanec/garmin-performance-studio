import {isOverviewRunFragment,readOverviewRun} from './lib/overviewRunRoute';
import { prepareDiary } from "./lib/nutritionApi";
import { getBloodLabReports, getDashboard, readLabRevision, zagrebToday } from "./lib/api";
import "./styles.css";
import "./studioDesign.css";
import "./offlineDay";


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
const profileEntry=document.documentElement.hasAttribute("data-profile-entry");
const status = document.getElementById("startup-status")!;
status.dataset.booted='yes';
const controller = new AbortController();
// The OS can report no internet while loopback and the private network
// still work. Only a response served as a fallback should suppress imports.
const unavailable = document.documentElement.hasAttribute('data-studio-fallback');
const labEntry = !unavailable && !daily && ["#blood-labs", "#view-lab"].includes(location.hash);
const response = unavailable || daily || labEntry || profileEntry ? null : getDashboard(date, false, controller.signal);
if (response) status.dataset.waiting = "Učitavam pregled…";
// The response may reject before the renderer is mounted.
void response?.catch(() => {});
// The Lab archive is independent of the selected date and its abort controller.
const labRevision = labEntry ? readLabRevision() : undefined;
const lab = labEntry ? getBloodLabReports() : undefined;
void lab?.catch(() => {});
const initial = { date, controller, response, linkedRun, lab, labRevision };
export type InitialDashboard = Omit<typeof initial, 'linkedRun' | 'lab' | 'labRevision'> & {labRevision?: typeof labRevision; linkedRun?: typeof linkedRun; lab?: typeof lab};

// Fetch only the selected renderer in parallel with navigation. Mounting still belongs to main.
const main = unavailable ? null : import("./main");
const firstView = {
  overview: !unavailable && !daily && ['', '#overview-today', '#view-overview'].includes(location.hash)
    ? import('./overview/mount') : null,
  lab: labEntry ? import('./legacy/lab') : null,
  dashboard: unavailable || daily || profileEntry ? null : import("./legacy/dashboard"),
  diary: !unavailable && daily && ["#nutrition-overview", "#nutrition-diary", "#view-nutrition"].includes(location.hash)
    ? Promise.resolve().then(() => prepareDiary(date, controller))
    : null,
  nutrition: !unavailable && daily ? import("./nutrition/NutritionShell.svelte") : null,
};
export type FirstView = typeof firstView;
// The view owner handles errors, even when a chunk fails before main finishes loading.
for (const pending of Object.values(firstView)) void pending?.catch(() => {});
void main?.then(({ mountDashboard }) => mountDashboard(initial, firstView)).catch(() => {
  controller.abort();
  window.dispatchEvent(new Event(profileEntry ? "profile:initial-error" : daily ? "nutrition:initial-error" : "dashboard:initial-error"));
});
