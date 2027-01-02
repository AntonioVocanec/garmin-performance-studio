<script lang="ts">
  import type {OverviewHealth} from '../lib/overviewHealth';
  import {fmt} from './day';
  let {h}:{h:OverviewHealth}=$props();
  let selected=$state<number|null>(null);
  const pts=$derived(h.batteryPoints);
  const current=$derived(Math.min(selected??pts.length-1,pts.length-1));
  const minutes=(s:string)=>Number(s.slice(0,2))*60+Number(s.slice(3,5));
  const x=(s:string)=>minutes(s)/1440*600;
  const y=(level:number)=>120-level*1.1;
  const line=$derived(pts.map(({time,level})=>x(time)+','+y(level)).join(' '));
</script>
<article class="ov-card ov-energy">
  <div class="ov-between">
    <h3>Body Battery</h3>
    <a href="#body-battery-day">Tijek energije ↗</a>
  </div>
  {#if pts.length>1}
    <strong>{pts[current].level} <small>/ 100 · {pts[current].time}{h.coverage.batteryPoints==='stale'?' · spremljeno':''}</small></strong>
    <svg viewBox="-5 0 610 126" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="ov-bat" x1="0" x2="0" y1="0" y2="1"><stop stop-color="currentColor" stop-opacity=".4"/><stop offset="1" stop-color="currentColor" stop-opacity=".02"/></linearGradient>
      </defs>
      {#each [10,65,120] as v}<path d={'M0 '+v+'H600'} stroke="currentColor" opacity=".23" stroke-dasharray="3 5"/>{/each}
      <polygon fill="url(#ov-bat)" points={x(pts[0].time)+',120 '+line+' '+x(pts[pts.length-1].time)+',120'}/>
      <polyline points={line} fill="none" stroke="currentColor" stroke-width="2.6" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>
      <line x1={x(pts[current].time)} x2={x(pts[current].time)} y1="5" y2="120" stroke="currentColor"/>
      <circle cx={x(pts[current].time)} cy={y(pts[current].level)} r="5" stroke="currentColor" stroke-width="2.5" fill="#141725"/>
    </svg>
    <div class="ov-between">{#each ['00','06','12','18','24'] as time}<small>{time} h</small>{/each}</div>
    <input type="range" min="0" max={pts.length-1} value={current} oninput={e=>selected=e.currentTarget.valueAsNumber}
      aria-label="Uzorak energije" aria-valuetext={pts[current].time+' · '+pts[current].level+' od 100'}/>
    <div class="ov-between"><span>Punjenje {fmt(h.bodyBatteryCharged)}</span><span>Potrošnja {fmt(h.bodyBatteryDrained)}</span></div>
  {:else}
    <strong>{fmt(h.bodyBattery)}</strong>
    <p>Za krivulju energije potrebna su barem dva mjerenja.</p>
  {/if}
</article>
<style>
  .ov-energy>svg{display:block;color:var(--ov-accent);height:126px;width:100%}
  .ov-energy>strong{display:block;font-size:var(--studio-figure);letter-spacing:-.03em}
  .ov-energy>strong small{letter-spacing:normal}
  input{width:100%;margin:0;padding:0;accent-color:var(--ov-accent);height:40px;background:transparent;cursor:pointer;border:none}
  .ov-energy span{font-size:14px;color:var(--ui-soft)}
</style>
