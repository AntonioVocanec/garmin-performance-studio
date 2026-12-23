import { zagrebToday, type DashboardPayload, type DashboardSource } from './api';

type Row = Record<string, unknown>;
type SkinReading = {date: string; currentDeviationC?: number | null; partial?: boolean};
export type OverviewCoverage = 'available' | 'partial' | 'stale' | 'missing';
type Source = Pick<Partial<DashboardSource>, 'ok' | 'partial' | 'count'> & {freshness?: unknown};

const row = (value: unknown): Row =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Row : {};
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const isoDay = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const measured = (value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER) =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : null;
const positive = (value: unknown, max?: number) => measured(value, Number.MIN_VALUE, max);
const zagrebDate = new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/Zagreb', dateStyle: 'short'});

function quality(source?: Source): OverviewCoverage {
  if (source?.ok === false || source?.count === 0 || source?.freshness === 'unavailable') return 'missing';
  if (source?.freshness === 'stale') return 'stale';
  return source?.partial || source?.freshness === 'partial' ? 'partial' : 'available';
}

function curve(history: Row, day: string) {
  if (history.date !== day) return [];
  return list(history.points).flatMap(item => {
    const {time, level, timestamp} = row(item);
    if (typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return [];
    if (timestamp != null && (typeof timestamp !== 'number' || measured(timestamp, 0, 8.64e15) == null ||
        zagrebDate.format(timestamp) !== day)) return [];
    const sample = measured(level, 0, 100);
    return sample == null ? [] : [{time, level:sample}];
  });
}

/** Garmin's configured running thresholds are current settings, not dated measurements.
 * The dashboard supplies measured zone durations separately so a missing zone is not a zero. */
function runningZones(n: Row, day: string, today: string, sources: Record<string, DashboardSource>,
                      coverage: Record<string, OverviewCoverage>) {
  const profile = quality(sources.heartRateZones);
  const floors = day === today && profile !== 'missing' ? list(row(n.heartRateZones).floors) : [];
  const activities = quality(sources.activities);
  const weekly = row(n.overviewZones);
  const legacy = list(row(n.training).heartRateZones7d).map(row);
  const canUseLegacy = n.overviewZones == null && legacy.some(z => positive(z.seconds) != null);
  const entries = weekly.date === day && activities !== 'missing' ? list(weekly.zones).map(row) : [];
  let dayPartial = false, weekPartial = false;
  const zones = Array.from({length:5}, (_, i) => {
    const zone = i + 1;
    const data = entries.find(z => z.zone === zone);
    const fallback = canUseLegacy && activities !== 'missing' ? legacy.find(z => z.zone === zone) : null;
    const seconds = measured(data?.seconds, 0, 7 * 86400) ?? positive(fallback?.seconds, 7 * 86400);
    const daySeconds = measured(data?.daySeconds, 0, 86400);
    if (data?.dayCovered !== weekly.dayRuns || daySeconds == null) dayPartial = true;
    if (data?.covered !== weekly.runs || seconds == null || fallback) weekPartial = true;
    return {zone, floor:positive(floors[i]), seconds, daySeconds};
  });
  const state = (key: 'daySeconds' | 'seconds' | 'floor', source: OverviewCoverage, partial: boolean) =>
    !zones.some(z => z[key] != null) ? 'missing' : partial && source === 'available' ? 'partial' : source;
  coverage.zoneFloors = state('floor', profile, zones.some(z => z.floor == null));
  coverage.zoneSeconds7d = state('seconds', activities, weekPartial);
  coverage.zoneSeconds = state('daySeconds', activities, dayPartial);
  return zones;
}

/** Build the Overview from a single dashboard response, plus the independently dated
 * skin reading. Never reuse the preceding day's dashboard while a new one is loading. */
export function overviewHealth(day: string, payload: DashboardPayload | null | undefined,
                               skin?: SkinReading | null, today = zagrebToday()) {
  const eligible = isoDay(day) && day <= today;
  const data = eligible && payload?.ok && payload.date === day ? payload : null;
  const n = data?.normalized ?? {};
  const sources = data?.sources ?? {};
  const coverage: Record<string, OverviewCoverage> = {};
  // Recovery is assembled server-side for payload.date. Some earlier daily summaries
  // also lack an explicit date. An explicit conflicting date always disqualifies a row.
  function selected(value: unknown) {
    const r = row(value);
    return r.date == null || r.date === day ? r : {};
  }
  const recovery = selected(n.recovery);
  const daily = selected(n.dailySummary);
  const sleep = row(n.sleep);
  const night = sleep.date === day ? sleep : {};
  const datedHistory = list(sleep.history).map(row).find(r => r.date === day);
  const from = (key: string, value: number | null, source?: Source) => {
    const status = coverage[key] = value == null ? 'missing' : quality(source);
    return status === 'missing' ? null : value;
  };
  const sleepTime = (key: string) => from(key, measured(night[key], 0, 86400), sources.sleep);
  const historyTime = (key: string) =>
    sleepTime(key) ?? from(key, measured(datedHistory?.[key], 0, 86400), sources.sleepHistory);
  // These recovery fields mirror the daily summary and only belong to that same day.
  const mirrored = (key: string, alias = key) => daily[key] ??
    (row(n.dailySummary).date == null || row(n.dailySummary).date === day ? recovery[alias] : null);
  const history = row(recovery.bodyBatteryHistory);
  const batterySource = history.latestSource === 'bodyBatteryIntraday' ? sources.bodyBatteryIntraday : sources.bodyBattery;
  const batteryEvidence = {...batterySource, freshness:history.freshness ?? row(batterySource).freshness};
  const batteryPoints = quality(batteryEvidence) === 'missing' ? [] : curve(history, day);
  coverage.batteryPoints = batteryPoints.length ? quality(batteryEvidence) : 'missing';
  const battery = batteryPoints.at(-1)?.level ?? (recovery.bodyBatteryHistory == null
    ? measured(recovery.bodyBattery, 0, 100) : null);
  const vo2 = row(selected(n.garminTraining).vo2Max);
  const vo2Date = isoDay(vo2.date) && vo2.date <= day ? vo2.date : null;
  const vo2Max = from('vo2Max', vo2Date ? positive(vo2.watchValue) ?? positive(vo2.value) : null, sources.garminTraining);
  const summary=row(n.overviewZones);
  // An empty, successfully completed activity list proves there were no runs.
  // It still cannot supply durations, and a partial or stale empty list proves nothing.
  const activitySource=sources.activities;
  const zoneCount=(field:string)=>{
    const count=measured(summary[field]);
    if(summary.date!==day||activitySource?.ok!==true||activitySource.pending)return null;
    if(count===0&&activitySource.count===0&&!activitySource.partial&&
        (activitySource.freshness==null||activitySource.freshness==='fresh'))return 0;
    return quality(activitySource)==='available'?count:null;
  };
  return {
    zoneDayRuns:zoneCount('dayRuns'),zoneWeekRuns:zoneCount('runs'),
    totalSeconds: historyTime('totalSeconds'),
    deepSeconds: sleepTime('deepSeconds'),
    remSeconds: sleepTime('remSeconds'),
    lightSeconds: sleepTime('lightSeconds'),
    awakeSeconds: sleepTime('awakeSeconds'),
    napSeconds: historyTime('napSeconds'),
    sleepScore: from('sleepScore', measured(night.score, 0, 100), sources.sleep) ??
      from('sleepScore', measured(datedHistory?.score, 0, 100), sources.sleepHistory),
    sleepHeartRate: from('sleepHeartRate', positive(night.averageHeartRate), sources.sleep),
    sleepRespiration: from('sleepRespiration', positive(night.averageRespiration), sources.sleep),
    sleepSpO2: from('sleepSpO2', positive(night.averageSpO2, 100), sources.sleep),
    dailyRespiration: from('dailyRespiration', positive(mirrored('dayRespiration', 'dailyRespiration')), sources.dailySummaries),
    dailySpO2: from('dailySpO2', positive(mirrored('daySpO2', 'dailySpO2'), 100), sources.dailySummaries),
    minHeartRate: from('minHeartRate', positive(mirrored('minHeartRate')), sources.dailySummaries),
    maxHeartRate: from('maxHeartRate', positive(mirrored('maxHeartRate')), sources.dailySummaries),
    restingHeartRate: from('restingHeartRate', positive(recovery.restingHeartRate), sources.heartRate) ??
      from('restingHeartRate', positive(daily.summaryRestingHeartRate), sources.dailySummaries),
    hrvLastNight: from('hrvLastNight', positive(recovery.hrvLastNight), sources.hrv),
    stressLevel: from('stressLevel', measured(recovery.stressLevel, 0, 100), sources.stress),
    restStressSeconds: from('restStressSeconds', measured(recovery.restStressSeconds, 0, 86400), sources.stress),
    hydrationMl: from('hydrationMl', measured(mirrored('hydrationMl')), sources.dailySummaries),
    hydrationGoalMl: from('hydrationGoalMl', positive(mirrored('hydrationGoalMl')), sources.dailySummaries),
    floorsAscended: from('floorsAscended', measured(mirrored('floorsAscended')), sources.dailySummaries),
    floorsDescended: from('floorsDescended', measured(daily.floorsDescended), sources.dailySummaries),
    bodyBattery: from('bodyBattery', battery, batteryEvidence) ??
      from('bodyBattery', measured(daily.bodyBatteryLatest, 0, 100), sources.dailySummaries),
    bodyBatteryCharged: from('bodyBatteryCharged', measured(recovery.bodyBatteryCharged), sources.bodyBattery),
    bodyBatteryDrained: from('bodyBatteryDrained', measured(recovery.bodyBatteryDrained), sources.bodyBattery),
    batteryPoints,
    skinDeviationC: from('skinDeviationC', eligible && skin?.date === day
      ? measured(skin.currentDeviationC, -Number.MAX_SAFE_INTEGER) : null, skin ?? undefined),
    vo2Max,
    vo2Date: vo2Max == null ? null : vo2Date,
    zones: runningZones(n, day, today, sources, coverage),
    coverage,
  };
}

export type OverviewHealth = ReturnType<typeof overviewHealth>;
