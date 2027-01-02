<script lang="ts">
 import {numberText as fmt} from '../lib/analyticsApi';
 import {band} from '../lib/runBaseline';
 import {extent,formatPace,distance,value,names,units,type Interval,type Key} from '../lib/runProgression';
 let {windows,metric,selected,choose}:{windows:Interval[];metric:Key;selected:number;choose:(index:number)=>void}=$props();
 let width=$state(0),frame=$state<HTMLDivElement>();
 const cell=$derived(Math.max(54,(width-2)/windows.length));
 const size=$derived(cell*windows.length);
 const points=$derived(windows.flatMap(w=>{const b=band(w,metric);return [w.current[metric],w.reference[metric],...(b?[b.low,b.high]:[])]}).filter((v):v is number=>v!==null));
 const lo=$derived(Math.floor(Math.min(...points))-(metric==='head'?1:2));
 const hi=$derived(Math.ceil(Math.max(...points))+(metric==='head'?1:2));
 const labels=$derived([hi,(hi+lo)/2,lo]);
 const x=(i:number)=>(i+.5)*cell;
 const y=(n:number)=>20+126*(metric==='pace'?n-lo:hi-n)/(hi-lo);
 const label=(n:number)=>metric==='pace'?formatPace(n):fmt(n);
 function line(series:'current'|'reference'){
   let prior=false,points='';
   windows.forEach((w,i)=>{
     const n=w[series][metric];
     if(n!==null)points+=(prior?' L':' M')+x(i)+' '+y(n);
     prior=n!==null;
   });
   return points;
 }
 function navigate(event:KeyboardEvent,i:number){
   const keys:Record<string,number>={ArrowLeft:i-1,ArrowRight:i+1,Home:0,End:windows.length-1};
   if(!Object.hasOwn(keys,event.key))return;
   event.preventDefault();
   const target=Math.min(windows.length-1,Math.max(0,keys[event.key]));
   choose(target);
   frame?.querySelectorAll('button')[target]?.focus({preventScroll:true});
 }
 $effect(()=>{
   if(!frame||!width)return;
   if(selected<0){frame.scrollLeft=0;return}
   const start=selected*cell;
   if(start<frame.scrollLeft||start+cell>frame.scrollLeft+width)
     frame.scrollLeft=Math.max(0,start-(width-cell)/2);
 });
</script>
{#if points.length}
 <div class="guide"><span>Odabrano trčanje</span><span>Medijan istih datuma</span>{#if windows.some(w=>band(w,metric))}<span style="color:var(--mint)">Osobni raspon</span>{/if}</div>
 <div class="chart">
  <div aria-hidden="true" class="axis">
   {#each labels as n}<span style:top={y(n)+'px'}>{label(n)}</span>{/each}
   <small>km</small>
  </div>
  <div class="viewport" bind:this={frame} bind:clientWidth={width} role="group" aria-label={'Dionice na grafikonu · '+names[metric]}>
   <div class="plot" style:width={size+'px'}>
    <svg aria-hidden="true" width={size} height="185">
     {#each labels as n}<line x1="0" x2={size} y1={y(n)} y2={y(n)} stroke="var(--line)"/>{/each}
     {#if metric==='head'&&lo<0&&hi>0}<line x1="0" x2={size} y1={y(0)} y2={y(0)} stroke="var(--muted)" stroke-dasharray="3 4"/>{/if}
     {#each windows as w,i}
      {@const b=band(w,metric)}
      {#if b}<rect x={i*cell+3} y={Math.min(y(b.low),y(b.high))} width={cell-6} height={Math.max(2,Math.abs(y(b.high)-y(b.low)))} rx="3" fill="var(--mint)" opacity=".21"/>{/if}
     {/each}
     {#if selected>=0}
      <rect x={selected*cell+2} y="4" width={cell-4} height="176" rx="8" fill="var(--cyan)" opacity=".10"/>
      <line x1={x(selected)} x2={x(selected)} y1="8" y2="151" stroke="var(--cyan)" opacity=".45"/>
     {/if}
     {#each ['reference','current'] as series}
      {@const ref=series==='reference'}
      {@const color=ref?'#c3abff':'var(--cyan)'}
      <path d={line(ref?'reference':'current')} stroke={color} fill="none" stroke-width={ref?1.8:2.5} stroke-dasharray={ref?'5 4':undefined} stroke-linejoin="round"/>
      {#each windows as w,i}
       {@const n=(ref?w.reference:w.current)[metric]}
       {#if n!==null}
        {#if ref}<rect x={x(i)-3} y={y(n)-3} width="6" height="6" fill={color}/>
        {:else}<circle cx={x(i)} cy={y(n)} r={selected===i?5:3.5} fill="var(--surface)" stroke={color} stroke-width="2"/>{/if}
       {/if}
      {/each}
     {/each}
     {#each windows as w,i}
      <text x={x(i)} y="171" text-anchor="middle" fill={selected===i?'var(--cyan)':'var(--muted)'}>{distance(w.endMeters)}</text>
     {/each}
    </svg>
    {#each windows as w,i}
     <button style:left={i*cell+'px'} style:width={cell+'px'} aria-pressed={i===selected}
      tabindex={(selected<0?0:selected)===i?0:-1} onclick={()=>choose(i)} onkeydown={e=>navigate(e,i)}
      aria-label={extent(w)+' · '+names[metric]+' '+value(metric,w.current[metric])+' · medijan '+value(metric,w.reference[metric])}></button>
    {/each}
   </div>
  </div>
 </div>
 <small>{units[metric]} · Oznake pokazuju kraj svake dionice. {#if size>width+2}Pomiči graf vodoravno ili koristi strelice.{:else}Odaberi točku za detalje.{/if}</small>
{:else}
 <p>Za prikaz odabranog pokazatelja nedostaju mjerenja.</p>
{/if}
<style>
 .guide{display:flex;gap:.45rem 1rem;flex-wrap:wrap;font-size:var(--text-caption);margin:.35rem 0;color:var(--muted)}
 .guide span{display:flex;align-items:center;gap:.35rem}
 .guide span::before{content:'';display:block;width:1.05rem;border-top:2px solid var(--cyan)}
 .guide span+span::before{border-top:2px dashed var(--ui-violet)}
 .chart{display:grid;grid-template-columns:2.55rem minmax(0,1fr);align-items:start;gap:.1rem}
 .axis{position:relative;height:185px;color:var(--muted);font-size:var(--studio-label)}
 .axis span{position:absolute;right:.25rem;transform:translateY(-50%)}
 .axis small{position:absolute;right:.25rem;bottom:.6rem}
 .viewport{overflow-x:auto;min-width:0;scrollbar-width:thin}
 .plot{position:relative;height:185px}
 svg{display:block;max-width:none;font-size:var(--studio-label)}
 button{position:absolute;top:0;bottom:0;background:transparent;border:none;cursor:pointer;padding:0}
 button:focus-visible{outline:2px solid var(--cyan);outline-offset:-3px;border-radius:var(--studio-ui-radius-control)}
 small,p{color:var(--muted);font-size:var(--text-caption)}
</style>
