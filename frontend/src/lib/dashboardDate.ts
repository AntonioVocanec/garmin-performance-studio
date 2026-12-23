import { zagrebToday } from './api';
import { forgetDailyReads } from './dailyNutritionCache';

let input: HTMLInputElement;
let calendarDay: string;
let resumedAfterMidnight = false;

// A manual selection is local to the live page. Keep it while actively browsing
// history, but after sleeping through a day change always reopen on today.
export function syncDashboardDay(forceRefresh = false, resumed = false): boolean {
  const today = zagrebToday();
  if (today === calendarDay || document.hidden || document.getElementById('startup-status')) return false;
  if (resumed) resumedAfterMidnight = true;
  // A meal or other open editor must finish against its original day.
  if (document.querySelector('dialog[open], [data-day-saving]')) return false;

  const following = resumedAfterMidnight || forceRefresh || !input.value || input.value === calendarDay;
  resumedAfterMidnight = false;
  calendarDay = today;
  forgetDailyReads();
  if (following) input.value = today;
  // Even an unchanged selection may have become today or passed overnight.
  input.dispatchEvent(new CustomEvent('change', {bubbles:true, detail:{forceRefresh}}));
  return true;
}

export function watchDashboardDay(date: HTMLInputElement) {
  input = date;
  // The viewed day may be a historical run link, not today's civil date.
  calendarDay = zagrebToday();
  date.addEventListener('change', () => {
    if (!date.value) date.value = zagrebToday();
  });
  const check = () => { syncDashboardDay(); };
  const resume = () => { syncDashboardDay(false, true); };
  document.addEventListener('visibilitychange', resume);
  document.addEventListener('close', check, true);
  window.addEventListener('pageshow', resume);
  window.addEventListener('focus', resume);
  window.addEventListener('online', check);
  window.addEventListener('dashboard:navigation', check, true);
  window.addEventListener('dashboard:initial-ready', check, {once:true});
  window.addEventListener('nutrition:initial-ready', check, {once:true});

  // Align to minute boundaries. A local day can last 23 or 25 hours.
  function schedule() {
    window.setTimeout(() => {
      check();
      if (!document.hidden) window.dispatchEvent(new Event('dashboard:clock-minute'));
      schedule();
    }, 60_000 - Date.now() % 60_000);
  }
  schedule();
}
