import {get, writable} from 'svelte/store';
import {DashboardApiError,requestJson} from './api';
import {numberText as fmt,shift} from './analyticsApi';
import {windText} from './runWind';
import {mealLabels} from './nutritionApi';
import type {SharedConditions} from '../analytics/RunConditions.svelte';
import {distinctCarbs,matchingReason,movingConfirms,structuralReason,intake,type EvidenceFilters,
  type EvidenceRun,type EvidenceRow} from './runEvidence';

export const titles={
  carbs:'Manje UH',sleep:'Kraći san',load:'Veće prethodno opterećenje',heat:'Viša temperatura',
  wind:'Jači vjetar u prsa ili slabiji u leđa',hrv:'Niži noćni HRV',rest:'Viši puls u mirovanju',
  effort:'Veći osjećaj napora',drift:'Veći porast pulsa u drugoj polovici'
};
export type Question=keyof typeof titles;
export type SavedSection={offsetMeters:number;lengthMeters:number;sameRoute:boolean;weatherConsent?:boolean};
export type Saved={day:string;id:string;question:Question;filters:EvidenceFilters;treadmill?:boolean;section?:SavedSection};
export const questionText=(q:Question,m:string)=>titles[q]+' i '+(m==='avgHeartRate'?'viši puls pri sličnom tempu':'sporiji tempo pri sličnom pulsu');
export const weatherQuestion=(q:Question)=>q==='heat'||q==='wind'||q==='drift';
export function intervalLabel(section?:SavedSection){
  if(!section)return 'Cijela trčanja';
  return 'Dionica '+fmt(section.offsetMeters/1000,3)+' – '+fmt((section.offsetMeters+section.lengthMeters)/1000,3)+' km';
}
export function validSection(section:SavedSection){
  return Number.isInteger(section.offsetMeters)&&section.offsetMeters>=0&&section.offsetMeters<=500000&&
    Number.isInteger(section.lengthMeters)&&section.lengthMeters>=1000&&section.lengthMeters<=500000&&
    typeof section.sameRoute==='boolean';
}
export function measurementIssue(run:EvidenceRun,range:SavedSection){
  if(!run.intent||run.intent==='undecided')return 'Nepotvrđena namjena treninga';
  const reason=structuralReason(run,false);
  if(reason)return reason;
  const part=run.section;
  if(!part||run.distanceMeters==null||Math.floor(run.distanceMeters)!==range.lengthMeters||
     part.totalMeters==null||part.totalMeters+1e-8<range.offsetMeters+range.lengthMeters)
    return 'Nije potvrđena cijela odabrana dionica';
  if(part.coverage==null||part.coverage<.95||part.pulseCoverage==null||part.pulseCoverage<.95||
     run.avgHeartRate==null||run.paceSecondsPerKm==null||run.elevationGain==null)
    return 'Nedostaje pouzdan zapis tempa, pulsa ili uspona na dionici';
  return null;
}

const legacyKey='gps.run.followup.v1',key='gps.run.followup.v2';
const url='/api/analytics/run-tracking';
export const maximum=12;
type Data={questions:Saved[];revision:number};
type State=Data & {sync:boolean;busy:boolean;error:string};
const empty:State={questions:[],revision:0,sync:false,busy:false,error:''};
const flags=['sleep','load','energy','weather','profile','allowUnknown'] as const;

