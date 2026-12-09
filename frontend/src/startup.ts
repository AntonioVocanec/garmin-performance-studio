import { getDashboard } from "./lib/api";
import "./styles.css";
import "./nutrition/nutrition.css";

const date = document.querySelector<HTMLTimeElement>("#startup-date")!.dateTime;
const daily = document.documentElement.hasAttribute("data-daily-entry");
const status = document.getElementById("startup-status")!;
const controller = new AbortController();
const response = daily ? null : getDashboard(date, false, controller.signal);
if (!daily) status.dataset.waiting = "Čekamo odgovor poslužitelja za dnevni pregled.";
// The response may reject before the renderer is mounted.
void response?.catch(() => {});
const initial = { date, controller, response };
export type InitialDashboard = typeof initial;

void import("./main").then(({ mountDashboard }) => mountDashboard(initial)).catch(() => {
  window.dispatchEvent(new Event(daily ? "nutrition:initial-error" : "dashboard:initial-error"));
});
