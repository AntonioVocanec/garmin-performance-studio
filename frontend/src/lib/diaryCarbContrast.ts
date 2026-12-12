type Amount = {value:string|null; knownSum:string|null; covered:number; estimated:boolean};
type Metric = Amount & {unit:string; total:number; recorded?:Amount};
type Food = {date:string; complete:boolean; entryCount:number; metrics:Record<string,Metric>};
type Contrast = {
  current:Metric; reference:number|null; delta:number|null; availableDays:number;
  referenceDays:number; estimatedDays:number; reason?:string|null; basis?:'recorded'|'eu';
};

export function diaryCarbContrast(original:Contrast, food:Food, references:{food:Food}[]):Contrast {
  const logged = food.metrics.carbs.recorded;
  if (!logged) return original;
  const dates = new Map(references.map(item=>[item.food.date,item.food]));
  const totals: number[] = [];
  let estimates = 0;
  for (const diary of dates.values()) {
    const amount = diary.metrics.carbs.recorded;
    if (!diary.complete || !diary.entryCount || amount?.value == null || amount.covered !== diary.entryCount) continue;
    totals.push(Number(amount.value));
    if (amount.estimated) estimates++;
  }
  // Prefer a common EU definition when it covers all the usable diaries.
  if (original.delta !== null && original.availableDays >= totals.length) return original;
  totals.sort((a,b)=>a-b);
  const mid = Math.floor(totals.length/2);
  const median = totals.length ? (totals[mid]+totals[Math.floor((totals.length-1)/2)])/2 : null;
  let reason = null;
  if (!food.entryCount) reason='empty_current_diary';
  else if (!food.complete) reason='unconfirmed_current_diary';
  else if (logged.value===null || logged.covered!==food.entryCount) reason='incomplete_current_nutrient';
  else if (median===null) reason='no_usable_reference_diaries';
  return {current:food.metrics.carbs, reference:median, delta:reason===null?Number(logged.value)-median!:null,
    availableDays:totals.length, referenceDays:dates.size, estimatedDays:estimates, reason, basis:'recorded'};
}
