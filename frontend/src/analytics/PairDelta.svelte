<script lang="ts">
 import {splitDelta,type SplitMeasurement} from '../lib/splitDelta';
 let {first,second,pulseFlag=false}:{first?:SplitMeasurement|null;second?:SplitMeasurement|null;pulseFlag?:boolean}=$props();
 const delta=$derived(splitDelta(first,second,pulseFlag));
</script>
{#snippet seriesText(text:string)}{#each text.split(/\b([AB])\b/u) as part}{#if part==='A'||part==='B'}<strong data-series={part}>({part})</strong>{:else}{part}{/if}{/each}{/snippet}
<div class="split-delta" aria-label="Očitane razlike A prema B">
 <div><b>Tempo:</b> {@render seriesText(delta.pace)}</div>
 <div><b>Puls:</b> {@render seriesText(delta.pulse.replace(/\bbpm\b/g,'otkucaja/min'))}</div>
</div>
<style>
 .split-delta{width:100%;min-width:0;display:grid;gap:.22rem;font-size:.86rem;line-height:1.4;color:var(--text);font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
 b{font-weight:650;color:var(--muted)}
 strong[data-series]{font-weight:650}
 strong[data-series="A"]{color:var(--cyan)}
 strong[data-series="B"]{color:var(--ui-violet)}
</style>

