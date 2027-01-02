export const levels = [
  {min:1, max:24, name:'Loša', color:'var(--ui-rose)'},
  {min:25, max:49, name:'Niska', color:'var(--ui-orange)'},
  {min:50, max:74, name:'Umjerena', color:'var(--ui-green)'},
  {min:75, max:94, name:'Visoka', color:'var(--ui-blue)'},
  {min:95, max:100, name:'Potpuna', color:'var(--ui-violet)'},
];

export function level(score: number | null) {
  if (score === null || !Number.isInteger(score)) return undefined;
  return levels.find(zone => score >= zone.min && score <= zone.max);
}

export function remaining(minutes: number | null) {
  if (minutes === null || !Number.isInteger(minutes) || minutes < 0) return 'Nema podatka';
  if (!minutes) return 'Oporavak završen';
  const hours = Math.round(minutes / 60);
  return hours ? hours + ' h' : 'Manje od 1 h';
}

export type Snapshot = {
  moment: string;
  time: string;
  score: number | null;
  recovery: number | null;
  load: number | null;
  sleep?: number | null;
  hrvMs?: number | null;
  conflict?: boolean;
  primary?: boolean;
  message?: string | null;
  hints?: string[];
  factors?: {grade:string | null; percent:number | null}[];
};
export type ReadinessDay = {
  date: string;
  study?: import('./research').Study;
  sleep?: number | null;
  hrv?: string | null;
  nights?: string | null;
  stress?: string | null;
  readings: Snapshot[];
  work?: {plans:Plan[];activities:Activity[];planCoverage:string;activityCoverage:string};
};
export type Activity = {
  sport:string; start:string|null; end:string|null; distance:number|null; duration:number|null;
  before:number|null; after:number|null;
};
export type Plan = {
  title:string; instructions:string; km:number|null; reconstructed:boolean; changed:boolean;
  match:'confirmed'|'report'|'distance'|'needsReview'|'none'|'revoked'|'upcoming'; activity:number|null;
};
export type Runna = {fetchedAt:string|null;upcoming:(Plan & {date:string;coverage:string})[]};
export type Archive = {days:ReadinessDay[]; syncedAt:string | null;runna?:Runna; scoresOnly?:boolean};
export type LocalScores = {
  through?:string;
  latestFetchedAt?:string;
  data:Array<{date:string; producer?:string; readings:Array<{timestampLocal:string; context:string; score:number}>}>;
};

export const contextName = (value:string) => ({
  AFTER_WAKEUP_RESET:'Buđenje', AFTER_POST_EXERCISE_RESET:'Nakon aktivnosti',
  UPDATE_REALTIME_VARIABLES:'Tijekom dana'
}[value] ?? 'Mjerenje');

// The local clock on Garmin readings has no UTC offset. Keep the reported
// order (including a repeated hour) and never borrow factors from another report.
export function scoreArchive(local:LocalScores):Archive|null {
  const end = Date.parse(local.through ?? '');
  const stamp = local.latestFetchedAt;
  if (!Number.isFinite(end) || !stamp || !Number.isFinite(Date.parse(stamp))) return null;
  const byDay = new Map(local.data.map(day => [day.date,day.readings]));
  const days = Array.from({length:90}, (_,i) => {
    const date = new Date(end-(89-i)*86400000).toISOString().slice(0,10);
    const readings = (byDay.get(date) ?? []).filter(r =>
      r.timestampLocal.startsWith(date+'T') && level(r.score)
    ).map(r => ({
      moment:contextName(r.context), time:r.timestampLocal.slice(11,16),
      score:r.score, recovery:null, load:null
    }));
    return {date,readings};
  });
  return days.some(day=>day.readings.length) ? {days,syncedAt:stamp,scoresOnly:true} : null;
}

export function morning(day: ReadinessDay, last = false) {
  const wakes = day.readings.filter(r => r.moment === 'Buđenje');
  return wakes.at(last ? -1 : 0);
}

export function morningStats(days: ReadinessDay[], last = false) {
  const values = days.map(day => morning(day,last)?.score)
    .filter((score): score is number => score !== undefined && !!level(score));
  return {
    count: values.length,
    mean: values.length ? Math.round(values.reduce((sum, score) => sum + score, 0) / values.length) : null,
  };
}

export function comparison(day: ReadinessDay, reading: Snapshot, last = false) {
  if (!day.readings.length) return 'Garmin za ovaj dan nema očitanja.';
  const wake = morning(day,last);
  if (!level(reading.score)) return 'Za ovo očitanje nema valjane ocjene spremnosti.';
  if (!wake || !level(wake.score)) return 'Nema jutarnje ocjene. Ovo očitanje ostaje izvan jutarnjeg prosjeka.';
  if (day.readings.indexOf(reading) < day.readings.indexOf(wake)) return 'Očitanje prije odabranog buđenja. Ocjena u ' + wake.time + ' iznosi ' + wake.score + '.';
  if (reading === wake) {
    return day.readings.length > 1
      ? 'Ova ocjena ulazi u trend. Odaberi drugo očitanje za usporedbu.'
      : 'Za ovaj dan postoji samo jutarnje očitanje.';
  }
  const score = 'Spremnost od buđenja ' + wake.score + ' → ' + reading.score + '.';
  if (wake.conflict || reading.conflict || wake.recovery === null || reading.recovery === null) return score;
  const duration = (v:number) => v === 0 ? '0 min' : remaining(v);
  return score + '\nOporavak ' + duration(wake.recovery) + ' → ' + duration(reading.recovery) + '.';
}
