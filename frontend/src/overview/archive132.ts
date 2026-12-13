import {analytics} from '../lib/analyticsApi';
import {writable} from 'svelte/store';
import {shift} from './day';

type Status={days:number;pending:number;empty:Record<string,number>;start:string;end:string;
  state:'complete'|'waiting'|'ready'|'busy'|'limited'|'offline'|'failed'};
export const archiveStatus=writable<Status|null>(null);
export const archiveWorking=writable(false);
export const archiveInterrupted=writable(false);
export function watchArchive(today:string){
  const ctrl=new AbortController();
  const signal=ctrl.signal;
  let timer=0,running=false,lastAttempt=0;
  archiveStatus.set(null);archiveInterrupted.set(!navigator.onLine);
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
      if(signal.aborted||state.end!==shift(today,-1)||state.start!==shift(today,-90))return;
      archiveStatus.set(state);archiveInterrupted.set(false);
      if(state.state==='ready'&&state.pending>0&&!document.hidden&&navigator.onLine&&Date.now()-lastAttempt>=15000){
        lastAttempt=Date.now();
        archiveWorking.set(true);
        state=await analytics<Status>(path,signal,{});
        if(signal.aborted)return;
        archiveStatus.set(state);
      }
      if(state.state!=='complete')schedule(state.state==='ready'?20000:state.state==='busy'?30000:300000);
    }catch{
      if(!signal.aborted){
        archiveInterrupted.set(true);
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
