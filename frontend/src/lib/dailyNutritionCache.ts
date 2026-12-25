// Snapshots are keyed by resource and local date. Only invalidation keys cross tabs.
type Flight = { controller: AbortController; result: Promise<unknown>; readers: number };
type Slot = { value?: unknown; expires: number; elapsedExpires?: number; flights?: Map<string, Flight>; latest?: Flight; invalidated?: boolean };
const entries = new Map<string, Slot>();
const notification = 'nutrition-daily-change-v1';
const capacity = 72;
let revision = 0;
export const dailyRevision = () => revision;

function put(key: string, slot: Slot) {
  entries.delete(key);
  entries.set(key, slot);
  trim();
}

function trim() {
  if (entries.size <= capacity) return;
  for (const [key, entry] of entries) {
    if (!entry.flights?.size) entries.delete(key);
    if (entries.size <= capacity) break;
  }
}

// Wall time covers system sleep; monotonic time prevents a backward clock correction
// from keeping an old diary or dashboard response fresh after the allowed duration.
function expiry(ttl: number) {
  return {expires: Date.now() + ttl, elapsedExpires: performance.now() + ttl};
}
function live(slot: Slot, grace = 0) {
  return slot.expires + grace > Date.now() && (slot.elapsedExpires ?? 0) + grace > performance.now();
}

export function freshDaily<T>(key: string): T | undefined {
  const prior = entries.get(key);
  return prior && live(prior) ? prior.value as T : undefined;
}

export function previousDaily<T>(key: string, maxStale: number): T | undefined {
  const prior = entries.get(key);
  return prior && live(prior, maxStale) ? prior.value as T : undefined;
}

function subscribe<T>(flight: Flight, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted();
  flight.readers++;
  let abort: () => void;
  return new Promise<T>((resolve, reject) => {
    abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, {once: true});
    flight.result.then(value => resolve(value as T), reject);
  }).finally(() => {
    signal.removeEventListener('abort', abort);
    if (--flight.readers === 0) flight.controller.abort();
  });
}

export async function dailyRead<T>(key: string, signal: AbortSignal, read: (shared: AbortSignal) => Promise<T>,
  valid: (value: T) => boolean, ttl: number | ((value: T) => number) = 60_000, force = false,
  channel = force ? 'force' : 'normal'): Promise<T> {
  signal.throwIfAborted();
  const slot = entries.get(key) ?? {expires: 0};
  if (!force && live(slot)) return slot.value as T;
  const flights = slot.flights ??= new Map();
  let flight = flights.get(channel);
  if (!flight || flight.controller.signal.aborted) {
    const controller = new AbortController();
    const current: Flight = {
      controller, readers: 0,
      result: Promise.resolve().then(() => read(controller.signal)).then(value => {
        controller.signal.throwIfAborted();
        if (!slot.invalidated && entries.get(key) === slot && slot.latest === current && valid(value)) {
          slot.value = value;
          Object.assign(slot, expiry(typeof ttl === 'number' ? ttl : ttl(value)));
        }
        return value;
      }).finally(() => {
        if (slot.latest === current) delete slot.latest;
        if (flights.get(channel) === current) flights.delete(channel);
        if (!flights.size && entries.get(key) === slot && slot.value === undefined) entries.delete(key);
        trim();
      }),
    };
    flight = current;
    slot.latest = current;
    flights.set(channel, current);
    put(key, slot);
  }
  try {
    const value = await subscribe<T>(flight, signal);
    signal.throwIfAborted();
    if (!slot.invalidated) return value;
  } catch (error) {
    if (!slot.invalidated || signal.aborted) throw error;
  }
  return dailyRead(key, signal, read, valid, ttl, force, channel);
}

function clear(key: string) {
  revision++;
  const day = key.startsWith('source:') ? key.slice(7) : null;
  for (const [k, entry] of entries) {
    if (k === key || key === '*' || (key === 'profile' || key === 'diary:*') && k.startsWith('diary:') ||
        day && (k === 'dashboard:'+day || k === 'diary:'+day || k === 'energy:'+day || k === 'energy-trends:'+day) ||
        key === 'dashboard:*' && k.startsWith('dashboard:')) {
      entry.invalidated = true;
      entries.delete(k);
    }
  }
}

export function forgetDailyReads() { clear('*'); }
export function forgetDaily(key: string) { clear(key); }

export function changedNutrition(key: string, updatedDiary?: unknown) {
  const target = key === 'diary:*' && updatedDiary ? 'diary:' + (updatedDiary as {date:string}).date : key;
  const pendingRead = updatedDiary ? entries.get(target)?.flights?.get('normal') : undefined;
  clear(key);
  if (updatedDiary) {
    put(target, { value: updatedDiary, ...expiry(60_000) });
    // The full write receipt replaces only this day's ordinary read, never a forced refresh.
    pendingRead?.controller.abort();
  }
  try {
    localStorage.setItem(notification, JSON.stringify({ key, nonce: crypto.randomUUID() }));
  } catch { /* Reads still expire when browser storage is disabled. */ }
}

const changeListeners = new Set<(key:string)=>void>();
// Only the invalidation key crosses tabs. A refresh can complete after the
// user has already switched to a different area in the initiating document.
export function sourceCycleCompleted(day: string) {
  const key = 'source:' + day;
  changedNutrition(key);
  for (const listener of changeListeners) listener(key);
}
// Passive version checks are local to the visible tool. A second tab
// observes its own revision, without rebroadcasting an invalidation loop.
export function localSourceChanged(day: string, nutrition: boolean) {
  const key = 'source:' + day;
  clear(nutrition ? key : 'dashboard:' + day);
  for (const listener of changeListeners) listener(key);
}
function receiveChange(event: StorageEvent) {
  if (event.key !== notification || !event.newValue) return;
  let key;
  try { key = JSON.parse(event.newValue).key; } catch { return; }
  if (typeof key !== 'string' || !/^(?:profile|(?:diary|dashboard):\*|(?:diary|dashboard|source):\d{4}-\d{2}-\d{2})$/.test(key)) return;
  clear(key);
  for (const listener of changeListeners) listener(key);
}

export function onRemoteNutritionChange(reload: (key:string)=>void) {
  if (!changeListeners.size) window.addEventListener('storage', receiveChange);
  changeListeners.add(reload);
  return () => {
    changeListeners.delete(reload);
    if (!changeListeners.size) window.removeEventListener('storage', receiveChange);
  };
}
