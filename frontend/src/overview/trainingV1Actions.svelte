<script lang="ts">
  import {overviewRunHref,openOverviewAnalysis,type OverviewWorkout} from '../lib/overviewTraining';
  import {jumpTraining} from './trainingV1';
  import Mark from './Mark.svelte';

  let {run,date}:{run:OverviewWorkout;date:string}=$props();
  function rate(){
    window.dispatchEvent(new CustomEvent('overview:rpe',{detail:{id:run.id,date:run.date,name:run.name}}));
  }
</script>

{#if run.canAnalyse}
  <div class="v1-run-actions">
    <a href={overviewRunHref(run)} data-rp="analysis" onclick={()=>openOverviewAnalysis(run)}>
      <Mark name="graph" size={17}/> Analiza trčanja <Mark name="arrow" size={16}/>
    </a>
    <div>
      <button type="button" data-rp="rpe" onclick={rate}><Mark name="pen" size={15}/> Ocijeni napor</button>
      {#if run.date===date}<button type="button" data-rp="flow" onclick={()=>jumpTraining('tijek',run.id)}>Tijek dana <Mark name="arrow" size={15}/></button>{/if}
    </div>
  </div>
{/if}

<style>
  .v1-run-actions{display:grid;gap:3px;margin-block:7px}
  .v1-run-actions a,.v1-run-actions button{display:inline-flex;align-items:center;justify-content:center;gap:6px;border:0;min-height:44px;padding:4px 8px;font-size:14px;font-weight:550;line-height:1.4;cursor:pointer}
  .v1-run-actions a{background:var(--ui-raised);color:var(--ui-action);border:1px solid var(--line);border-radius:var(--studio-ui-radius-control,10px);text-decoration:none}
  .v1-run-actions div{display:flex;align-items:center;justify-content:space-between;gap:4px;flex-wrap:wrap}
  .v1-run-actions button{background:transparent;color:var(--ui-action);padding-inline:1px;font-size:13px}
  .v1-run-actions button:hover{text-decoration:underline;text-underline-offset:3px}
</style>
