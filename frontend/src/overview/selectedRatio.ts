import {analytics} from '../lib/analyticsApi';

type PointReply={ok:boolean;date:string;state?:string;observations:{date:string;ratio:number|null}[]};

// Same priority as Training Load: an exact-day primary-tracker archive point first;
// no point or failed read leaves the existing dated dashboard measurement in place.
export function watchSelectedRatio(day:string,today:boolean,show:(ratio:number|null)=>void) {
  const life=new AbortController();
  let active=false, request:AbortController|undefined;
  const visible=()=>!document.hidden && document.querySelector<HTMLElement>('main.shell')?.dataset.activeView==='overview';
  const read=async()=>{
    if(!visible() || request || !navigator.onLine)return;
    const token=request=new AbortController();
    try{
      const data=await analytics<PointReply>('/garmin-load-ratio-history?day='+day+'&selected_only=true',token.signal);
      if(token.signal.aborted || !data?.ok || data.date!==day || data.state==='archive_error' || !Array.isArray(data.observations))return;
      const n=data.observations.find(r=>r?.date===day)?.ratio;
      show(typeof n==='number' && Number.isFinite(n) && n>=0?n:null);
    }catch{ /* Keep the last confirmed value for this profile/date on transport failure. */ }
    finally{if(request===token)request=undefined}
  };
  const entry=()=>{
    if(!visible()){active=false;request?.abort();request=undefined;return}
    if(!active){active=true;void read()}
  };
  const options={signal:life.signal};
  document.addEventListener('visibilitychange',entry,options);
  window.addEventListener('dashboard:navigation',entry,options);
  window.addEventListener('online',read,options);
  if(today)window.addEventListener('dashboard:clock-minute',()=>{
    const rect=document.querySelector('[data-card="opterecenje"]')?.getBoundingClientRect();
    if(rect && rect.height>0 && rect.bottom>0 && rect.top<innerHeight)void read();
  },options);
  entry();
  return ()=>{life.abort();request?.abort()};
}
