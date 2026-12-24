<script module lang="ts">
  import type {Point} from './model';

  export function intervalLabel(p:Point) {
    return p.hour == null
      ? Number(p.date.slice(8)) + '.' + Number(p.date.slice(5, 7)) + '.'
      : String(p.hour).padStart(2, '0') + ':00' + (p.zone ? ' ' + p.zone : '');
  }
</script>

<script lang="ts">
  import {sliderKeys} from '../overview/signalsV1';

  let {points, selected, onselect, showElevation, demo = false, joinDatedReadings = false}: {
    points: Point[];
    selected: number;
    onselect: (i: number) => void;
    showElevation: boolean;
    demo?: boolean;
    joinDatedReadings?: boolean;
  } = $props();

  const id = $props.id();
  let width = $state(0);
  const left = $derived(showElevation ? 61 : 50);
  const zoned = $derived(points.some(p => p.zone));
  const span = $derived(Math.max(1, width - left - (zoned ? 40 : 23)));
  const height = $derived(showElevation ? 310 : 230);
  const last = $derived(points.length - 1);
  const x = (index: number) => left + index * span / Math.max(1, last);
  const labels = $derived.by(() => {
    if (last < 1) return [0];
    // Choose whole-hour or whole-day steps and leave room for the final label.
    const steps = points[0].hour == null ? [1, 2, 3, 7, 14, 28, 56, 90, 182] : [1, 2, 3, 4, 6, 8, 12];
    const minStep = zoned ? 84 : 56;
    const stride = steps.find(step => step * span / last >= minStep) ?? last;
    const indices = [0];
    for (let i = stride; i < last && x(last) - x(i) >= minStep; i += stride) indices.push(i);
    return [...indices, last];
  });
  const ariaText = $derived.by(() => {
    const p = points[selected];
    if (!p) return 'Nema podataka';
    const at = new Date(p.date + 'T12:00Z').toLocaleDateString('hr-HR', {dateStyle:'long', timeZone:'UTC'});
    const spo2 = p.spo2 == null ? 'bez mjerenja' : p.spo2.toLocaleString('hr-HR', {maximumFractionDigits:1}) + ' %';
    const elevation = p.elevation == null ? 'bez mjerenja' : p.elevation.toLocaleString('hr-HR',{maximumFractionDigits:0}) + ' m';
    return at + (p.hour == null ? '' : ' ' + intervalLabel(p)) + ', SpO₂ ' + spo2 +
      (showElevation ? ', nadmorska visina ' + elevation : '');
  });

  function lane(key: 'spo2' | 'elevation', top: number, bottom: number) {
    const oxygen = key === 'spo2';
    const values = points.map(p => p[key]).filter((n): n is number => n !== null);
    // Keep an 8 percentage point minimum scale so small changes stay in proportion.
    const min = oxygen ? Math.min(92, ...values) : Math.min(...values);
    const max = oxygen ? 100 : Math.max(...values);
    const interval = Math.max(5, (max - min) / 2);
    const scale = 10 ** Math.floor(Math.log10(interval));
    const step = oxygen ? Math.max(2, Math.ceil((100 - min) / 4))
      : ([1, 2, 2.5, 5, 10].find(n => n * scale >= interval) ?? 10) * scale;
    const lo = oxygen ? 100 - step * 4 : Math.floor(min / step) * step;
    const hi = oxygen ? 100 : Math.max(lo + step * 2, Math.ceil(max / step) * step);
    const ticks = Array.from({length: Math.ceil((hi - lo) / step) + 1}, (_, i) => Math.max(lo, hi - i * step));
    const y = (v: number) => top + (hi - v) / (hi - lo) * (bottom - top);
    const dots = points.map((p, i) => p[key] == null ? null : {x:x(i), y:y(p[key])});
    // Close each contiguous area separately so a gap never becomes an inferred value.
    let line = '', area = '', start = 0;
    dots.forEach((dot, i) => {
      if (!dot) return;
      if (!dots[i-1]) start = dot.x;
      const command = (dots[i-1] ? 'L' : 'M') + dot.x + ' ' + dot.y;
      // Join confirmed daily endpoints only. Keep the area and intraday
      // streams discontinuous; no value or dot is inserted in a missing slot.
      line += joinDatedReadings && line ? 'L' + dot.x + ' ' + dot.y : command;
      area += command;
      if (!dots[i+1]) area += 'V' + bottom + 'H' + start + 'Z';
    });
    return {key, top, bottom, dots, line, area, ticks, y,
      color: oxygen ? '#87e8cb' : '#c7b5ff', unit: oxygen ? ' %' : ' m'};
  }
  const lanes = $derived(showElevation
    ? [lane('spo2', 16, 158), lane('elevation', 189, 275)]
    : [lane('spo2', 16, 195)]);

  function pointer(e: PointerEvent & {currentTarget: HTMLDivElement}) {
    // Scrolling to a control can move the chart under a stationary mouse.
    if (!e.isPrimary || !width || (e.type === 'pointermove' && !e.buttons)) return;
    const at = e.clientX - e.currentTarget.getBoundingClientRect().left - left;
    const index = Math.max(0, Math.min(last, Math.round(at / span * last)));
    if (index !== selected) onselect(index);
  }
