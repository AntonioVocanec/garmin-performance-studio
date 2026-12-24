import {chartReadTime,chartReadIsFresh} from '../training/chartCacheAge.ts';
import type { Point } from './model';

export type DisplayPoint = Point & { inheritedFrom?: string };
export type RestEvidence = {
  day:string; complete:ReadonlySet<string>; train:ReadonlySet<string>; uncertainRunDates:ReadonlySet<string>;
};
const DAY=86_400_000, YEAR=365;
const civil=(d:unknown):d is string=>typeof d==='string' && /^\d{4}-\d{2}-\d{2}$/.test(d)
  && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0,10)===d;
export function restEvidence(raw:unknown, day:string):RestEvidence|null {
  if(!civil(day)||!raw||typeof raw!=='object')return null;
  const r=raw as Record<string,unknown>;
  if(r.ok!==true||r.date!==day||!Array.isArray(r.activities)||!r.coverage||typeof r.coverage!=='object'||Array.isArray(r.coverage))return null;
  const first=new Date(Date.parse(day)-(YEAR-1)*DAY).toISOString().slice(0,10);
  const bounded=(d:string)=>first<=d&&d<=day;
  const complete=new Set(Object.entries(r.coverage).filter(([d,v])=>v===true&&civil(d)&&bounded(d)).map(([d])=>d));
  const train=new Set<string>();
  const uncertainRunDates=new Set<string>();
  for(const a of r.activities){
    if(!a||!civil(a.date))return null; // An undated activity prevents certifying rest from this envelope.
    if(!bounded(a.date))continue;
    if(typeof a.isRun!=='boolean'||a.id==null||!String(a.id).trim())complete.delete(a.date);
    else if(a.isRun||typeof a.type==='string'&&/(?:^|[_ -])(?:run|running)(?:$|[_ -])/i.test(a.type))train.add(a.date);
    else if(typeof a.type!=='string'||!a.type.trim()
      || /unknown|unclassified|generic|multisport|multi[_ -]sport|triathlon|duathlon|^other$|^treadmill$/i.test(a.type.trim())){
      // Keep other consumers' existing meaning of archive completeness, but
      // don't use an ambiguous activity to prove no run took place.
      uncertainRunDates.add(a.date);
    }
  }
  return {day,complete,train,uncertainRunDates};
}

// Calendar coverage is not a Garmin Economy measurement. The old rest proof
// remains useful to the separate VO2 activity picker, but never creates a
// score point for this chart. Only actual returned dates inside the window
// survive; the renderer bridges interior gaps between actual endpoints.
export function restDisplay(raw:Point[], end:string, length:number, today:string, _proof:RestEvidence|null):DisplayPoint[]{
  if(!civil(end)||!civil(today)||!Number.isInteger(length)||length<1||length>YEAR)return [];
  const from=Date.parse(end)-(length-1)*DAY;
  return raw.filter(p=>civil(p.date)&&Number.isFinite(p.score)&&p.score>0&&p.date<=end&&p.date<=today&&Date.parse(p.date)>=from&&!(p as DisplayPoint).inheritedFrom);
}

export type TrendStroke = { kind: 'measured' | 'carry' | 'visual-gap'; points: number[] };

// Group edges, not points. An unmeasured gap can be drawn only between
// existing displayed endpoints. This never contributes data or activity IDs.
export function trendStrokes(rows: readonly Pick<DisplayPoint, 'date' | 'inheritedFrom'>[], daily: boolean): TrendStroke[] {
  const strokes: TrendStroke[] = [];
  let active: TrendStroke | undefined;
  for (let i=1;i<rows.length;i++) {
    const prev=rows[i-1], next=rows[i];
    const carry=Boolean(prev.inheritedFrom || next.inheritedFrom);
    const adjacent=Date.parse(next.date)-Date.parse(prev.date)===DAY;
    const validCarry=!next.inheritedFrom || next.inheritedFrom===(prev.inheritedFrom ?? prev.date);
    const kind=(daily || carry) && (!adjacent || !validCarry) ? 'visual-gap' : carry ? 'carry' : 'measured';
    if (!active || active.kind!==kind) {
      active={kind,points:[i-1]};
      strokes.push(active);
    }
    active.points.push(i);
  }
  return strokes;
}

const cache=new Map<string,{time:ReturnType<typeof chartReadTime>;proof:RestEvidence}>();
export function rememberEconomyRest(raw:unknown,day:string):RestEvidence|null {
  const proof=restEvidence(raw,day);
  if(proof){
    cache.delete(day);cache.set(day,{time:chartReadTime(),proof});
    if(cache.size>3)cache.delete(cache.keys().next().value!);
  }
  return proof;
}
export function cachedEconomyRest(day:string) {
  const hit=cache.get(day);
  return hit&&chartReadIsFresh(hit.time) ? hit.proof : null;
}

