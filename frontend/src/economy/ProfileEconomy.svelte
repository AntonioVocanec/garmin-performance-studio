<script lang="ts">
  import {onMount} from 'svelte';
  import { zagrebToday } from '../lib/api';
  import { viewIsActive } from '../lib/dashboardViews';
  import Economy from './Economy.svelte';
  import { economyProfile } from './profile';

  let host:HTMLDivElement;
  let visible=$state(false);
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

</script>

<div class="in-dashboard" bind:this={host}>
  <Economy {...$economyProfile} source="Garmin Connect" activityLinks={visible} today={zagrebToday()}/>
</div>

<style>
  .in-dashboard { padding: clamp(10px, 2vw, 24px); }
</style>

