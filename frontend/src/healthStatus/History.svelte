<script lang="ts">
  import type { Assessment, Metric, Report } from './model';
  import { dateLabel, fmt, labels, metrics, outside, rangeText } from './demo';

  let { nights, current, selected, metric, days, choose }: {
    nights: Report[]; current: Assessment; selected: number; metric: Metric; days: number; choose: (index:number)=>void;
  } = $props();

  let width = $state(600);
  let hover = $state<number | null>(null);
  const height = 166;
  // Keep the selected point still when exploring dates within the current window.
  let end = $state(Infinity);
  const stop = $derived(Math.min(nights.length-1, Math.max(days-1, selected, Math.min(end,selected+days-1))));
  $effect(() => { end = stop; });
  const start = $derived(stop-days+1);
  // Slider edits are a one-night preview. Other points retain their original reference history.
  const points = $derived(nights.slice(start,stop+1).map(({date,readings},i) =>
    ({ ...(start+i===selected ? current : readings[metric]), date, index:start+i })));
  const axis = $derived.by(()=>{
    const numbers = points.flatMap(p=>[p.value,p.low,p.high]).filter(v=>v!=null);
    const step = metrics[metric].step;
    const min = numbers.length ? Math.min(...numbers) : 0;
    const max = numbers.length ? Math.max(...numbers) : 0;
    const interval = Math.max(step,Math.ceil((max-min)/(4*step))*step);
    const upper = Math.ceil((max+min)/(2*step))*step + 2*interval;
    const top = metric==='oxygen' ? Math.min(100,upper) : upper;
    return Array.from({length:5},(_,i)=>Number((top-interval*i).toFixed(1)));
  });
  const left = $derived(metric==='temperature' ? 42 : 34);
  // Hidden dashboard panels can briefly measure zero during resize or tab changes.
  const dx = $derived(Math.max(1,(width-left-6)/days));
  const x = (i:number) => left + dx*(i+.5);
  const y = (v:number) => 12 + height*(axis[0]-v)/(axis[0]-axis[4]);
  const tickCount = $derived(width < 425 ? 3 : days === 7 ? 7 : 6);
  const ticks = $derived(Array.from({length:tickCount},(_,i)=>Math.round(i*(days-1)/(tickCount-1))));
  const inspect = $derived(hover == null ? null : points.find(p=>p.index===hover));
  function move(event:KeyboardEvent) {
    if (event.key === 'Escape') hover = null;
    const forward = event.key === 'ArrowRight';
    if (!forward && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const target = event.currentTarget as HTMLButtonElement;
    const next = forward ? target.nextElementSibling : target.previousElementSibling;
    if (next instanceof HTMLButtonElement) next.focus({preventScroll:true});
  }
</script>

<div class="hs-chart" bind:clientWidth={width} role="group" aria-label="Povijest mjerenja. Strelicama pregledaj noći i tipkom Enter odaberi noć.">
  <svg width="100%" height="216" aria-hidden="true">
    {#each axis as tick}
      <text x={left-7} y={y(tick)+4} text-anchor="end">{fmt(metric,tick,false)}</text>
      <path d={'M'+left+' '+y(tick)+'H'+width} stroke="#2b3848" stroke-dasharray="3 4"/>
    {/each}
    {#each points as p,i}
      {#if p.low !== null && p.high !== null}
        <rect x={x(i)-dx/2} y={y(p.high)} width={dx+.25} height={Math.max(1,y(p.low)-y(p.high))} fill="#388fee" opacity=".19"/>
        {#each [p.high,p.low] as edge}
          <path d={'M'+(x(i)-dx/2)+' '+y(edge)+'h'+dx} stroke="#559ee5" opacity=".65"/>
        {/each}
      {/if}
    {/each}
    {#each points as p,i}
      {@const prev = points[i-1]}
      {#if p.value !== null && prev?.value != null}
        <line x1={x(i-1)} x2={x(i)} y1={y(prev.value)} y2={y(p.value)} stroke={p.status==='calibrating'?'#abbacb':'#72baff'} stroke-width="2.3"/>
      {/if}
    {/each}
    {#each points as p,i}
      {@const active = p.index===selected}
      {@const color = outside(p) ? 'var(--orange)' : p.status==='within' ? 'var(--blue)' : '#abbacb'}
      {#if active || p.index===hover}
        <path d={'M'+x(i)+' 4V187'} stroke={color} opacity=".7" stroke-dasharray="3 4"/>
      {/if}
      {#if p.value !== null}
        {#if active}<circle cx={x(i)} cy={y(p.value)} r="12" fill={color} opacity=".17"/>{/if}
        <circle cx={x(i)} cy={y(p.value)} r={active || p.index===hover ? 6 : Math.min(4,dx*.36)}
          fill={color} stroke={active ? '#fff' : '#102038'} stroke-width="1.6"/>
      {:else}
        <text x={x(i)} y="96" text-anchor="middle">×</text>
      {/if}
    {/each}
    {#each ticks as i}
      <text x={Math.max(left+12, Math.min(width-22,x(i)))} y="208" text-anchor="middle">{dateLabel(points[i].date,true).replaceAll(' ','')}</text>
    {/each}
  </svg>
  {#each points as p,i}
    <button class="hs-point" style:left={x(i)-dx/2+'px'} style:width={dx+'px'}
      aria-pressed={p.index===selected} tabindex={p.index===selected ? 0 : -1}
      aria-label={dateLabel(p.date)+', '+(p.value===null?'':fmt(metric,p.value)+' '+metrics[metric].unit+', ')+labels[p.status]+', '+rangeText(metric,p)}
      onkeydown={move} onclick={()=>{choose(p.index); hover=null;}}
      onpointermove={event=>{if(event.pointerType==='mouse') hover=p.index;}} onpointerleave={()=>hover=null}
      onfocus={()=>hover=p.index} onblur={()=>hover=null}></button>
  {/each}
  {#if inspect}
    <div class="hs-tooltip" class:below={inspect.value!==null && y(inspect.value)<90}
      style:left={Math.max(0, Math.min(width-195,x(inspect.index-start)-95))+'px'}>
      {dateLabel(inspect.date)}<br/>
      <b>{fmt(metric,inspect.value)} {inspect.value===null?'':metrics[metric].unit} · {labels[inspect.status]}</b><br/>
      {rangeText(metric,inspect)}
    </div>
  {/if}
</div>

<style>
  .hs-chart {position:relative; margin:18px 0 10px; height:216px}
  text {font:12px 'Segoe UI',sans-serif; fill:#a6b7cd}
  .hs-chart .hs-point {position:absolute; top:0; height:100%; min-width:0; padding:0; border:0; background:transparent; cursor:pointer}
  .hs-point:hover {background:#9cd6ff0a}
  .hs-tooltip {pointer-events:none;position:absolute;top:-34px;z-index:1;background:#0a1322; border:1px solid #485d78; padding:9px 10px;
    color:#c9d8eb;font-size:12px;border-radius:9px;box-shadow:0 6px 16px #0005;width:195px;max-width:100%}
  .hs-tooltip b {color:#fff}
  .hs-tooltip.below {top:110px}
</style>
