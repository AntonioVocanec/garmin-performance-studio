<script lang="ts">
  import { observedMcp, type Assessment, type Metric, type Report } from './model';
  import { dateLabel, fmt, fmtObserved, metrics, outside, rangeText, readingLabel } from './demo';

  let { nights, current, selected, metric, days, choose }: {
    nights: Report[]; current: Assessment; selected: number; metric: Metric; days: number; choose: (index:number)=>void;
  } = $props();

  let width = $state(600);
  let hover = $state<number | null>(null);
  const height = 166;
  // Keep the selected point still when exploring dates within the current window.
  let endDate = $state<string|null>(null);
  const end = $derived.by(()=>{
    const index=endDate===null?-1:nights.findIndex(row=>row.date===endDate);
    return index<0?Infinity:index;
  });
  const stop = $derived(Math.min(nights.length-1, Math.max(days-1, selected, Math.min(end,selected+days-1))));
  $effect(() => { endDate = nights[stop]?.date??null; });
  const start = $derived(stop-days+1);
  // The graph uses the original assessment even while the slider previews a different value.
  const windowPoints = $derived(nights.slice(start,stop+1).map((night,i) => {
    const {date,readings}=night;
    const reading = start+i===selected ? current : readings[metric];
    const hasRange = reading.low!==null && reading.high!==null;
    const mark = reading.value===null ? 'missing' : !hasRange ? 'unknown' :
      outside(reading) ? 'outlier' : reading.status==='within' ? 'within' : 'unknown';
    return {...reading, date, index:start+i, mark, exactMcp:observedMcp(night)};
  }));
  // An interior empty day remains inspectable as "Bez mjerenja"; it owns no point.
  const points = $derived.by(()=>{
    const first=windowPoints.findIndex(p=>p.value!==null);
    const last=windowPoints.map(p=>p.value!==null).lastIndexOf(true);
    return first<0 ? [] : windowPoints.slice(first,last+1);
  });
  const measured = $derived(points.flatMap((p,i)=>p.value===null ? [] : [{i,value:p.value}]));
  // A date picker may select an empty night. Keep it empty in the summary,
  // but do not add a mark or an extra date to the chart for that night.
  const firstIndex = $derived(points[0]?.index ?? 0);
  const lastIndex = $derived(points.at(-1)?.index ?? 0);
  const focusIndex = $derived(points.some(p=>p.index===selected) ? selected : lastIndex);
  const axis = $derived.by(()=>{
    const numbers = points.flatMap(p=>p.low!==null && p.high!==null ? [p.value,p.low,p.high] : [p.value]).filter(v=>v!=null);
    if (!numbers.length) return [];
    // Work in whole display steps so rounding never puts the lowest reading below the axis.
    const scale = 1/metrics[metric].step;
    const min = Math.floor(Math.min(...numbers)*scale);
    const max = Math.ceil(Math.max(...numbers)*scale);
    const interval = Math.max(1,Math.ceil((max-min)/4));
    const upper = Math.ceil((max+min)/2) + 2*interval;
    const top = metric==='oxygen' ? Math.min(100,upper) : upper;
    return Array.from({length:5},(_,i)=>(top-interval*i)/scale);
  });
  const left = $derived(metric==='temperature' ? 42 : 34);
  // Hidden dashboard panels can briefly measure zero during resize or tab changes.
  const dx = $derived(Math.max(1,(width-left-9)/(lastIndex-firstIndex+1)));
  const x = (i:number) => left + dx*(points[i].index-firstIndex+.5);
  const y = (v:number) => 12 + height*(axis[0]-v)/(axis[0]-axis[4]);
  const tickCount = $derived(Math.min(points.length, width < 230 ? 2 : width < 425 ? 3 : days === 7 ? 7 : 6));
  const ticks = $derived(Array.from({length:tickCount},(_,i)=>Math.round(i*(points.length-1)/Math.max(1,tickCount-1))));
  const inspect = $derived(hover == null ? null : points.find(p=>p.index===hover));
  function move(event:KeyboardEvent) {
    if (event.key === 'Escape') hover = null;
    const target = event.currentTarget as HTMLButtonElement;
    let next;
    if (event.key === 'ArrowRight') next = target.nextElementSibling;
    else if (event.key === 'ArrowLeft') next = target.previousElementSibling;
    else if (event.key === 'Home') next = target.parentElement?.querySelector('button');
    else if (event.key === 'End') next = target.parentElement?.querySelector('button:last-of-type');
    else return;
    event.preventDefault();
    if (next instanceof HTMLButtonElement) next.focus({preventScroll:true});
  }
</script>