// Reconstruct the allowlisted shape before sharing a local question with the server.
export function clean(s:Saved):Saved{
  const f=s?.filters;
  if(!s||typeof s.day!=='string'||!/^\d{4}-\d\d-\d\d$/.test(s.day)||!Number.isFinite(Date.parse(s.day))||
    shift(s.day,0)!==s.day||typeof s.id!=='string'||!/^[1-9]\d{0,19}$/.test(s.id)||
    (s.treadmill!==undefined&&typeof s.treadmill!=='boolean')||
    typeof s.question!=='string'||!Object.hasOwn(titles,s.question)||![1,2].includes(f?.exposure)||
    !['avgHeartRate','paceSecondsPerKm'].includes(f.metric)||typeof f.meal!=='string'||
    !(f.meal==='all'||Object.hasOwn(mealLabels,f.meal))||flags.some(k=>typeof f[k]!=='boolean'))throw Error();
  const part=s.section;
  if(part!==undefined&&(!part||!validSection(part)||s.treadmill||s.question==='drift'||f.weather||
    (part.weatherConsent??false)!==weatherQuestion(s.question)))throw Error();
  return {day:s.day,id:s.id,question:s.question,filters:{metric:f.metric,exposure:f.exposure,meal:f.meal,
    sleep:f.sleep,load:f.load,energy:f.energy,weather:f.weather,profile:f.profile,allowUnknown:false},
    ...(part?{section:{offsetMeters:part.offsetMeters,lengthMeters:part.lengthMeters,sameRoute:part.sameRoute,...(part.weatherConsent?{weatherConsent:true}:{})}}:{}),
    ...(s.treadmill===true?{treadmill:true}:{})};
}
export function questionKey(item:Saved){return JSON.stringify(clean(item))}
function validate(data:Data):Data{
  if(!Array.isArray(data?.questions)||data.questions.length>maximum||!Number.isSafeInteger(data.revision)||data.revision<0)throw Error();
  const questions=data.questions.map(clean);
  if(new Set(questions.map(questionKey)).size!==questions.length)throw Error();
  return {questions,revision:data.revision};
}
function readLocal():State{
  try{
    const previous=localStorage.getItem(key);
    if(previous){
      const data=JSON.parse(previous);
      return {...empty,...validate(data),sync:data.sync===true};
    }
    const legacy=localStorage.getItem(legacyKey);
    return legacy?{...empty,questions:[clean(JSON.parse(legacy))]}:empty;
  }catch{return {...empty,error:'Spremljene provjere nisu dostupne u ovom pregledniku.'}}
}
export const tracking=writable<State>(readLocal());
function persist(data:Data,sync:boolean){
  const next={...empty,...data,sync};
  try{
    localStorage.setItem(key,JSON.stringify({...data,sync}));
    localStorage.removeItem(legacyKey);
  }catch{
    next.error=sync?'Provjere su na poslužitelju. Ovaj preglednik ne može zapamtiti postavku.':
      'Preglednik ne može spremiti promjenu. Vrijedi samo do ponovnog učitavanja.';
  }
  tracking.set(next);
}
async function remote(questions?:Saved[],revision?:number):Promise<Data>{
  const options=questions?{method:'PUT',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({revision,questions})}:{};
  return validate(await requestJson<Data>(url,{...options,signal:AbortSignal.timeout(12000)}));
}
async function change(mode:'enable'|'refresh'|'edit',questions?:Saved[]){
  const state=get(tracking);
  if(state.busy||mode==='refresh'&&!state.sync)return;
  if(mode==='edit'&&!state.sync&&questions){
    persist({revision:0,questions},false);
    return;
  }
  tracking.set({...state,busy:true,error:''});
  try{
    let next=await remote(questions,state.revision);
    if(mode==='enable'){
      const all=new Map([...next.questions,...state.questions].map(q=>[questionKey(q),q]));
      if(all.size>maximum){
        tracking.set({...state,error:'Za spajanje treba najviše 12 različitih provjera. Ukloni suvišne i pokušaj ponovno.'});
        return;
      }
      if(all.size>next.questions.length)next=await remote(Array.from(all.values()),next.revision);
    }
    persist(next,true);
  }catch(error){
    const conflict=error instanceof DashboardApiError&&error.status===409;
    tracking.set({...state,error:conflict?'Provjere su izmijenjene na drugom uređaju. Osvježi ih i ponovi promjenu.':
      'Sinkronizacija nije uspjela. Prikazan je zadnji lokalni popis. Pokušaj ponovno.'});
  }
}
export function enableSync(){return change('enable')}
export function refreshSync(){return change('refresh')}
export function stopSync(){
  const state=get(tracking);
  if(!state.busy)persist({questions:state.questions,revision:0},false);
}
export function addQuestion(s:Saved){
  const {questions}=get(tracking);
  if(questions.length>=maximum||questions.some(item=>questionKey(item)===questionKey(s)))return;
  return change('edit',[...questions,clean(s)]);
}
export function removeQuestion(s:Saved){
  return change('edit',get(tracking).questions.filter(item=>questionKey(item)!==questionKey(s)));
}
export function watchTracking(){
  const events=new AbortController();
  const {signal}=events;
  window.addEventListener('storage',e=>{
    if((e.key===key||e.key===null)&&!get(tracking).busy)tracking.set(readLocal());
  },{signal});
  window.addEventListener('focus',()=>void refreshSync(),{signal});
  if(!get(tracking).busy)tracking.set(readLocal());
  void refreshSync();
  return ()=>events.abort();
}

