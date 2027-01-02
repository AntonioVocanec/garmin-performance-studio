<script lang="ts">
  import {economyProfile, economyCursor} from './profile';
  import {label, series} from './model';
  import {numberText, numericDate, signed} from './format';
  import type * as Charts from '../lib/charts';

  let {renderLineChart, disposeChartsInside}: Pick<typeof Charts,'renderLineChart'|'disposeChartsInside'> = $props();
  const {points,target,status} = $derived($economyProfile);
  const recent = $derived(series({history:points},target,90));
  const latest = $derived(points.at(-1));
  const change = $derived(recent.length<2 ? null : recent[recent.length-1].score-recent[0].score);
  let chart = $state<HTMLDivElement>();

  // Keep the dashboard's chart, date window, keyboard inspection and CSV export.
  $effect(()=>{
    const host = chart;
    const values = points;
    if (!host || values.length<2) return;
    renderLineChart(host.id,values,'score',{
      color:'var(--ui-green)',height:150,dateKey:'date',unit:' ml O₂/kg/km',formatValue:numberText,
      ariaLabel:'Garmin Running Economy u ml O₂/kg/km'
    },'Garmin Running Economy');
    return ()=>disposeChartsInside(host);
  });

  // This chart selects a measurement in the tool, never a new dashboard date.
  function inspect(host: HTMLElement) {
    function open(event: Event) {
      event.stopPropagation();
      const date = (event as CustomEvent).detail.date;
      if (!points.some(p=>p.date===date)) return;
      const cursor = $economyCursor;
      const fits = series({history:points},target,cursor.days).some(p=>p.date===date);
      $economyCursor = {target,date,days:fits?cursor.days:365,
        reference:fits && cursor.target===target ? cursor.reference : ''};
      location.hash='running-economy';
    }
    host.addEventListener('dashboard-chart-date-select',open);
    return {destroy:()=>host.removeEventListener('dashboard-chart-date-select',open)};
  }
</script>

<div class="running-economy-summary">
  <h3>Running Economy</h3>
  <div class="row">
    <div>
      Zadnja procjena · <time id="running-economy-date" datetime={latest?.date}>{latest?numericDate(latest.date):'—'}</time>
      <div class="value"><strong id="running-economy-score">{latest?numberText(latest.score):'—'}</strong> ml O₂/kg/km</div>
    </div>
    <b id="running-economy-classification">{latest?label(latest.classification):'—'}</b>
  </div>
  <div class="metrics">
    <div>Promjena · 90 dana<b id="running-economy-change" class:better={change!==null && change<0}>{change===null?'—':signed(change)+' ml O₂/kg/km'}</b></div>
    <div>Dana s procjenom · 90 dana<b id="running-economy-coverage">{status==='ready'?recent.length:'—'}</b></div>
  </div>
  {#if points.length>=2}
    <strong class="caption">Graf · do 365 dana</strong>
    <!-- The shared renderer inserts the date range and CSV table beside its canvas. -->
    <div class="history">
      <div id="running-economy-chart" class="chart-wrap" bind:this={chart} use:inspect></div>
    </div>
  {:else}
    <div role="status" id="running-economy-chart">
      {status==='loading'?'Učitavam procjene…':status==='error'?'Dohvat procjena nije uspio.':latest?'Za usporedbu treba još jedan zapis.':'Nema Garminovih procjena.'}
    </div>
  {/if}
  <a href="#running-economy">Otvori Running Economy <span aria-hidden="true">→</span></a>
</div>

<style>
  :global(article.running-economy-panel){background:var(--ui-panel);border:1px solid var(--ui-edge);border-radius:var(--studio-ui-radius-dialog);padding:clamp(16px,1.55vw,24px);min-width:0}
  .running-economy-summary{font:15px/1.45 var(--studio-font);color:var(--ui-soft);container-type:inline-size;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
  .running-economy-summary :global(:focus-visible){outline:2px solid var(--ui-blue);outline-offset:2px}
  h3{margin:0;color:var(--ui-ink);font-size:var(--studio-section);letter-spacing:-.03em}
  .row{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;margin:12px 0;font-size:14px}
  .value strong{color:var(--ui-ink);font-size:var(--studio-score);letter-spacing:-.035em;line-height:1.2;margin-right:5px}
  #running-economy-classification{color:var(--ui-violet)}
  .metrics{display:grid;grid-template-columns:1fr 1fr;gap:var(--studio-ui-space-3,12px);border-block:1px solid var(--ui-edge);padding:12px 0;margin-bottom:12px;font-size:13px}
  .metrics>div{display:flex;flex-direction:column;justify-content:space-between;gap:3px}
  b{color:var(--ui-ink);font-size:var(--studio-control)}
  .better,a{color:var(--ui-teal)}
  .caption{color:var(--ui-ink);font-size:14px}
  .running-economy-summary :global(.chart-context){display:flex;flex-wrap:wrap;gap:0 10px;color:var(--ui-soft);font-size:13px;margin:2px 0 0}
  /* The unit is beside the score. Only real measurements enter the table. */
  .running-economy-summary :global(.chart-context span:nth-last-child(-n+2)){display:none}
  .running-economy-summary :global(.chart-data-inspector){border-top:1px solid var(--ui-edge);font-size:13px;padding:0;margin:0}
  .running-economy-summary :global(summary){cursor:pointer;line-height:1.4;padding:12px 0}
  .running-economy-summary :global(.chart-data-toolbar){display:flex;align-items:center;justify-content:space-between;gap:var(--studio-ui-space-2,8px)}
  .running-economy-summary :global(button){background:var(--ui-raised);color:var(--ui-teal);border:1px solid var(--ui-edge);border-radius:var(--studio-ui-radius-control,10px);padding:8px;cursor:pointer;min-height:var(--studio-ui-touch,44px)}
  .running-economy-summary :global(.chart-data-table-wrap){overflow:auto;max-height:240px}
  .running-economy-summary :global(table){width:100%;text-align:left;white-space:nowrap;border-spacing:8px}
  a{display:flex;justify-content:space-between;align-items:center;gap:var(--studio-ui-space-2,8px);min-height:var(--studio-ui-touch,44px);font-weight:650;text-decoration:none;border-top:1px solid var(--ui-edge);padding-top:6px}
  a span{font-size:22px}
  a:hover{text-decoration:underline}
  @container(max-width:340px){.metrics{gap:var(--studio-ui-space-2,8px);font-size:var(--studio-label)}.metrics b{font-size:var(--studio-caption)}.row{font-size:var(--studio-label)}}
</style>
