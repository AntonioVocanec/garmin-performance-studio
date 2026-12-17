<script lang="ts">
 import {numberText as fmt,shift} from '../lib/analyticsApi';
 import {nutritionApi} from '../lib/nutritionApi';
 import {dateText,diff,pace,percentile,type Local,type N} from '../lib/runPerformance';

 let {local}:{local:Local}=$props();
 type Weight={date:string;weightKg:number;measuredAtMs:N};
 type Weights={status:string;history:Weight[];latest?:Weight|null;stale?:boolean;historyAvailable?:boolean};
 const data=$derived(local.diagnostics!);
 const current=$derived(data.current);
 const start=$derived(shift(current.day,-180));
 const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Zagreb'});
 const clock=new Intl.DateTimeFormat('hr-HR',{timeZone:'Europe/Zagreb',hour:'2-digit',minute:'2-digit'});
 const validTime=(t:N|undefined,day:string):t is number=>t!=null&&Number.isSafeInteger(t)&&t>0&&t<=Date.now()&&date.format(t)===day;
 let loading=$state(false),result=$state.raw<Weights|null>(null);
 let request:AbortController|undefined;
 $effect(()=>{
  // Cancel an in-flight lookup and reset opt-in when changing the selected run.
  void local.activityId;
  void local.day;
  result=null;
  loading=false;
  return ()=>request?.abort();
 });
 async function load(){
  if(loading)return;
  loading=true;
  const controller=request=new AbortController();
  try{
   const path='/trends/weight?start='+start+'&end='+current.day+(result?'&force=true':'');
   const weights=await nutritionApi<Weights>(path,'GET',undefined,controller.signal);
   if(!controller.signal.aborted)result=weights;
  }catch{
   if(!controller.signal.aborted)result={status:'unavailable',history:[]};
  }finally{if(!controller.signal.aborted)loading=false}
 }
 // Preserve the actual measurement date, including when Garmin returns only its latest entry.
 const measurements=$derived.by(()=>{
  const byDay=new Map<string,Weight>();
  if(!result||result.stale||result.status==='unavailable')return byDay;
  for(const w of result.history.length?result.history:result.latest?[result.latest]:[]){
   if(w.date<start||w.date>current.day||!Number.isFinite(w.weightKg)||w.weightKg<=0)continue;
   if(w.measuredAtMs!=null&&!validTime(w.measuredAtMs,w.date))continue;
   const earlier=byDay.get(w.date);
   if(!earlier||w.measuredAtMs!=null&&(earlier.measuredAtMs==null||w.measuredAtMs<earlier.measuredAtMs))byDay.set(w.date,w);
  }
  return byDay;
 });
 function before(day:string,t?:N){
  const w=measurements.get(day);
  return w?.measuredAtMs!=null&&validTime(t,day)&&w.measuredAtMs<t?w.weightKg:null;
 }
 const runMass=$derived(before(current.day,local.facts?.startMs));
 const ratio=$derived(runMass!=null&&current.carbs!=null&&!current.diaryIssue&&current.diary===shift(current.day,-1)?current.carbs/runMass:null);
 const rows=$derived([-3,-2,-1,0].map(offset=>{
  const day=shift(current.day,offset),w=measurements.get(day);
  const t=w?.measuredAtMs;
  const when=t==null?'Vrijeme nepoznato':clock.format(t);
  const status=offset!==0||t==null?'':!validTime(local.facts?.startMs,day)?' · start nepoznat':
   runMass!=null?' · prije starta':t===local.facts.startMs?' · na startu':' · nakon starta';
  const last=offset===-3?null:measurements.get(shift(day,-1));
  const change=w&&t!=null&&last?.measuredAtMs!=null&&(offset!==0||runMass!=null)?w.weightKg-last.weightKg:null;
  return {day,w,when,status,change};
 }));
 const historyCoverage=$derived.by(()=>{
  const days=new Set<string>(),weighed=new Set<string>(),complete=new Set<string>();
  for(const h of data.history){
   if(h.day>=current.day||h.day<start||!h.expected||!h.measured||h.measured<.9*h.expected||
      h.pace==null||h.pulse==null||('partial' in h&&h.partial===true))continue;
   days.add(h.day);
   if(before(h.day,h.startMs)==null)continue;
   weighed.add(h.day);
   if(h.diary===shift(h.day,-1)&&!h.diaryIssue&&h.carbs!=null)complete.add(h.day);
  }
  return {total:days.size,weighed:weighed.size,complete:complete.size};
 });
 const peers=$derived.by(()=>{
  const matched=new Map<string,{mass:number;ratio:number;pulse:number;pace:number}>();
  if(current.pace==null||current.pulse==null||ratio==null||local.facts?.sensor.status!=='ok')return [];
  for(const h of data.history){
   if(h.day>=current.day||h.day<start||h.diary!==shift(h.day,-1)||h.diaryIssue||h.carbs==null||
      ('partial' in h&&h.partial===true)||!h.expected||!h.measured||h.measured<.9*h.expected||
      h.pace==null||h.pulse==null||Math.abs(h.pace-current.pace)>6||matched.has(h.day))continue;
   const mass=before(h.day,h.startMs);
   if(mass!=null)matched.set(h.day,{mass,ratio:h.carbs/mass,pulse:h.pulse,pace:h.pace});
  }
  return [...matched.entries()].map(([day,values])=>({day,...values}));
 });
 const median=(key:'mass'|'ratio'|'pulse'|'pace')=>percentile(peers.map(r=>r[key]));
