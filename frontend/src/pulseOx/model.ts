export type Point = {
  date: string;
  hour?: number;
  spo2: number | null;
  elevation: number | null;
  zone?: string;
  samples?: [number, number][];
  sampleCount?: number;
  calculated?: boolean;
};

export type Profile = {
  date: string;
  hours: Point[];
  average: number | null;
  through?: string;
  latest?: {value: number; time: string};
};

export type Series = {
  end: string;
  days: Point[];
  hours: Point[];
  latest?: {value: number; time?: string};
  profiles?: Profile[];
  analysis?: {
    end: string;
    earlier: Profile[];
    native: {date:string; meters:number} | null;
  };
};

/** Preserve elevation-only dates in both dashboard history and offline snapshots. */
export function profileDays(days: Point[], profiles: Profile[]): Point[] {
  const points = new Map(days.map(d => [d.date, d]));
  for (const p of profiles) {
    const samples = p.hours.flatMap(h => h.samples ?? []);
    const elevation = samples.length ? samples.reduce((sum, pair) => sum + pair[1], 0) / samples.length : null;
    points.set(p.date, {date:p.date, spo2:points.get(p.date)?.spo2 ?? p.average, elevation});
  }
  return [...points.values()];
}

const row = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};

const isoDay = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

const percent = (value: unknown) =>
  typeof value === 'number' && value > 0 && value <= 100 ? value : null;

// Work in calendar dates, independently of local DST transitions.
export function shift(date: string, n: number): string {
  if (!isoDay(date) || !Number.isInteger(n)) return '';
  const day = new Date(date);
  day.setUTCDate(day.getUTCDate() + n);
  return day.getUTCFullYear() >= 0 && day.getUTCFullYear() <= 9999 ? day.toISOString().slice(0, 10) : '';
}

// Two conflicting averages for the same interval cannot be combined without sample counts.
function include<K>(intervals: Map<K, number | null>, key: K, value: number | null) {
  if (value === null) return;
  const previous = intervals.get(key);
  intervals.set(key, previous === undefined || value === previous ? value : null);
}

export function fromDashboard(payload: unknown, end: string): Series {
  const series: Series = {end, days: [], hours: []};
  const data = row(payload);
  const source = row(row(data.sources).dailySummaries);
  if (!isoDay(end) || data.ok !== true || data.date !== end) return series;
  const normalized = row(data.normalized);
  const profile = row(normalized.pulseOx);
  const hourlySource = row(row(data.sources).spo2);
  if (hourlySource.ok === true && hourlySource.freshness !== 'unavailable' && profile.date === end &&
      Array.isArray(profile.hours) && [23,24,25].includes(profile.hours.length) &&
      profile.hours.every(p => p?.date === end && Number.isInteger(p.hour) && p.hour >= 0 && p.hour < 24 &&
        (p.spo2 === null || percent(p.spo2) !== null) && (p.elevation === null || Number.isFinite(p.elevation)) &&
        Array.isArray(p.samples) && p.samples.every((pair: unknown) => Array.isArray(pair) &&
          Number.isInteger(pair[0]) && pair[0] >= 0 && pair[0] < 60 && Number.isFinite(pair[1])))) {
    series.profiles = [profile as Profile];
  }
  const summariesAvailable = source.ok !== false && source.count !== 0 && source.freshness !== 'unavailable';

  // Both fields come from dailySummaries.pulseOx. Sleep averages, snapshots and
  // activity elevations are different observations and cannot fill gaps here.
  const averages = new Map<string, number | null>();
  const trends = summariesAvailable ? normalized.recoveryTrends : null;
  for (const item of Array.isArray(trends) ? trends : []) {
    const {date, daySpO2} = row(item);
    if (isoDay(date) && date <= end) include(averages, date, percent(daySpO2));
  }
  const daily = row(summariesAvailable ? normalized.dailySummary : null);
  if (daily.date == null || daily.date === end) {
    const average = percent(daily.daySpO2);
    if (average !== null) averages.set(end, average);
    const value = percent(daily.daySpO2Latest);
    if (value !== null) series.latest = {value};
  }
  // The checked dashboard profile can arrive even if the multi-day service
  // is unavailable. Use its explicit same-day average only, never infer a
  // daily statistic from sparse hourly, nocturnal, latest, or elevation data.
  if (!averages.has(end)) include(averages, end, percent(series.profiles?.[0]?.average));
  for (const date of [...averages.keys()].sort()) {
    series.days.push({date, spo2: averages.get(date) ?? null, elevation: null});
  }
  return series;
}

