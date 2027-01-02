<script lang="ts">
  import type {OverviewHealth} from '../lib/overviewHealth';
  import {type Snapshot,fmt,duration,trend} from './day';
  import Mark from './Mark.svelte';

  let {s,h}:{s:Snapshot;h:OverviewHealth}=$props();
  const metrics=$derived([
    {key:'totalSeconds',icon:'moon',color:'#c0afff',name:'San',number:duration(h.totalSeconds),unit:'',dest:'lab-recovery-panel-sleep',
      detail:h.sleepScore!=null?'Ocjena '+fmt(h.sleepScore,' / 100'):'Nema ocjene',series:trend(s.payload,'sleepSeconds')},
    {key:'bodyBattery',icon:'bolt',color:'var(--ui-green)',name:'Body Battery',number:fmt(h.bodyBattery),unit:'/ 100',dest:'body-battery-day',
      detail:h.batteryPoints.length?'Zadnji uzorak · '+h.batteryPoints.at(-1)?.time:'Energija tijekom dana',series:h.batteryPoints.map(p=>p.level)},
    {key:'hrvLastNight',icon:'pulse',color:'var(--ui-blue)',name:'Noćni HRV',number:fmt(h.hrvLastNight),unit:'ms',dest:'lab-recovery-panel-baseline',
      detail:s.insight?.hrvMedian!=null?'Medijan '+fmt(s.insight.hrvMedian,' ms',1):'Bez osobne baze',series:trend(s.payload,'hrv')},
    {key:'restingHeartRate',icon:'heart',color:'#ffa49b',name:'Puls u mirovanju',number:fmt(h.restingHeartRate),unit:'bpm',dest:'lab-recovery-panel-baseline',
      detail:s.insight?.restingMedian!=null?'Medijan '+fmt(s.insight.restingMedian,' bpm',1):'Bez osobne baze',series:trend(s.payload,'restingHeartRate')}
  ]);
  function spark(values:(number|null)[]) {
    const known=values.filter((v):v is number=>v!=null);
    if(known.length<2) return '';
    const min=Math.min(...known),max=Math.max(...known);
    return values.map((v,i)=>v==null?'':(values[i-1]==null?'M':'L')+
      (i*96/(values.length-1)+2).toFixed(1)+' '+(max===min?17:30-(v-min)/(max-min)*26).toFixed(1)).join(' ');
  }
</script>

<div class="ov-signals">
  {#each metrics as metric}
    <a href={'#'+metric.dest} class="ov-card" style:--signal={metric.color}>
      <span class="ov-param"><Mark name={metric.icon} size={19}/>{metric.name}</span>
      <div class="ov-between">
        <b>{metric.number}{#if metric.number!=='—' && metric.unit}<small style="margin-left:4px">{metric.unit}</small>{/if}</b>
        {#if metric.number!=='—' && spark(metric.series)}
          <svg viewBox="0 0 100 34" role="img" aria-label={metric.key==='bodyBattery'?'Tijek energije tijekom dana':'Trend za 7 dana'}>
            <path d={spark(metric.series)} fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
          </svg>
        {/if}
      </div>
      <small>{metric.number==='—'?'Nema mjerenja':metric.detail}{h.coverage[metric.key]==='stale'?' · spremljeno':h.coverage[metric.key]==='partial'?' · djelomično':''}</small>
    </a>
  {/each}
</div>

<style>
  .ov-signals{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--ov-gap)}
  .ov-signals .ov-card{display:flex;flex-direction:column;justify-content:center;align-items:stretch;gap:var(--studio-ui-space-2,8px);container-type:inline-size}
  .ov-signals .ov-card:hover{border-color:var(--signal);text-decoration:none}
  .ov-param{display:flex;align-items:center;gap:7px;font-size:14px;font-weight:600;color:var(--ui-soft)}
  .ov-param :global(svg),.ov-signals .ov-between svg{color:var(--signal)}
  .ov-signals .ov-between svg{width:32%;max-width:95px;flex-shrink:0}
  .ov-signals b{font-size:clamp(var(--studio-section),2.1vw,var(--studio-result));color:var(--ui-ink);letter-spacing:-.035em;line-height:1.15}
  .ov-signals small{font-weight:500;letter-spacing:normal}
  :global(.ov[data-mode="trening"]) .ov-signals{grid-template-columns:repeat(4,minmax(0,1fr))}
  @container(max-width:188px){
    .ov-signals .ov-between svg{display:none}
    .ov-param{font-size:13px;gap:5px}
    .ov-signals b{font-size:1.36rem}
  }
  @media(max-width:800px){
    :global(.ov[data-mode="trening"]) .ov-signals{grid-template-columns:repeat(2,minmax(0,1fr))}
    .ov-signals .ov-card{padding:14px}
  }
  @media(max-width:360px){.ov-signals .ov-card{padding:10px}.ov-param{font-size:var(--studio-label)}}
</style>
