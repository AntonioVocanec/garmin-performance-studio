import {fmt} from './day';
import {dayClock,hhmm,minute} from './signalsV1';
import {overviewWeather} from '../lib/overviewTraining';

type RawHour = {
  time?:string;
  temp?:number|null;
  rain?:number|null;
  wind?:number|null;
  humidity?:number|null;
  gust?:number|null;
  feels?:number|null;
  direction?:number|null;
};
type Forecast = {
  current?:RawHour;
  days?:{date:string; hours?:RawHour[]}[];
  updatedAt?:string;
};
const clock = new Intl.DateTimeFormat('hr-HR',{timeZone:'Europe/Zagreb',hour:'2-digit',minute:'2-digit'});
const number=(n:unknown,min=-Infinity,max=Infinity)=> typeof n==='number' && Number.isFinite(n) && n>=min && n<=max ? n : null;

function observation(r:RawHour|undefined,date:string) {
  const stamp=r?.time;
  if(!r || typeof stamp!=='string' || stamp.slice(0,10)!==date || !/^[T ]([01]\d|2[0-3]):[0-5]\d/.test(stamp.slice(10))) return null;
  return {time:stamp.slice(11,16),temp:number(r.temp),feels:number(r.feels),rain:number(r.rain,0,100),
    wind:number(r.wind,0),gust:number(r.gust,0),humidity:number(r.humidity,0,100),direction:number(r.direction,0,360)};
}
export type Conditions = NonNullable<ReturnType<typeof observation>>;

// Upstream sometimes publishes the timestamp before any observations. A real
// zero is available; an empty time slot must not mask fallback or be selectable.
function usable(reading:Conditions|null) {
  return reading && [reading.temp,reading.feels,reading.rain,reading.wind,reading.humidity,reading.gust,reading.direction]
    .some(value=>value!==null) ? reading : null;
}

export function forecastDay(source:unknown,date:string) {
  const data=source as Forecast|null;
  const day=overviewWeather(source,date);
  if (!day||!Array.isArray(data?.days))return null;
  const slots=data.days.find(d=>d?.date===date)?.hours;
  const hours=(Array.isArray(slots)?slots:[]).map(h=>observation(h,date)).filter((h):h is Conditions=>h!==null);
  const updated=data.updatedAt&&Number.isFinite(Date.parse(data.updatedAt))?clock.format(new Date(data.updatedAt)):'';
  return {...day,current:usable(observation(data.current,date)),hours,updated};
}
export function hourAt(day:ReturnType<typeof forecastDay>,time:string) {
  if(!day||!time)return null;
  const sameHour = day.hours.filter(h=>h.time.slice(0,2)===time.slice(0,2));
  // Local provider stamps can repeat when clocks change. Do not select one arbitrarily.
  return sameHour.length===1?usable(sameHour[0]):null;
}
export function forecastText(hour:Conditions|null) {
  return hour?[fmt(hour.temp,' °C'), 'Vjetar '+fmt(hour.wind,' km/h'),'Oborine '+fmt(hour.rain,' %')].join(' · ')
    :'Satna prognoza nije dostupna';
}
export const asMinutes = (time:string)=>time?Number(time.slice(0,2))*60+Number(time.slice(3,5)):null;
export function clockText(minute:number) {
  return String(Math.floor(minute/60)%24).padStart(2,'0')+':'+String(minute%60).padStart(2,'0');
}
export function trialTimes(runTime:string,maxSeconds:number|null,now:string) {
  const starts=new Set<string>();
  if (runTime) starts.add(runTime);
  const earliest=asMinutes(now)??0;
  for(let m=300;m<=1320;m+=30){
    if(m>=earliest && m*60+(maxSeconds??0)<86400) starts.add(clockText(m));
  }
  return [...starts].sort();
}
const calendarDate=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Zagreb',year:'numeric',month:'2-digit',day:'2-digit'});
const dayAt=(stamp:number)=>calendarDate.format(stamp);
export const zagrebClock=(stamp=Date.now())=>clock.format(stamp);
function startAt(date:string,time:string,source?:string) {
  if(!time)return null;
  // A repeated local time is resolvable only when the original plan supplies an offset.
  if(source && /(?:Z|[+-]\d{2}:?\d{2})$/i.test(source)) {
    const stamp=Date.parse(source);
    if(Number.isFinite(stamp) && dayAt(stamp)===date && hhmm(stamp)===time)return Math.floor(stamp/minute)*minute;
  }
  return dayClock(date).at(time);
}
export function minutesToRun(date:string,time:string,now:number,source?:string) {
  const start=startAt(date,time,source);
  return start===null?null:Math.floor(start/minute)-Math.floor(now/minute);
}
export function forecastStages(source:unknown,date:string,time:string,maxSeconds:number|null,originalStart?:string){
  const start=startAt(date,time,originalStart);
  if(start===null)return [];
  const offsets=maxSeconds?[0,Math.round(maxSeconds/120),Math.round(maxSeconds/60)]:[0];
  return offsets.map((offset,i)=>{
    const at=start+offset*minute, d=dayAt(at), t=hhmm(at), local=dayClock(d);
    const day=forecastDay(source,d);
    // Forecast rows have local wall times but no offset to identify a repeated hour.
    const hour=local.at(t)===null?null:hourAt(day,t);
    return {date:d,time:local.label(at),label:['Početak','Sredina','Kraj'][i],hour,stale:day?.stale};
  });
}
