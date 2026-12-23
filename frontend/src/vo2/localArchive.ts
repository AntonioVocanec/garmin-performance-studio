import type {Snapshot} from './series';

type Archived = Snapshot & {windowDays:number; dataDays:number; source:string; scope:string; initialized:boolean};

export function parseArchive(raw:unknown, day:string):Snapshot|null {
  if(!raw || typeof raw!=='object')return null;
  const r=raw as Archived;
  if(r.sport!=='running'||r.source!=='local-dated-archive'||r.scope!=='account-sport'||r.initialized!==true
      ||r.windowDays!==365||r.windowEnd!==day||!Array.isArray(r.history)||r.history.length!==365)return null;
  const end=Date.parse(day);
  if(!Number.isFinite(end))return null;
  const history=r.history.map((p,i)=>{
    const date=new Date(end-(364-i)*86400000).toISOString().slice(0,10);
    if(p?.date!==date||p.value!==null&&(typeof p.value!=='number'||!Number.isFinite(p.value)||p.value<=0||p.value>120))throw Error('Invalid dated archive');
    return {date,value:p.value};
  });
  const visible=history.filter(p=>p.value!==null);
  if(visible.length!==r.dataDays)return null;
  return {sport:'running',windowEnd:day,history,yearArchiveAvailable:true,date:visible.at(-1)?.date,
    watchValue:r.date===visible.at(-1)?.date&&Number.isInteger(r.watchValue)&&Number(r.watchValue)>0?r.watchValue:null};
}

export function mergeCurrent(archive:Snapshot, current?:Snapshot|null):Snapshot {
  if(!current||current.sport!=='running'||current.windowEnd!==archive.windowEnd||!Array.isArray(current.history))return archive;
  const byDay=new Map(archive.history.map(p=>[p.date,p]));
  for(const p of current.history) {
    if((p.sport===undefined||p.sport==='running')&&typeof p.value==='number'&&Number.isFinite(p.value)&&p.value>0&&p.value<=120&&byDay.has(p.date)){
      // For overlap the fresh, native dashboard record is authoritative.
      byDay.set(p.date,{date:p.date,value:p.value});
    }
  }
  const history=[...byDay.values()];const last=history.filter(p=>p.value!==null).at(-1)?.date;
  const watch=last===current.date&&typeof current.watchValue==='number'&&current.watchValue>0
    ? current.watchValue : last===archive.date && byDay.get(last??'')?.value===archive.history.find(p=>p.date===last)?.value ? archive.watchValue : null;
  return {...archive,history,date:last,watchValue:watch};
}

type Local = Snapshot & {etag?:string};
type Reader = (day:string, signal:AbortSignal, previous?:Local)=>Promise<Local|null>;

export function withLocalArchive(
  app:{update:(day:string,p:Promise<Snapshot|null>,retry:()=>void)=>Promise<void>;destroy:()=>Promise<void>},
  load:Reader, target?:HTMLElement
){
  let seq=0, day='', controller:AbortController|undefined;
  let cached:Local|undefined, pending:Promise<Local|null>|undefined;
  let current:Snapshot|null|undefined, retry=()=>{};
  function read(){
    if(pending)return pending;
    const job=controller=new AbortController();
    const timeout=setTimeout(()=>job.abort(),10000);
    pending=load(day,job.signal,cached).catch(()=>null).then(value=>{
      if(controller!==job)return null;
      if(value)cached=value;
      return value;
    }).finally(()=>{
      clearTimeout(timeout);
      if(controller===job)pending=undefined;
    });
    return pending;
  }
  // An unchanged local revision must not reset the graph, focus or selected range.
  async function check(){
    if(!day||pending||!target?.getClientRects().length||document.hidden||!navigator.onLine)return;
    const previous=cached, version=seq;
    const next=await read();
    if(next&&next!==previous&&version===seq){
      await app.update(day,Promise.resolve(mergeCurrent(next,current)),retry);
    }
  }
  const timer=target?setInterval(check,30000):undefined;
  if(target){
    document.addEventListener('visibilitychange',check);
    window.addEventListener('online',check);
    document.getElementById('refresh')?.addEventListener('click',check,true);
  }
  return {
    update(nextDay:string, shared:Promise<Snapshot|null>, onRetry:()=>void) {
      const version=++seq;
      if(day!==nextDay){
        controller?.abort();controller=undefined;cached=undefined;pending=undefined;day=nextDay;
      }
      current=undefined;
      retry=()=>{void check();onRetry()};
      const settled=shared.then(value=>{
        if(version===seq)current=value;
        return value;
      },()=>null);
      // Repeated publications during initial navigation reuse a confirmed day.
      // Manual refresh and the visible chart still check the archive revision.
      const source=pending??(cached?.date===day?Promise.resolve(cached):read());
      const result=source.then(archive=>{
        if(!archive)return shared;
        // The dashboard may arrive after an even newer local revision.
        void settled.then(value=>{
          if(value&&version===seq)void app.update(day,Promise.resolve(mergeCurrent(cached??archive,value)),retry);
        });
        return archive;
      });
      return app.update(day,result,retry);
    },
    async destroy(){
      ++seq;day='';controller?.abort();clearInterval(timer);
      if(target){
        document.removeEventListener('visibilitychange',check);
        window.removeEventListener('online',check);
        document.getElementById('refresh')?.removeEventListener('click',check,true);
      }
      await app.destroy();
    }
  };
}

export async function fetchArchive(day:string,signal:AbortSignal,previous?:Local){
  const res=await fetch('/api/analytics/vo2-history?day='+encodeURIComponent(day),{
    signal,cache:'no-store',headers:previous?.etag?{'If-None-Match':previous.etag}:{}
  });
  if(res.status===304&&previous)return previous;
  if(!res.ok)return null;
  if(previous?.etag&&res.headers.get('etag')===previous.etag)return previous;
  const snapshot=parseArchive(await res.json(),day);
  return snapshot?{...snapshot,etag:res.headers.get('etag')??undefined}:null;
}
