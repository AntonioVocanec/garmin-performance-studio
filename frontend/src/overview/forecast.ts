import {viewIsActive} from '../lib/dashboardViews';
import {forecast, shift} from './day';
import {forecastRequest} from './trainingV1Forecast';

type Report = {days: {date:string}[]; updatedAt:string; stale:boolean};

// One owner for both V1 cards, initialized once per dashboard document.
export function startOverviewForecast() {
  const localDate = new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Zagreb'});
  let current: Report | null = null;
  let busy = false, requestedDay = '', nextCheck = 0;
  const retry = () => { nextCheck = 0; void refresh(); };
  async function refresh() {
    if (busy || document.hidden || !viewIsActive('overview')) return;
    const today = localDate.format(new Date());
    if (today !== requestedDay) {
      requestedDay = today;
      current = null;
      forecast.set(null);
    } else if (Date.now() < nextCheck) return;
    busy = true;
    forecastRequest.set({status:'pending'});
    try {
      const response = await fetch('/api/weather/forecast', {cache:'no-store',signal:AbortSignal.timeout(30000)});
      if (!response.ok) throw new Error();
      const data: Report = await response.json();
      if (![7,8].includes(data.days?.length) || !data.days.every((day,i)=>day?.date===shift(today,i))) throw new Error();
      current = data;
      nextCheck = data.stale ? Date.now()+300_000 : Date.parse(data.updatedAt)+3_600_000;
    } catch {
      if (current) current = {...current,stale:true};
      nextCheck = Date.now()+300_000;
    } finally {
      busy = false;
      if (today !== localDate.format(new Date())) void refresh();
      else {
        forecast.set(current);
        forecastRequest.set(!current ? {status:'unavailable',retry} : current.stale ? {status:'stale',retry} : {status:'ready'});
      }
    }
  }
  window.addEventListener('dashboard:navigation',refresh);
  document.addEventListener('visibilitychange',refresh);
  function minute() {
    void refresh();
    window.setTimeout(minute,60_000-Date.now()%60_000);
  }
  minute();
}
