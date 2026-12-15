<script lang="ts">
 import {onMount} from 'svelte';
 import checkUrl from './runner-check.html?url&no-inline';
 let {activityId}:{activityId:string}=$props();
 const key='gps.run.feedback.v1';
 const ratings=['Da','Djelomično','Ne'];
 const reasons=['Puls i tempo','Dionice','Prehrana','Uvjeti','Nešto drugo'];
 type Answer={rating:string;reason:string};
 let answers=$state<Record<string,Answer>>({});
 let message=$state(''),failed=$state(false);
 const saved=$derived(answers[activityId]);
 const totals=$derived(Object.values(answers));
 function read(){
  const raw=JSON.parse(localStorage.getItem(key)??'{}');
  return Object.fromEntries(Object.entries(raw).filter(([id,value])=>{
   const a=value as Answer;
   return /^\d+$/.test(id)&&a&&ratings.includes(a.rating)&&(!a.reason||reasons.includes(a.reason));
  })) as Record<string,Answer>;
 }
 function refresh(){
  message='';
  try{answers=read();failed=false}catch{failed=true}
 }
 onMount(()=>{
  refresh();
  function update(e:StorageEvent){if(e.key===key||e.key===null)refresh()}
  window.addEventListener('storage',update);
  return ()=>window.removeEventListener('storage',update);
 });
 function save(rating:string,reason=''){
  try{
   const next=read();
   if(rating)next[activityId]={rating,reason};
   else delete next[activityId];
   if(Object.keys(next).length)localStorage.setItem(key,JSON.stringify(next));
   else localStorage.removeItem(key);
   answers=next;
   message=rating?'Ocjena je spremljena u ovom pregledniku.':'Ocjena je uklonjena.';
   failed=false;
  }catch{message='';failed=true}
 }
</script>

<details class="feedback">
 <summary>Je li zaključak objasnio tvoj osjećaj na trčanju?{saved?' · '+saved.rating:''}</summary>
 <small>Ocjena ostaje u ovom pregledniku i ne mijenja analizu. Možeš je promijeniti ili ukloniti.</small>
 <div role="group" aria-label="Korisnost zaključka">
  {#each ratings as value}
   <button class="btn" aria-pressed={saved?.rating===value} onclick={()=>save(value,saved?.rating===value?saved.reason:'')}>{value}</button>
  {/each}
 </div>
 {#if saved}
  <label>{saved.rating==='Da'?'Što ti je najviše pomoglo?':'Što je ostalo nejasno?'}
   <select value={saved.reason} onchange={e=>save(saved.rating,e.currentTarget.value)}>
    <option value="">Neobavezno</option>
    {#each reasons as reason}<option>{reason}</option>{/each}
   </select>
  </label>
  <button class="btn" onclick={()=>save('')}>Ukloni ocjenu</button>
 {/if}
 {#if failed}<p role="alert">Preglednik ne dopušta čitanje ili spremanje ocjene.</p>
 {:else if message}<p role="status">{message}</p>{/if}
 {#if totals.length}
  <small>Ocijenjena trčanja · {totals.length}</small>
  <p>{ratings.map(v=>v+' '+totals.filter(a=>a.rating===v).length).join(' · ')}</p>
  {#each reasons as reason}
   {@const unclear=totals.filter(a=>a.rating!=='Da'&&a.reason===reason).length}
   {#if unclear}<small>Ostalo nejasno · {reason} ({unclear})</small>{/if}
  {/each}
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
 select,button{min-width:0;max-width:100%;min-height:44px}
 button[aria-pressed=true]{color:var(--mint);border-color:var(--mint);background:#61dca217}
 p{margin:.4rem 0}
</style>
