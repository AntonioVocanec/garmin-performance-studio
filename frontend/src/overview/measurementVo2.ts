import {ArchiveScopeUnavailable,fetchArchive} from '../vo2/localArchive';

export type DatedVo2={date:string;value:number};
export type Vo2Receipt={representationScope?:string|null;unavailable?:boolean;hadArchive?:boolean};

// Passive, private, account-checked GET. Reuse its ETag and the shell's minute clock.
export function watchMeasurementVo2(node:HTMLElement,day:string,show:(point:DatedVo2|null,receipt:Vo2Receipt)=>void){
  const life=new AbortController();
  let previous:Awaited<ReturnType<typeof fetchArchive>>=null, request:AbortController|undefined;
  let hadArchive=false;
  const visible=()=>navigator.onLine && !document.hidden && node.isConnected && node.getClientRects().length>0
    && !node.closest('details:not([open])') && document.querySelector<HTMLElement>('main.shell')?.dataset.activeView==='overview';
  let wasVisible=false;
  const check=async()=>{
    wasVisible=visible();
    if(!wasVisible){
      request?.abort();
      // The next visible owner need not wait for an aborted read to settle.
      request=undefined;
      return;
    }
    if(request)return;
    const job=request=new AbortController();
    const timeout=setTimeout(()=>job.abort(),10000);
    try{
      const data=await fetchArchive(day,job.signal,previous??undefined);
      if(job.signal.aborted || !visible() || !data || previous===data)return;
      previous=data;hadArchive=true;
      const last=data.history.at(-1)?.date===day && data.date ? data.history.find(p=>p.date===data.date):null;
      show(last?.value!=null?{date:last.date,value:data.watchValue??last.value}:null,
        {representationScope:data.representationScope,hadArchive:true});
    }catch(error){
      if(error instanceof ArchiveScopeUnavailable&&!job.signal.aborted&&visible()){
        previous=null;
        show(null,{unavailable:true,hadArchive});
      }
      // A transient failure, in contrast, keeps the last confirmed reading.
    }
    finally{clearTimeout(timeout);if(request===job)request=undefined}
  };
  // Internal navigation within an already visible Overview is not a request
  // to refresh it. Opening its disclosure, in contrast, is a real return.
  const entry=()=>{if(!visible()||!wasVisible)void check()};
  window.addEventListener('dashboard:clock-minute',check,{signal:life.signal});
  window.addEventListener('dashboard:navigation',entry,{signal:life.signal});
  document.addEventListener('toggle',entry,{capture:true,signal:life.signal});
  // V1 uses buttons and the hidden attribute rather than native details.
  // Observe only the two local visibility owners, not the whole dashboard.
  const panel=node.closest('.v1-body'), card=node.closest('[data-card]');
  const observer=panel||card?new MutationObserver(entry):undefined;
  if(panel)observer?.observe(panel,{attributes:true,attributeFilter:['hidden']});
  if(card)observer?.observe(card,{attributes:true,attributeFilter:['hidden']});
  window.addEventListener('online',check,{signal:life.signal});
  document.addEventListener('visibilitychange',check,{signal:life.signal});
  void check();
  return ()=>{life.abort();observer?.disconnect();request?.abort()};
}
