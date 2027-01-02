<script lang="ts">
  import {type Range, type Model,clock,clamp,zoneColors} from './data';
  import {num} from '../overview/metrics';
  let {model,keys,byTime,range,cursor,move,pick,select,scatter=false,hero=false,bands=false}:{
    model:Model;keys:string[];byTime:boolean;range:Range|null;cursor:number|null;move:(f:number|null)=>void;
    pick:(f:number|null)=>void;select:(r:Range|null)=>void;scatter?:boolean;hero?:boolean;bands?:boolean
  }=$props();
  const {signals,nearest,axisConvert:convert,distance,axisDuration:duration,display,zone,thresholds}=$derived(model);
  let width=$state(700),height=$state(250),node:HTMLDivElement;
  let start=$state<number|null>(null),startX=0,startY=0;
  const left=$derived(width<470?39:49), right=$derived(keys.length>1?left:20);
  const W=$derived(Math.max(1,width-left-right)),H=$derived(Math.max(1,height-55));
  const top=25,Y=$derived(top+H);
  const factor=(f:number)=>byTime?convert(f):f;
  const x=(f:number)=>left+factor(f)*W;
  const anchor=$derived(start!=null&&cursor!=null&&start!==cursor?[Math.min(start,cursor),Math.max(start,cursor)]:range);
  const marks=$derived.by(()=>{
    const max=byTime?duration:distance;
    if(!(max>0)||!Number.isFinite(max))return [];
    const slots=Math.max(2,Math.floor(W/(byTime?76:60)));
    const raw=max/slots,scale=10**Math.floor(Math.log10(raw));
    const nice=([1,2,2.5,5,10].find(v=>v*scale>=raw)??10)*scale;
    const step=byTime?([1,2,5,10,15,20,30,60,120,180,300,600,900,1200,1800,3600,7200,10800,21600].find(v=>v>=raw)??nice):nice;
    const metres=!byTime&&max<1;
    const label=(n:number)=>byTime?clock(n):metres?num(n*1000):num(n,3).replace(/(,\d*?)0+$/,'$1').replace(/,$/,'');
    const end=byTime?clock(max):metres?num(max*1000)+' m':num(max,2)+' km';
    const marks=[{px:left,t:label(0)}];
    for(let i=1;i<=slots;i++){
      const n=i*step,px=n/max*W;
      if(W-px<end.length*7+18)break;
      marks.push({px:left+px,t:label(n)});
    }
    marks.push({px:left+W,t:end});
    return marks;
  });
  const samples=$derived.by(()=>{
    const values=new Set<number>();
    for(const k of keys)for(const p of signals[k].points){
      if(p.v!==null&&Number.isFinite(p.v)&&Number.isFinite(p.fraction))values.add(clamp(p.fraction));
    }
    return [...values].sort((a,b)=>a-b);
  });
  const series=$derived(keys.map(k=>{
    const sig=signals[k];
    let lo=Infinity,hi=-Infinity;
    for(const {v} of sig.points){
      if(v===null||!Number.isFinite(v))continue;
      lo=Math.min(lo,v);hi=Math.max(hi,v);
    }
    if(!Number.isFinite(lo))lo=hi=0;
    if(k==='head'){
      const extent=Math.max(Math.abs(lo),Math.abs(hi));
      lo=-extent;hi=extent;
    }
    const unit=sig.inverted?1:10**-sig.digits;
    const pad=Math.max(unit*2,(hi-lo)*.085);
    const bottom=k==='heading'?0:lo-pad,ceiling=k==='heading'?360:hi+pad;
    const project=(v:number)=>top+H*(sig.inverted?(v-bottom)/(ceiling-bottom):(ceiling-v)/(ceiling-bottom));
    const label=(fraction:number)=>display(k,sig.inverted?bottom+(ceiling-bottom)*fraction:ceiling-(ceiling-bottom)*fraction,ceiling-bottom>=4);
    type Dot={x:number;y:number;lap?:number};
    const segments:Dot[][]=[];
    let current:Dot[]=[];
    for(const p of sig.points){
      const valid=p.v!==null&&Number.isFinite(p.v)&&Number.isFinite(p.fraction);
      if(!valid||p.breakBefore)current=[];
      if(!valid||p.v===null)continue;
      if(!current.length)segments.push(current);
      current.push({x:x(p.fraction),y:project(p.v),lap:p.lap});
    }
    const dots=segments.flat();
    const lines=segments.filter(seg=>seg.length>1).map(seg=>{
      const stroke=seg.map((p,i)=>(i?'L':'M')+p.x.toFixed(2)+' '+p.y.toFixed(2)).join('');
      return {stroke,fill:stroke+'L'+seg[seg.length-1].x+' '+Y+'L'+seg[0].x+' '+Y+'Z'};
    });
    const sparse=dots.length<=Math.max(24,W/10);
    const markers=scatter||sparse?dots:segments.filter(seg=>seg.length===1).flat();
    const zones=bands&&thresholds[k]?.length?[bottom,...thresholds[k].filter(t=>t>bottom&&t<ceiling).sort((a,b)=>a-b),ceiling]:[];
    return {k,sig,markers,sparse,stroke:lines.map(v=>v.stroke).join(''),fill:lines.map(v=>v.fill).join(''),project,label,zones};
  }));
  const columns=$derived(series.filter(s=>s.markers.some(p=>p.lap!==undefined)));
  function read(e:PointerEvent){
    const f=clamp((e.clientX-node.getBoundingClientRect().left-left)/W);
    return byTime?convert(f,true):f;
  }
  function down(e:PointerEvent){
    if(!e.isPrimary||e.button!==0)return;
    node.setPointerCapture(e.pointerId);startX=e.clientX;startY=e.clientY;
    start=read(e);move(start);
  }
  function motion(e:PointerEvent){if(e.isPrimary&&(start!==null||e.pointerType!=='touch'))move(read(e))}
  function done(e:PointerEvent){
    if(!e.isPrimary||start===null)return;
    const last=read(e);
    if(Math.abs(e.clientX-startX)>6&&last!==start)select([Math.min(start,last),Math.max(start,last)]);
    else if(Math.abs(e.clientY-startY)<12)pick(last);
    start=null;move(null);
  }
  function keyboard(e:KeyboardEvent){
    if(e.key==='Escape'){move(null);pick(null);select(null);return}
    const old=cursor??0;
    let next:number;
    switch(e.key){
      case 'ArrowLeft':case 'ArrowDown':{
        let i=samples.length-1;
        while(i>=0&&samples[i]>=old-1e-10)i--;
        next=samples[i]??0;break;
      }
      case 'ArrowRight':case 'ArrowUp':
        next=samples.find(f=>f>old+1e-10)??1;break;
      case 'PageUp':case 'PageDown':
        next=clamp(old+(e.key==='PageUp'?1:-1)/Math.max(distance,1));break;
      case 'Home':next=0;break;
      case 'End':next=1;break;
      default:return;
    }
    e.preventDefault();
    if(e.shiftKey&&old!==next){
      const other=range&&range[0]===old?range[1]:range&&range[1]===old?range[0]:old;
      select(next===other?null:[Math.min(next,other),Math.max(next,other)]);
    }
    move(null);pick(next);
  }
  function description(f:number){
    return num(f*distance,2)+' km, '+clock(convert(f)*duration)+', '+keys.map(k=>{
      const p=nearest(k,f);
      return signals[k].title+(p.lap===undefined?' ':' · prosjek '+(p.lap+1)+'. dionice ')+display(k,p.v)+' '+signals[k].unit;
    }).join(', ');
  }
