<script lang="ts">
  import { numberText } from '../lib/analyticsApi';
  import { metrics, dayLabel, trend, type Reading, type Metric } from './hill';

  let { days, index, metric = $bindable(), onSelect, onSpan }: {
    days: Reading[], index: number, metric: Metric,
    onSelect: (date: string) => void, onSpan: (n: number) => void
  } = $props();

  const keys = Object.keys(metrics) as Metric[];
  const data = $derived(trend(days, metric));
  const day = $derived(days[index]);
  const value = $derived(day[metric]);
  const unit = $derived(metric === 'vo2' ? ' ml/kg/min' : '');
  const last = $derived(days.length - 1);
  const x = (i: number) => 100 * i / last;
  const y = (v: number) => 100 - 100 * (v - data.min) / data.range;
  const valueText = $derived(value == null ? 'Bez mjerenja' : numberText(value) + unit);
</script>

<div class="hs-trend" style:--accent={metrics[metric].color}>
  <div class="hs-toolbar">
    <div class="hs-metrics" role="group" aria-label="Pokazatelj na grafu">
      {#each keys as key}
        <button aria-pressed={metric===key} onclick={() => metric = key}>{metrics[key].name}</button>
      {/each}
    </div>
    <div class="hs-period" role="group" aria-label="Razdoblje">
      {#each [7,28,90] as count}
        <button aria-pressed={count===days.length} onclick={() => onSpan(count)}>{count} dana</button>
      {/each}
    </div>
  </div>
  <div class="hs-stat">
    <div>
      <strong>{metrics[metric].name} · {valueText}</strong>
      <span>{dayLabel(day.date, true)}</span>
    </div>
    <div>
      {#if data.change !== null && data.first && data.last}
        <strong>{data.change > 0 ? '+' : ''}{numberText(data.change)}{unit}</strong>
        <span>{dayLabel(data.first.date)} – {dayLabel(data.last.date)}</span>
      {:else}
        <span>{data.count ? 'Samo jedno mjerenje' : 'Nema mjerenja u razdoblju'}</span>
      {/if}
    </div>
  </div>
  {#if data.count}
    <div class="hs-plot">
      {#each data.ticks as t}
        <div class="hs-grid" style:top={y(t)+'%'}><span>{numberText(t)}</span></div>
      {/each}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="hill-trend-fill" x1="0" x2="0" y1="0" y2="1">
            <stop stop-color="var(--accent)" stop-opacity=".24" />
            <stop offset="1" stop-color="var(--accent)" stop-opacity=".015" />
          </linearGradient>
        </defs>
        {#each data.groups as group}
          {@const path = group.map(p => x(p.i)+','+y(p.value)).join(' ')}
          <polygon points={x(group[0].i)+',100 '+path+' '+x(group[group.length-1].i)+',100'} fill="url(#hill-trend-fill)"/>
          <polyline points={path} fill="none" vector-effect="non-scaling-stroke" stroke="var(--accent)" stroke-linejoin="round" stroke-width="2.5"/>
        {/each}
      </svg>
      {#each data.groups as group}
        {#each group as p}
          {#if days.length <= 28 || group.length === 1 || p === group[0] || p === group.at(-1)}
            <i style:left={x(p.i)+'%'} style:top={y(p.value)+'%'}></i>
          {/if}
        {/each}
      {/each}
      <div class="hs-cursor" style:left={x(index)+'%'}>
        {#if value != null}<i style:top={y(value)+'%'}></i>{/if}
      </div>
      <input type="range" min="0" max={last} step="1" value={index}
        aria-label="Odaberi dan na grafu" aria-valuetext={dayLabel(day.date,true)+' · '+metrics[metric].name+' · '+valueText}
        oninput={event => onSelect(days[event.currentTarget.valueAsNumber].date)} />
    </div>
    <div class="hs-dates" aria-hidden="true">
      {#each [0,0.25,0.5,0.75,1] as fraction}
        {@const tick = Math.round(fraction * last)}
        <span style:left={x(tick)+'%'}>{dayLabel(days[tick].date)}</span>
      {/each}
    </div>
  {/if}
  <div class="hs-chart-footer">
    <span>Dani s mjerenjem · {data.count}/{days.length}</span>
    <div>
      <button aria-label="Prethodni dan" disabled={index===0} onclick={() => onSelect(days[index-1].date)}>‹</button>
      <button disabled={index===last} onclick={() => onSelect(days[last].date)}>Zadnji dan</button>
      <button aria-label="Sljedeći dan" disabled={index===last} onclick={() => onSelect(days[index+1].date)}>›</button>
    </div>
  </div>
</div>
