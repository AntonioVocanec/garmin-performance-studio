import {localSourceChanged} from './dailyNutritionCache';

const tools: Record<string,string> = {
  'hill-score':'hill', 'endurance-score':'endurance', 'training-readiness':'readiness',
  'running-tolerance':'tolerance', 'running-economy':'economy', 'vo2-max':'vo2',
  'health-status':'health', 'pulse-ox-acclimation':'health', 'ecg-exams':'ecg', 'gear-overview':'profile',
  'training-trends':'profile', 'activity-details':'activity', 'run-analysis':'activity',
  'running-comparison':'activity', 'training-load':'training', 'training-status':'training',
  'load-focus':'training',
};

const revisions = new Map<string,string>();
let started = false, current = '', due = 0, pending = false;
let today: () => string;
function visibleTool() {
  const view = document.body?.dataset.ps;
  if (view === 'lab' || document.hidden) return '';
  const id = location.hash.slice(1);
  if (view === 'nutrition' || id.startsWith('nutrition-')) {
    return /^nutrition-(overview|diary|trends|energy-detail|intelligence)$/.test(id) || id === 'view-nutrition' ? 'nutrition' : '';
  }
  const group = document.getElementById(id)?.closest<HTMLElement>('[data-nav-group]')?.dataset.navGroup ?? id;
  return Object.hasOwn(tools, group) ? tools[group] : view === 'performance' ? 'training' : 'overview';
}

function visibleDay() {
  // The startup request can settle before main mounts and fills #date.
  return document.querySelector<HTMLInputElement>('#date')?.value ||
    document.querySelector<HTMLTimeElement>('#startup-status #startup-date')?.dateTime;
}

export function readTool(url: string, civilDay: () => string) {
  if (!/^\/api\/(dashboard\?|garmin-profile\?|nutrition\/(diary|energy)\?|analytics\/)/.test(url)) return '';
  today = civilDay;
  const day = visibleDay();
  if (day && day !== today()) return '';
  const requested = new URLSearchParams(url.split('?')[1]).get('date');
  return !requested || requested === today() ? visibleTool() : '';
}

// Header values are process-local counters, never patient data. A single
// profile supports several tools. An ECG published while gear is visible must
// invalidate that shared snapshot on the first ECG visit.
let profileRead = 0n, dayRead = 0n;
const usesProfile = new Set(['profile','ecg','economy']);
function stamp(response: Response) {
  const match = /^(\d{1,20})\/(\d{1,4})\/(\d{1,20})$/.exec(response.headers.get('X-Studio-Revision') ?? '');
  return match && {revision:match[1], wait:Math.min(600,Number(match[2])), serial:BigInt(match[3])};
}
function active(day: string, tool: string) {
  return tool === visibleTool() && day === today() && visibleDay() === day;
}

export function observeTool(tool: string, url: string, response: Response) {
  const mark = stamp(response);
  if (!mark) return;
  if (!started) {
    started = true;
    window.addEventListener('dashboard:clock-minute', check);
    window.addEventListener('online', resume);
    // A normal pageshow can arrive after the initial local snapshot.
    window.addEventListener('pageshow', event => { if (event.persisted) resume(); });
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('dashboard:navigation', changed);
    document.getElementById('date')?.addEventListener('change', resume);
  }
  const day = today();
  if (!active(day, tool) || !url.includes('date='+day)) return;
  if (url.startsWith('/api/garmin-profile?')) profileRead = mark.serial;
  else if (url.startsWith('/api/dashboard?')) dayRead = mark.serial;
  else if (!url.startsWith('/api/nutrition/')) return;
  if (!current) current = tool;
  if (current !== tool) return;
  due = performance.now() + mark.wait * 1000;
  revisions.set(tool,mark.revision);
}

let scheduled: ReturnType<typeof setTimeout>;
function changed() {
  clearTimeout(scheduled);
  scheduled = setTimeout(() => { if (visibleTool() !== current) resume(); }, 180);
}
function resume() {
  due = 0;
  void check();
}

async function check() {
  const tool = visibleTool(), day = today();
  if (!tool || !navigator.onLine || pending || performance.now() < due || !active(day, tool)) return;
  pending = true;
  try {
    const response = await fetch('/api/source-refresh', {cache:'no-store',
      headers:{'X-Studio-Tool':tool}, signal:AbortSignal.timeout(10000)});
    const mark = stamp(response);
    if (!response.ok || !mark || !active(day,tool)) return;
    const previous = revisions.get(tool);
    const staleProfile = usesProfile.has(tool) && profileRead > 0n && profileRead < BigInt(mark.revision);
    const staleDay = tool !== 'nutrition' && dayRead > 0n && dayRead < BigInt(mark.revision);
    current = tool;
    due = performance.now() + mark.wait * 1000;
    revisions.set(tool,mark.revision);
    if (staleProfile || staleDay || (previous !== undefined && previous !== mark.revision)) {
      localSourceChanged(day, tool === 'nutrition');
    }
  } catch { /* Offline keeps the last local snapshot. */ }
  finally { pending = false; }
}
