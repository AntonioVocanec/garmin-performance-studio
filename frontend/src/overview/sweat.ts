import type {DashboardPayload} from '../lib/api';
import {fmt} from './day';

type Entry = {name:string;time:string;sauna:boolean;ml:number|null};
type Day = {date:string;ml:number|null;covered:number;entries:Entry[]};

export function sweatLoss(payload:DashboardPayload){
  const source=payload.sources?.activities;
  const day=payload.normalized.overviewSweat as Day|undefined;
  const valid=day?.date===payload.date && Array.isArray(day.entries) && source?.ok;
  const entries=valid?day.entries:[];
  const count=entries.length;
  const covered=valid?day.covered:0;
  const ml=valid && covered>0 && day.ml!=null && Number.isFinite(day.ml) && day.ml>=0?day.ml:null;
  const stale=source && 'freshness' in source && source.freshness==='stale';
  const partial=source?.partial || covered<count || stale || source?.pending;
  const label=ml==null?'—':(partial?'≥ ':'')+fmt(ml,' ml');
  const status=source?.pending?'Učitavam aktivnosti':!valid?'Nema pouzdanog zapisa':
    !count && !partial?'Bez aktivnosti':!covered?'Nema procjene':stale?'Stariji zapis':
    partial?'Dio podataka':'Garmin';
  const scale=ml==null?null:Math.max(1,Math.ceil(ml/1000))*1000;
  return {entries,ml,count,covered,partial,label,scale,status};
}
