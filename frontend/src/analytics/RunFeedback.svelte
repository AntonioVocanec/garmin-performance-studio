<script lang="ts">
 import {onMount} from 'svelte';
 import checkUrl from './runner-check.html?url&no-inline';
 import {dateText} from '../lib/runPerformance';
 let {activityId,day,preferred=$bindable('')}:{activityId:string;day:string;preferred?:string}=$props();
 const orderKey='gps.run.feedback.order.v1';
 let adapt=$state(true);
 function personalize(enabled:boolean){
  try{
   localStorage.setItem(orderKey,enabled?'1':'0');
   adapt=enabled;
  }catch{message='Redoslijed nije spremljen.'}
 }
 const syncKey='gps.run.feedback.sync.v1',endpoint='/api/analytics/run-feedback';
 const key='gps.run.feedback.v1';
 const ratings=['Da','Djelomično','Ne'];
 const reasons=['Puls i tempo','Dionice','Prehrana','Uvjeti','Nešto drugo'];
 type Answer={rating:string;reason:string;day?:string|null};
 type Answers=Record<string,Answer>;
 let sync=$state(false),busy=$state(false),history=$state(false),revision=$state(0);
 let local=$state<Answers>({}),answers=$state<Answers>({});
 const missing=$derived(Object.keys(local).filter(id=>!answers[id]));
 const timeline=$derived(Object.entries(answers).sort(([,a],[,b])=>(b.day??'').localeCompare(a.day??'')));
 let message=$state(''),failed=$state(false);
 const saved=$derived(answers[activityId]);
 const totals=$derived(Object.values(answers));
 // Only dated, helpful answers from prior days influence presentation.
 const favorite=$derived.by(()=>{
  const scores=new Map<string,number>();
  for(const [id,a] of timeline){
   if(id===activityId||!a.day||a.day>=day||a.rating!=='Da'||!a.reason||a.reason==='Nešto drugo')continue;
   scores.set(a.reason,(scores.get(a.reason)??0)+1);
  }
  const [first,second]=[...scores.entries()].sort((a,b)=>b[1]-a[1]);
  return first&&first[1]>=2&&first[1]>(second?.[1]??0)?first[0]:'';
 });
 $effect(()=>{preferred=adapt&&!failed?favorite:''});
 function read(){
  const raw=JSON.parse(localStorage.getItem(key)??'{}');
  return Object.fromEntries(Object.entries(raw).filter(([id,value])=>{
   const a=value as Answer;
   return /^\d{1,20}$/.test(id)&&a&&(a.day==null||typeof a.day==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(a.day))&&ratings.includes(a.rating)&&(!a.reason||reasons.includes(a.reason));
  })) as Record<string,Answer>;
 }
 let serial=0;
 async function exchange(next?:Answers){
  const token=++serial;
  busy=true;message='';
  try{
   const response=await fetch(endpoint,{cache:'no-store',...(next?{
    method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision,answers:next})
   }:{})});
   if(token!==serial)return;
   if(response.status===409&&next){
    await exchange();
    if(token+1===serial&&!failed)message='Drugi uređaj je izmijenio ocjene. Promjena nije spremljena. Provjeri ocjene i pokušaj ponovno.';
    return;
   }
   if(!response.ok)throw Error();
   const data=await response.json();
   if(token!==serial)return;
   if(!data.ok||!Number.isInteger(data.revision)||!data.answers)throw Error();
   revision=data.revision;
   answers=data.answers;
   failed=false;
   if(next)message='Ocjene su spremljene na poslužitelju.';
  }catch{
   if(token===serial)failed=true;
  }finally{if(token===serial)busy=false}
 }
 function refresh(){
  ++serial;busy=false;message='';
  try{
   adapt=localStorage.getItem(orderKey)!=='0';
   local=read();
   sync=localStorage.getItem(syncKey)==='1';
   if(sync)void exchange();
   else{answers=local;failed=false}
  }catch{failed=true}
 }
 function toggle(){
  try{
   if(sync)localStorage.removeItem(syncKey);
   else localStorage.setItem(syncKey,'1');
   answers={};
   refresh();
  }catch{failed=true}
 }
 onMount(()=>{
  refresh();
  function update(e:StorageEvent){
   if(e.key===orderKey||e.key===syncKey||e.key===null||e.key===key&&!sync)refresh();
  }
  function focus(){if(sync&&!busy)void exchange()}
  window.addEventListener('storage',update);
  window.addEventListener('focus',focus);
  return ()=>{
   ++serial;
   window.removeEventListener('storage',update);
   window.removeEventListener('focus',focus);
  };
 });
 function save(rating:string,reason=''){
  if(busy||sync&&failed)return;
  try{
   const next=sync?{...answers}:read();
   if(rating)next[activityId]={rating,reason,day};
   else delete next[activityId];
   if(sync){void exchange(next);return}
   if(Object.keys(next).length)localStorage.setItem(key,JSON.stringify(next));
   else localStorage.removeItem(key);
   answers=local=next;
   message=rating?'Ocjena je spremljena u ovom pregledniku.':'Ocjena je uklonjena.';
   failed=false;
  }catch{message='';failed=true}
 }
</script>

