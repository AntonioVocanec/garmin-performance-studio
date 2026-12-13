import {analytics} from '../lib/analyticsApi';
import {writable} from 'svelte/store';
import {zagrebToday} from '../lib/api';
import {shift} from './day';

type Status={confirmed?:Record<string,number>;latestSuccess?:string|null;days:number;pending:number;empty:Record<string,number>;start:string;end:string;
  state:'complete'|'waiting'|'ready'|'busy'|'limited'|'offline'|'failed'};
export const archiveStatus=writable<Status|null>(null);
export const archiveWorking=writable(false);
export const archiveFailed=writable(false);
export const archiveInterrupted=writable(false);
export function watchArchive(today:string){
  const ctrl=new AbortController();
  const signal=ctrl.signal;
  const valid=(r:Status)=>r.end===shift(today,-1)&&r.start===shift(today,-90)&&
    Number.isInteger(r.days)&&r.days>=0&&r.days<=90&&Number.isInteger(r.pending)&&
    r.pending>=90-r.days&&r.pending<=4*(90-r.days)&&!!r.empty&&
    (r.state!=='complete'||r.pending===0);
  let timer=0,running=false,lastAttempt=0;
  archiveStatus.set(null);archiveFailed.set(false);archiveInterrupted.set(!navigator.onLine);
  function schedule(ms:number){
    clearTimeout(timer);
    if(!signal.aborted)timer=window.setTimeout(()=>void check(),ms);
  }
  async function check(){
    if(running||signal.aborted||document.hidden||!navigator.onLine)return;
    running=true;
    try{
      const path='/overview-archive';
      let state=await analytics<Status>(path,signal);
      if(signal.aborted||today!==zagrebToday())return;
      if(!valid(state))throw Error('Neočekivano razdoblje arhive');
      archiveStatus.set(state);archiveInterrupted.set(false);archiveFailed.set(false);
      if(state.state==='ready'&&state.pending>0&&!document.hidden&&navigator.onLine&&Date.now()-lastAttempt>=15000){
        lastAttempt=Date.now();
        archiveWorking.set(true);
        state=await analytics<Status>(path,signal,{});
        if(signal.aborted||today!==zagrebToday())return;
        if(!valid(state))throw Error('Neočekivano razdoblje arhive');
        archiveStatus.set(state);
      }
      if(!signal.aborted&&state.state!=='complete')schedule(state.state==='ready'?20000:state.state==='busy'?30000:300000);
    }catch{
      if(!signal.aborted){
        archiveFailed.set(true);archiveInterrupted.set(!navigator.onLine);
        archiveStatus.update(v=>v?{...v,state:'failed'}:null);
        schedule(300000);
      }
    }finally{running=false;if(!signal.aborted)archiveWorking.set(false)}
  }
  const offline=()=>archiveInterrupted.set(true);
  window.addEventListener('offline',offline);
  const resume=()=>{if(!document.hidden)schedule(1100)};
  document.addEventListener('visibilitychange',resume);
  window.addEventListener('online',resume);
  window.addEventListener('pageshow',resume);
  schedule(1200);
  return ()=>{
    ctrl.abort();clearTimeout(timer);archiveWorking.set(false);
    document.removeEventListener('visibilitychange',resume);
    window.removeEventListener('online',resume);
    window.removeEventListener('offline',offline);
    window.removeEventListener('pageshow',resume);
  };
}