</script>
<div class="graph" class:hero bind:this={node} bind:clientWidth={width} bind:clientHeight={height}
 role="slider" tabindex="0" aria-label="Graf {keys.map(k=>signals[k].title).join(' i ')}. Strelice za kretanje. Shift i strelice za odabir."
 aria-valuemin={0} aria-valuemax={1000} aria-valuenow={Math.round(1000*(cursor??0))} aria-valuetext={description(cursor??0)}
 onpointerdown={down} onpointermove={motion} onpointerup={done} onpointercancel={()=>{start=null;move(null)}} onpointerleave={()=>{if(start===null)move(null)}} onkeydown={keyboard}>
  <svg width="100%" height="100%" aria-hidden="true">
    {#each series as a,i}
      {#each a.zones.slice(1) as v,j}
        {@const prev=a.zones[j]}
        <rect x={left} y={Math.min(a.project(v),a.project(prev))} width={W} height={Math.abs(a.project(v)-a.project(prev))} fill={zoneColors[zone(a.k,(v+prev)/2)]} opacity=".13"/>
      {/each}
      <text x={i===0?0:width-1} y="11" text-anchor={i===0?'start':'end'} style:fill={a.sig.accent}>{a.sig.unit==='/km'?'min/km':a.sig.unit}</text>
      {#each [0,.25,.5,.75,1] as r}
        {#if !i}<line x1={left} x2={left+W} y1={top+H*r} y2={top+H*r} stroke="var(--ui-edge)" stroke-dasharray="3,4"/>{/if}
        <text x={i===0?left-8:left+W+8} y={top+H*r+4} style:fill={a.sig.accent} text-anchor={i===0?'end':'start'}>{a.label(r)}</text>
      {/each}
    {/each}
    {#each marks as mark,i}
      <line x1={mark.px} x2={mark.px} y1={top} y2={Y} stroke="var(--ui-edge)" stroke-opacity=".6"/>
      <text x={mark.px} y={Y+21} text-anchor={i===marks.length-1?'end':'middle'}>{mark.t}</text>
    {/each}
    {#each series as a}
      {@const slot=columns.indexOf(a)}
      {#if a.k==='head'}
        <line x1={left} x2={left+W} y1={a.project(0)} y2={a.project(0)} stroke={a.sig.accent} stroke-opacity=".6"/>
      {/if}
      {#if !scatter&&a.stroke}
        <path d={a.fill} fill={a.sig.accent} fill-opacity=".08"/>
        <path d={a.stroke} stroke={a.sig.accent} stroke-width={width>460?1.95:1.55} stroke-linejoin="round" fill="none"/>
      {/if}
      {#each a.markers as p}
        {#if a.k==='head'}
          <line x1={p.x} x2={p.x} y1={a.project(0)} y2={p.y} stroke={a.sig.accent} stroke-width="2.5"/>
        {/if}
        {#if p.lap!==undefined}
          {@const span=model.ranges[p.lap]}
          {@const dx=x(span[1])-x(span[0])}
          {@const gap=Math.min(8,dx*.14)}
          {@const step=(dx-gap*2)/columns.length}
          {@const w=Math.max(.65,step-Math.min(2,step*.08))}
          {@const h=Math.max(2,Y-p.y)}
          <rect class="lap-column" x={x(span[0])+gap+slot*step+(step-w)/2} y={Y-h}
            width={w} height={h} rx={Math.min(3,w/4)} fill={a.sig.accent} fill-opacity=".84"/>
        {:else}
          <circle cx={p.x} cy={p.y} r={a.sparse?3.5:width>650?2.45:1.75} fill={a.sig.accent} opacity={a.sparse?1:.8}/>
        {/if}
      {/each}
    {/each}
    {#if anchor}
      <rect x={left} y={top} width={Math.max(0,x(anchor[0])-left)} height={H} fill="var(--ui-bg)" opacity=".72"/>
      <rect x={x(anchor[1])} y={top} width={Math.max(0,W+left-x(anchor[1]))} height={H} fill="var(--ui-bg)" opacity=".72"/>
      <rect x={x(anchor[0])} y={top} width={Math.max(1,x(anchor[1])-x(anchor[0]))} height={H} fill="var(--ui-teal)" fill-opacity=".09" stroke="var(--ui-teal)" stroke-dasharray="4,3"/>
    {/if}
    {#if cursor!==null}
      <line x1={x(cursor)} x2={x(cursor)} y1={top} y2={Y} stroke="var(--ui-ink)" stroke-dasharray="4,3"/>
      {#each series as a}
        {@const near=nearest(a.k,cursor)}
        {#if near&&near.v!==null}<circle cx={x(near.fraction)} cy={a.project(near.v)} r="4.6" fill={a.sig.accent} stroke="var(--ui-panel)" stroke-width="2"/>{/if}
      {/each}
    {/if}
  </svg>
  {#if cursor!==null}
    <div class="tooltip" style:left={clamp(x(cursor)+(x(cursor)<width*.5?12:-203),0,Math.max(0,width-190))+'px'}>
      <strong>{num(cursor*distance,2)} km · {model.run.gps?'GPS ':''}{clock(convert(cursor)*duration)}</strong>
      {#each keys as k}
        {@const p=nearest(k,cursor)}
        <div><span style:color={signals[k].accent}>{signals[k].title}{p.lap===undefined?'':' · Ø '+(p.lap+1)+'.'}</span><b>{display(k,p.v)} {signals[k].unit}</b></div>
      {/each}
    </div>
  {/if}
</div>
<style>
  .graph{height:216px;position:relative;cursor:crosshair;outline-offset:3px;touch-action:pan-y;user-select:none;min-width:0}
  .graph.hero{height:clamp(246px,19vw,328px)}
  svg{display:block;overflow:visible}
  text{font:500 12px var(--studio-font);font-variant-numeric:tabular-nums;fill:var(--ui-soft)}
  .tooltip{position:absolute;top:17px;width:190px;pointer-events:none;background:var(--ui-inset);border:1px solid var(--ui-edge);box-shadow:var(--ui-popup);border-radius:10px;padding:10px 12px;font-size:var(--studio-axis);line-height:1.4;z-index:2}
  .tooltip strong{font-size:13px;border-bottom:1px solid var(--ui-edge);padding-bottom:7px;display:block}
  .tooltip div{display:flex;justify-content:space-between;align-items:center;margin-top:6px;gap:6px}
  .tooltip b{white-space:nowrap;font-weight:600}
  @media(max-width:600px){.graph{height:186px}.graph.hero{height:223px}text{font-size:var(--studio-axis)}}
</style>
