<script lang="ts">
  import {analytics} from '../../lib/analyticsApi';
  import type {Run as ReportRun} from '../../lib/trainingFuel';
  import type {WatchData} from '../WatchRating.svelte';
  import type {RunWeather} from '../RunConditions.svelte';
  import type {Snippet} from 'svelte';
  import type {Model,Run,Archive,AnalysisView,LapMode,Range,WorkBlock} from './studio/data';
  import Detail from './studio/Detail.svelte';
  import Review from './Review.svelte';
  type Rating=WatchData&{manualRpe:number|null;manualFeel:number|null};
  type Payload={run:Run;profile:Archive['profile'];review:Rating};
  let {run,revision,inspect,saved,weather,view,navigate,work,observations,hasRecovery,
    loaded=$bindable(false),lapMode=$bindable(''),group=$bindable(''),range=$bindable(null)}:{
    run:ReportRun;revision:number;inspect:(start:number,length:number)=>void;saved:()=>void;weather?:RunWeather;
    view:AnalysisView;navigate:(view:AnalysisView,mode?:LapMode)=>void;work?:WorkBlock[];observations?:Snippet;
    hasRecovery:boolean;loaded?:boolean;lapMode?:LapMode|'';group?:string;range?:Range|null
  }=$props();
  let data=$state.raw<Payload|null>(null),editing=$state.raw<Model|null>(null);
  let failed=$state(false),retry=$state(0);
  const id=$derived(run.id),day=$derived(run.date),type=$derived(run.type),distance=$derived(run.distanceMeters);
  $effect(()=>{loaded=data!==null});
  $effect(()=>{
    revision;retry;
    const request=new AbortController();
    const q=new URLSearchParams({day,type,route:'true'});
    failed=false;
    analytics<Payload>('/run-insights/'+encodeURIComponent(id)+'?'+q,request.signal).then(result=>{
      if(request.signal.aborted)return;
      const item=result.run;
      if(item.id!==id||item.day!==day||item.date.slice(0,10)!==day||type!==item.type||
        (distance!=null&&Math.abs(distance-item.s.distanceMeters)>.05))throw Error();
      // Refresh measurements even if GPS availability did not change. Ignore the
      // envelope timestamp so a nutrition-only update preserves chart selections.
      if(!data||JSON.stringify([data.run,data.profile])!==JSON.stringify([item,result.profile]))data=result;
      else if(JSON.stringify(data.review)!==JSON.stringify(result.review))data={...data,review:result.review};
    }).catch(()=>{if(!request.signal.aborted)failed=true});
    return ()=>request.abort();
  });
  function rated(value:Rating){
    if(data)data={...data,review:value};
    saved();
  }
</script>
{#if failed}
  <p role="alert">Obnova mjerenja nije uspjela. {data?'Prikazani su prethodni podaci.':''}
    <button class="btn" onclick={()=>retry++}>Ponovi dohvat</button>
  </p>
{/if}
{#if data}
  <div class="new-insights" data-activity={data.run.id}>
    {#key data.run}
      <Detail run={data.run} profile={data.profile} {inspect} {weather} review={model=>editing=model}
        rating={data.review} {work} {view} {navigate} {hasRecovery} {observations} bind:lapMode bind:group bind:range/>
    {/key}
  </div>
  {#if editing}
    <Review model={editing} initial={data.review} close={()=>editing=null} saved={rated}/>
  {/if}
{:else if !failed}
  <p role="status">Učitavam pokazatelje i grafove…</p>
{/if}
