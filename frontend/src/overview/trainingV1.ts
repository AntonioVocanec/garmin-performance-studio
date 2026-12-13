import {derived, get, writable} from 'svelte/store';
import {plan, workout, type OverviewPlan, type OverviewTraining} from '../lib/overviewTraining';
import {dateText, fmt, shift, type Snapshot} from './day';
import {
  getOverviewWeek, saveOverviewLink, type OverviewWeek, type WeekDay, type WeekPlan
} from './weekApi';

export type PlanChoice = OverviewPlan & { key:string; source:WeekPlan|null; day:WeekDay|null };
export type CalendarRange = 0|1|2;
type CalendarState = {
  date:string;
  today:string;
  range:CalendarRange;
  start:string;
  weeks:Record<string,OverviewWeek>;
  loading:string[];
  failed:string[];
};
export const calendar = writable<CalendarState>({date:'',today:'',range:0,start:'',weeks:{},loading:[],failed:[]});
export const pickedPlan = writable<string>('');
export const linking = writable(false);
export const linkMessage = writable<{key:string; text:string; failed:boolean}|null>(null);

let connection:AbortController|undefined;
const requests = new Map<string,AbortController>();
export function rangeStart(date:string, range:CalendarRange){
  const offset = (new Date(date+'T12:00Z').getUTCDay()+6)%7;
  return shift(date,range===0?-offset:range===1?-6:1);
}

function stopRequests(){
  for(const request of requests.values()) request.abort();
  requests.clear();
}

async function loadWeek(start:string){
  if (!connection || connection.signal.aborted || requests.has(start)) return;
  const controller = new AbortController();
  requests.set(start,controller);
  calendar.update(c=>({...c,loading:[...c.loading,start],failed:c.failed.filter(x=>x!==start)}));
  try {
    const data = await getOverviewWeek(start,controller.signal);
    if (!controller.signal.aborted) {
      calendar.update(c=>({...c,weeks:{...c.weeks,[start]:data}}));
    }
  } catch {
    if (!controller.signal.aborted) calendar.update(c=>({...c,failed:[...c.failed,start]}));
  } finally {
    if (requests.get(start)===controller) {
      requests.delete(start);
      calendar.update(c=>({...c,loading:c.loading.filter(x=>x!==start)}));
    }
  }
}

export function refreshCalendar(also?:string){
  const {start,date,weeks} = get(calendar);
  if (!date) return;
  void loadWeek(start);
  // Keep the summary and Runna panel on the header date when browsing the next seven days.
  if(date<start) void loadWeek(rangeStart(date,0));
  if(also && typeof also==='string'){
    const window=Object.values(weeks).find(w=>w.start<=also && also<=w.end);
    if(window)void loadWeek(window.start);
  }
}

export function connectTraining(s:Snapshot){
  const token=connection=new AbortController();
  stopRequests();
  const prev=get(calendar);
  const date=s.payload.date;
  const same=prev.date===date && prev.today===s.today;
  const range=same?prev.range:0;
  if (!same){
    pickedPlan.set('');
    linkMessage.set(null);
  }
  calendar.set({date,today:s.today,range,start:rangeStart(date,range),
    weeks:same?prev.weeks:{},loading:[],failed:[]});
  refreshCalendar();
  return ()=>{
    token.abort();
    if(connection===token)stopRequests();
  };
}

export function setCalendarRange(range:CalendarRange){
  calendar.update(c=>({...c,range,start:rangeStart(c.date,range)}));
  void loadWeek(get(calendar).start);
}

function byDay(c:CalendarState) {
  const days = new Map<string,WeekDay>();
  for (const w of [...Object.values(c.weeks),c.weeks[c.start]]) {
    if (w) for (const day of w.days) days.set(day.date,day);
  }
  return days;
}
export function headerDay(c:CalendarState) {
  return byDay(c).get(c.date);
}
export function activityList(day:WeekDay,entry:WeekPlan){
  return [...day.activities,...(entry.link.associated??[])].map(item=>workout(item));
}
export function needsReview(entry:WeekPlan) {
  return entry.link.state==='needsReview'||entry.link.state==='revoked';
}

