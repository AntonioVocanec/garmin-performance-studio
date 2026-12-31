<script lang="ts">
  import {type OverviewWorkout, openOverviewActivity,openOverviewAnalysis} from '../lib/overviewTraining';
  import {duration,fmt,pace} from './day';
  import Mark from './Mark.svelte';
  let {a}:{a:OverviewWorkout}=$props();
</script>
<div class="ov-session">
  <div class="ov-between">
    <h3>{a.name}</h3>
    {#if a.id}<a href="#activity-details" aria-label={'Detalji aktivnosti · '+a.name} onclick={()=>openOverviewActivity(a)}>Detalji ↗</a>{/if}
  </div>
  <div class="ov-facts">
    {#if a.km!=null}<strong>{fmt(a.km,' km',2)}</strong>{/if}
    {#if a.seconds!=null}<b>{duration(a.seconds)}</b>{/if}
    {#if a.pace}<b>{pace(a.pace)}</b>{:else if a.speed}<b>{fmt(a.speed,' km/h',1)}</b>{/if}
    {#if a.heartRate}<span>{fmt(a.heartRate,' bpm')}</span>{/if}
    {#if a.power!=null}<span>{fmt(a.power,' W')}</span>{/if}
    {#if a.calories!=null}<span>{fmt(a.calories,' kcal')}</span>{/if}
  </div>
  {#if a.canAnalyse}
    <a class="ov-analysis" href="#run-analysis" onclick={()=>openOverviewAnalysis(a)}>
      <Mark name="graph" size={22}/>
      <span><b>Analiza trčanja</b><small>Tempo, puls, vjetar, prehrana i oporavak</small></span><Mark name="arrow"/>
    </a>
  {/if}
</div>
<style>
  :global(.ov-session)+.ov-session{border-top:1px solid var(--ov-line);padding-top:8px;margin-top:12px}
  .ov-facts{display:flex;flex-wrap:wrap;gap:5px 16px;align-items:baseline;color:var(--ui-soft);font-size:14px;line-height:1.6}
  .ov-facts strong{font-size:20px;letter-spacing:-.04em;color:var(--ov-accent)}
  .ov-facts b{color:var(--ui-ink)}
  .ov-session .ov-analysis{display:grid;grid-template-columns:auto 1fr auto;gap:var(--studio-ui-space-3,12px);background:var(--ov-soft);padding:12px 14px;border-radius:var(--studio-ui-radius-card,14px);margin:12px 0 3px}
  .ov-session .ov-analysis small{display:block;color:var(--ui-soft);margin-top:3px;font-weight:450}
  .ov-session a:not(.ov-analysis){flex-shrink:0}
</style>
