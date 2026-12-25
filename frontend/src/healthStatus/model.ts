export const ids = ['heart', 'hrv', 'respiration', 'temperature', 'oxygen'] as const;
export type Metric = (typeof ids)[number];
export type Night = { date: string; values: Record<Metric, number | null> };
export type Status = 'low' | 'high' | 'within' | 'missing' | 'calibrating' | 'unknown';
export type Report = { date: string; readings: Record<Metric, Assessment>; outliers: number | null; producer?:string; source?:string|null };
export function observedMcp(report: Pick<Report,'source'|'producer'>): boolean { return report.source==='Garmin MCP' || report.producer==='mcp'; }

export type Assessment = {
  value: number | null;
  low: number | null;
  high: number | null;
  count: number | null;
  status: Status;
};

// Use calendar dates at UTC midnight so a change of daylight saving time
// cannot move a reading across the 28-night window.
function dayIndex(date: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NaN;
  const ms = Date.parse(date);
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== date) return NaN;
  return ms / 86_400_000;
}

function valid(id: Metric, value: number | null): value is number {
  if (value === null || !Number.isFinite(value)) return false;
  // Skin temperature is a signed deviation in °C, including zero.
  return id === 'temperature' || (value > 0 && (id !== 'oxygen' || value <= 100));
}

/** Studio's offline estimate for simulated data. The percentile rule is local to this preview. */
export function assess(nights: readonly Night[], date: string, id: Metric): Assessment {
  const target = dayIndex(date);
  const readings = new Map<number, number | null>();
  for (const night of nights) {
    const age = target - dayIndex(night.date);
    const value = night.values[id];
    if (!Number.isFinite(age) || age < 0 || age > 28 || !valid(id, value)) continue;
    // Count each night once. If valid readings disagree, that night is ambiguous.
    const previous = readings.get(age);
    readings.set(age, previous === undefined || previous === value ? value : null);
  }

  const value = readings.get(0) ?? null;
  readings.delete(0);
  const history = [...readings.values()].filter(v => v !== null).sort((a, b) => a - b);
  const count = history.length;
  if (count < 21) {
    return { value, low: null, high: null, count, status: value === null ? 'missing' : 'calibrating' };
  }

  // Nearest-rank P5 and P95, with both endpoints in range.
  const low = history[Math.ceil(count * 0.05) - 1];
  const high = history[Math.ceil(count * 0.95) - 1];
  const status = value === null ? 'missing' : value < low ? 'low' : value > high ? 'high' : 'within';
  return { value, low, high, count, status };
}


// An actual same-producer night-to-night comparison, NOT Garmin's personal
// baseline, classification or medical conclusion. Never use legacy rows.
export function previousObservedNight(nights: readonly Report[], index: number, id: Metric) {
  const current=nights[index];
  if (!current || (current.producer!=='mcp' && current.producer!=='personal') ||
      !valid(id,current.readings[id]?.value ?? null)) return null;
  const target=dayIndex(current.date);
  if (!Number.isFinite(target)) return null;
  for(let n=index-1;n>=0;n--){
    const prior=nights[n];
    const value=prior.readings[id]?.value ?? null;
    if(prior.producer!==current.producer || !(dayIndex(prior.date)<target) || !valid(id,value))continue;
    return {date:prior.date,value,change:current.readings[id].value!-value};
  }
  return null;
}
