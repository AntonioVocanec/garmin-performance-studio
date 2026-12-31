<script lang="ts">
  import {numberText as fmt} from '../lib/analyticsApi';
  import {pace,type PhaseComparison,type PhaseReading} from '../lib/runPerformance';
  import {splitDeltaSummary} from '../lib/splitDelta';
  let {report}:{report:PhaseComparison}=$props();
  function duration(seconds:number){
    const total=Math.round(seconds);
    return Math.floor(total/60)+':'+String(total%60).padStart(2,'0');
  }
  function title(row:PhaseComparison['rows'][number]){
    if(row.kind==='warmup')return 'Zagrijavanje';
    if(row.kind==='cooldown')return 'Rastrčavanje';
    if(row.kind==='active')return row.number+'. radna dionica';
    return row.after?'Oporavak nakon '+row.after+'. dionice':'Oporavak prije prve dionice';
  }
  const shortPulse=(reading:PhaseReading)=>reading.pulse==null?'—':fmt(reading.pulse,0)+' bpm';
</script>
{#snippet values(p:PhaseReading|null)}
  {#if p}
    <span>{fmt(p.meters,0)} m · {duration(p.seconds)}</span>
    <strong>{p.pace==null?'—':pace(p.pace)+' min/km'}</strong>
    <span>{shortPulse(p)}{#if p.pulseSource==='weightedSplits'} <small title="Prosjek spremljenih splitova ponderiran njihovim trajanjem">iz splitova</small>{/if}</span>
  {:else}
    <span>Nema para</span>
  {/if}
{/snippet}
<section class="phase-comparison" aria-label="Usporedba spremljenih faza">
  <p class="coverage">{report.pairedWork} uparenih radnih dionica · A {report.firstWork}, B {report.secondWork}</p>
  <p class="quiet">Uparene su potvrđene radne dionice od približno 1 km na istom mjestu u redoslijedu. Zagrijavanje, odmori i rastrčavanje prikazani su prema svojoj ulozi.</p>
  {#each report.rows as row}
    <section class="phase" data-phase={row.kind} data-paired={!!row.first&&!!row.second}>
      <h4>{title(row)}</h4>
      <dl>
        <div><dt aria-label="Trčanje A">A</dt><dd>{@render values(row.first)}</dd></div>
        <div><dt aria-label="Trčanje B">B</dt><dd>{@render values(row.second)}</dd></div>
      </dl>
      {#if row.first&&row.second}
        {@const diff=splitDeltaSummary(row.first,row.second)}
        {#if diff.pace||diff.pulse}<small>A prema B: {diff.pace??'—'} · {diff.pulse??'—'}</small>{/if}
      {/if}
    </section>
  {/each}
  <p class="quiet">Crtica znači da mjerenje nije potvrđeno za tu fazu.</p>
</section>
<style>
  .phase-comparison{font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
  .coverage{font-weight:650}
  .phase{border-top:1px solid var(--line);padding:.65rem 0}
  h4{margin:0 0 .4rem}
  dl{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.6rem;margin:0}
  dl>div{display:grid;grid-template-columns:auto minmax(0,1fr);align-content:start;gap:.45rem}
  dd{display:grid;gap:.15rem;min-width:0;margin:0}
  dt{font-weight:650;color:var(--cyan)}
  dl>div:last-child dt{color:var(--ui-violet)}
  small,.quiet{color:var(--muted)}
</style>