import {shift, type Profile, type Point} from './model.ts';

export type Pair = {hour:number; zone?:string; elevation:number|null; spo2:number|null; count:number; used:boolean};
export type Night = {
  date:string; hours:Pair[]; count:number; mean:number|null; altitude:number|null;
  why:string;
};
export type Observed = Night & {mean:number; altitude:number};
export const observed = (n: Night): n is Observed => n.mean !== null && n.altitude !== null;
export const average = (v:number[]) => v.length ? v.reduce((a,b) => a+b,0)/v.length : null;
export function quantile(values:number[], q=.5) {
  if (!values.length) return null;
  const v = [...values].sort((a,b)=>a-b);
  const x = (v.length-1)*q, low = Math.floor(x);
  return v[low]+(v[Math.ceil(x)]-v[low])*(x-low);
}

function pair(point: Point): Pair {
  // Use one altitude method across both sources, including the native hourly days.
  const samples = point.samples?.map(p=>p[1]).filter(h => Number.isFinite(h));
  const count = samples?.length ?? point.sampleCount ?? 0;
  const value = samples ? average(samples) : point.elevation;
  const elevation = value != null && Number.isFinite(value) && value>=-1000 && value<=20000
    ? Math.round(value*100)/100 : null;
  const spo2 = typeof point.spo2 === 'number' && point.spo2>0 && point.spo2<=100 ? point.spo2 : null;
  return {hour:point.hour!,zone:point.zone,elevation,spo2,count,
    used:spo2 != null && elevation != null && Number.isInteger(count) && count>=5};
}

// One night belongs to its morning. A missing calendar date never joins two distant days.
export function makeNights(profiles:Profile[], end:string): Night[] {
  const days = new Map<string,Profile>();
  for (const p of profiles) {
    if (p.date>end || !shift(p.date,0)) continue;
    if (days.has(p.date)) throw Error('Ponovljeni datum u podacima.');
    days.set(p.date,p);
  }
  const first = [...days.keys()].sort()[0];
  const nights:Night[]=[];
  if (!first || !shift(end,0)) return nights;
  for (let date=shift(first,1); date && date<=end; date=shift(date,1)) {
    const evening = days.get(shift(date,-1)), morning = days.get(date);
    const slots = (p:Profile|undefined,from:number,to:number) =>
      (p?.hours ?? []).filter(h => h.date===p?.date && Number.isInteger(h.hour) && h.hour!>=from && h.hour!<to);
    const rows = [...slots(evening,21,24),...slots(morning,0,5)];
    // The autumn clock change has two distinct local 02:00 readings.
    const distinct = new Set(rows.map(h=>String(h.hour)+'/'+(h.zone??'')));
    const hours = rows.map(pair);
    const ok = hours.filter(h=>h.used);
    const why = !evening || !morning ? 'Nedostaje jedan datum' :
      morning.through && morning.through<'05:00' ? 'Noć još nije završila' :
      distinct.size!==rows.length ? 'Ponovljen sat bez oznake zone' :
      ok.length<4 ? 'Manje od četiri uparena sata' :
      !ok.some(h=>h.hour>=21) || !ok.some(h=>h.hour<5) ? 'Podaci samo s jedne strane ponoći' : '';
    nights.push({date,hours,count:ok.length,why,
      mean:why ? null : average(ok.map(h=>h.spo2!)),
      altitude:why ? null : quantile(ok.map(h=>h.elevation!))});
  }
  return nights;
}

export function splitNights(nights: Observed[], threshold:number) {
  const group = (rows:Observed[]) => ({
    n:rows.length, mean:average(rows.map(n=>n.mean)), height:quantile(rows.map(n=>n.altitude))
  });
  const lower = group(nights.filter(n=>n.altitude<threshold));
  const upper = group(nights.filter(n=>n.altitude>=threshold));
  return {lower,upper,delta:lower.n>=5 && upper.n>=5 ? upper.mean!-lower.mean! : null};
}

export function priorNights(nights:Night[], focus:Observed) {
  const start = shift(focus.date,-28);
  const values = nights.filter(n=>n.date>=start && n.date<focus.date).filter(observed).map(n=>n.mean);
  return {count:values.length,median:values.length>=14 ? quantile(values) : null};
}

// Descriptive sequence, never a Garmin score. Gaps interrupt a stay.
export function elevatedStays(nights:Night[]) {
  const stays: Observed[][] = [];
  let active:Observed[] = [];
  for (const n of nights) {
    if (!observed(n) || n.altitude<=800) { active=[]; continue; }
    if (!active.length || shift(active[active.length-1].date,1)!==n.date) {
      active=[]; stays.push(active);
    }
    active.push(n);
  }
  return stays.map(rows=>{
    const alt = rows.map(n=>n.altitude);
    const stable = Math.max(...alt)-Math.min(...alt)<=100;
    const change = rows.length>=4 && stable ?
      average(rows.slice(-2).map(n=>n.mean))!-average(rows.slice(0,2).map(n=>n.mean))! : null;
    return {start:rows[0].date,end:rows[rows.length-1].date,length:rows.length,change,stable};
  });
}
