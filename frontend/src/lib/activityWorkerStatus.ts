import {derived,writable} from 'svelte/store';
import {analytics} from './analyticsApi';

export const sessionLabels={
  unknown:'Prijava još nije provjerena.', verified:'Prijava je potvrđena pri zadnjoj provjeri.',
  due:'Prijavu za Studio treba obnoviti.', renewing:'Obnova prijave je u tijeku.',
  renewed:'Prijava je uspješno obnovljena.', sign_in_required:'Garmin traži novu prijavu.',
  denied:'Prijava na Garmin nije uspjela.', wrong_profile:'Garmin račun ne odgovara ovoj arhivi.',
  limited:'Garmin privremeno ograničava provjeru prijave.', unavailable:'Prijavu trenutačno nije moguće provjeriti.'
} as const;
type Session=keyof typeof sessionLabels;
export type Status={enabled:boolean;running:boolean;wait?:number;reason?:string|null;restartPending:boolean;
  workerState?:'running'|'recovered'|'stopped'|'unknown';storageState?:'retrying'|'uncertain';session:{state:Session;checkedAt:number|null;sequence?:number}};
type Reply={activitySync?:Status};
export const requiresSignIn=(s:Session)=>s==='denied'||s==='due'||s==='sign_in_required'||s==='wrong_profile';
export const activityStatus=writable<Status|null>(null);
const authIssue=writable(false),workerIssue=writable(false),storageIssue=writable(false);
export const activityAlert=derived([storageIssue,authIssue,workerIssue],([$storage,$auth,$worker])=>$storage?'storage':$auth?'auth':$worker?'worker':null);
export const openActivitySettings=writable(false);
let reading:Promise<Status|null>|undefined, revision=0, lastRead=-Infinity;
let lastObservation:Status['session']|null=null, highestSequence=0;
// A successful POST acknowledges a worker request, not a Garmin sign-in.
function accept(data:Reply):Status{
  let s=data.activitySync;
  if(!s||typeof s.enabled!=='boolean'||typeof s.running!=='boolean'||typeof s.restartPending!=='boolean'
    ||!s.session||!Object.prototype.hasOwnProperty.call(sessionLabels,s.session.state))throw Error();
  // The pending disk write does not establish a new durable account observation.
  if(s.reason==='storage')s={...s,session:lastObservation??{state:'unknown',checkedAt:null}};
  const outcome=s.session, when=outcome.checkedAt;
  const dated=typeof when==='number'&&Number.isFinite(when)&&when>0;
  if(requiresSignIn(outcome.state)||outcome.state==='verified'||outcome.state==='renewed'){
    const previous=lastObservation?.checkedAt, raw=outcome.sequence;
    const seq=typeof raw==='number'&&Number.isSafeInteger(raw)&&raw>0?raw:0;
    const blocked=seq ? (seq<highestSequence||(seq===highestSequence&&lastObservation?.state!==outcome.state))
      : (!requiresSignIn(outcome.state)&&(highestSequence>0||!dated||(typeof previous==='number'&&when<previous)));
    if(blocked){
      s={...s,session:lastObservation??{state:'unknown',checkedAt:null}};
    }else{
      lastObservation=outcome;highestSequence=Math.max(seq,highestSequence);
      authIssue.set(requiresSignIn(outcome.state));
    }
  }
  if(s.workerState==='stopped')workerIssue.set(true);
  if(s.workerState==='running'||s.workerState==='recovered')workerIssue.set(false);
  if(s.reason==='storage'&&s.storageState==='uncertain')storageIssue.set(true);
  else if(s.reason!=='storage'&&s.storageState==null)storageIssue.set(false);
  activityStatus.set(s);
  return s;
}
export function readActivityStatus(){
  if(reading)return reading;
  const owner=revision;
  lastRead=performance.now();
  const job=analytics<Reply>('/activity-sync/status',AbortSignal.timeout(15000)).then(d=>owner===revision?accept(d):null)
    .catch(()=>{if(owner===revision)activityStatus.set(null);return null});
  reading=job;void job.finally(()=>{if(reading===job)reading=undefined});
  return job;
}
export async function restartActivityWorker(){
  const owner=++revision;
  reading=undefined;
  try{
    const data=await analytics<Reply>('/activity-sync',AbortSignal.timeout(15000),{action:'restart'});
    return owner===revision?accept(data):null;
  }finally{
    // A read begun during a mutation is not a valid subsequent manual verification, even if its acknowledgement was lost.
    if(revision===owner){++revision;reading=undefined}
  }
}
export function watchActivityStatus(){
  const life=new AbortController();
  const check=()=>{if(navigator.onLine&&!document.hidden&&performance.now()-lastRead>=15000)void readActivityStatus()};
  window.addEventListener('dashboard:clock-minute',check,{signal:life.signal});
  document.addEventListener('visibilitychange',check,{signal:life.signal});
  window.addEventListener('online',check,{signal:life.signal});
  check();
  return ()=>life.abort();
}