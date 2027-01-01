<script lang="ts">
  import {fmt} from '../overview/day';
  import {elapsed,phaseColors,phaseMismatch,phaseNames,phases,sensors,time,type Sample,type Sensor,type SleepReport} from './sleep';

  let {data}:{data:SleepReport}=$props();
  let tab=$state<'time'|'parts'>('time');
  let chosen=$state<Sensor>();
  let cursor=$state<number>();
  let highlight=$state<number>();
  const row=$derived(data.summary), line=$derived(data.details.timeline);
  const items=$derived(phases(row));
  const parts=$derived(items.every(p=>p.seconds!=null)&&items.some(p=>p.seconds));
  const total=$derived(items.reduce((a,p)=>a+(p.seconds??0),0));
  const view=$derived(!line?.levels?.length && parts && !line?'parts':tab);
  const from=$derived(line?.startAt??0), to=$derived(line?.endAt??1);
  const size=$derived(to-from);
  const ticks=$derived(Array.from({length:5},(_,i)=>time(from+size*i/4)));
  const x=(stamp:number)=>(stamp-from)*1000/size;
  const lane=(level:number)=>(3-level)*40;
  const options=$derived((Object.keys(sensors) as Sensor[]).filter(key=>line?.[key]?.length));
  const selection=$derived(chosen&&options.includes(chosen)?chosen:undefined);
  const signal=$derived(selection?line?.[selection]??[]:[]);
  const at=$derived(from+Math.round(size*(cursor??0)/1000));
  const point=$derived(line?.levels?.find(([a,b])=>a<=at&&(b>at || b===at&&b===to)));
  const values=$derived(signal.map(s=>s[1]));
  const low=$derived(Math.min(...values)), high=$derived(Math.max(...values));
  const y=(v:number)=>high===low?35:60-50*(v-low)/(high-low);
  const path=$derived.by(()=>{
    if(!selection || !sensors[selection][2])return '';
    const delta=sensors[selection][2]*1000;
    return signal.map(([stamp,value],i)=>((i&&stamp-signal[i-1][0]<=delta)?'L':'M')+
      x(stamp).toFixed(2)+' '+y(value).toFixed(2)).join('');
  });
  const closest=$derived.by(()=>{
    if(!selection || cursor==null)return;
    if(selection==='breathing')return signal.find(p=>p[0]<=at&&at<(p[1]??p[0]));
    let sample:Sample|undefined, gap=selection==='restless'?30000:sensors[selection][2]*500;
    for(const entry of signal){
      const offset=Math.abs(at-entry[0]);
      if(offset<=gap){sample=entry;gap=offset;}
    }
    return sample;
  });
  const reading=$derived.by(()=>{
    if(!selection || cursor==null)return '';
    if(!closest)return selection==='restless'?'Bez oznake nemira':'Bez uzorka';
    if(selection==='restless')return 'Nemir u '+time(closest[0]);
    if(selection==='breathing')return 'Razina '+fmt(closest[2]);
    return sensors[selection][0]+' '+fmt(closest[1],' '+sensors[selection][1],selection==='respiration'?1:0)+(time(at)===time(closest[0])?'':' u '+time(closest[0]));
  });
  const inspection=$derived([time(at),point?phaseNames[point[2]]:'Bez podatka o fazi',reading].filter(Boolean).join(' · '));
  function pointer(e:PointerEvent & {currentTarget:HTMLInputElement}){
    if(e.pointerType==='touch')return;
    const rect=e.currentTarget.getBoundingClientRect();
    cursor=Math.max(0,Math.min(1000,Math.round((e.clientX-rect.left)*1000/rect.width)));
  }
  function show(key:Sensor){
    chosen=selection===key?undefined:key;
    if(chosen && cursor==null)cursor=500;
  }
</script>

