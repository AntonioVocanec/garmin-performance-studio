import { zagrebToday } from './api';

// A checkpoint belongs to this tab, this history entry. Only dated drafts expire at midnight.
// Only UI state supplied by its owner is captured. No action is replayed.
const storageKey = 'gps-tab-resume-v1';
type Checkpoint = { entry:string; url:string; day:string; parts:Record<string,unknown> };
const writers = new Map<string, () => unknown>();
const day = () => document.querySelector<HTMLInputElement>('#date')?.value;
let pending: Checkpoint | undefined;
try {
  const saved = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null') as Checkpoint | null;
  if (saved && saved.url === location.href && saved.entry === history.state?.gpsEntry) pending = saved;
} catch { /* The live document remains usable when storage is disabled. */ }

// Record the identity while the document is active. Browsers may already refuse
// history changes in pagehide, and a discarded document may never receive it.
function identifyEntry() {
  // Remove date hints left by earlier releases without discarding navigation state.
  const {gpsResumeDate, nutritionDate, moduleRetryDate, ...state} = history.state ?? {};
  if (state.gpsEntry && state.gpsResumeUrl === location.href &&
      gpsResumeDate === undefined && nutritionDate === undefined && moduleRetryDate === undefined) return state.gpsEntry as string;
  try {
    const entry = state?.gpsEntry ?? (crypto.randomUUID?.() || Date.now().toString(36)+Math.random().toString(36).slice(2));
    history.replaceState({...state,gpsEntry:entry,gpsResumeUrl:location.href},'');
    return entry as string;
  } catch { return undefined; }
}

function checkpoint() {
  const date = zagrebToday(), entry = identifyEntry();
  if (!entry || !day()) return;
  try {
    const parts = pending?.entry === entry && pending.url === location.href && pending.day === date ? {...pending.parts} : {};
    for (const [key,read] of writers) parts[key] = read();
    const snapshot: Checkpoint = {entry, url:location.href, day:date, parts};
    sessionStorage.setItem(storageKey,JSON.stringify(snapshot));
  } catch { /* Quota or privacy mode may prevent recovery after document eviction. */ }
}
// A browser can discard a background renderer without delivering a final event.
// Save the settled interaction on the next task, coalescing related DOM events.
let scheduled:ReturnType<typeof setTimeout>|undefined;
function afterInteraction(event:Event) {
  if (!event.isTrusted || scheduled!==undefined) return;
  scheduled=setTimeout(()=>{scheduled=undefined;checkpoint()},0);
}
for (const type of ['input','change','click','close']) document.addEventListener(type,afterInteraction,true);
window.addEventListener('dashboard:navigation',identifyEntry);
window.addEventListener('hashchange',identifyEntry);
document.addEventListener('visibilitychange', () => { if (document.hidden) checkpoint(); });
document.addEventListener('freeze', checkpoint);
window.addEventListener('pagehide', checkpoint);

export function captureOnBackground(key:string, read:()=>unknown) {
  writers.set(key,read);
  return () => { if (writers.get(key) === read) writers.delete(key); };
}
// Dated drafts may only be restored to the day a new document will actually open.
export function captureToday(key:string, read:()=>unknown) {
  return captureOnBackground(key, () => day() === zagrebToday() ? read() : null);
}
export function takeCheckpoint<T>(key:string):T | undefined {
  if (!pending || pending.url !== location.href || pending.entry !== history.state?.gpsEntry) return;
  const value = pending.parts[key] as T | undefined;
  delete pending.parts[key];
  return value;
}

export function takeToday<T>(key:string):T | undefined {
  if (!pending || pending.day !== zagrebToday() || pending.day !== day()) return;
  return takeCheckpoint<T>(key);
}

export { checkpoint as checkpointTab };