</script>

{#if points.length}
  <div class="plot" bind:clientWidth={width} style:height={height+'px'}
    role="slider" tabindex="0" aria-label={demo ? 'Simulacija · odabir izmišljenog mjerenja na grafikonu' : 'Odabir mjerenja na grafikonu'}
    aria-valuemin={1} aria-valuemax={points.length} aria-valuenow={selected+1} aria-valuetext={ariaText}
    onpointerdown={pointer} onpointermove={pointer}
    onkeydown={e => {
      const index = sliderKeys(e, selected, points.length, points.length > 28 ? Math.round(points.length/10) : points.length === 28 ? 7 : 4);
      if (index !== null) onselect(index);
    }}>
    {#if width}
      <svg {width} {height} aria-hidden="true">
        <defs>
          {#each lanes as l}
            <linearGradient id={id+l.key} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={l.top} y2={l.bottom}>
              <stop stop-color={l.color} stop-opacity={l.key === 'spo2' ? 0.26 : 0.44}/>
              <stop offset="1" stop-color={l.color} stop-opacity={l.key === 'spo2' ? 0.01 : 0.05}/>
            </linearGradient>
          {/each}
        </defs>
        {#each labels as i}
          <text x={x(i)} y={height-9} text-anchor="middle" fill={i === selected ? '#f4fafc' : '#b0c6d0'}>{intervalLabel(points[i])}</text>
        {/each}
        <line x1={x(selected)} x2={x(selected)} y1="8" y2={height-29} stroke="#d3e6fb" stroke-opacity=".66" stroke-dasharray="3 4"/>
        {#each lanes as l}
          {#each l.ticks as tick}
            <line x1={left} x2={left+span} y1={l.y(tick)} y2={l.y(tick)} stroke="#b3c9df" stroke-opacity=".15"/>
            <text x={left-10} y={l.y(tick)+4} text-anchor="end" fill={l.color}>{tick}{l.unit}</text>
          {/each}
          <path d={l.area} fill={'url(#'+id+l.key+')'}/>
          <path data-series={l.key} d={l.line} fill="none" stroke={l.color} stroke-width={l.key === 'spo2' ? 2.4 : 1.8}
            stroke-linejoin="round" stroke-linecap="round"/>
          {#each l.dots as dot, i}
            {#if dot && i !== selected && (l.key === 'spo2' || !l.dots[i-1] || !l.dots[i+1])}
              <circle cx={dot.x} cy={dot.y} r={span / last < 12 ? 2 : 3.4} fill={l.color} stroke="#102231" stroke-width="1.2"/>
            {/if}
          {/each}
          {#if l.dots[selected]}
            {@const dot = l.dots[selected]}
            <circle cx={dot.x} cy={dot.y} r="11" fill={l.color} fill-opacity=".19"/>
            <circle cx={dot.x} cy={dot.y} r="5.6" fill={l.color} stroke="#0a1823" stroke-width="2"/>
            <circle cx={dot.x} cy={dot.y} r="2" fill="#fff"/>
          {/if}
        {/each}
      </svg>
    {/if}
  </div>
{/if}

<style>
  .plot {width:100%; min-width:0; cursor:crosshair; touch-action:pan-y pinch-zoom; user-select:none}
  .plot:focus-visible {outline:2px solid #85deff; outline-offset:3px; border-radius:6px}
  .plot svg {display:block; pointer-events:none; width:100%; height:100%}
  .plot text {font:500 12px system-ui, sans-serif; font-variant-numeric:tabular-nums}
</style>
