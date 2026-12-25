<script lang="ts">
  import {onMount} from 'svelte';
  import {zagrebToday} from '../lib/api';
  import {vaultReset} from './vault132';
  import {period,updateLog,ratings,reasons,type Log,type Mode} from './rhythm133';
  import {hhmm} from './signalsV1';
  let {scope,day,mode,ready}:{scope:string;day:string;mode:string;ready:boolean}=$props();
  let active=$state(false),refresh=$state(0),failed=$state(false),busy=$state(false);
  let log=$state.raw<Log>();
  $effect(()=>{void scope;void $vaultReset;log=undefined});
  const within=$derived(day>=period.first&&day<=period.last);
  const review=$derived.by(()=>{
    void refresh;
    return !!scope&&day===zagrebToday()&&day>=period.first&&day<='2027-01-03';
  });
  const current=$derived(log?.entries.find(x=>x.day===day&&x.mode===mode));
  onMount(()=>{
    const tab=document.getElementById('dashboard-view-overview');
    const sync=()=>{active=!document.hidden&&!!document.querySelector('#day-summary h1')?.getClientRects().length;refresh++};
    const observer=new MutationObserver(sync);
    const panel=document.getElementById('day-summary-panel');
    if(panel)observer.observe(panel,{attributes:true,attributeFilter:['hidden']});
    if(tab)observer.observe(tab,{attributes:true,attributeFilter:['class','hidden','style','aria-hidden']});
    sync();document.addEventListener('visibilitychange',sync);window.addEventListener('pageshow',sync);
    return ()=>{observer.disconnect();document.removeEventListener('visibilitychange',sync);window.removeEventListener('pageshow',sync)};
  });
  $effect(()=>{
    const id=scope,d=day,k=mode as Mode;
    const record=within&&ready&&active&&Object.hasOwn(reasons,k);
    void refresh;
    failed=false;
    if(!review||$vaultReset)return;
    let cancelled=false;
    const live=()=>!cancelled&&!document.hidden&&zagrebToday()===d&&!!document.querySelector('#day-summary h1')?.getClientRects().length;
    const timer=setTimeout(()=>{
      void updateLog(id,v=>{
        if(record&&!v.paused&&!v.entries.some(x=>x.day===d&&x.mode===k))
          v.entries.push({day:d,mode:k,time:hhmm(Date.now())});
      },live).then(v=>{if(!cancelled)log=v}).catch(()=>{if(!cancelled)failed=true});
    },record?900:0);
    return ()=>{cancelled=true;clearTimeout(timer)};
  });
  async function change(edit:(v:Log)=>void){
    busy=true;
    const id=scope,d=day;
    const valid=()=>id===scope&&d===day&&d===zagrebToday()&&!$vaultReset;
    try{
      const updated=await updateLog(id,edit,valid);
      if(valid()){log=updated;refresh++}
    }
    catch{if(valid())failed=true}
    finally{busy=false}
  }
</script>
{#if review&&!$vaultReset&&(within||log?.entries.length)}
  <details data-rhythm-review>
    <summary>Ritam sažetka · {log?new Set(log.entries.map(x=>x.day)).size+'/7 dana':failed?'nedostupno':'učitavanje…'}</summary>
    <p>14. – 20. prosinca 2026. · Prvo vrijeme prikaza i razlog za svaki način rada čuvaju se šifrirano u ovom pregledniku do 14 dana. Nema bilješki iz dnevnika. Brisanje je dostupno u postavkama privatnosti ispod.</p>
    {#if failed}<p role="status">Lokalna provjera ritma nije dostupna.</p>{/if}
    {#if within&&log}
      <button class="v1-link" disabled={busy} onclick={()=>change(v=>v.paused=!v.paused)}>{log.paused?'Nastavi provjeru':'Pauziraj provjeru'}</button>
      {#if current&&!log.paused}
        <p>Odgovara li ti vrijeme ovog prikaza?</p>
        <div role="group" aria-label="Ocjena vremena prikaza">
          {#each ratings as rating}
            <button class="v1-link" disabled={busy} aria-pressed={current.rating===rating} onclick={()=>{
              const key=current.mode;
              void change(v=>{const x=v.entries.find(x=>x.day===day&&x.mode===key);if(x)x.rating=rating});
            }}>{rating}</button>
          {/each}
        </div>
      {/if}
    {/if}
    {#each log?.entries??[] as x}
      <p>{x.day.slice(-2)}. 12. · {x.time} · {reasons[x.mode]}{x.rating?' · '+x.rating:''}</p>
    {/each}
  </details>
{/if}
<style>
  summary{cursor:pointer;padding:12px 0;font-weight:650}
  [role=group]{display:flex;flex-wrap:wrap;gap:var(--studio-ui-space-2,8px)}
  button{min-height:var(--studio-ui-touch,44px)}
  button[aria-pressed=true]{text-decoration:underline;font-weight:750}
  p{margin-block:8px}
</style>
