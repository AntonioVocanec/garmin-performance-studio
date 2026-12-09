import { getDashboard, zagrebToday } from "./lib/api";
import "./styles.css";
import "./nutrition/nutrition.css";

let date = zagrebToday();
const controller = new AbortController();
const daily=["#nutrition-diary","#nutrition-overview","#view-nutrition"].includes(location.hash);
if(daily && (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming)?.type==="reload"){
  const saved=history.state?.nutritionDate;
  if(typeof saved==="string" && /^\d{4}-\d{2}-\d{2}$/.test(saved))date=saved;
}
const response = daily ? null : getDashboard(date, false, controller.signal);
// The request can fail before the UI module finishes loading. Its renderer handles the error.
void response?.catch(() => {});
const initial = { date, controller, response };
export type InitialDashboard = typeof initial;
const status=document.getElementById("startup-status")!;
const retry=status.querySelector("button")!;
retry.onclick=()=>location.reload();
function failed(){
  status.querySelector("p")!.textContent="Učitavanje nije uspjelo.";
  retry.hidden=false;
}
const deadline=setTimeout(failed,45000);
function ready(){
  clearTimeout(deadline);
  status.remove();
}
window.addEventListener(daily?"nutrition:initial-ready":"dashboard:initial-ready",ready,{once:true});
window.addEventListener(daily?"nutrition:initial-error":"dashboard:initial-error",failed,{once:true});
void import("./main").then(({ mountDashboard }) => mountDashboard(initial)).catch(failed);
