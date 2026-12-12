// Runna flattens the calendar header and instructions into a single string.
type Run = {title:string;description?:string;distanceKm?:number|null;date:string;distanceStatus?:string};
type WindowSummary = {runCount:number;knownDistanceKm:number|null;distanceCoverage:number};
const heading = /^[^•\n]{1,90}•\s*(\d+(?:[.,]\d+)?)\s*km\s*•\s*(?:\d+h\s*)?\d+m(?:\s*[-–]\s*(?:\d+h\s*)?\d+m)?(?=\s|$)/i;
const km = (text:string) => Number(text.replace(',','.'));
const zagrebTimestamp = new Intl.DateTimeFormat('hr-HR', {
  timeZone:'Europe/Zagreb', dateStyle:'short', timeStyle:'short',
});

export function runnaTimestamp(value?:string|null):string {
  if (!value) return '';
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? zagrebTimestamp.format(timestamp) : '';
}

// Never infer a total from an individual interval. Only supplement a missing
// distance when the calendar's total suffix and its instruction header agree.
export function overviewDistance(run:Run):number|null {
  if (run.distanceKm != null) return run.distanceKm;
  const suffix = /•\s*(\d+(?:[.,]\d+)?)\s*km\s*$/i.exec(run.title);
  const header = heading.exec(run.description?.trim() ?? '');
  if (!suffix || !header || km(suffix[1]) !== km(header[1]) || km(header[1]) <= 0) return null;
  return km(header[1]);
}

export function overviewWindow(summary:WindowSummary,runs:Run[],start:string,end:string) {
  if (!summary || summary.distanceCoverage === summary.runCount) return summary;
  // The API can return fewer upcoming items than the full 14-day count.
  const listed = runs.filter(r=>r.date>=start && r.date<=end);
  if (listed.length>summary.runCount) return summary;
  const extra = listed.filter(r=>r.distanceKm==null).map(overviewDistance).filter(v=>v!=null);
  if (!extra.length || extra.length + summary.distanceCoverage > summary.runCount) return summary;
  return {...summary,distanceCoverage:summary.distanceCoverage+extra.length,
    knownDistanceKm:extra.reduce((sum,n)=>sum+n,summary.knownDistanceKm??0)};
}

export function instructionLines(run:Run,showingDuration:boolean):string[] {
  let text = (run.description??'').trim().replace(/(?:📲\s*)?View in the Runna app:\s*$/i,'').trim();
  const header = heading.exec(text);
  if (header && showingDuration && overviewDistance(run) === km(header[1])) text=text.slice(header[0].length).trim();
  return text.split(/\n+|\s+(?=\d+(?:[.,]\d+)?\s*km\s+(?:at|warm up|cool down|easy run)\b)/i)
    .map(line=>line.trim()).filter(Boolean);
}
