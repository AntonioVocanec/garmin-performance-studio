<script lang="ts">
  import type {Observed} from './nights';
  let {rows,index,cut,onpick}:{rows:Observed[];index:number;cut:number;onpick:(i:number)=>void}=$props();
  let width=$state(0);
  const height=245,top=18,bottom=206,left=45;
  const usable=$derived(Math.max(1,width-left-25));
  function scale(values:number[],minStep:number) {
    const low=Math.min(...values), high=Math.max(...values);
    const raw=Math.max(minStep,(high-low)/4);
    const magnitude=10**Math.floor(Math.log10(raw));
    const step=([1,2,2.5,5,10].find(v=>v*magnitude>=raw)??10)*magnitude;
    const min=Math.floor(low/step)*step;
    const max=Math.max(min+step*2,Math.ceil(high/step)*step);
    const ticks=Array.from({length:Math.round((max-min)/step)+1},(_,i)=>min+i*step);
    return {ticks,frac:(v:number)=>(v-min)/(max-min)};
  }
  const altitude=$derived(scale(rows.map(n=>n.altitude),5));
  const oxygen=$derived(scale(rows.map(n=>n.mean),1));
  const x=(h:number)=>left+altitude.frac(h)*usable;
  const y=(s:number)=>bottom-oxygen.frac(s)*(bottom-top);
  const dots=$derived(rows.map(row=>({x:x(row.altitude),y:y(row.mean),lower:row.altitude<cut})));
  const active=$derived(rows[index]);
  const fmt=(n:number)=>n.toLocaleString('hr-HR',{maximumFractionDigits:2});
  const date=(n:Observed)=>new Date(n.date+'T12:00Z').toLocaleDateString('hr-HR',{timeZone:'UTC'});
  const describe=(n:Observed)=>date(n)+', '+fmt(n.altitude)+' m, SpO₂ '+fmt(n.mean)+' %';
  function pointer(e:PointerEvent & {currentTarget:HTMLDivElement}) {
    if (!width || !e.isPrimary || (e.type==='pointermove' && e.pointerType!=='mouse')) return;
    const rect=e.currentTarget.getBoundingClientRect();
    let shortest=Infinity, best=index;
    dots.forEach((p,i)=>{
      const d=Math.hypot(p.x+rect.left-e.clientX,p.y+rect.top-e.clientY);
      if (d<shortest) {shortest=d;best=i;}
    });
    if (shortest<30 && best!==index) onpick(best);
  }
  function key(e:KeyboardEvent) {
    const keys:Record<string,number>={Home:0,End:rows.length-1,ArrowLeft:index-1,ArrowDown:index-1,
      ArrowRight:index+1,ArrowUp:index+1,PageUp:index+7,PageDown:index-7};
    if (!Object.hasOwn(keys,e.key)) return;
    e.preventDefault();
    onpick(Math.max(0,Math.min(rows.length-1,keys[e.key])));
  }
</script>

<div class="plot" role="slider" aria-label="Odabir noći po datumu" aria-valuemin={1}
  aria-valuemax={rows.length} aria-valuenow={index+1} aria-valuetext={describe(active)}
  tabindex="0" bind:clientWidth={width} onpointerdown={pointer} onpointermove={pointer} onkeydown={key}>
  {#if width}
    {@const dot=dots[index]}
    <svg {width} {height} aria-hidden="true">
      {#each oxygen.ticks as v}
        <line x1={left} x2={left+usable} y1={y(v)} y2={y(v)} stroke="#2d4050"/>
        <text x={left-9} y={y(v)+4} text-anchor="end">{fmt(v)} %</text>
      {/each}
      {#each altitude.ticks as v,i}
        <line x1={x(v)} x2={x(v)} y1={top} y2={bottom} stroke="#2a3d4d" stroke-dasharray="2 4"/>
        {#if usable/(altitude.ticks.length-1)>43 || i===0 || i===altitude.ticks.length-1}
          <text x={x(v)} y={bottom+24} text-anchor="middle">{fmt(v)} m</text>
        {/if}
      {/each}
      {#if altitude.frac(cut)>=0 && altitude.frac(cut)<=1}
        <line x1={x(cut)} x2={x(cut)} y1={top-7} y2={bottom+5} stroke="#bbccdb" stroke-dasharray="4 4"/>
      {/if}
      {#each dots as p,i}
        <circle cx={p.x} cy={p.y} r={width<440?3.4:4.7} fill={p.lower?'#54e4c4':'#b6a4ff'} fill-opacity=".72" stroke="#0a1823" stroke-width=".8">
          <title>{describe(rows[i])}</title>
        </circle>
      {/each}
      <circle cx={dot.x} cy={dot.y} r="9" stroke="#fff" stroke-width="1.7" fill="#122231"/>
      <circle cx={dot.x} cy={dot.y} r="4.8" fill={dot.lower?'#54e4c4':'#b6a4ff'}/>
    </svg>
  {/if}
</div>

<style>
  .plot {width:100%;height:245px;cursor:crosshair;touch-action:pan-y pinch-zoom;user-select:none}
  .plot:focus-visible {outline:2px solid #51e4c4;outline-offset:2px;border-radius:8px}
  svg {display:block}
  text {font:12px 'Segoe UI',system-ui,sans-serif;fill:#aec2d2}
</style>
