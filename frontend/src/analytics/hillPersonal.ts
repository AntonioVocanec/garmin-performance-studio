import { numberText } from '../lib/analyticsApi';
import type { Reading } from './hill';

export type Climb = {
  start: number, length: number, gain: number, seconds: number, hr: number|null,
  bins: [number, number, number|null][]
};
export type HillActivity = {
  key?: string,
  date: string, kind: 'run'|'walk'|'hike', distance: number, gain: number|null,
  covered: number, climbs: Climb[], profile: (number|null)[], breaks?: number[]
};
export type HillSnapshot = { start:string, end:string, days:Reading[], activities:HillActivity[] };

export const sum = (values: number[]) => values.reduce((a,b) => a+b, 0);
export const km = (distance: number) => numberText(distance/1000,2)+' km';
export function clock(seconds: number) {
  const s = Math.round(seconds);
  return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');
}
export const signed = (n: number) => (n>0 ? '+' : '')+numberText(n);
export const slope = (c:Climb) => c.gain*100/c.length;
export const sportName = { run:'Trčanje', walk:'Hodanje', hike:'Planinarenje' };

export function overview(activities: HillActivity[]) {
  const climbs = activities.flatMap(a=>a.climbs);
  const distance = sum(activities.map(a=>a.distance));
  const measured = activities.filter(a=>a.covered>0);
  const covered = sum(measured.map(a=>a.covered));
  return {
    climbs, distance, covered, measured: measured.length,
    coverage: distance ? Math.min(100,covered*100/distance) : 0,
    time: sum(climbs.map(c=>c.seconds)),
    uphill: sum(climbs.map(c=>c.length)),
    rise: sum(climbs.map(c=>c.gain)),
    total: activities.length && activities.every(a=>a.gain!=null) ? sum(activities.map(a=>a.gain!)) : null,
    longest: Math.max(0,...climbs.map(c=>c.length)),
    steep: sum(climbs.flatMap(c=>c.bins.map(([g])=>g>=4?100:0))),
  };
}

// At most one pair per activity. Avoid counting multiple adjacent samples as independent runs.
function eligible(activities: HillActivity[]) {
  return activities.flatMap(a => a.kind !== 'run' ? [] : a.climbs.flatMap(c =>
    c.bins.flatMap(([grade,time,hr],i) => hr == null ? [] :
      [{a, start:c.start+i*100, grade, pace:time*10, hr}])));
}
export function compareEfforts(current: HillActivity[], previous: HillActivity[]) {
  const before = eligible(previous);
  const candidates = eligible(current).flatMap(now => before.flatMap(then => {
    const grade = Math.abs(now.grade-then.grade);
    const pace = Math.abs(now.pace-then.pace);
    const similarStage = Math.abs(now.start-then.start)<=200 && (now.start<1000)===(then.start<1000);
    return similarStage && grade <= 0.500001 && pace <= 15.000001 ?
      [{now, then, cost:grade/.5+pace/15, change:now.hr-then.hr}] : [];
  })).sort((a,b) => a.cost-b.cost);
  const used = new Set<HillActivity>();
  const pairs = candidates.filter(p => {
    if (used.has(p.now.a) || used.has(p.then.a)) return false;
    used.add(p.now.a);
    used.add(p.then.a);
    return true;
  });
  const diffs = pairs.map(p=>p.change).sort((a,b)=>a-b);
  const n = diffs.length;
  const median = n<5 ? null : (diffs[Math.floor((n-1)/2)]+diffs[Math.floor(n/2)])/2;
  return { pairs, median };
}
