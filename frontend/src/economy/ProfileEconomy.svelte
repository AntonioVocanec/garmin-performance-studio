<script lang="ts">
  import {onMount} from 'svelte';
  import { analytics } from '../lib/analyticsApi';
  import { zagrebToday } from '../lib/api';
  import { viewIsActive } from '../lib/dashboardViews';
  import Economy from './Economy.svelte';
  import { economyProfile } from './profile';
  import { cachedEconomyRest, rememberEconomyRest, type RestEvidence } from './restTrend';

  let host:HTMLDivElement;
  let visible=$state(false);
  let proof=$state.raw<RestEvidence|null>(null);
  const selected=()=>document.querySelector<HTMLInputElement>('#date')?.value;
  onMount(()=>{
    const sync=()=>{visible=viewIsActive('performance')&&!host.closest('[hidden],details:not([open])');};
    const nav=new AbortController();
    window.addEventListener('dashboard:navigation',()=>queueMicrotask(sync),{signal:nav.signal});
    document.addEventListener('toggle',sync,{capture:true,signal:nav.signal});
    const group=host.closest('[data-nav-group]');
    const observer=new MutationObserver(sync);
    if(group)observer.observe(group,{attributes:true,attributeFilter:['hidden']});
    sync();
    return ()=>{nav.abort();observer.disconnect();};
  });
  const selectedTarget=$derived($economyProfile.target);
  const ready=$derived($economyProfile.status==='ready');
  $effect(()=>{
    const day=selectedTarget;
    proof=null;
    if(!visible||!ready||!/^\d{4}-\d{2}-\d{2}$/.test(day)||selected()!==day)return;
    const cached=cachedEconomyRest(day);
    if(cached){proof=cached;return;}
    const fetch=new AbortController();
    void analytics('/training-log?day='+encodeURIComponent(day),fetch.signal).then(result=>{
      if(!fetch.signal.aborted&&selected()===day)proof=rememberEconomyRest(result,day);
    }).catch(()=>{ /* The chart stays usable, with no inheritance on unknown days. */ });
    return ()=>fetch.abort();
  });
</script>

<div class="in-dashboard" bind:this={host}>
  <Economy {...$economyProfile} source="Garmin Connect" {proof} today={zagrebToday()}/>
</div>

<style>
  .in-dashboard { padding: clamp(10px, 2vw, 24px); }
</style>
