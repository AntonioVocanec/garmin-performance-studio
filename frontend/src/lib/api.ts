import type {RaceHistory} from './raceHistory';
import {changedNutrition, dailyRead, dailyRevision, sourceCycleCompleted} from './dailyNutritionCache';
import {observeTool, readTool, toolHeaders} from './toolFreshness';
import type { Point as EconomyPoint } from '../economy/model';
const localDateFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Zagreb", year: "numeric", month: "2-digit", day: "2-digit",
});
export const zagrebToday = () => localDateFormat.format(new Date());

export interface DashboardSource {
  ok: boolean;
  configured?: boolean;
  partial?: boolean;
  freshness?: string;
  pending?: boolean;
  status?: number | null;
  count?: number;
  message?: string;
  fetchedAt?: string | null;
  cacheHit?: boolean;
  cacheAgeSeconds?: number | null;
}

export interface DashboardPayload {
  ok: true;
  date: string;
  generatedAt: string;
  continuation?: string | null;
  continuationDeferred?: boolean;
  range?: { start?: string; end?: string; activityStart?: string };
  sources?: Record<string, DashboardSource>;
  normalized: Record<string, unknown>;
  settings?: Record<string, unknown>;
}

export interface JournalEntry {
  date: string;
  rpe: number | null;
  fatigue: number | null;
  soreness: number | null;
  mood: number | null;
  notes: string;
  updatedAt?: string;
}

export interface JournalResponse {
  ok: true;
  date: string;
  entry: JournalEntry | null;
  history: JournalEntry[];
  events: LifeEvent[];
  eventHistory?: LifeEvent[];
}

export interface BloodLabResult {
  testName: string;
  category: string;
  valueText: string;
  numericValue: number | null;
  unit: string | null;
  referenceRange: string | null;
  labFlag: string | null;
  interpretation: string;
  confidence: "high" | "medium" | "low";
  pageNumber: number | null;
  needsReview: boolean;
  sourceDocument?: number | null;
  reportDate?: string | null;
  laboratory?: string | null;
  userVerified?: boolean;
  userVerifiedAt?: string | null;
  interpretationStale?: boolean;
  correctionHistory?: Array<Record<string, unknown>>;
  rowRevision?: number;
}

export interface BloodLabDocument {
  documentNumber: number;
  reportDate: string | null;
  laboratory: string | null;
  note: string;
}

export interface BloodLabAnalysis {
  reportDate: string | null;
  laboratory: string | null;
  overview: string;
  documents?: BloodLabDocument[];
  results: BloodLabResult[];
  questionsForClinician: string[];
  explicitAlerts: string[];
  limitations: string;
  overviewStale?: boolean;
}

export interface SavedBloodLabReport {
  id: string;
  analysis: BloodLabAnalysis;
  createdAt: string;
  revision?: string;
}

export interface BloodLabReportsResponse {
  ok: true;
  aiConfigured: boolean;
  model: string | null;
  aiStatus?: { configured: boolean; state: string; checkedAt: string | null; message: string | null };
  reports: SavedBloodLabReport[];
}

export interface LifeEvent {
  id: string;
  date: string;
  time: string | null;
  category: string;
  impact: number;
  note: string;
  createdAt: string;
}

export type JournalInput = Pick<JournalEntry, "date"> &
  Partial<Omit<JournalEntry, "date" | "updatedAt">> & {expectedUpdatedAt?:string | null};

