<script lang="ts">
 import {onDestroy,untrack} from 'svelte';
 import {analytics} from '../lib/analyticsApi';
 let {id,day,name,initial,revision}:{id:string;day:string;name:string;initial:Review;revision:string}=$props();
 type Review={checkedAt:number|null;watchRpe:number|null;watchFeel:number|null;manualRpe:number|null;manualFeel:number|null};
 const names:Record<number,string>={0:'Vrlo slabo',25:'Slabo',50:'Uobičajeno',75:'Snažno',100:'Vrlo snažno'};
 let data=$state<Review|null>(untrack(()=>initial)), error=$state(''), busy=$state(false);
 let effort=$state<number|undefined>(), feel=$state<number|undefined>();
 const controller=new AbortController();
 const path=()=>'/activity-review/'+encodeURIComponent(id)+'?day='+day;
 let generation=0;
 async function load(){
  const version=++generation;
  try{const next=await analytics<Review>(path(),controller.signal);if(version!==generation)return;data=next;error=''}
  catch{if(!controller.signal.aborted)error='Ocjene trenutačno nisu dostupne.'}
 }
 $effect(()=>{
  const snapshot=initial;
  void revision;
  untrack(()=>{
   if(busy)return;
   data=snapshot;
   if(!snapshot.checkedAt||Date.now()/1000-snapshot.checkedAt>=300)void load();
  });
 });
 onDestroy(()=>controller.abort());
 async function save(){
  generation++;busy=true;
  try{data=await analytics<Review>(path(),controller.signal,{rpe:effort,feel});error='';effort=undefined;feel=undefined}
  catch{if(!controller.signal.aborted)error='Spremanje nije uspjelo.'}
  finally{busy=false}
 }
</script>
<article>
 <strong>{name}</strong>
 {#if data}
  {@const r=data.watchRpe??data.manualRpe}
  {@const f=data.watchFeel??data.manualFeel}
  <p>Težina treninga · {r==null?'Nije evidentirano':r+'/10 · '+(data.watchRpe!=null?'Garmin':'Ručni unos')}</p>
  <p>Osjećaj nakon treninga · {f==null?'Nije evidentirano':names[f]+' · '+(data.watchFeel!=null?'Garmin':'Ručni unos')}</p>
  {#if data.watchRpe==null || data.watchFeel==null}
   <details><summary>Dopuni osvrt</summary>
   {#if data.watchRpe==null}<label>Težina <input type="number" min="0" max="10" step="1" bind:value={effort}/></label>{/if}
   {#if data.watchFeel==null}<label>Osjećaj <select bind:value={feel}><option value={undefined}>Odaberi</option>{#each Object.entries(names) as [k,v]}<option value={Number(k)}>{v}</option>{/each}</select></label>{/if}
   <button onclick={save} disabled={busy||(effort==null&&feel==null)||(effort!=null&&(!Number.isInteger(effort)||effort<0||effort>10))}>Spremi osvrt</button>
   </details>
  {/if}
 {:else if !error}<small>Učitavanje ocjena…</small>{/if}
 {#if error}<p role="alert">{error}</p>{#if !data}<button onclick={load}>Pokušaj ponovno</button>{/if}{/if}
</article>
<style>
 article{padding:.65rem 0;border-bottom:1px solid var(--line)}p,small,label{display:block;margin:.3rem 0;color:var(--muted)}summary{cursor:pointer}select,input,button{margin:.25rem}
</style>
