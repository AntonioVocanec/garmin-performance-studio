<script lang="ts">
  import {trendStrokes,type DisplayPoint} from './restTrend';
  import { dateText, numberText } from './format';

  let {rows, index = $bindable(), reference=0, tone="#87e8cb", daily=false, gap=null, ongap}: {
    rows:DisplayPoint[]; index:number; reference?:number; tone?:string; daily?:boolean; gap?:string|null; ongap?:(day:string)=>void
  } = $props();
  const htmlId=$props.id();
  const fillId=htmlId+"-economy-fill";
  const keyHelp=htmlId+'-dates';
  const day = 86_400_000;
  const first = $derived(Date.parse(rows[0].date));
  const span = $derived((Date.parse(rows[rows.length-1].date) - first)/day);
  const values = $derived(rows.map(row=>row.score));
  const low = $derived(Math.max(0,Math.floor(Math.min(...values))-1));
  const high = $derived(low + 4*Math.ceil((Math.max(...values)+1-low)/4));
  // Place every label on the same UTC day as its tick, including short ranges.
  const intervals = $derived(span === 0 ? [0] : span < 4 ? [0,span] : [0,1,2,3,4].map(n=>Math.round(span*n/4)));
  function position(offset:number) {
    return span ? 100*offset/span : 50;
  }
  const dots = $derived(rows.map(row=>({
    x:position((Date.parse(row.date)-first)/day),
    y:100*(high-row.score)/(high-low)
  })));
  const strokes = $derived(trendStrokes(rows,daily).map(({kind,points})=>{
    const rendered=points.map(i=>dots[i]);
    return {
      kind, from:rendered[0].x, to:rendered[rendered.length-1].x,
      coordinates:rendered.map(({x,y})=>x+','+y).join(' ')
    };
  }));
  const inheritedLabel=(row:DisplayPoint)=>row.inheritedFrom ? 'Zadnja poznata · '+dateText(row.inheritedFrom) : undefined;
  const activeDateOffset=$derived((Date.parse(gap??rows[index].date)-first)/day);
  function pickDay(offset:number) {
    const date=new Date(first+Math.max(0,Math.min(span,offset))*day).toISOString().slice(0,10);
    const found=rows.findIndex(row=>row.date===date);
    if(found>=0)index=found;
    else ongap?.(date);
  }
  function select(event: PointerEvent & {currentTarget: HTMLElement}) {
    if (event.button !== 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if(!rect.width)return;
    const x = (event.clientX - rect.left)*100/rect.width;
    if(daily&&ongap)pickDay(Math.round(x*span/100));
    else index=dots.reduce((best,dot,i)=>Math.abs(dot.x-x)<Math.abs(dots[best].x-x) ? i : best,0);
    event.currentTarget.focus({preventScroll:true});
  }
  function navigate(event: KeyboardEvent) {
    const direction=event.key==='ArrowLeft'||event.key==='ArrowDown'?-1:event.key==='ArrowRight'||event.key==='ArrowUp'?1:0;
    if(direction&&event.shiftKey&&daily&&ongap){event.preventDefault();pickDay(activeDateOffset+direction);return;}
    if(direction&&gap){
      event.preventDefault();
      const found=direction<0?rows.reduce((last,r,i)=>r.date<gap?i:last,-1):rows.findIndex(r=>r.date>gap);
      if(found>=0)index=found;
      return;
    }
    const keys: Record<string,number> = {
      ArrowLeft:index-1, ArrowDown:index-1, ArrowRight:index+1, ArrowUp:index+1,
      Home:0, End:rows.length-1
    };
    if (!Object.hasOwn(keys,event.key)) return;
    event.preventDefault();
    index = Math.max(0, Math.min(rows.length-1,keys[event.key]));
  }

</script>

<div class="field" style:--source-tone={tone}>
  {#if daily && ongap}<span id={keyHelp} class="key-help">Strelice pregledavaju zapise. Shift i strelica pregledavaju svaki datum. Spojnica nije novo mjerenje.</span>{/if}
  <div class="plot" class:dense={daily && rows.length>40} role="slider" tabindex="0" aria-label="Odaberi zapis na grafu"
    aria-valuemin={1} aria-valuemax={daily&&ongap?span+1:rows.length} aria-valuenow={daily&&ongap?activeDateOffset+1:index+1}
    aria-describedby={daily&&ongap?keyHelp:undefined}
    aria-valuetext={gap?dateText(gap)+", bez Garminove procjene":dateText(rows[index].date)+', '+numberText(rows[index].score)+' ml O₂/kg/km'+(index===reference?', referentna točka':'')+(inheritedLabel(rows[index])?', '+inheritedLabel(rows[index]):'')}
    onpointerup={select} onkeydown={navigate}>
    {#each [0,25,50,75,100] as pos}
      <div class="rule" style:top={pos+'%'}><span>{numberText(high-(high-low)*pos/100)}</span></div>
    {/each}
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color={tone} stop-opacity=".2"/>
          <stop offset="100%" stop-color={tone} stop-opacity=".01"/>
        </linearGradient>
      </defs>
      {#each strokes as segment}
        <polygon data-economy-fill={segment.kind} points={segment.from+',100 '+segment.coordinates+' '+segment.to+',100'} fill={"url(#"+fillId+")"}/>
      {/each}
      {#each strokes as segment}
        <polyline class={segment.kind+'-line'} points={segment.coordinates} fill="none" stroke={tone} stroke-width="2.5" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
      {/each}
    </svg>
    {#if reference>=0 && reference!==index}
      <div class="cursor baseline" style:left={dots[reference].x+'%'}></div>
    {/if}
    <div class="cursor" style:left={(gap?position(activeDateOffset):dots[index].x)+'%'}></div>
    {#each dots as p,i}
      <i class:chosen={!gap&&i===index} class:reference={i===reference} class:inherited-point={!!rows[i].inheritedFrom}
        data-inherited-from={rows[i].inheritedFrom} title={inheritedLabel(rows[i])} style:left={p.x+'%'} style:top={p.y+'%'}></i>
    {/each}
  </div>
  <div class="ticks" aria-hidden="true">
    {#each intervals as offset,i}
      <span class:minor={intervals.length>2 && i%2===1} style:left={position(offset)+'%'}>{dateText(new Date(first+offset*day).toISOString().slice(0,10),true)}</span>
    {/each}
  </div>
</div>

<style>
  .key-help{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
  .field{--economy-tone:var(--source-tone);margin:24px 23px 12px 42px;font-size:var(--studio-label);color:var(--ui-soft);container-type:inline-size}
  :global([data-studio-theme=light]) .field{--economy-tone:color-mix(in srgb,var(--source-tone) 52%,var(--ui-ink))}
  .field polyline{stroke:var(--economy-tone)}
  .field stop{stop-color:var(--economy-tone)}
  .plot{position:relative;height:184px;cursor:crosshair;outline-offset:6px;touch-action:pan-y pinch-zoom;user-select:none}
  .plot:focus-visible{outline:2px solid var(--ui-blue)}
  .rule{position:absolute;width:100%;border-top:1px dashed var(--ui-edge)}
  .rule span{position:absolute;white-space:nowrap;transform:translateY(-55%);right:calc(100% + 13px)}
  svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
  i{position:absolute;width:8px;height:8px;transform:translate(-50%,-50%);border-radius:50%;background:var(--ui-panel);border:2px solid var(--economy-tone)}
  .dense i:not(.chosen,.reference){width:3px;height:3px;border:0;background:var(--economy-tone)}
  .reference{width:12px;height:12px;border-radius:var(--studio-ui-radius-line);transform:translate(-50%,-50%) rotate(45deg);background:var(--ui-violet);border-color:var(--ui-edge);outline:1px solid var(--ui-violet);z-index:1}
  .chosen{background:var(--economy-tone);border:2px solid var(--ui-edge);box-shadow:0 0 0 2px var(--economy-tone),0 0 0 6px color-mix(in srgb,var(--economy-tone) 15%,transparent);width:13px;height:13px;z-index:2}
  .chosen.reference{outline:2px solid var(--ui-violet);outline-offset:2px;box-shadow:none}
  i.inherited-point,.dense i.inherited-point:not(.chosen){border:1.5px dashed var(--ui-soft);background:var(--ui-panel);width:8px;height:8px}
  .inherited-point.chosen{box-shadow:0 0 0 2px color-mix(in srgb,var(--ui-soft) 53.3%,transparent),0 0 0 6px var(--ui-wash)}
  .cursor{position:absolute;inset-block:0;border-left:1px dashed color-mix(in srgb,var(--economy-tone) 60%,transparent)}
  .baseline{border-color:color-mix(in srgb,var(--ui-violet) 60%,transparent)}
  .ticks{margin-top:12px;height:18px;position:relative}
  .ticks span{position:absolute;white-space:nowrap;transform:translateX(-50%)}
  @container (max-width:530px){.field{margin-left:34px}.plot{height:150px}.minor{display:none}.rule span{right:calc(100% + 7px)}}
</style>
