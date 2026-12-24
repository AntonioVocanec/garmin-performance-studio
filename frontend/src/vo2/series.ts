type Day = {date: string, value: number | null, sport?: string; reportedByMcp?:boolean};
export type Snapshot = {sport: 'running', windowEnd: string, yearArchiveAvailable?: boolean, history: Day[], date?: string, watchValue?: number | null; representationScope?:string|null};

export function summarize(snapshot: Snapshot, length: number) {
  const end = Date.parse(snapshot.windowEnd);
  const values = new Map<string, number>();
  if (snapshot.sport === 'running') {
    for (const row of snapshot.history) {
      if (row.sport !== undefined && row.sport !== 'running') continue;
      if (typeof row.value === 'number' && Number.isFinite(row.value) && row.value > 0) {
        values.set(row.date, row.value);
      }
    }
  }
  const days = Array.from({length}, (_, index) => {
    const date = new Date(end - (length - index - 1) * 86400000).toISOString().slice(0,10);
    return {date, index, value: values.get(date) ?? null};
  });
  const points = days.filter((p): p is typeof p & {value:number} => p.value !== null);
  const first = points.at(0);
  const last = points.at(-1);
  const mean = points.length ? points.reduce((sum,p) => sum + p.value, 0) / points.length : null;
  const peak = points.reduce<typeof first>((best,p) => !best || p.value >= best.value ? p : best, undefined);
  const low = points.reduce<typeof first>((best,p) => !best || p.value <= best.value ? p : best, undefined);
  const delta = points.length > 1 && last && first ? last.value - first.value : null;
  const age = last ? length - 1 - last.index : null;
  const previous = points.at(-2);
  const step = previous && last ? last.value - previous.value : null;
  const chartDays = last ? days.slice(0,last.index+1) : [];
  return {days, chartDays, points, first, last, peak, low, mean, delta, age, previous, step};
}

// A clipped chart edge only, not a row, estimate, or stand-in for a selected day.
export function clipRangeEntry(snapshot:Snapshot, first:{index:number;date:string;value:number}|undefined, length:number){
  const available=snapshot.yearArchiveAvailable?365:90;
  if(!first || first.index<=0 || length>=available)return null;
  const horizon=summarize(snapshot,available);
  const start=available-length;
  const before=horizon.points.filter(p=>p.index<start).at(-1);
  const inside=horizon.days[start+first.index];
  if(!before || inside?.date!==first.date || inside.value!==first.value)return null;
  const fraction=(start-before.index)/(inside.index-before.index);
  return {value:before.value+(first.value-before.value)*fraction};
}

export function number(v: number | null | undefined, signed = false) {
  if (v == null) return 'â€”';
  // Remove floating point noise at half-cent boundaries only for display.
  const clean = Number(v.toFixed(10));
  if (signed && clean !== 0 && Math.abs(clean) < 0.005) return clean > 0 ? '+<0,01' : 'âˆ’<0,01';
  return clean.toLocaleString('hr-HR', {
    maximumFractionDigits: 2, signDisplay: signed ? 'exceptZero' : 'auto'
  });
}
export function headline(v: number, watch?: number | null) {
  if (watch != null && Number.isInteger(watch) && watch > 0) return String(watch);
  return v.toLocaleString('hr-HR', {minimumFractionDigits:1, maximumFractionDigits:1});
}
export function ageLabel(age:number) {
  return age === 0 ? 'Na odabrani dan' : age + (new Intl.PluralRules('hr-HR').select(age)==='one'?' dan':' dana') + ' ranije';
}
export function label(date: string, short = false) {
  const [y,m,d] = date.split('-');
  return short ? d + '.' + m + '.' : +d + '. ' + +m + '. ' + y + '.';
}

