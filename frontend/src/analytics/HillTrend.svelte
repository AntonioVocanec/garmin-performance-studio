<script lang="ts">
  import { numberText } from '../lib/analyticsApi';
  import { metrics, dayLabel, observedHillDays, trend, zoneOf, type Reading, type Metric } from './hill';
  import '../training/chartDateSteps.css';

  let { days, index, metric, onMetric, onSelect, onSpan, annual=false, connectMissing=false, trimTrailing=false }: {
    days: Reading[], index: number, metric: Metric,
    annual?:boolean, connectMissing?:boolean, trimTrailing?:boolean, onMetric: (key: Metric) => void, onSelect: (date: string) => void, onSpan: (n: number) => void
  } = $props();

  const id = $props.id();
  let heading: HTMLHeadingElement;
  const chartDays = $derived(trimTrailing ? observedHillDays(days, metric) : days);
  const data = $derived(trend(chartDays, metric));
  const color = $derived((metric === "score" ? zoneOf(data.last?.value ?? null)?.color : undefined) ?? metrics[metric].color);
  const pathGroups = $derived(connectMissing ? [data.groups.flat()] : data.groups);
  const day = $derived(chartDays[index]);
  const value = $derived(day?.[metric] ?? null);
  const unit = $derived(metric === 'vo2' ? ' ml/kg/min' : '');
  const last = $derived(chartDays.length - 1);
  const x = (i: number) => last===0 ? 50 : 100 * i / Math.max(1,last);
  const y = (v: number) => 100 - 100 * (v - data.min) / data.range;
  let start: {id:number, x:number, y:number}|undefined;
  const valueText = $derived(value == null ? 'Bez mjerenja' : numberText(value) + unit);
</script>

<div class="hill-trend hill-card" style:--accent={color}>
  <div class="hill-toolbar">
    <div class="hill-trend-heading">
      <h2 tabindex="-1" bind:this={heading}>Trend · <span>{metrics[metric].name}</span></h2>
      {#if chartDays.length}<span>{dayLabel(chartDays[0].date,true)} - {dayLabel(chartDays[last].date,true)}</span>{/if}
    </div>
    {#if metric !== 'score'}
      <button class="hill-return" onclick={() => {onMetric('score'); heading.focus({preventScroll:true});}}>← Hill Score</button>
    {/if}
    <div class="hill-period" role="group" aria-label="Razdoblje">
      {#each (annual?[7,28,90,365]:[7,28,90]) as count}
        <button aria-pressed={count===days.length} onclick={() => onSpan(count)}>{count} dana</button>
      {/each}
    </div>
  </div>
  <div class="hill-stat" aria-live="polite">
    <div>
      <strong>{valueText}</strong>
      {#if day}<span>{dayLabel(day.date, true)}</span>{/if}
    </div>
    <div>
      {#if metric === 'score' && data.count > 1}
        <span>{data.count}/{days.length} dana s mjerenjem</span>
      {:else if data.change !== null && data.first && data.last}
        <strong>{data.change > 0 ? '+' : ''}{numberText(data.change)}{unit}</strong>
        <span>{dayLabel(data.first.date)} – {dayLabel(data.last.date)}</span>
      {:else}
        <span>{data.count ? 'Samo jedno mjerenje' : 'Nema mjerenja u razdoblju'}</span>
      {/if}
    </div>
  </div>
  {#if data.count}
    <div class="hill-plot">
      {#each data.ticks as t}
        <div class="hill-grid" aria-hidden="true" style:top={y(t)+'%'}><span>{numberText(t)}</span></div>
      {/each}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="{id}-fill" x1="0" x2="0" y1="0" y2="1">
            <stop stop-color="var(--accent)" stop-opacity=".24" />
            <stop offset="1" stop-color="var(--accent)" stop-opacity=".015" />
          </linearGradient>
        </defs>
        {#each pathGroups as group}
          {@const path = group.map(p => x(p.i)+','+y(p.value)).join(' ')}
          <polygon class="hill-series-area" points={x(group[0].i)+',100 '+path+' '+x(group[group.length-1].i)+',100'} fill="url(#{id}-fill)"/>
          <polyline class="hill-series-line" points={path} fill="none" vector-effect="non-scaling-stroke" stroke="var(--accent)" stroke-linejoin="round" stroke-width="2.5"/>
        {/each}
      </svg>
      {#each data.groups as group}
        {#each group as p}
          {#if days.length <= 28 || group.length === 1 || p === group[0] || p === group.at(-1)}
            <i class="hill-day-dot" data-i={p.i} style:left={x(p.i)+'%'} style:top={y(p.value)+'%'}></i>
          {/if}
        {/each}
      {/each}
      {#each chartDays as sample,i}
        {#if sample[metric] == null}
          <span class="hill-gap" aria-hidden="true" style:left={x(i)+'%'}></span>
        {/if}
      {/each}
      <div class="hill-cursor" style:left={x(index)+'%'}>
        {#if value != null}<i style:top={y(value)+'%'}></i>{/if}
      </div>
      <input type="range" min="0" max={last} step="1" value={index}
        aria-label="Odaberi dan na grafu" aria-valuetext={dayLabel(day?.date??'',true)+' · '+metrics[metric].name+' · '+valueText}
        oninput={event => onSelect(chartDays[event.currentTarget.valueAsNumber].date)}
        onpointerdown={e => { start = {id:e.pointerId,x:e.clientX,y:e.clientY}; }}
        onpointercancel={() => { start = undefined; }}
        onpointerup={e => {
          // A second tap on the already-selected (often latest) day emits no input.
          if (start?.id === e.pointerId && Math.hypot(e.clientX-start.x,e.clientY-start.y)<10)
            onSelect(chartDays[e.currentTarget.valueAsNumber].date);
          start = undefined;
        }} />
    </div>
    <div class="hill-dates" aria-hidden="true">
      {#each [...new Set([0,0.25,0.5,0.75,1].map(fraction=>Math.round(fraction*last)))] as tick}
        <span style:left={x(tick)+'%'}>{dayLabel(chartDays[tick].date)}</span>
      {/each}
    </div>
    {#if connectMissing && data.groups.length > 1}
      <p class="hill-history-note">Crta povezuje dostupna mjerenja; označeni dani između njih nemaju mjerenje.</p>
    {/if}
  {/if}
  {#if day}<div class="chart-date-steps" role="group" aria-label="Datum Hill Scorea">
    <button class="chart-date-step" type="button" aria-label="Prethodni dan" disabled={index===0} onclick={() => onSelect(chartDays[index-1].date)}>
      <span aria-hidden="true">‹</span>
    </button>
    <p class="chart-date-readout" aria-live="polite" aria-atomic="true">
      <time datetime={day.date}>{dayLabel(day.date,true)}</time>
    </p>
    <button class="chart-date-step" type="button" aria-label="Sljedeći dan" disabled={index===last} onclick={() => onSelect(chartDays[index+1].date)}>
      <span aria-hidden="true">›</span>
    </button>
  </div>
  {/if}<div class="hill-chart-footer">
    <span>{#if data.count<days.length}<span class="hill-key">Bez mjerenja · {days.length-data.count}</span>{/if}
      {#if metric !== 'score'}{data.count}/{days.length} dana s mjerenjem{/if}</span>
    {#if chartDays.length}<button type="button" disabled={index===last} onclick={() => onSelect(chartDays[last].date)}>Zadnji dan</button>{/if}
  </div>
</div>
