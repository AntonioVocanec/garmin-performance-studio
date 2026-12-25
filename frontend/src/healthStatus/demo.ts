import { assess, ids, type Assessment, type Metric, type Night, type Status, type Report } from './model.ts';

export const metrics = {
  heart: { name: 'Noćni puls', unit: 'bpm', step: 1, min: 35, max: 95,
    note: 'Prosječan broj otkucaja srca u minuti tijekom spavanja.' },
  hrv: { name: 'HRV', unit: 'ms', step: 1, min: 15, max: 125,
    note: 'Varijabilnost vremena između otkucaja srca tijekom jedne noći.' },
  respiration: { name: 'Disanje', unit: 'ud./min', step: 0.1, min: 8, max: 25,
    note: 'Prosječan broj udaha u minuti tijekom spavanja.' },
  temperature: { name: 'Temperatura kože', unit: '°C', step: 0.1, min: -2, max: 2,
    note: 'Promjena temperature kože u odnosu na uobičajenu vrijednost. Nula znači da nema promjene.' },
  oxygen: { name: 'Pulse Ox', unit: '%', step: 1, min: 80, max: 100,
    note: 'Prosječna procijenjena zasićenost krvi kisikom (SpO₂) tijekom spavanja. Na satu treba uključiti mjerenje tijekom sna ili cijelog dana.' },
};

export const labels: Record<Status,string> = {
  within: 'Unutar osobnog raspona', low: 'Ispod osobne granice', high: 'Iznad osobne granice',
  missing: 'Nedostupno mjerenje', calibrating: 'Nedovoljno podataka za osobni raspon', unknown: 'Stanje nije dostupno'
};
export const outside = (a: Assessment) => a.status === 'low' || a.status === 'high';

export function readingLabel(a: Assessment) {
  if (a.value === null) return labels.missing;
  return a.low === null || a.high === null ? labels.calibrating : labels[a.status];
}

export function delta(id: Metric, difference: number) {
  return (difference > 0 ? '+' : '') + fmt(id,difference,false) + ' ' +
    (id === 'oxygen' ? 'p. b.' : metrics[id].unit);
}

export function deviation(id: Metric, a: Assessment) {
  const limit = a.status === 'high' ? a.high : a.status === 'low' ? a.low : null;
  return limit === null || a.value === null ? '' : delta(id,a.value-limit);
}

export function fmt(id: Metric, value: number | null, signed = true) {
  if (value == null) return '—';
  const sign = signed && id === 'temperature' && value > 0 ? '+' : '';
  return sign + value.toFixed(metrics[id].step === 1 ? 0 : 1).replace('.', ',').replace('-', '−');
}

// The local sleep source sometimes supplies whole breaths/min. Do not
// introduce a false decimal or rescale the actual stored value.
export function fmtObserved(id:Metric,value:number|null,measuredOnly:boolean,exactMcp=false) {
  if (exactMcp && value!==null && Number.isFinite(value)) {
    const sign=id==='temperature' && value>0?'+':'';
    return sign+value.toLocaleString('hr-HR',{maximumFractionDigits:20,useGrouping:false});
  }
  return measuredOnly && id==='respiration' && value!==null
    ? value.toLocaleString('hr-HR',{maximumFractionDigits:1}) : fmt(id,value);
}

export function rangeText(id: Metric, a: Assessment, exactMcp=false) {
  if (a.low == null || a.high == null) return 'Još nema raspona';
  return fmtObserved(id,a.low,false,exactMcp) + (id === 'temperature' ? ' do ' : '–') + fmtObserved(id,a.high,false,exactMcp) + ' ' + metrics[id].unit;
}

export function dateLabel(iso: string, short = false) {
  const options: Intl.DateTimeFormatOptions = short ? {day:'numeric', month:'numeric'} : {dateStyle:'long'};
  return new Date(iso).toLocaleDateString('hr-HR',{...options, timeZone:'UTC'});
}

// A single, reproducible timeline. Each example is a shortcut to a night in this series.
export const last = 55;
export function demoHistory(): Report[] {
  const nights = demoNights();
  return nights.map(({date}) => ({
    date, outliers:null,
    readings:Object.fromEntries(ids.map(id=>[id,assess(nights,date,id)])) as Report['readings']
  }));
}
export const examples = [
  { title: 'Odstupanja', index: last, id: 'heart' },
  { title: 'U rasponu', index: 54, id: 'heart' },
  { title: 'Puls 50', index: 50, id: 'heart' },
  { title: '4 od 5 mjerenja', index: 45, id: 'oxygen' },
  { title: 'Djelomični podaci', index: 51, id: 'oxygen' },
  { title: 'Bez mjerenja', index: 39, id: 'heart' },
  { title: 'Kalibracija', index: 13, id: 'hrv' },
] as const;

export function demoNights(): Night[] {
  let seed = 620;
  function vary(max: number) {
    seed = (seed * 16807) % 2147483647;
    return Math.floor((seed / 2147483647) * (max * 2 + 1)) - max;
  }
  const pulse = [52,49,50,53,51,48,50,54,52,49,51,50,53,51,48,49,52,50,51,55,52,49,50,48,51,53,51,59];
  return Array.from({length: last + 1}, (_,i) => {
    const date = new Date(Date.UTC(2026,11,16 + i - last)).toISOString().slice(0,10);
    if (i === 39) return {date,values:{heart:null, hrv:null, respiration:null, temperature:null, oxygen:null}};
    if (i >= 54) return {date,values:{heart:pulse[i-28], hrv:i === last ? 44 : 65,
      respiration:14.5, temperature:i === last ? 0.1 : 0, oxygen:97}};
    return {date,values:{
      heart: pulse[i-28] ?? 51 + vary(4),
      hrv: i === 47 ? 40 : 65 + vary(11),
      respiration: (145 + vary(11))/10,
      temperature: i === 51 ? null : vary(3)/10,
      oxygen: i === 51 || i === 45 ? null : 97 + vary(2),
    }};
  });
}
