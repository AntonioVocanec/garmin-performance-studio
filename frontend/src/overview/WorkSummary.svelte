<script lang="ts">
  import {onDestroy} from 'svelte';
  import {analytics} from '../lib/analyticsApi';
  import {fmt,pace} from './day';
  import {workSummary,type Review} from './work131';
  let {id,day}:{id:string;day:string}=$props();
  let pending=$state(false),attempted=$state(false);
  let result=$state.raw<ReturnType<typeof workSummary>>(null);
  const controller=new AbortController();
  onDestroy(()=>controller.abort());
  async function load(){
    if(pending)return;
    pending=true;
    try{
      const data=await analytics<Review>('/run-review?'+new URLSearchParams({day,activityId:id}),controller.signal);
      if(!controller.signal.aborted)result=workSummary(data,id,day);
    }catch{result=null}
    finally{pending=false;attempted=true}
  }
</script>

<div class="effort" data-work-summary aria-live="polite">
  {#if result}
    <strong>Radne dionice · {result.count} · {fmt(result.meters/1000,' km',2)}</strong>
    <p>Ostvareno · {pace(result.pace)}{result.target?' · Cilj prema dionicama · '+pace(result.target):''}</p>
    {#if result.targets}
      <p>Unutar ±5 s/km od cilja · {result.hits}/{result.targets} dionica s potvrđenim ciljem.</p>
    {:else}
      <p>Sat nije potvrdio usporediv ciljani tempo. Prikazane su samo izmjerene radne dionice.</p>
    {/if}
    <small>Analiza trčanja · bez zagrijavanja, odmora i rastrčavanja.</small>
  {:else}
    {#if attempted&&!pending}<p>Radne dionice nisu potvrđene. Prosjek cijelog trčanja ostaje zaseban.</p>{/if}
    <button class="v1-link" type="button" disabled={pending} onclick={load}>
      {pending?'Provjeravam dionice…':attempted?'Pokušaj ponovno':'Usporedi radne dionice'}
    </button>
  {/if}
</div>

<style>
  .effort{border-left:2px solid var(--mint);padding:4px 12px;margin:12px 0;font-size:14px;line-height:1.5}
  p{margin:4px 0}
  small{color:var(--muted)}
  button{font:inherit;color:var(--mint);background:none;border:none;padding:7px 0;text-align:left;cursor:pointer}
</style>