</script>

<div class="mass">
 <button class="btn" aria-disabled={loading} onclick={load}>{loading?'Učitavam vaganja…':result?'Ponovi provjeru vaganja':'Usporedi masu, unos UH i puls'}</button>
 <div role="status">
 {#if result?.stale}
  <p>Garminovi podaci o vaganju su zastarjeli. Ponovi provjeru za usporedbu.</p>
 {:else if result?.status==='unavailable'}
  <p>Garminova vaganja nisu dostupna. Pokušaj ponovno.</p>
 {:else if result}
  {#if result.status==='partial'}<small>Dio Garminovih podataka nije dostupan.</small>{/if}
  {#each rows as row}
   <div class="weigh">
    <span>{dateText(row.day)}</span>
    {#if row.w}
     <span><b>{fmt(row.w.weightKg,2)} kg</b>{row.change!=null?' ('+diff(row.change,2)+' kg)':''}
      <small>{row.when}{row.status}</small></span>
    {:else}<span>{result.historyAvailable===false?'Podatak nije dostupan':'Bez mjerenja'}</span>{/if}
   </div>
  {/each}
  <small>Promjenu računamo između prvih vaganja s poznatim vremenom u dva uzastopna dana. Na dan trčanja računamo samo vaganje prije starta. Vrijeme je prikazano za Zagreb.</small>
  {#if historyCoverage.total&&result.historyAvailable!==false}
   <small>Raniji slični treninzi s provjerenim pulsom i tempom u 180 dana · {historyCoverage.total} datuma.
    Vaganje prije starta imamo za {historyCoverage.weighed} od {historyCoverage.total}, a uz njega i potvrđen unos UH dan prije za {historyCoverage.complete}.
    Za usporedbu s odabranim trčanjem provjeravamo još i razliku tempa.</small>
  {:else if result.historyAvailable===false}
   <small>Povijest vaganja nije dostupna. Broj vaganja prije ranijih trčanja nije poznat.</small>
  {/if}
  {#if runMass==null}
   <p>Za usporedbu treba potvrđeno vaganje na dan trčanja prije starta.</p>
  {:else if ratio==null}
   <p>Za izračun nedostaje potvrđen unos ugljikohidrata dan prije trčanja.</p>
  {:else}
   <p>Dan prije trčanja unio si {fmt(current.carbs)} g ugljikohidrata, odnosno <b>{fmt(ratio,2)} g/kg</b> prema vaganju prije starta {dateText(current.day)}</p>
   {#if current.pulse==null||current.pace==null||local.facts?.sensor.status!=='ok'}
    <small>Za usporedbu provjeri tempo i zapis pulsa odabranog trčanja.</small>
   {:else if result.historyAvailable!==false}
    {#if peers.length>=3}
     <p>Broj ranijih datuma u usporedbi · {peers.length}</p>
     <table aria-label="Odabrano trčanje i medijani ranijih datuma">
      <thead><tr><th scope="col">Mjera</th><th scope="col">Odabrano</th><th scope="col">Medijan</th></tr></thead>
      <tbody>
       <tr><th scope="row">Masa</th><td>{fmt(runMass,2)} kg</td><td>{fmt(median('mass'),2)} kg</td></tr>
       <tr><th scope="row">UH dan prije</th><td>{fmt(ratio,2)} g/kg</td><td>{fmt(median('ratio'),2)} g/kg</td></tr>
       <tr><th scope="row">Min/km</th><td>{pace(current.pace)}</td><td>{pace(median('pace'))}</td></tr>
       <tr><th scope="row">Puls</th><td>{fmt(current.pulse)} bpm</td><td>{fmt(median('pulse'))} bpm</td></tr>
      </tbody>
     </table>
     <details>
      <summary>Datumi vaganja prije starta · {peers.length}</summary>
      {#each peers as peer}
       <small>{dateText(peer.day)} · {fmt(peer.mass,2)} kg · {fmt(peer.ratio,2)} g/kg</small>
      {/each}
     </details>
    {:else}<p>Usporedivi raniji datumi · {peers.length} od potrebna 3.</p>{/if}
    <small>U prethodnih 180 dana tražimo slična trčanja uz razliku tempa do 6 s/km, pokrivenost pulsa na najmanje 90 % punih kilometara, vaganje prije starta i potvrđen unos dan ranije. Iz tih podataka ne možemo zaključiti jesu li masa ili prehrana utjecale na puls.</small>
   {/if}
  {/if}
 {/if}
 </div>
</div>

<style>
 .mass{margin-top:.65rem;overflow-wrap:anywhere}
 button{white-space:normal;max-width:100%}
 .weigh{display:flex;align-items:baseline;justify-content:space-between;flex-wrap:wrap;gap:.1rem .5rem;padding:.45rem 0;border-bottom:1px solid var(--line)}
 .weigh span+span{margin-left:auto;text-align:right}
 table{width:100%;min-width:0;table-layout:fixed;border-collapse:collapse;font-size:.86rem}
 td,th{padding:.35rem .1rem;text-align:right;border-bottom:1px solid var(--line);white-space:normal}
 th:first-child{text-align:left}
 tbody th{font-weight:400}
 td:first-of-type{color:var(--cyan)}
 p{margin:.5rem 0}
 small{display:block;color:var(--muted);font-size:.87rem;margin-top:.25rem}
</style>