<div class="hs-chart" bind:clientWidth={width} role="group" aria-label="Povijest mjerenja. Strelicama pregledaj noći i tipkom Enter odaberi noć.">
  {#if points.length}
  <svg width="100%" height="216" aria-hidden="true">
    {#each axis as tick}
      <text x={left-7} y={y(tick)+4} text-anchor="end">{fmt(metric,tick,false)}</text>
      <path d={'M'+left+' '+y(tick)+'H'+width} stroke="var(--line-hs)" stroke-dasharray="3 4"/>
    {/each}
    {#each points as p,i}
      {#if p.low !== null && p.high !== null}
        <rect x={x(i)-dx/2} y={y(p.high)} width={dx+.25} height={Math.max(1,y(p.low)-y(p.high))} fill="var(--blue)" opacity=".16"/>
        {#each [p.high,p.low] as edge}
          <path d={'M'+(x(i)-dx/2)+' '+y(edge)+'h'+dx} stroke="var(--blue)" opacity=".65"/>
        {/each}
      {/if}
    {/each}
    {#each measured as p,i}
      {@const prev = measured[i-1]}
      {#if prev && prev.i===p.i-1}
        <line x1={x(prev.i)} x2={x(p.i)} y1={y(prev.value)} y2={y(p.value)} stroke="var(--blue)" opacity=".85" stroke-width="2"/>
      {/if}
    {/each}
    {#each points as p,i}
      {@const active = p.index===selected}
      {@const color = p.mark==='within' ? 'var(--blue)' : 'var(--dim)'}
      {@const r = Math.min(active || p.index===hover ? 5 : 4,dx*.38)}
      {#if active || p.index===hover}
        <path d={'M'+x(i)+' 4V187'} stroke={active ? 'var(--ui-teal)' : 'var(--dim)'} stroke-dasharray="3 4"/>
      {/if}
      {#if p.value !== null}
        {#if active}
          <circle cx={x(i)} cy={y(p.value)} r={r+3} fill="var(--ui-panel)" stroke="var(--ui-teal)" stroke-width="2"/>
        {/if}
        {#if p.mark==='outlier'}
          <rect x={-r} y={-r} width={2*r} height={2*r} transform={'translate('+x(i)+' '+y(p.value)+') rotate(45)'}
            fill="var(--orange)" stroke="var(--ui-panel)" stroke-width="1"/>
        {:else}
          <circle cx={x(i)} cy={y(p.value)} r={r} fill={color} stroke="var(--ui-panel)" stroke-width="1"/>
        {/if}
      {/if}
    {/each}
    {#each ticks as i}
      <text x={Math.max(left+12, Math.min(width-22,x(i)))} y="208" text-anchor="middle">{dateLabel(points[i].date,true).replaceAll(' ','')}</text>
    {/each}
  </svg>
  {#each points as p,i}
    <button type="button" class="hs-point" style:left={x(i)-dx/2+'px'} style:width={dx+'px'}
      aria-pressed={p.index===selected} tabindex={p.index===focusIndex ? 0 : -1}
      aria-label={dateLabel(p.date)+', '+(p.value===null?'':fmtObserved(metric,p.value,false,p.exactMcp)+' '+metrics[metric].unit+', ')+readingLabel(p)+', '+rangeText(metric,p,p.exactMcp)}
      onkeydown={move} onclick={()=>{choose(p.index); hover=null;}}
      onpointermove={event=>{if(event.pointerType==='mouse') hover=p.index;}} onpointerleave={()=>hover=null}
      onfocus={()=>hover=p.index} onblur={()=>hover=null}></button>
  {/each}
  {#if inspect}
    <div class="hs-tooltip" aria-hidden="true" class:below={inspect.value!==null && y(inspect.value)<96}
      style:left={Math.max(0, Math.min(width-218,x(points.indexOf(inspect))-109))+'px'}>
      {dateLabel(inspect.date)}<br/>
      <b>{#if inspect.value!==null}{fmtObserved(metric,inspect.value,false,inspect.exactMcp)} {metrics[metric].unit} · {/if}{readingLabel(inspect)}</b>
      {#if inspect.low!==null && inspect.high!==null}<br/>Raspon {rangeText(metric,inspect,inspect.exactMcp)}{/if}
    </div>
  {/if}
  {:else}
    <p>Nema mjerenja u odabranom razdoblju.</p>
  {/if}
</div>

<div class="history-key">
  {#if points.some(p=>p.low!==null && p.high!==null)}<span><i class="band"></i>Osobni raspon</span>{/if}
  {#if points.some(p=>p.mark==='within')}<span><i class="within"></i>U rasponu</span>{/if}
  {#if points.some(p=>p.mark==='outlier')}<span><i class="outlier"></i>Odstupanje</span>{/if}
  {#if points.some(p=>p.mark==='unknown')}<span><i></i>Bez procjene</span>{/if}
</div>

<style>
  .hs-chart {position:relative; margin:12px 0 10px; height:216px; min-width:0}
  text {font:12px var(--studio-font); font-variant-numeric:tabular-nums; fill:var(--dim)}
  .hs-chart .hs-point {position:absolute; top:0; height:100%; min-width:0; padding:0; border:0; border-radius:var(--studio-ui-radius-mark); background:transparent; cursor:pointer}
  .hs-chart .hs-point:hover {background:color-mix(in srgb,var(--ui-blue) 3.9%,transparent)}
  .hs-chart .hs-point:focus-visible {outline:2px solid var(--ui-blue); outline-offset:0}
  .hs-tooltip {pointer-events:none;position:absolute;top:0;z-index:1;background:var(--ui-inset); border:1px solid var(--line-hs); padding:8px 10px;
    color:var(--dim);font-size:13px;border-radius:var(--studio-ui-radius-control,10px);box-shadow:var(--ui-popup);width:218px;max-width:100%}
  .hs-tooltip b {color:var(--ink)}
  .hs-tooltip.below {top:auto;bottom:2px}
  .history-key {display:flex;flex-wrap:wrap;gap:4px 16px;color:var(--dim);font-size:13px}
  .history-key span {display:flex;align-items:center;gap:7px}
  .history-key i {width:8px;height:8px;border-radius:50%;background:var(--dim)}
  .history-key .within {background:var(--blue)}
  .history-key .band {width:16px;height:10px;border:1px solid var(--blue);border-radius:var(--studio-ui-radius-line);background:color-mix(in srgb,var(--blue) 16%,transparent)}
  .history-key .outlier {transform:rotate(45deg);border-radius:0;background:var(--orange)}
</style>