<details class="feedback">
 <summary>Je li zaključak objasnio tvoj osjećaj na trčanju?{saved?' · '+saved.rating:''}</summary>
 <small>{sync?'Uključena je sinkronizacija s ovim poslužiteljem.':'Ocjena ostaje u ovom pregledniku.'} Ocjena ne mijenja analizu. Možeš je promijeniti ili ukloniti.</small>
 <div role="group" aria-label="Korisnost zaključka">
  {#each ratings as value}
   <button class="btn" disabled={busy||sync&&failed} aria-pressed={saved?.rating===value} onclick={()=>save(value,saved?.rating===value?saved.reason:'')}>{value}</button>
  {/each}
 </div>
 {#if saved}
  <label>{saved.rating==='Da'?'Što ti je najviše pomoglo?':'Što je ostalo nejasno?'}
   <select disabled={busy||sync&&failed} value={saved.reason} onchange={e=>save(saved.rating,e.currentTarget.value)}>
    <option value="">Neobavezno</option>
    {#each reasons as reason}<option>{reason}</option>{/each}
   </select>
  </label>
  <button class="btn" disabled={busy||sync&&failed} onclick={()=>save('')}>Ukloni ocjenu</button>
 {/if}
 {#if failed}<p role="alert">{sync?'Ne mogu potvrditi stanje na poslužitelju. Osvježi ocjene prije uređivanja.':'Preglednik ne dopušta čitanje ili spremanje ocjene.'}</p>
 {:else if message}<p role="status">{message}</p>{/if}
 {#if totals.length}
  <small>Ocijenjena trčanja · {totals.length}</small>
  <p>{ratings.map(v=>v+' '+totals.filter(a=>a.rating===v).length).join(' · ')}</p>
  {#each reasons as reason}
   {@const unclear=totals.filter(a=>a.rating!=='Da'&&a.reason===reason).length}
   {#if unclear}<small>Ostalo nejasno · {reason} ({unclear})</small>{/if}
  {/each}
 {/if}
 <label class="personalize"><input type="checkbox" checked={adapt} onchange={e=>personalize(e.currentTarget.checked)}/> Prilagodi redoslijed detalja na ovom uređaju</label>
 <small aria-live="polite">{!adapt?'Prilagodba je isključena. Prikazujem standardni redoslijed.':preferred?'Kad je dostupna, prvo prikazujem temu „'+preferred+'”.':'Najkorisnija tema ide prva kad je odabereš uz „Da” na barem dva ranija trčanja i češće od ostalih.'} Rezultati i upozorenja ostaju isti.</small>
 {#if totals.length}
  <button class="btn" aria-expanded={history} onclick={()=>history=!history}>Povijest ocjena</button>
  {#if history}
   <ol>
    {#each timeline as [id,a]}
     <li>{a.day?dateText(a.day):'Bez datuma'} {id===activityId?'· ovo trčanje':''} · <b>{a.rating}</b> {a.reason?'· '+a.reason:''}</li>
    {/each}
   </ol>
  {/if}
 {/if}
 {#if sync}
  <small>Na drugim uređajima uključi sinkronizaciju na istom poslužitelju. Isključivanjem se vraćaju lokalne ocjene. Ocjene na poslužitelju ostaju spremljene.</small>
  <div>
   <button class="btn" disabled={busy} onclick={()=>exchange()}>Osvježi ocjene</button>
   <button class="btn" disabled={busy} onclick={toggle}>Isključi sinkronizaciju</button>
  </div>
  {#if missing.length&&!failed&&!busy}
   <small>Prenose se samo ocjene koje nedostaju na poslužitelju. Lokalne kopije ostaju u pregledniku.</small>
   <button class="btn" onclick={()=>exchange({...local,...answers})}>Prenesi lokalne ocjene ({missing.length})</button>
  {/if}
 {:else}
  <small>Za prikaz na drugim uređajima spremi ocjenu, razlog, datum i oznaku trčanja na ovaj poslužitelj. Prijašnje ocjene prenosiš zasebno. Garmin ne prima ocjene.</small>
  <button class="btn" onclick={toggle}>Uključi sinkronizaciju ocjena</button>
 {/if}
 <a href={checkUrl} target="_blank" rel="noopener noreferrer">Provjeri razumljivost na četiri primjera ↗</a>
 <small>Otvara se zasebna stranica s izmišljenim treninzima. Odgovori se ne šalju.</small>
 <a href={checkUrl} download="provjera-trcanja.html">Preuzmi primjere za drugog trkača</a>
</details>
<style>
 details{margin-top:.45rem;border-top:1px solid var(--line)}
 summary,a{cursor:pointer;min-height:44px;padding:.65rem 0;color:var(--cyan);font-weight:600}
 a{display:block;border-top:1px solid var(--line);margin-top:.7rem}
 small{display:block;color:var(--muted);font-size:.86rem}
 div{display:flex;flex-wrap:wrap;gap:.45rem;margin:.5rem 0}
 label{display:grid;grid-template-columns:minmax(0,1fr);gap:.3rem;margin-bottom:.6rem}
 .personalize{grid-template-columns:auto minmax(0,1fr);align-items:center;min-height:44px;margin:.3rem 0}
 .personalize input{width:1.15rem;min-height:1.15rem;height:1.15rem;accent-color:var(--cyan)}
 ol{padding-left:1.4rem;max-height:14rem;overflow:auto}
 button{white-space:normal}
 select,button{min-width:0;max-width:100%;min-height:44px}
 button[aria-pressed=true]{color:var(--mint);border-color:var(--mint);background:#61dca217}
 p{margin:.4rem 0}
</style>
