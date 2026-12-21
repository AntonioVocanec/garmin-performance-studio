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

export function withLocalArchive(app:{update:(day:string,p:Promise<Snapshot|null>,retry:()=>void)=>Promise<void>;destroy:()=>Promise<void>},load:(day:string,signal:AbortSignal)=>Promise<Snapshot|null>){
  let seq=0,controller:AbortController|undefined,cachedDay='',cached:Promise<Snapshot|null>|undefined;
  return {
    update(day:string, shared:Promise<Snapshot|null>, retry:()=>void) {
      const current=++seq;
      const settled=shared.then(value=>({value}),()=>({value:undefined}));
      if(cachedDay!==day||!cached) {
        controller?.abort();controller=new AbortController();cachedDay=day;
        cached=load(day,controller.signal).catch(()=>null);
      }
      const result=cached.then(async archive=>{
        if(!archive)return shared;
        // Don't wait for dashboard or Garmin to serve verified local history.
        void settled.then(({value})=>{
          if(value&&current===seq)void app.update(day,Promise.resolve(mergeCurrent(archive,value)),retry);
        });
        return archive;
      });
      return app.update(day,result,retry);
    },
    async destroy(){ ++seq;controller?.abort();await app.destroy(); }
  };
}

export async function fetchArchive(day:string,signal:AbortSignal){
  const res=await fetch('/api/analytics/vo2-history?day='+encodeURIComponent(day),{signal,cache:'no-store'});
  if(!res.ok)return null;
  return parseArchive(await res.json(),day);
}

