import {fmt,shift} from './day';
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

export function forecastDay(source:unknown,date:string) {
  const data=source as Forecast|null;
  const day=overviewWeather(source,date);
  if (!day||!Array.isArray(data?.days))return null;
  const slots=data.days.find(d=>d?.date===date)?.hours;
  const hours=(Array.isArray(slots)?slots:[]).map(h=>observation(h,date)).filter((h):h is Conditions=>h!==null);
  const updated=data.updatedAt&&Number.isFinite(Date.parse(data.updatedAt))?clock.format(new Date(data.updatedAt)):'';
  return {...day,current:observation(data.current,date),hours,updated};
}
export function hourAt(day:ReturnType<typeof forecastDay>,time:string) {
  if(!day||!time)return null;
  const sameHour = day.hours.filter(h=>h.time.slice(0,2)===time.slice(0,2));
  // Local provider stamps can repeat when clocks change. Do not select one arbitrarily.
  return sameHour.length===1?sameHour[0]:null;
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
export const zagrebClock=()=>clock.format(new Date());
export function forecastStages(source:unknown,date:string,time:string,maxSeconds:number|null){
  const m=asMinutes(time);
  if(m===null)return [];
  const offsets=maxSeconds?[0,Math.round(maxSeconds/120),Math.round(maxSeconds/60)]:[0];
  return offsets.map((offset,i)=>{
    const start=m+offset;
    const d=shift(date,Math.floor(start/1440));
    const t=clockText(start);
    const day=forecastDay(source,d);
    return {date:d,time:t,label:['Početak','Sredina','Kraj'][i],hour:hourAt(day,t),stale:day?.stale};
  });
}