export type Conditions=Record<string,SharedConditions>;
export const pairConditions=writable<Conditions>({});
export type Outcome={state:'blocked'|'conditions'|'neutral'|'supports'|'contrary';message:string};
export function check(s:Saved,baseline:EvidenceRun,current:EvidenceRun,conditions:Conditions,backward=false):Outcome{
  const reject=(message:string):Outcome=>({state:'blocked',message});
  if(baseline.id!==s.id||baseline.date!==s.day||current.date<=s.day||current.date>shift(s.day,90)||current.id===s.id)
    return reject('Potrebno je drugo trčanje u sljedećih 90 dana.');
  if(baseline.intent==='undecided'||current.intent==='undecided')return reject('Nepotvrđena namjena treninga.');
  if(current.type==='treadmill_running'&&!s.treadmill)return reject('Usporedba na traci nije uključena.');
  const q=s.question,f={...s.filters,allowUnknown:false};
  // Route similarity is attached to the candidate, which is the older run in a manual comparison.
  const candidate=backward?baseline:current;
  if(s.section){
    if(q==='drift'||(weatherQuestion(q)&&!s.section.weatherConsent)||f.weather||baseline.type==='treadmill_running')return reject('Ovo pitanje zahtijeva cijelo trčanje na otvorenom.');
    // With no eligible later workout, the server intentionally leaves the
    // anchor unloaded. Retain the candidate's specific reason in that case.
    const issue=measurementIssue(candidate,s.section)??measurementIssue(backward?current:baseline,s.section);
    if(issue)return reject(issue+'.');
    if(s.section.sameRoute&&candidate.section?.sameRoute!==true)
      return reject(candidate.section?.sameRoute===false?'Druga trasa dionice.':'Trasa dionice nije potvrđena.');
    if(candidate.section?.roleConfirmed===false)return reject('Dionice imaju različitu namjenu u planu.');
  }else if(baseline.section||current.section)return reject('Za ovo pitanje odaberi cijela trčanja.');
  if(q==='sleep')f.sleep=false;
  if(q==='load')f.load=false;
  if(q==='heat'||q==='wind')f.weather=false;
  const item=(run:EvidenceRun):EvidenceRow=>({run,...intake(run,f),conditions:conditions[run.id]});
  const a=item(current),b=item(baseline);
  // A backward lookup applies 10% to the newer distance. Always apply it to
  // the saved baseline in matchingReason, as the automatic check does.
  const disqualify=structuralReason(current,false)??(baseline.reason==='distance'?null:structuralReason(baseline,false))??
    matchingReason(b,a,{...f,weather:false,profile:false});
  if(disqualify)return reject(disqualify+'.');
  if(q==='carbs'&&(a.reason||b.reason))return reject('Provjeri dnevnike. '+(a.reason??b.reason)+'.');
  if((q==='carbs'||f.energy)&&f.exposure===2&&current.food[1].date===baseline.food[0].date)
    return reject('Dvodnevni unosi dijele isti dnevnik. Odaberi kasnije trčanje.');

  if(!s.section&&(weatherQuestion(q)||f.weather||f.profile)&&(!a.conditions||!b.conditions))
    return {state:'conditions',message:'Za provjeru učitaj uvjete obaju trčanja.'};
  const reason=matchingReason(b,a,f);
  if(reason)return reject(reason+'.');
  const pulse=f.metric==='avgHeartRate';
  const diff=pulse?current.avgHeartRate!-baseline.avgHeartRate!:current.paceSecondsPerKm!-baseline.paceSecondsPerKm!;
  const factor=(r:EvidenceRow)=>{
    const recorded=(k:'hrv'|'restingHeartRate'|'sleepSeconds')=>r.run.retained.includes(k)?null:r.run[k];
    const air=s.section?r.run.section?.weather:r.conditions;
    return {carbs:r.carbs,sleep:recorded('sleepSeconds'),load:r.run.load,heat:air?.temp,
      wind:air?.head,hrv:recorded('hrv'),rest:recorded('restingHeartRate'),
      effort:r.run.rpe,drift:r.conditions?.similarPace?r.conditions.pulseDelta:null}[q];
  };
  const x=factor(a),y=factor(b);
  if(x==null||y==null||![x,y,diff].every(Number.isFinite))
    return reject(s.section&&weatherQuestion(q)?'Nedostaje procjena uvjeta na točnoj dionici. Ponovi dohvat u povijesti.':q==='drift'?'Za obje aktivnosti treba poznat puls uz sličan tempo polovica.':
      'Za odabranu provjeru nedostaju usporediva mjerenja.');
  const unit={carbs:'g',sleep:'min',load:'bod.',heat:'°C',wind:'km/h',hrv:'ms',rest:'bpm',effort:'/10',drift:'bpm'}[q];
  const scale=q==='sleep'?60:1;
  const readings=q==='wind'?windText(y)+' → '+windText(x):fmt(y/scale)+' → '+fmt(x/scale)+' '+unit;
  const values=readings+' · '+(diff>0?'+':'')+fmt(diff)+(pulse?' bpm. ':' s/km. ');
  const neutral=(message:string):Outcome=>({state:'neutral',message:values+message});
  if(s.section&&candidate.section?.roleConfirmed!==true)
    return neutral('Opisna usporedba. Ista namjena ove dionice u planu nije potvrđena.');
  if(q==='carbs'&&!distinctCarbs(x,y))return neutral('Unosi UH previše su slični za provjeru pretpostavke.');
  if(((q==='heat'||q==='wind')&&Math.abs(x-y)<=3)||(q==='sleep'&&Math.abs(x-y)<=3600)||
    (q==='load'&&Math.abs(x-y)<=.1*(x+y)))
    return neutral('Razlika je unutar raspona sličnosti za taj čimbenik. Pretpostavka ostaje otvorena.');
  if(fmt(x/scale)===fmt(y/scale))return neutral('Odabrani pokazatelj nije se promijenio na prikazanoj preciznosti.');
  if(Math.abs(diff)<(pulse?3:5))return neutral('Razlika izvedbe je premala za isticanje.');
  if(s.section&&!pulse&&!movingConfirms(diff,current.section?.movingPace,baseline.section?.movingPace))
    return neutral('Tempo u kretanju ne potvrđuje razliku od barem 5 s/km u istom smjeru. Provjeri zaustavljanja na dionici.');
  const sign=['carbs','sleep','hrv'].includes(q)?-1:1;
  const supports=(x-y)*sign*diff>0;
  const verdict=supports?'Razlike su u skladu s pretpostavkom.':'Razlike idu protiv pretpostavke.';
  return {state:supports?'supports':'contrary',message:values+verdict+' Jedan par ne utvrđuje uzrok.'};
}

