<script lang="ts">
  import {analyseRun,selectedRun} from '../lib/selectedRun';
</script>

{#if $selectedRun}
  {@const run = $selectedRun}
  {#if run.date && ['running','track_running','trail_running','treadmill_running'].includes(run.activityType)}
    <a class="analysis-link" href="#run-analysis" onclick={()=>analyseRun(run)}>Otvori analizu trčanja</a>
  {/if}
{/if}

<style>
  .analysis-link{display:inline-flex;align-items:center;min-height:var(--studio-ui-touch,44px);color:var(--cyan);font-size:var(--studio-ui-text-detail,var(--text-detail));font-weight:600;text-underline-offset:.2em}
</style>
