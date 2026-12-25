<script lang="ts">
  import {daily, skin, variants, chosenConcept, changeDate, shift, dateText, type Concept} from './day';
  import {onMount} from 'svelte';
  import Mark from './Mark.svelte';
  import './overview.css';
  import {overviewHealth} from '../lib/overviewHealth';
  import Measurements from './Measurements.svelte';
  import OverviewV1 from './OverviewV1.svelte';
  import {scopeFor,watchIntraday,mergeIntraday,type IntradayUpdate} from './intradayRefresh';
  let {concept,versionOne=false}:{concept?:Concept;versionOne?:boolean}=$props();
  let intraday=$state.raw<IntradayUpdate|null>(null);
  const intradayDay=$derived(versionOne&&$daily?.payload.date===$daily?.today?$daily?.payload.date:'');
  const intradayOwner=$derived(scopeFor($daily));
  $effect(()=>{
    const day=intradayDay,scope=intradayOwner;
    intraday=null;
    if(day&&scope)return watchIntraday(day,scope,value=>{intraday=value});
  });
  let mode=$state<Concept>(chosenConcept()??'dan');
  function choose(id:Concept) {
    mode=id;
    const url=new URL(location.href);
    url.searchParams.set('pregled',id);
    if (url.hash.startsWith('#day-') || url.hash==='#training-weather') url.hash='overview-today';
    try { history.replaceState(history.state,'',url); } catch { /* Local HTML can disallow changes to the URL. */ }
  }
  onMount(()=>{
    const sync=()=>mode=chosenConcept()??mode;
    window.addEventListener('popstate',sync);
    return ()=>window.removeEventListener('popstate',sync);
  });
  $effect(()=>{
    if(concept) document.getElementById('dashboard-view-overview')!.dataset.concept=mode;
  });
</script>

{#if $daily}
  {@const snapshot=versionOne?mergeIntraday($daily,intraday):$daily}
  {@const h=overviewHealth(snapshot.payload.date,snapshot.payload,$skin,snapshot.today)}
  {@const date=snapshot.payload.date}
  {#if versionOne}
    {#key date}
      <OverviewV1 s={snapshot} {h}/>
    {/key}
  {:else if concept}
    <div class="ov" data-mode={mode}>
      <div class="ov-controls">
        <div class="ov-switch" role="group" aria-label="Koncept Pregleda">
          {#each variants as v}
            <button type="button" aria-pressed={mode===v.id} onclick={()=>choose(v.id)}><b>{v.key}</b>{v.name}</button>
          {/each}
        </div>
        <div class="ov-calendar">
          <button type="button" aria-label="Prethodni dan" onclick={()=>changeDate(shift(date,-1))}><Mark name="left"/></button>
          <time datetime={date}>{dateText(date,true)}</time>
          <button type="button" aria-label="Sljedeći dan" onclick={()=>changeDate(shift(date,1))}><Mark name="right"/></button>
          {#if date!==snapshot.today}<button type="button" class="ov-text" onclick={()=>changeDate(snapshot.today)}>Danas</button>{/if}
        </div>
      </div>
      {#key date}
        {#await import('./DayView.svelte') then layout}
          <layout.default s={snapshot} {h} {mode}/>
        {/await}
      {/key}
    </div>
  {:else if date<=snapshot.today}
    <details class="ov-more ov">
      <summary>Još mjerenja · san, oporavak, kretanje i zone pulsa</summary>
      <Measurements {h}/>
      <div class="ov-links">
        {#each variants as v}
          <a href={'?pregled='+v.id}>{v.key} · {v.name} ↗</a>
        {/each}
      </div>
    </details>
  {/if}
{/if}