export function parseQuestions(questions:Saved[]){
  return validate({revision:0,questions}).questions;
}
export async function mergeQuestions(questions:Saved[]){
  const state=get(tracking);
  if(state.busy||state.error)throw Error();
  const next=new Map([...state.questions,...parseQuestions(questions)].map(q=>[questionKey(q),q]));
  if(next.size>maximum)throw Error();
  if(next.size>state.questions.length)await change('edit',[...next.values()]);
  if(get(tracking).error)throw Error();
}
export type Watch={day:string;id:string;number:number};
const watchKey='gps.run.intervals.v1';
export function validWatch(x:Watch){
  if(!x||typeof x.id!=='string'||!/^[1-9]\d{0,19}$/.test(x.id)||typeof x.day!=='string'||
    !/^\d{4}-\d\d-\d\d$/.test(x.day)||shift(x.day,0)!==x.day||
    !Number.isInteger(x.number)||x.number<1||x.number>150)throw Error();
  return {id:x.id,day:x.day,number:x.number};
}
function loadWatch(){
  try{const item=localStorage.getItem(watchKey);return item?validWatch(JSON.parse(item)):null}catch{return null}
}
export const watched=writable<Watch|null>(loadWatch());
export function setWatch(value:Watch|null){
  if(value)localStorage.setItem(watchKey,JSON.stringify(validWatch(value)));
  else localStorage.removeItem(watchKey);
  watched.set(value);
}
