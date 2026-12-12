<script lang="ts">
  import {analyseRun,selectedRun} from '../lib/selectedRun';
  import RunConditions from './RunConditions.svelte';
  // Detail responses can refine the date without changing the weather request.
  const activityId = $derived($selectedRun?.activityId);
  const activityType = $derived($selectedRun?.activityType);
</script>

{#if $selectedRun}
  {@const run = $selectedRun}
  {#if run.date && ['running','track_running','trail_running','treadmill_running'].includes(run.activityType)}
    <a class="analysis-link" href="#run-analysis" onclick={()=>analyseRun(run)}>Otvori analizu trčanja</a>
  {/if}
  {#if activityId && activityType}
    <RunConditions {activityId} {activityType} />
  {/if}
{/if}

<style>
  .analysis-link{display:inline-flex;align-items:center;min-height:44px;color:var(--cyan);font-size:var(--text-detail);font-weight:600;text-underline-offset:.2em}
</style>