export class DashboardApiError extends Error {
  constructor(message: string, readonly status?: number, readonly details?: unknown) {
    super(message);
    this.name = "DashboardApiError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

let analysisRevision = 0;
// Only these concurrent, read-only projections can share a response. An explicit
// retry, a write or an invalidation separates the readers on either side of it.
const shareable = /^\/api\/(?:activities\/[^/?]+\/conditions$|analytics\/(?:health|run-review|activity-review\/[^/?]+)\?)/;
export function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  if ((init?.method ?? "GET") !== "GET" || /[?&](?:force|retry|continuation)=/.test(url)) {
    return fetchJson<T>(url, init).finally(() => { analysisRevision++; });
  }
  if (shareable.test(url) && (!init?.cache || init.cache === "no-store") &&
      Object.keys(init ?? {}).every(k => k === "signal" || k === "method" || k === "cache")) {
    return dailyRead("analytics", init?.signal ?? new AbortController().signal,
      signal => fetchJson<T>(url, {...init, signal}), () => false, 0, false,
      `${analysisRevision}:${dailyRevision()}:${url}`);
  }
  return fetchJson<T>(url, init);
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  let payload: unknown;
  let tool: ReturnType<typeof readTool>;
  const deadline = (init?.method ?? "GET") === "GET" ? new AbortController() : null;
  const signal = deadline && init?.signal
    ? AbortSignal.any([init.signal, deadline.signal])
    : deadline?.signal ?? init?.signal;
  // Release the deadline as soon as the response body settles, including failed reads.
  const timer = deadline ? setTimeout(() => deadline.abort(new DOMException("Timeout", "TimeoutError")), 45_000) : undefined;
  try {
    try {
      tool = deadline && typeof document !== 'undefined' ? readTool(url, zagrebToday) : undefined;
      const headers = tool ? toolHeaders(tool,init?.headers) : undefined;
      response = await fetch(url, { cache: "no-store", ...init, signal, ...(headers ? {headers} : {}) });

    } catch (error) {
      if (error instanceof DOMException && error.name === "TimeoutError") throw new DashboardApiError("Isteklo je vrijeme učitavanja. Pokušaj ponovno.");
      if (error instanceof DOMException && error.name === "AbortError") throw error;
      throw new DashboardApiError("Dashboard nije dostupan. Provjeri vezu i pokušaj ponovno.");
    }

    try {
      payload = await response.json();
    } catch (error) {
      if (error instanceof DOMException && error.name === "TimeoutError") throw new DashboardApiError("Isteklo je vrijeme ucitavanja. Pokusaj ponovno.");
      if (error instanceof DOMException && error.name === "AbortError") throw error;
      throw new DashboardApiError(`Dashboard je vratio neispravan odgovor (${response.status}).`, response.status);
    }
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }

  if (!response.ok || !isRecord(payload) || payload.ok !== true) {
    const message = isRecord(payload) && typeof payload.error === "string"
      ? payload.error
      : `Zahtjev nije uspio (${response.status}).`;
    throw new DashboardApiError(message, response.status, isRecord(payload) ? payload.details : undefined);
  }
  if (tool) observeTool(tool,url,response);
  if (init?.method && init.method !== 'GET' && /^\/api\/(?:journal|activities\/[^/]+\/rpe)(?:\/|$)/.test(url)) {
    changedNutrition('dashboard:*');
  }
  return payload as T;
}

export function hasGarminSources(data: DashboardPayload) {
  return Object.entries(data.sources ?? {}).some(([name, source]) =>
    !name.startsWith('runna') && source.configured !== false && source.ok);
}

export interface SourceRefreshStatus {
  ok: true;
  enabled: boolean;
  pending: boolean;
  running: boolean;
  completedCycles: number;
  registered: number;
  state: string;
  accepted?: boolean;
}

// Both explicit refresh buttons join the same admission and its status checks.
// Navigation and the minute clock must never call this POST.
let requested: Promise<SourceRefreshStatus> | undefined;
export function refreshSources(): Promise<SourceRefreshStatus> {
  if(requested)return requested;
  window.dispatchEvent(new Event('studio:source-refresh-request'));
  return requested=runRefresh().catch(error=>{
    window.dispatchEvent(new Event('studio:source-refresh-unavailable'));
    throw error;
  }).finally(() => {
    requested = undefined;
    window.dispatchEvent(new Event('studio:source-refresh-finished'));
  });
}

async function runRefresh(): Promise<SourceRefreshStatus> {
  let status = await requestJson<SourceRefreshStatus>('/api/source-refresh', {
    method:'POST', headers:{'Content-Type':'application/json'}, body:'{}', signal:AbortSignal.timeout(10_000)
  });
  window.dispatchEvent(new CustomEvent('studio:source-refresh-status',{detail:status}));
  const initial = status;
  const deadline = performance.now() + 20 * 60_000;
  while (status.enabled && (status.pending || status.running) && performance.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 5_000));
    status = await requestJson('/api/source-refresh', {signal:AbortSignal.timeout(10_000)});
    window.dispatchEvent(new CustomEvent('studio:source-refresh-status',{detail:status}));
  }
  // A declined idle request (cooldown or maintenance) reports the previous
  // counter too. Never advertise it as a new cycle in other windows.
  const previous = initial.pending || initial.running || initial.accepted === false ? initial.completedCycles : 0;
  if (status.enabled && !status.pending && !status.running && status.completedCycles > previous) {
    sourceCycleCompleted(zagrebToday());
  }
  // Only an initially disabled registry may use the legacy force fallback.
  return initial;
}
export function getDashboard(date: string, force = false, signal?: AbortSignal, continuation?: string, recover = false): Promise<DashboardPayload> {
  const query = new URLSearchParams({ date });
  if (continuation) query.set("continuation", continuation);
  else if (force) query.set("force", "1");
  const key = 'dashboard:' + date;
  return dailyRead(key, signal ?? new AbortController().signal, async shared => {
    const data = await requestJson<DashboardPayload>(`/api/dashboard?${query}`, {signal: shared});
    if (!data?.normalized || typeof data.normalized !== 'object' || Array.isArray(data.normalized)) {
      throw new DashboardApiError('Nedostaju podaci dnevnog pregleda. Pokušaj ponovno.');
    }
    if (data.date !== date) throw new DashboardApiError('Datum odgovora ne odgovara odabranom danu.');
    return data;
  }, data => hasGarminSources(data) && !data.continuation && !data.continuationDeferred,
    data => Object.values(data.sources ?? {}).some(source => source.status === 429 || (source.status ?? 0) >= 500) ? 5_000 : 60_000, force || !!continuation || recover,
    continuation ? 'continuation:'+continuation : force ? 'force' : 'normal');
}

