import {ids,type Report,type Assessment} from './model.ts';

export type LegacyNightHistory={through:string;source:'legacy-local';profileBound:false;
 rows:{date:string;value:number;source:'hrv';profileBound:false;fetchedAt:string}[]};

const civil=(s:unknown):s is string=>typeof s==='string' && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
 Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10)===s;
const shift=(day:string,n:number)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10);
const empty=(value:number|null):Assessment=>({value,low:null,high:null,count:null,status:value===null?'missing':'unknown'});

// Separate view, never passed to Health Status summary, local reference math or
// a producer-bound report. Only exact previously archived source lastNightAvg dates.
export function legacyReports(raw:LegacyNightHistory):Report[] {
 if (!raw || !civil(raw.through) || raw.source!=='legacy-local' || raw.profileBound!==false ||
      !Array.isArray(raw.rows) || raw.rows.length>365) return [];
 const first=shift(raw.through,-364);
 const data=new Map<string,number|null>();
 for(const r of raw.rows){
   if(!r || !civil(r.date) || r.date<first || r.date>raw.through || r.source!=='hrv' ||
      r.profileBound!==false || !Number.isFinite(Date.parse(r.fetchedAt)) ||
      typeof r.value!=='number' || !Number.isFinite(r.value) || r.value<1 || r.value>1000)continue;
   data.set(r.date,data.has(r.date)&&data.get(r.date)!==r.value ? null : r.value);
 }
 if(![...data.values()].some(v=>v!==null))return [];
 return Array.from({length:365},(_,i)=>{
   const date=shift(first,i);
   return {date,outliers:null,producer:'legacy-local',
     readings:Object.fromEntries(ids.map(k=>[k,empty(k==='hrv'?data.get(date)??null:null)])) as Report['readings']};
 });
}
