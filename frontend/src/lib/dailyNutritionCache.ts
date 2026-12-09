// Daily reads share a bounded in-memory cache. Only invalidation keys cross tabs.
type Slot = { value?: unknown; expires: number; pending?: Promise<unknown>; signal?: AbortSignal };
const entries = new Map<string, Slot>();
const notification = 'nutrition-daily-change-v1';
const capacity = 65; // A profile plus a diary and energy for 32 dates.
let revision = 0;
export const dailyRevision = () => revision;

function put(key: string, slot: Slot) {
  entries.delete(key);
  entries.set(key, slot);
  if (entries.size > capacity) entries.delete(entries.keys().next().value!);
}

export function freshDaily<T>(key: string): T | undefined {
  const prior = entries.get(key);
  return prior && prior.expires > Date.now() ? prior.value as T : undefined;
}

export async function dailyRead<T>(key: string, signal: AbortSignal, read: () => Promise<T>,
  valid: (value: T) => boolean, ttl = 60_000): Promise<T> {
  const prior = entries.get(key);
  if (prior && prior.expires > Date.now()) return prior.value as T;
  if (prior?.pending && !prior.signal?.aborted) return prior.pending as Promise<T>;
  const slot: Slot = { expires: 0, signal };
  put(key, slot);
  try {
    slot.pending = read();
    const value = await slot.pending as T;
    signal.throwIfAborted();
    if (entries.get(key) !== slot) return dailyRead(key, signal, read, valid, ttl);
    if (valid(value)) put(key, { value, expires: Date.now() + ttl });
    return value;
  } finally {
    if (entries.get(key) === slot) entries.delete(key);
  }
}

function clear(key: string) {
  revision++;
  if (key === '*') entries.clear();
  else if (key === 'profile') {
    for (const k of entries.keys()) if (k === 'profile' || k.startsWith('diary:')) entries.delete(k);
  } else if (key === 'diary:*') {
    for (const k of entries.keys()) if (k.startsWith('diary:')) entries.delete(k);
  } else entries.delete(key);
}

export function forgetDailyReads() { clear('*'); }

export function changedNutrition(key: string, updatedDiary?: unknown) {
  clear(key);
  if (updatedDiary) put(key, { value: updatedDiary, expires: Date.now() + 60_000 });
  try {
    localStorage.setItem(notification, JSON.stringify({ key, nonce: crypto.randomUUID() }));
  } catch { /* Reads still expire when browser storage is disabled. */ }
}

export function onRemoteNutritionChange(reload: (key:string)=>void) {
  function receive(event: StorageEvent) {
    if (event.key !== notification || !event.newValue) return;
    let key;
    try { key = JSON.parse(event.newValue).key; } catch { return; }
    if (typeof key !== 'string' || !/^(?:profile|diary:(?:\*|\d{4}-\d{2}-\d{2}))$/.test(key)) return;
    clear(key);
    reload(key);
  }
  window.addEventListener('storage', receive);
  return () => window.removeEventListener('storage', receive);
}