<section class="night-chart">
  <div class="night-controls">
    <h3>Faze sna</h3>
    <div role="group" class="sleep-options" aria-label="Prikaz faza sna">
      <button type="button" aria-pressed={view==='time'} disabled={!line} onclick={()=>tab='time'}>Tijek noći</button>
      <button type="button" aria-pressed={view==='parts'} disabled={!parts} onclick={()=>tab='parts'}>Raspodjela</button>
    </div>
  </div>
  {#if view==='time' && line}
    <div class="night-hover" role="status">{cursor!=null?inspection:'Odaberi trenutak na grafu za detalje.'}</div>
    <div class="night-graph">
      <div class="axis">
        {#each [3,2,1,0] as level}<span>{phaseNames[level]}</span>{/each}
        {#if selection}<span class="axis-signal">{sensors[selection][0]}</span>{/if}
      </div>
      <div class="plot">
        <svg class="hypnogram" viewBox="0 0 1000 160" preserveAspectRatio="none" aria-hidden="true">
          {#each [20,60,100,140] as offset}<path d={'M0 '+offset+'h1000'} stroke="var(--ui-edge)" vector-effect="non-scaling-stroke"/>{/each}
          {#each line.levels??[] as [a,b,level],i}
            {@const prev=line.levels?.[i-1]}
            {#if prev && prev[1]===a}<path d={'M'+x(a)+' '+(lane(prev[2])+20)+'V'+(lane(level)+20)}
              stroke="var(--ui-stroke)" stroke-width="1.5" vector-effect="non-scaling-stroke"/>{/if}
            <rect x={x(a)} y={lane(level)+7} width={Math.max(1.4,x(b)-x(a))} height="26" rx="3.5"
              fill={phaseColors[level]} opacity={point&&cursor!=null&&point[0]!==a ? .67 : 1}/>
          {/each}
        </svg>
        {#if selection}
          <svg class="sensor" viewBox="0 0 1000 70" preserveAspectRatio="none" aria-hidden="true">
            {#if selection==='restless'}
              {#each signal as s}<path d={'M'+x(s[0])+' 20v30'} vector-effect="non-scaling-stroke" stroke="var(--ui-orange)" stroke-width="2"/>{/each}
            {:else if selection==='breathing'}
              {#each signal as s}<rect x={x(s[0])} y="25" width={x(s[1])-x(s[0])} height="20" fill="var(--ui-blue)" opacity={s[2]?1:.54}/>{/each}
            {:else}
              <path d={path} fill="none" stroke="var(--ui-blue)" vector-effect="non-scaling-stroke" stroke-width="1.8" stroke-linejoin="round"/>
              {#each signal as s}<circle cx={x(s[0])} cy={y(s[1])} r="2" fill="var(--ui-blue)"/>{/each}
            {/if}
          </svg>
        {/if}
        {#if cursor!=null}<i class="cross" style:left={cursor/10+'%'}></i>{/if}
        <input type="range" min="0" max="1000" step="1" value={cursor??0} aria-label="Vrijeme na grafu sna"
          aria-valuetext={inspection} oninput={e=>cursor=e.currentTarget.valueAsNumber}
          onpointermove={pointer} onfocus={()=>cursor??=0}/>
        <div class="times" aria-hidden="true">{#each ticks as label}<span>{label}</span>{/each}</div>
      </div>
    </div>
    {#if !line.levels?.length}<p class="night-note">Nedostaju vremenske oznake faza. Dostupna su noćna mjerenja.</p>{/if}
    {#if options.length}
      <div class="sensor-options" role="group" aria-label="Mjerenje uz faze sna">
        {#each options as key}
          <button type="button" aria-pressed={selection===key} onclick={()=>show(key)}>{sensors[key][0]}</button>
        {/each}
      </div>
    {/if}
  {:else if parts}
    <div class="parts">
      <div class="wheel">
        <svg viewBox="0 0 180 180" aria-hidden="true">
          {#each items as item,i}
            {@const value=(item.seconds??0)*100/total}
            {@const offset=items.slice(0,i).reduce((a,p)=>a+(p.seconds??0),0)*100/total}
            {#if value}
              <circle cx="90" cy="90" r="77" fill="none" pathLength="100" stroke={item.color}
                opacity={highlight==null||i===highlight?1:.32} stroke-width={i===highlight?17:13}
                stroke-dasharray={value+' '+(100-value)} stroke-dashoffset={-offset} transform="rotate(-90 90 90)"/>
            {/if}
          {/each}
        </svg>
        <div><small>{highlight==null?'Ukupno sna':items[highlight].label}</small>
          <strong>{elapsed(highlight==null?row.totalSeconds:items[highlight].seconds)}</strong></div>
      </div>
      <div class="phase-key" role="group" aria-label="Udio ukupnog vremena u krevetu">
        {#each items as item,i}
          <button type="button" aria-pressed={i===highlight} onclick={()=>highlight=highlight===i?undefined:i}>
            <i style:background={item.color}></i><span>{item.label}</span>
            <b>{elapsed(item.seconds)}</b><span>{fmt((item.seconds??0)*100/total,' %',1)}</span>
          </button>
        {/each}
        <small>Udjeli uključuju budnost. Ukupno sna bez budnosti.</small>
      </div>
    </div>
  {:else}
    <p class="night-note">Za ovu noć nema potpunog zapisa faza.</p>
  {/if}
  {#if phaseMismatch(row,line)}<p class="night-note">Trajanja na Garminovoj vremenskoj crti razlikuju se od sažetka. Raspodjela koristi sažetak.</p>{/if}
</section>

<style>
  .night-chart{grid-column:1/-1;min-width:0;padding-top:var(--sleep-gap);border-top:1px solid var(--ui-edge)}
  .night-controls,.sensor-options{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
  .night-controls{justify-content:space-between}
  .night-hover,.night-chart .night-note{font-size:.875rem;line-height:1.55;color:var(--ui-soft);margin-top:14px}
  .night-graph{display:grid;grid-template-columns:clamp(62px,10cqi,98px) minmax(0,1fr);margin:10px 0 34px}
  .axis{color:var(--ui-soft);font-size:var(--studio-label);display:grid;grid-template-rows:repeat(4,40px);align-items:center;line-height:1.25;padding-right:4px}
  .axis .axis-signal{display:flex;align-items:center;min-height:70px;font-size:var(--studio-label);color:var(--ui-blue)}
  .plot{position:relative;min-width:0}
  .plot svg,.plot input{display:block;width:100%;height:160px}
  .plot svg.sensor{height:70px;border-top:1px solid var(--ui-edge)}
  .plot input{position:absolute;inset:0;height:100%;margin:0;cursor:crosshair;opacity:0;touch-action:pan-y}
  .plot:focus-within{outline:2px solid var(--ui-focus);outline-offset:3px;border-radius:var(--studio-ui-radius-control,9px)}
  .cross{position:absolute;top:0;bottom:0;border-left:1px dashed var(--ui-ink);pointer-events:none}
  .times{display:flex;justify-content:space-between;color:var(--ui-soft);font-size:var(--studio-label);position:absolute;left:0;right:0;bottom:-24px}
  .sensor-options{gap:6px;padding-top:6px}
  .sensor-options button{border-color:var(--ui-edge);padding-inline:12px;font-size:var(--studio-label)}
  .sensor-options button[aria-pressed=true]{background:var(--ui-raised);color:var(--ui-blue);border-color:currentColor}
  .night-controls .sleep-options button:disabled{opacity:.55}
  .parts{display:grid;grid-template-columns:minmax(155px,214px) minmax(285px,435px);max-width:760px;align-items:center;justify-content:center;gap:clamp(18px,5cqi,58px);margin:22px auto 0}
  .wheel,.wheel div,.wheel svg{display:grid;place-items:center}
  .wheel div,.wheel svg{grid-area:1/1}
  .wheel svg{width:100%;height:auto}
  .wheel strong{font-size:var(--studio-lead);letter-spacing:-.02em}
  .phase-key button{display:grid;align-items:center;grid-template-columns:10px minmax(0,1fr) auto 58px;gap:10px;width:100%;text-align:right;padding-inline:8px}
  .phase-key button[aria-pressed=true]{background:var(--ui-raised)}
  .phase-key button span:first-of-type{text-align:left;color:var(--ui-ink)}
  .phase-key b{font-weight:620;color:var(--ui-ink)}
  .phase-key i{width:9px;height:9px;border-radius:50%}
  .phase-key small{display:block;margin:10px 0 0 8px}
  @container(max-width:570px){
    .night-graph{grid-template-columns:68px minmax(0,1fr)}
    .parts{grid-template-columns:1fr;gap:12px}
    .wheel{width:170px;margin:auto}
    .axis,.times{font-size:var(--studio-label)}
    .times span:nth-child(even){display:none}
    .sensor-options button{padding-inline:9px}
  }
  @container(max-width:410px){
    .night-controls .sleep-options{width:100%}
    .night-hover{min-height:44px}
    .phase-key button{gap:5px;font-size:var(--studio-label)}
  }
</style>