export const trainingSummary=derived(calendar,c=>{
  const day=headerDay(c);
  if(!day) return null;
  const review=day.plans.filter(needsReview);
  if (review.length){
    const text=review.length>1?'Provjeri povezivanje za '+review.length+' treninga.':
      review[0].changed?'Runna plan je promijenjen. Provjeri kojem treningu pripada aktivnost.':
        'Provjeri kojem treningu pripada zabilježeno trčanje.';
    return {date:c.date,text,needsReview:true};
  }
  const confirmed=day.plans.filter(p=>['confirmed','matched'].includes(p.link.state));
  const pending=day.plans.length-confirmed.length;
  if(confirmed.length && day.plans.length>1){
    return {date:c.date,text:'Povezano s izvedbom · '+confirmed.length+' od '+day.plans.length+
      (pending?'. Preostali treninzi bez veze · '+pending:'')+'.',needsReview:false};
  }
  if(!confirmed.length) return null;
  const item=confirmed[0];
  const actual=activityList(day,item).find(a=>a.id===item.link.activityId);
  const km=plan(item).km;
  const difference=actual?.km!=null && km!=null?Math.round((actual.km-km)*1000):null;
  const text=(item.link.state==='confirmed'?'Ručno povezano · ':'')+
    (difference==null?'Trčanje je povezano s planom.':difference<0?
      'Djelomično odrađeno · do cilja nedostaje '+fmt(-difference,' m')+'.':
      'Odrađeno prema planu · '+fmt(km,' km',2)+(difference?' (+'+fmt(difference,' m')+')':'')+'.');
  return {date:c.date,text,needsReview:false};
});

export function dayLabel(date:string,today:string) {
  return date===today?'Danas':date===shift(today,1)?'Sutra':date===shift(today,-1)?'Jučer':dateText(date);
}

export function exactDuration(value:number|null){
  if(value==null || !Number.isFinite(value)||value<0) return '—';
  const n=Math.round(value);
  return [n>=3600?Math.floor(n/3600)+' h':'', Math.floor(n/60)%60?Math.floor(n/60)%60+' min':'',
    n%60?n%60+' s':''].filter(Boolean).join(' ')||'0 min';
}

export function durationRange(entry:OverviewPlan) {
  if(entry.minSeconds===null) return '';
  const end=entry.maxSeconds;
  return exactDuration(entry.minSeconds)+(end && end!==entry.minSeconds?' – '+exactDuration(end):'');
}

export function weekChoice(source:WeekPlan, day:WeekDay):PlanChoice {
  return {...plan(source),archived:source.archived,source,day,key:source.id+':'+source.revision};
}

/** The calendar can include morning sessions no longer present in the live calendar.
 * Prefer versioned plans for each day, retain live and archive fallback on failed imports. */
export function planChoices(t:OverviewTraining,c:CalendarState) {
  const entries:PlanChoice[]=[];
  const days=byDay(c);
  if(c.date===t.date) {
    for(const day of days.values()) for(const source of day.plans) entries.push(weekChoice(source, day));
  }
  const fallback=[...t.selectedPlans,...t.upcoming.filter(entry=>entry.date!==t.date)];
  fallback.forEach((entry,index)=>{
    const day=c.date===t.date?days.get(entry.date):null;
    if(day?.plans.length || day?.planCoverage==='complete')return;
    entries.push({...entry,day:null,source:null,key:[entry.date,entry.title,entry.time,index].join(':')});
  });
  return entries.sort((a,b)=>a.date.localeCompare(b.date)||a.time.localeCompare(b.time));
}

export function jumpTraining(key:'trening'|'tijek',activityId?:string){
  window.dispatchEvent(new CustomEvent('overview:jump',{detail:{key,activityId}}));
}

export async function writeDecision(entry:WeekPlan,id:string,action:'confirm'|'revoke'){
  if (get(linking) || !id) return;
  const context=get(calendar);
  const week=context.weeks[context.start];
  const start=(week?.days.some(d=>d.date===entry.date)?week:
    Object.values(context.weeks).find(w=>w.days.some(d=>d.date===entry.date)))?.start;
  if(!start) return;
  linking.set(true);
  linkMessage.set(null);
  try {
    const updated=await saveOverviewLink(start,entry,id,action);
    const current=get(calendar);
    // A write may finish after a date change. Never apply the old selection to the new screen.
    if(current.date!==context.date){refreshCalendar();return}
    stopRequests();
    // A cross-midnight choice can reserve a candidate in a non-overlapping window.
    // Keep only the authoritative POST projection, then refill active and header windows.
    calendar.set({...current,weeks:{[start]:updated},loading:[],failed:[]});
    if(current.start!==start)void loadWeek(current.start);
    if(current.date<current.start && !(updated.start<=current.date && current.date<=updated.end)) {
      void loadWeek(rangeStart(current.date,0));
    }
    linkMessage.set({key:entry.id,text:action==='confirm'?'Trčanje je povezano s planom.':'Veza je poništena. Aktivnost je sačuvana.',failed:false});
  }catch(error){
    if(get(calendar).date!==context.date) return;
    const conflict=(error as {status?:number})?.status===409;
    linkMessage.set({key:entry.id,text:conflict?'Plan ili veza su promijenjeni. Osvježi raspored i provjeri odabir.':
      'Spremanje nije potvrđeno. Osvježi raspored prije ponovnog pokušaja.',failed:true});
  }finally{linking.set(false)}
}