/** Owner-gated passive route's measured-only profile. No altitude analysis is inferred. */
export function withMeasuredProfiles(base:Series, payload:unknown, end:string):Series {
  const data=row(payload);
  if(base.end!==end || !isoDay(end) || data.ok!==true || data._noSourceRead!==true ||
      data.measuredOnly!==true || data.measuredThrough!==end || !Array.isArray(data.profiles))return base;
  const first=shift(end,-27), byDate=new Map<string,Profile>();
  const conflicted=new Set<string>();
  for(const item of data.profiles) {
    const p=row(item);
    if(!isoDay(p.date) || p.date<first || p.date>end || !Array.isArray(p.hours) ||
        ![23,24,25].includes(p.hours.length) || (p.average!==null && percent(p.average)===null))continue;
    if(!p.hours.every(value=>{const h=row(value);return h.date===p.date && Number.isInteger(h.hour) &&
      Number(h.hour)>=0 && Number(h.hour)<24 && (h.spo2===null || percent(h.spo2)!==null) &&
      h.elevation===null && Array.isArray(h.samples) && h.samples.length===0;}) ||
      !p.hours.some(value=>percent(row(value).spo2)!==null))continue;
    if(byDate.has(p.date)){conflicted.add(p.date);continue;}
    byDate.set(p.date,item as Profile);
  }
  for(const day of conflicted)byDate.delete(day);
  const profiles=[...byDate.values()].sort((a,b)=>a.date.localeCompare(b.date));
  if(!profiles.length)return base;
  const days=new Map(base.days.map(d=>[d.date,d]));
  for(const p of profiles) {
    // Existing independent daily values (including elevation) remain intact;
    // an hourly-only day must not be made into a daily average.
    if(p.average!==null)days.set(p.date,{date:p.date,spo2:days.get(p.date)?.spo2??p.average,
      elevation:days.get(p.date)?.elevation??null});
  }
  return {...base,profiles,days:[...days.values()].sort((a,b)=>a.date.localeCompare(b.date)),analysis:undefined};
}

export function windowPoints(series: Series, span: 7 | 28 | 24): Point[] {
  if (!isoDay(series.end)) return [];
  const hourly = span === 24;
  const averages = new Map<number | string, number | null>();
  const elevations = new Map<number | string, number | null>();
  for (const point of hourly ? series.hours : series.days) {
    const key = hourly ? point.hour : point.date;
    if (key == null || (hourly ? point.date !== series.end : point.hour !== undefined)) continue;
    include(averages, key, percent(point.spo2));
    if (Number.isFinite(point.elevation)) include(elevations, key, point.elevation);
  }
  return Array.from({length: span}, (_, index) => {
    const date = hourly ? series.end : shift(series.end, index + 1 - span);
    const key = hourly ? index : date;
    return {
      date,
      ...(hourly ? {hour: index} : {}),
      spo2: averages.get(key) ?? null,
      elevation: elevations.get(key) ?? null,
    };
  });
}

/** Unweighted mean and range of available interval averages, never raw samples. */
export function summarize(points: Point[]) {
  const values = points.map(point => percent(point.spo2)).filter(value => value !== null);
  const count = values.length;
  return {
    mean: count ? values.reduce((sum, value) => sum + value, 0) / count : null,
    min: count ? Math.min(...values) : null,
    max: count ? Math.max(...values) : null,
    count,
  };
}

export type DailySpan = 7 | 28 | 90 | 365;

/** Never combine Garmin daily averages with nightly/historical acclimation measurements. */
export function archivedDailyPoints(payload:unknown,end:string,span:DailySpan): Point[] | null {
  if (!isoDay(end) || ![7,28,90,365].includes(span)) return null;
  const start = shift(end,1-span);
  const data = row(payload), coverage = row(row(data.coverage).daySpO2);
  if (!start || data.ok !== true || data.start !== start || data.end !== end ||
      coverage.source !== 'dailySummaries' || coverage.expectedDays !== span || !Array.isArray(data.rows)) return null;
  const points = new Map<string,number|null>();
  for (const item of data.rows) {
    const reading = row(item);
    if (!isoDay(reading.date) || reading.date < start || reading.date > end || points.has(reading.date)) return null;
    const observation = row(row(reading.observations).daySpO2);
    const source = observation.source;
    const legacy = source === 'dailySummaries' && observation.profileBound!==true;
    const bound = (source==='mcp:dailySummaries'||source==='personal:dailySummaries') && observation.profileBound===true;
    // Both are exactly Garmin daily averages. Never reject the whole valid
    // history just because the newest rows use explicit owner-bound metadata.
    if (!legacy && !bound && source!=null) return null;
    points.set(reading.date, coverage.scopeAvailable!==false && (legacy||bound) ? percent(reading.daySpO2) : null);
  }
  return Array.from({length:span}, (_,i) => {
    const date=shift(start,i);
    return {date,spo2:points.get(date)??null,elevation:null};
  });
}
