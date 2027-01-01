import {localSourceChanged} from './dailyNutritionCache';

const tools: Record<string,string> = {
  'sleep-analysis':'sleep',
  'hill-score':'hill', 'endurance-score':'endurance', 'training-readiness':'readiness',
  'running-tolerance':'tolerance', 'running-economy':'economy', 'vo2-max':'vo2',
  'health-status':'health', 'pulse-ox-acclimation':'health', 'ecg-exams':'ecg', 'gear-overview':'profile',
  'training-trends':'profile', 'activity-details':'activity', 'run-analysis':'activity',
  'running-comparison':'activity', 'training-load':'training', 'training-status':'training',
  'load-focus':'training', 'performance-plan':'training', 'my-performance':'training',
};

type ToolRead = {tool:string;day:string;revisionOnly:boolean};
type Snapshot = {revisions:Map<string,string>;profileRead:bigint;dayRead:bigint};
const snapshots = new Map<string,Snapshot>();
function snapshot(day:string) {
  const value = snapshots.get(day) ?? {revisions:new Map<string,string>(),profileRead:0n,dayRead:0n};
  snapshots.delete(day);
  snapshots.set(day,value);
  // Selection may move through a year of dates; retain only a small local metadata window.
  if (snapshots.size>16) snapshots.delete(snapshots.keys().next().value!);
  return value;
}
let started = false, current = '', due = 0, pending = false;
let recheck: 'selection' | 'publication' | undefined;
let today: () => string;
function visibleTool() {
  const view = document.body?.dataset.ps;
  const id = location.hash.slice(1);
  if (view === 'lab' || id==='blood-labs' || id==='view-lab' || document.hidden) return '';
  if (view === 'profile' || id==='user-profile' || id==='view-profile') return 'personal';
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

function context():ToolRead|undefined {
  const tool=visibleTool(), day=tool==='personal' ? today() : visibleDay() || today();
  if (!tool || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day>today()) return;
  return {tool,day,revisionOnly:tool==='personal'||tool==='sleep'||day!==today()};
}
function identity(read:ToolRead|undefined) {return read ? read.day+':'+read.tool : '';}

export function readTool(url: string, civilDay: () => string):ToolRead|undefined {
  if (!/^\/api\/(dashboard\?|garmin-profile\?|health-status\?|skin-temperature\?|pulse-ox\?|nutrition\/(diary|energy)\?|analytics\/|activities\/[0-9]{1,20}(?:\?|$)|ecg\/[A-Za-z0-9_-]{1,128}(?:\?|$))/.test(url)) return;
  today = civilDay;
  const c=context();
  if(!c)return;
  const requested = new URLSearchParams(url.split('?')[1]).get('date');
  if (requested && requested!==c.day) return;
  // Specific selected detail reads only supply their passive tool hint. The server
  // validates the exact owner/local activity or ECG row before considering work.
  if ((c.tool==='ecg' && /^\/api\/ecg\//.test(url)) ||
      (c.tool==='activity' && /^\/api\/activities\//.test(url))) return {...c,revisionOnly:false};
  // Historical navigation must not prioritize today's unrelated Garmin jobs.
  return c;
}

export function toolHeaders(read:ToolRead, init?:HeadersInit) {
  const headers=new Headers(init);
  // The account view shares the profile sources, never the selected gear/date snapshot.
  headers.set('X-Studio-Tool',read.tool==='personal'?'profile':read.tool);
  if(read.revisionOnly)headers.set('X-Studio-Tool-Mode','revision');
  else headers.delete('X-Studio-Tool-Mode');
  return headers;
}

// Header values are process-local counters, never patient data. A single
// profile supports several tools. An ECG published while gear is visible must
// invalidate that shared snapshot on the first ECG visit. Day scopes must not
// inherit a newer/older reading merely because the user viewed another date.
const usesProfile = new Set(['profile','ecg','economy']);
function stamp(response: Response) {
  const match = /^(\d{1,20})\/(\d{1,4})\/(\d{1,20})$/.exec(response.headers.get('X-Studio-Revision') ?? '');
  return match && {revision:match[1], wait:Math.min(600,Number(match[2])), serial:BigInt(match[3])};
}
function active(read:ToolRead) { return identity(read)===identity(context()); }

export function observeTool(read:ToolRead, url:string, response:Response) {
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
  const personal = read.tool==='personal' && url==='/api/analytics/user-profile';
  if (!active(read) || (!personal && new URLSearchParams(url.split('?')[1]).get('date')!==read.day)) return;
  if (read.tool==='personal' && !personal) return;
  // A concurrent dashboard response cannot attest to the open night's detail.
  if ((read.tool==='sleep') !== url.startsWith('/api/analytics/sleep?')) return;
  const state=snapshot(read.day), key=identity(read);
  if (url.startsWith('/api/garmin-profile?')) state.profileRead = mark.serial;
  else if (url.startsWith('/api/dashboard?')) state.dayRead = mark.serial;
  else if (!personal && !url.startsWith('/api/nutrition/') && !url.startsWith('/api/analytics/sleep?')) return;
  if (!current) current = key;
  if (current !== key) return;
  // A read started before publication must not hide a newer status revision.
  const previous=state.revisions.get(read.tool);
  if(previous===undefined || BigInt(mark.revision)>=BigInt(previous)) {
    due = performance.now() + mark.wait * 1000;
    state.revisions.set(read.tool,mark.revision);
  }
}

let scheduled: ReturnType<typeof setTimeout>;
function changed() {
  clearTimeout(scheduled);
  scheduled = setTimeout(() => { if (identity(context()) !== current) resume(); }, 180);
}
function resume() {
  due = 0;
  if(pending){recheck ??= 'selection';return;}
  void check();
}

// Reuse the status indicator's completion signal. No extra clock or source request.
export function sourcePublicationFinished(only?:'activity') {
  if (!started || (only && visibleTool() !== only)) return;
  if (pending) recheck = 'publication';
  else resume();
}

async function check() {
  const read=context();
  if (!read || !navigator.onLine || pending || performance.now() < due) return;
  pending = true;
  try {
    const response = await fetch('/api/source-refresh', {cache:'no-store',
      headers:toolHeaders(read), signal:AbortSignal.timeout(10000)});
    const mark = stamp(response);
    if (!response.ok || !mark || !active(read)) return;
    const state=snapshot(read.day);
    const previous = state.revisions.get(read.tool);
    const staleProfile = usesProfile.has(read.tool) && state.profileRead > 0n && state.profileRead < BigInt(mark.revision);
    const staleDay = read.tool !== 'sleep' && read.tool !== 'nutrition' && read.tool !== 'personal' && state.dayRead > 0n && state.dayRead < BigInt(mark.revision);
    current = identity(read);
    due = performance.now() + mark.wait * 1000;
    state.revisions.set(read.tool,mark.revision);
    if (staleProfile || staleDay || (previous !== undefined && previous !== mark.revision)) {
      if (read.tool==='personal') window.dispatchEvent(new Event('studio:profile-revision'));
      else localSourceChanged(read.day, read.tool === 'nutrition');
    }
  } catch { /* Offline keeps the last local snapshot. */ }
  finally {
    pending = false;
    // A response already in flight at publication can still carry the old
    // revision and a long wait. Coalesce signals into one follow-up GET.
    const queued = recheck;
    recheck = undefined;
    if (queued === 'publication' || (queued === 'selection' && identity(context()) !== current)) resume();
  }
}
