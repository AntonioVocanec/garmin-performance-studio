import type {DashboardPayload} from '../lib/api';
import {fmt} from './day';

export type Entry = {id?:string;sport?:string;pulse?:number|null;seconds?:number|null;temp?:number|null;indoor?:boolean|null;name:string;time:string;sauna:boolean;ml:number|null};
type Day = {history?:Day[];date:string;ml:number|null;covered:number;entries:Entry[];incomplete?:boolean;usedDetail?:boolean};

export function sweatLoss(payload:DashboardPayload){
  const source=payload.sources?.activities;
  const day=payload.normalized.overviewSweat as Day|undefined;
  const valid=day?.date===payload.date && Array.isArray(day.entries) && source?.ok;
  const entries=valid?day.entries:[];
  const count=entries.length;
  const covered=valid?day.covered:0;
  const ml=valid && covered>0 && day.ml!=null && Number.isFinite(day.ml) && day.ml>=0?day.ml:null;
  const detail=valid && day.usedDetail ? payload.sources?.activityDetail : undefined;
  const oldSources=[source,detail].filter(item=>item?.freshness==='stale');
  const stale=valid && oldSources.length>0;
  const oldest=Math.min(...oldSources.map(item=>Date.parse(item?.fetchedAt??'')));
  const fetched=stale && Number.isFinite(oldest)?new Intl.DateTimeFormat('hr-HR',{
    timeZone:'Europe/Zagreb',day:'numeric',month:'numeric',hour:'2-digit',minute:'2-digit'
  }).format(oldest):'';
  const incomplete=valid && (day.incomplete??(!!source.partial && source.freshness!=='stale'));
  const partial=incomplete || covered<count;
  const label=ml==null?'—':(partial?'≥ ':'')+fmt(ml,' ml');
  const age=stale?'Stariji zapis'+(fetched?' · '+fetched:''):'';
  const coverage=!valid?(source?.pending?'':'Nema pouzdanog zapisa'):
    incomplete?'Nepotpun popis':!count?'Bez aktivnosti':!covered?'Nema procjene':
    partial?'Dio procjena':'';
  const status=[source?.pending?'Učitavam aktivnosti':'',age,coverage].filter(Boolean).join(' · ')||'Garmin';
  const summary=label+(status==='Garmin'?'':' · '+status);
  const missing=entries.filter(e=>e.ml==null);
  const missingActivity=missing.length===1&&ml!=null&&!stale&&!incomplete&&!source?.pending?missing[0].name:null;
  const center=ml==null?'—':(partial?'≥':'')+fmt(ml);
  const scale=ml==null?null:Math.max(1,Math.ceil(ml/1000))*1000;
  return {valid:!!valid,missingActivity,incomplete:!!incomplete,history:valid&&Array.isArray(day.history)?day.history:[],entries,ml,count,covered,partial,label,scale,status,stale,summary,center};
}