export function getSkinTemperature(date: string, force = false, signal?: AbortSignal): Promise<{
  ok: true;
  partial: boolean;
  message: string | null;
  data: {
    date: string;
    periodStart: string;
    periodEnd: string;
    currentDeviationC: number | null;
    meanDeviationC: number | null;
    medianDeviationC: number | null;
    nightsAvailable: number;
    nightsExpected: number;
    calibrationDays: number | null;
    calibrationStatus: string | null;
    history: Array<{ date: string; deviationC: number | null; calibrationDays: number | null }>;
  };
}> {
  const query = new URLSearchParams({ date });
  if (force) query.set("force", "1");
  return requestJson(`/api/skin-temperature?${query}`, { signal });
}

export function getGarminProfile(date: string, force = false, signal?: AbortSignal): Promise<{
  ok: true;
  representationScope?: string;
  partial: boolean;
  message: string | null;
  data: {
    date: string;
    gear: { items: Array<Record<string, unknown>>; count: number; activeCount: number; retiredCount: number; available: boolean };
    racePredictionsHistory?: RaceHistory | null;
    racePredictions: { date: string | null; predictions: Array<{ label: string; timeSeconds: number }> } | null;
    runningEconomy: (EconomyPoint & { history: EconomyPoint[] }) | null;
    runningEconomyUnavailable?: boolean;
    ecg: { readings: Array<Record<string, unknown>>; latest: Record<string, unknown> | null; waveform: { samples: Array<number | null>; sampleIndices?: number[]; sampleRate: number | null; sampleStride: number; sampleCount: number; durationSeconds: number | null } | null };
    personalRecords: Array<Record<string, unknown>>;
    personalRecordsUnavailable?: boolean;
    bodyComposition: { latest: Record<string, unknown> | null; previous: Record<string, unknown> | null; changeKg: number | null; sampleCount: number; history: Array<{ date: string; weightKg: number | null }> };
  };
}> {
  const query = new URLSearchParams({ date });
  if (force) query.set("force", "1");
  return requestJson(`/api/garmin-profile?${query}`, { signal });
}

export function getEcgDetail(ecgId: string, force = false, signal?: AbortSignal): Promise<{
  ok: true;
  representationScope?: string;
  data: {
    reading: Record<string, unknown>;
    waveform: { date: string | null; samples: Array<number | null>; sampleIndices?: number[]; sampleRate: number | null; sampleStride: number; sampleCount: number; durationSeconds: number | null } | null;
  };
}> {
  const query = new URLSearchParams();
  if (force) query.set("force", "1");
  const suffix = query.size ? `?${query}` : "";
  return requestJson(`/api/ecg/${encodeURIComponent(ecgId)}${suffix}`, { signal });
}

export function getActivityDetails(activityId: string, force = false, signal?: AbortSignal): Promise<{
  ok: true;
  representationScope?:string | null;
  activity: Record<string, unknown>;
  detail: Record<string, unknown>;
  localRpe: ActivityRpeEntry | null;
  message: string | null;
}> {
  const query = new URLSearchParams();
  if (force) query.set("force", "1");
  const suffix = query.size ? `?${query}` : "";
  return requestJson(`/api/activities/${encodeURIComponent(activityId)}${suffix}`, { signal });
}

export function getJournal(date: string, signal?: AbortSignal): Promise<JournalResponse> {
  const query = new URLSearchParams({ date });
  return requestJson<JournalResponse>(`/api/journal?${query}`, { signal });
}

export function saveJournal(entry: JournalInput): Promise<JournalResponse> {
  return requestJson<JournalResponse>("/api/journal", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(entry),
  });
}

export function saveLifeEvent(event: Omit<LifeEvent, "id" | "createdAt">): Promise<JournalResponse> {
  return requestJson<JournalResponse>("/api/journal/events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(event),
  });
}

