import { shift } from '../lib/analyticsApi';

export const zones = [
  { start: 1, end: 24, name: 'Rekreacijski', color: 'var(--ui-rose)' },
  { start: 25, end: 49, name: 'Izazivač', color: 'var(--ui-orange)' },
  { start: 50, end: 69, name: 'Trenirani trkači', color: 'var(--ui-green)' },
  { start: 70, end: 84, name: 'Dobri trkači', color: 'var(--ui-blue)' },
  { start: 85, end: 94, name: 'Iskusni trkači', color: 'var(--ui-violet)' },
  { start: 95, end: 100, name: 'Elitni trkači', color: 'var(--ui-action)' },
];

export function zoneOf(score: number | null) {
  if (score === null || !Number.isInteger(score)) return undefined;
  return zones.find(zone => score >= zone.start && score <= zone.end);
}

export const metrics = {
  score: { name: 'Hill Score', color: 'var(--ui-teal)', note: 'Ukupni rezultat' },
  strength: { name: 'Snaga', color: 'var(--ui-yellow)', note: 'Intenzivni napori na uzbrdici' },
  endurance: { name: 'Izdržljivost', color: 'var(--ui-green)', note: 'Održavanje napora na duljem usponu' },
  vo2: { name: 'VO₂ max', color: 'var(--ui-violet)', note: 'Trkački VO₂ max u ml/kg/min' },
};
export type Metric = keyof typeof metrics;
export type Reading = { date: string } & Record<Metric, number | null>;

// Fictional daily readings. No score is calculated from the other metrics.
export function exampleHistory(): Reading[] {
  const scores = [
    53,53,52,52,54,55,55,55,56,56, 55,55,54,55,56,57,58,58,58,57,
    57,56,56,58,58,59,59,60,61,61, 60,60,61,63,63,64,64,64,63,62,
    62,62,61,61,61,60,60,62,63,63, 64,64,65,66,66,65,64,64,64,63,
    63,62,62,63,63,65,65,66,65,64, 64,65,67,67,68,68,67,66,66,67,
    68,70,70,69,69,70,72,72,71,72,
  ];
  return scores.map((score, i) => ({
    date: shift('2026-12-16', i - scores.length + 1),
    score,
    strength: Math.round(54 + i / 4 + 2 * Math.sin(i / 3)),
    endurance: Math.round(43 + i / 3.5 + 2 * Math.cos(i / 4)),
    vo2: 49 + Math.floor(i / 22),
  })).filter((_, i) => ![12, 35, 36, 57, 71].includes(i));
}

export function windowDays(history: Reading[], end: string, span: number): Reading[] {
  const byDay = new Map(history.map(row => [row.date, row]));
  return Array.from({ length: span }, (_, i) => {
    const date = shift(end, i + 1 - span);
    return byDay.get(date) ?? { date, score: null, strength: null, endurance: null, vo2: null };
  });
}

export function observedHillDays(days: Reading[], key: Metric) {
  let last = days.length - 1;
  while(last >= 0 && !Number.isFinite(days[last][key])) last--;
  return days.slice(0, last + 1);
}

export function trend(days: Reading[], key: Metric) {
  const points = days.flatMap((day, i) => {
    const value = day[key];
    return value == null ? [] : [{ value, i, date: day.date }];
  });
  const first = points.at(0);
  const last = points.at(-1);
  const change = first && last && first.i !== last.i ? last.value - first.value : null;
  const values = points.map(p => p.value);
  const low = values.length ? Math.min(...values) : 0;
  const high = values.length ? Math.max(...values) : 0;
  const limit = key === 'vo2' ? 120 : 100;
  const step = Math.min(limit / 4, Math.max(1, Math.ceil((high - low + 2) / 4)));
  const min = Math.min(limit - 4 * step, Math.max(0, Math.floor((high + low) / 2) - 2 * step));
  const ticks = Array.from({ length: 5 }, (_, i) => min + step * i);
  const groups: (typeof points)[] = [];
  for (const point of points) {
    const group = groups.at(-1);
    if (!group || group[group.length - 1].i + 1 !== point.i) groups.push([point]);
    else group.push(point);
  }
  return { groups, first, last, count: points.length, change, ticks, min, range: step * 4 };
}

export function dayLabel(date: string, full = false) {
  const [year, month, day] = date.split('-');
  return Number(day) + '. ' + Number(month) + '.' + (full ? ' ' + year + '.' : '');
}
