<script lang="ts">
  import type { Point } from './model';
  import { dateText, numberText } from './format';

  let {rows, index = $bindable(), daily=false}: {rows:Point[]; index:number; daily?:boolean} = $props();
  const first = $derived(Date.parse(rows[0].date));
  const span = $derived(Date.parse(rows[rows.length-1].date) - first);
  const values = $derived(rows.map(row=>row.score));
  const low = $derived(Math.floor(Math.min(...values))-1);
  const high = $derived(low + 4*Math.ceil((Math.max(...values)+1-low)/4));
  const intervals = $derived(span < 4*86400000 ? [0,4] : [0,1,2,3,4]);
  const dots = $derived(rows.map(row=>({
    x:100*(Date.parse(row.date)-first)/span,
    y:100*(high-row.score)/(high-low)
  })));
  const lines = $derived.by(()=>{
    const segments:string[][] = [];
    dots.forEach((dot,i)=>{
      if (!i || (daily && Date.parse(rows[i].date)-Date.parse(rows[i-1].date)>86400000)) segments.push([]);
      segments[segments.length-1].push(dot.x+','+dot.y);
    });
    return segments.map(segment=>({
      from:segment[0].split(',')[0], to:segment[segment.length-1].split(',')[0], line:segment.join(' ')
    }));
  });

  function select(event: PointerEvent & {currentTarget: HTMLElement}) {
    if (event.button !== 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - rect.left)*100/rect.width;
    index = dots.reduce((best,dot,i)=>Math.abs(dot.x-x)<Math.abs(dots[best].x-x) ? i : best,0);
    event.currentTarget.focus({preventScroll:true});
  }
  function navigate(event: KeyboardEvent) {
    const keys: Record<string,number> = {
      ArrowLeft:index-1, ArrowDown:index-1, ArrowRight:index+1, ArrowUp:index+1,
      Home:0, End:rows.length-1
    };
    if (!Object.hasOwn(keys,event.key)) return;
    event.preventDefault();
    index = Math.max(0, Math.min(rows.length-1,keys[event.key]));
  }
</script>

<div class="field">
  <div class="plot" class:dense={daily && rows.length>40} role="slider" tabindex="0" aria-label="Odaberi zapis na grafu"
    aria-valuemin={1} aria-valuemax={rows.length} aria-valuenow={index+1}
    aria-valuetext={dateText(rows[index].date)+', '+numberText(rows[index].score)+' ml O₂/kg/km'}
    onpointerup={select} onkeydown={navigate}>
    {#each [0,25,50,75,100] as pos}
      <div class="rule" style:top={pos+'%'}><span>{numberText(high-(high-low)*pos/100)}</span></div>
    {/each}
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="economy-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#55daca" stop-opacity=".25"/>
          <stop offset="100%" stop-color="#55daca" stop-opacity=".01"/>
        </linearGradient>
      </defs>
      {#each lines as segment}
        <polygon points={segment.from+',100 '+segment.line+' '+segment.to+',100'} fill="url(#economy-fill)"/>
        <polyline points={segment.line} fill="none" stroke="#76e1cc" stroke-width="2.5" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
      {/each}
    </svg>
    {#each dots as p,i}
      <i class:chosen={i===index} style:left={p.x+'%'} style:top={p.y+'%'}></i>
    {/each}
    <div class="cursor" style:left={dots[index].x+'%'}></div>
  </div>
  <div class="ticks" aria-hidden="true">
    {#each intervals as n}
      <span class:minor={n%2===1} style:left={n*25+'%'}>{dateText(new Date(first+span*n/4).toISOString().slice(0,10),true)}</span>
    {/each}
  </div>
</div>

<style>
  .field{margin:28px 16px 16px 55px;font-size:12px;color:#a6bbc4}
  .plot{position:relative;height:184px;cursor:crosshair;outline-offset:6px;touch-action:pan-y}
  .plot:focus-visible{outline:2px solid #7ae9d5}
  .rule{position:absolute;width:100%;border-top:1px dashed #30434d}
  .rule span{position:absolute;transform:translateY(-55%);right:calc(100% + 13px)}
  svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
  i{position:absolute;width:7px;height:7px;transform:translate(-50%,-50%);border-radius:100%;background:#10252b;border:1.75px solid #76e1cc}
  .chosen{background:#e8fffb;border:3px solid #57dac3;box-shadow:0 0 0 6px #61e6d12b;width:14px;height:14px;z-index:1}
  .dense i:not(.chosen){width:3px;height:3px;border:0;background:#76e1cc}
  .cursor{position:absolute;inset-block:0;border-left:1px dashed #a3f6eb90}
  .ticks{margin-top:12px;height:18px;position:relative}
  .ticks span{position:absolute;white-space:nowrap;transform:translateX(-50%)}
  @container (max-width:530px){.field{margin-left:35px;margin-right:20px}.plot{height:150px}.minor{display:none}.rule span{right:calc(100% + 7px)}}
</style>