export function deleteLifeEvent(id: string): Promise<{ ok: true }> {
  return requestJson(`/api/journal/events/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export async function getBloodLabReports(signal?: AbortSignal): Promise<BloodLabReportsResponse> {
  const payload = await requestJson<BloodLabReportsResponse>("/api/lab-reports", { signal });
  // A successful HTTP/JSON envelope alone does not identify a complete Lab archive.
  // Never send an unrelated, partial or unusable response to archive reconciliation.
  if (typeof payload.aiConfigured !== "boolean" || !Array.isArray(payload.reports)
      || !payload.reports.every(row => isRecord(row) && typeof row.id === "string" && row.id.trim() !== ""
        && (row.revision === undefined || (typeof row.revision === "string" && /^[a-f0-9]{64}$/.test(row.revision)))
        && isRecord(row.analysis) && Array.isArray(row.analysis.results) && row.analysis.results.every(isRecord))
      || new Set(payload.reports.map(row => row.id)).size !== payload.reports.length) {
    throw new DashboardApiError("Odgovor arhive nalaza nije potpun. Pokusaj ponovno.");
  }
  return payload;
}

export async function analyzeBloodLabPdfs(files: readonly File[], signal?: AbortSignal): Promise<{
  ok: true;
  analysis: BloodLabAnalysis;
  model: string;
}> {
  const documents = await Promise.all(files.map((file) => new Promise<{ data: string }>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ data: String(reader.result).split(",", 2)[1] });
    reader.onerror = () => reject(new Error("PDF nije moguće pročitati. Ponovno odaberi datoteku."));
    reader.onabort = () => reject(new Error("Čitanje PDF-a je prekinuto."));
    reader.readAsDataURL(file);
  })));
  return requestJson("/api/lab-reports/analyze", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Health-Analysis-Consent": "true" },
    body: JSON.stringify({ files: documents }),
    signal,
  });
}

// A generic successful envelope does not acknowledge the user's own report.
export const labArchiveRevisionKey = 'gps:lab-archive-revision';
export function readLabRevision() {
  try { return localStorage.getItem(labArchiveRevisionKey); }
  catch { return undefined; } // Local storage can be disabled.
}
function broadcastLabRevision() {
  // Only an opaque revision crosses tabs, never filenames, IDs, dates or results.
  try { localStorage.setItem(labArchiveRevisionKey, crypto.randomUUID()); } catch { /* explicit refresh still works */ }
}
function validLabReceipt(report: unknown, id: string): report is SavedBloodLabReport {
  return isRecord(report) && report.id === id && isRecord(report.analysis)
    && (report.revision === undefined || (typeof report.revision === "string" && /^[a-f0-9]{64}$/.test(report.revision)))
    && Array.isArray(report.analysis.results) && report.analysis.results.every(row =>
      isRecord(row) && typeof row.testName === "string" && typeof row.valueText === "string");
}
export async function saveBloodLabReport(analysis: BloodLabAnalysis, operationId: string): Promise<{
  ok: true;
  report: SavedBloodLabReport;
}> {
  const receipt = await requestJson<{ ok: true; report: SavedBloodLabReport }>("/api/lab-reports", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Studio-Save-Operation": operationId },
    body: JSON.stringify(analysis),
  });
  if (!validLabReceipt(receipt.report, operationId) || receipt.report.analysis.results.length !== analysis.results.length)
    throw new DashboardApiError("Odgovor nije potvrdio spremanje ovog nalaza. Provjerena polja su sačuvana za ponovni pokušaj.");
  broadcastLabRevision();
  return receipt;
}

export async function correctBloodLabResult(reportId: string, resultIndex: number, changes: Record<string, unknown>): Promise<{
  ok: true;
  report: SavedBloodLabReport;
}> {
  const receipt = await requestJson<{ ok: true; report: SavedBloodLabReport }>(`/api/lab-reports/${encodeURIComponent(reportId)}/results/${resultIndex}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(changes),
  });
  if (!validLabReceipt(receipt.report, reportId) || !receipt.report.analysis.results[resultIndex])
    throw new DashboardApiError("Odgovor nije potvrdio spremanje ove stavke nalaza. Provjeri stanje u arhivi.");
  broadcastLabRevision();
  return receipt;
}

export async function deleteBloodLabReport(id: string, revision?: string): Promise<{ ok: true }> {
  const receipt = await requestJson<{ok:true}>(`/api/lab-reports/${encodeURIComponent(id)}`, {
    method: "DELETE",
    // The version identifies an exact visible snapshot, never a later archive read.
    headers: revision === undefined ? undefined : { "X-Studio-Report-Revision": revision },
  });
  broadcastLabRevision();
  return receipt;
}

export interface ActivityRpeEntry {
  rpe: number;
  note: string;
  updatedAt: string;
}

export function saveActivityRpe(activityId: string, entry: {
  rpe: number | null; note: string; expectedRpe?:number|null; expectedNote?:string; expectedDate?:string
}): Promise<{
  ok: true;
  activityId: string;
  date: string;
  activityName: string;
  entry: ActivityRpeEntry | null;
}> {
  return requestJson(`/api/activities/${encodeURIComponent(activityId)}/rpe`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(entry),
  });
}
