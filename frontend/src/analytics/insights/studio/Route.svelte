<script lang="ts">
  import {clock,type Run} from "./data"
  import type {Intensity} from "./intensity"
  import type {MapWind} from './routeWind'
  import {num} from '../overview/metrics'
  import Basemap from "./Basemap.svelte"
  type Point = [number, number]
  type Props = {
    km:number
    run:Run
    theme:'light'|'dark'
    wind:MapWind|null
    windText:string
    paint:Intensity|null
    path: Point[]
    fractions?: number[]
    breaks?: number[]
    times?: number[]
    fraction: number | null
    range: Point | null
    move: (fraction: number | null) => void
    pick: (fraction: number | null) => void
  }
  let { run, theme, paint, wind, windText, km, path, fractions, breaks, times, fraction, range, move, pick }: Props = $props()
  const id = $props.id()
  let mapped=$state(false)
  const clamp = (n: number, a = 0, b = 1) => Math.min(b, Math.max(a, n))
  const distance = (x: number) => (x * km).toFixed(2).replace('.', ',') + ' km'
  let width = $state(500), height = $state(360), zoom = $state(1)
  let cx = $state(250), cy = $state(180)
  let base = $derived(Math.max(.1, Math.min((width-74)/430, (height-60)/290)))
  let scale = $derived(base * zoom)
  let tx = $derived(width/2 - cx*scale), ty = $derived(height/2 - cy*scale)
  let cell = $derived(25 * zoom / 2**Math.floor(Math.log2(zoom)))
  const screen = ([x,y]: Point): Point => [x*scale+tx, y*scale+ty]
  // A new subpath starts at every GPS break. Round zero-length caps keep
  // isolated fixes visible without inventing a connecting line.
  function trace(points:Point[], gaps:Set<number>, from:number, end:number, first?:Point, last?:Point) {
    const start=(p:Point)=>'M'+p+'l0,0'
    let d=first?start(first):''
    for (let i=from; i<end; i++) d+=!d||gaps.has(i)?start(points[i]):'L'+points[i]
    if(last)d+=d?'L'+last:start(last)
    return d
  }
  let geometry = $derived.by(() => {
    // Read each potentially reactive array once, outside the cursor's hit test.
    const points=path.map(([x,y]):Point=>[x,y])
    const axis=fractions?.slice()??[]
    const gaps=new Set(breaks)
    if (!axis.length && points.length) {
      // Compatibility with a projected path without stored distances.
      axis.push(0)
      for (let i=1;i<points.length;i++) {
        const [x,y]=points[i], [u,v]=points[i-1]
        axis.push(axis[i-1]+Math.hypot(x-u,y-v))
      }
      const total=axis[axis.length-1]
      if (total>0) for(let i=1;i<axis.length;i++)axis[i]/=total
    }
    const valid=axis.length===points.length && axis.length>=2 && axis[0]<axis[axis.length-1]
      && axis.every((v,i)=>Number.isFinite(v)&&v>=0&&v<=1&&(!i||v>=axis[i-1]))
    const seconds=times?.length===points.length &&
      times.every((v,i)=>Number.isFinite(v)&&v>=0&&(!i||v>=times[i-1])) ? times : null
    return {points,axis,gaps,seconds,d:valid?trace(points,gaps,0,points.length):''}
  })

  function lowerBound(f:number) {
    const {axis}=geometry
    let a=0, b=axis.length
    while (a<b) {
      const mid=(a+b)>>1
      if (axis[mid]<f) a=mid+1
      else b=mid
    }
    return a
  }
  function locate(f:number) {
    const {points,axis,gaps,seconds}=geometry
    const i=lowerBound(f)
    // Keep both boundaries of a missing interval selectable, including t=0.
    if (axis[i]===f) {
      const j=f===axis[axis.length-1]?axis.length-1:i
      return {point:points[j], time:seconds?.[j]??null, exact:true}
    }
    if (!i || i>=axis.length || gaps.has(i))return null
    const r=(f-axis[i-1])/(axis[i]-axis[i-1])
    const [x,y]=points[i-1], [u,v]=points[i]
    return {point:[x+r*(u-x),y+r*(v-y)] as Point,
      time:seconds?seconds[i-1]+r*(seconds[i]-seconds[i-1]):null, exact:false}
  }
  const active=$derived(geometry.d && fraction!==null ? locate(fraction) : null)
  const cursor=$derived(active ? screen(active.point) : null)
  const label=$derived(fraction===null?'Bez odabira':distance(fraction)+
    (!active?' · Nema GPS zapisa':active.time===null?'':' · GPS '+clock(active.time)))
  function section(lo:number,hi:number) {
    if (!geometry.d||hi<=lo) return ''
    const a=locate(lo), b=locate(hi)
    const {points,axis,gaps}=geometry
    let end=lowerBound(hi)
    while(axis[end]===hi)end++
    return trace(points,gaps,lowerBound(lo),end,
      a&&!a.exact?a.point:undefined,b&&!b.exact?b.point:undefined)
  }
  const selection=$derived(range?section(Math.min(...range),Math.max(...range)):'')
  // Render one path per contiguous colour, retaining all original fixes and GPS gaps.
  const pieces=$derived.by(()=>{
    if(!paint)return []
    const blocks:{from:number;to:number;level:number}[]=[]
    for(const s of paint.segments){
      const last=blocks.at(-1)
      if(last&&last.level===s.level&&last.to===s.from)last.to=s.to
      else blocks.push({from:s.from,to:s.to,level:s.level})
    }
    const palette=paint
    return blocks.map(b=>({...b,d:section(b.from,b.to),color:palette.colors[b.level]??palette.neutralColor}))
  })

  // Oznake ostaju jednake veličine i u uvećanoj karti. Kad se preklapaju,
  // kratka spojnica označuje točan položaj na trasi.
  type Tag = {f:number, text:string, x:number, y:number, u:number, v:number, w:number}
  let tags = $derived.by(() => {
    const result: Tag[] = []
    if (!geometry.d) return result
    const step=Math.max(1,Math.ceil(km/7)),marks=[0,km]
    for(let i=step;i<km-.15;i+=step)marks.push(i)
    for (const n of marks) {
      const f=n/km, anchor=locate(f)
      if (!anchor)continue
      const [x,y]=screen(anchor.point)
      if (x<0 || y<0 || x>width || y>height) continue
      const end = n===0 || n===km, w = n===0 ? 56 : n===km ? 46 : 23
      const text = n===0 ? 'START' : n===km ? 'CILJ' : String(n)
      const dx = (x<width/2 ? -1:1)*(w/2 + 11), dy = n===0 ? -19:19
      const offsets = [[dx,dy],[dx,-dy],[-dx,dy],[-dx,-dy],[0,-30],[0,30],[dx,0],[-dx,0]]
      if (!end) offsets.unshift([0,0])
      for (const [ox,oy] of offsets) {
        const u=x+ox, v=y+oy
        if (u<w/2+4 || u>width-w/2-4 || v<15 || v>height-15) continue
        if ((u<45+w/2 && v<68) || (u>width-53-w/2 && v<145) ||
            v>height-35 || (v>height-70 && u>width-165-w/2)) continue
        if (result.some(t=>Math.abs(t.u-u)<(w+t.w)/2+4 && Math.abs(t.v-v)<25)) continue
        result.push({f,text,x,y,u,v,w})
        break
      }
    }
    return result
  })

  function nearest(x: number, y: number) {
    for (const t of tags) if (Math.abs(t.u-x)<t.w/2+2 && Math.abs(t.v-y)<14) return t.f
    const {points,axis,gaps}=geometry
    let best = (20/scale)**2, f: number | null = null
    x=(x-tx)/scale
    y=(y-ty)/scale
    for (let i=0;i<points.length;i++) {
      const a=points[i][0], b=points[i][1]
      const j=i+1<points.length && !gaps.has(i+1) ? i+1 : i
      const dx=points[j][0]-a, dy=points[j][1]-b
      const t=clamp(((x-a)*dx+(y-b)*dy)/(dx*dx+dy*dy || 1))
      const d=(x-a-t*dx)**2 + (y-b-t*dy)**2
      if (d<best) {
        best=d
        f=t===1 ? axis[j] : axis[i]+t*(axis[j]-axis[i])
      }
    }
    return f
  }

  function camera(z: number, x: number, y: number) {
    zoom=clamp(z,1,8)
    const scroll=1-1/zoom
    cx=clamp(x,250-218*scroll,250+218*scroll)
    cy=clamp(y,180-148*scroll,180+148*scroll)
  }
  function magnify(ratio: number, x=width/2, y=height/2) {
    const z=clamp(zoom*ratio,1,8)
    const delta=1/scale-1/(base*z)
    camera(z,cx+(x-width/2)*delta,cy+(y-height/2)*delta)
  }
  function key(e: KeyboardEvent) {
    const sign = ['ArrowRight','ArrowUp'].includes(e.key) ? 1 :
                 ['ArrowLeft','ArrowDown'].includes(e.key) ? -1 : 0
    if (sign || e.key==='Home' || e.key==='End') {
      const {axis}=geometry, last=axis[axis.length-1]
      let f = sign ? clamp((fraction??axis[0])+sign*(e.shiftKey?1:.1)/km,axis[0],last)
        : e.key==='Home'?axis[0]:last
      let hit=locate(f)
      if (!hit) {
        const i=lowerBound(f)
        f=axis[sign>0 ? i : i-1]
        hit=locate(f)
      }
      if (!hit)return
      const [x,y]=hit.point
      camera(zoom,x,y)
      move(null)
      pick(f)
    } else if (e.key==='Escape') { move(null); pick(null) }
    else if (e.key==='+' || e.key==='=') magnify(1.5)
    else if (e.key==='-') magnify(1/1.5)
    else if (e.key==='0') camera(1,250,180)
    else return
    e.preventDefault()
  }
  let drag: {id:number, x:number, y:number, cx:number, cy:number, active:boolean}|null = $state(null)
  function hit(e: PointerEvent) {
    const r=(e.currentTarget as HTMLElement).getBoundingClientRect()
    return nearest(e.clientX-r.left,e.clientY-r.top)
  }
  function down(e: PointerEvent) {
    if (!e.isPrimary || e.button!==0) return
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,cx,cy,active:false}
  }
  function track(e: PointerEvent) {
    if (!e.isPrimary) return
    if (!drag) { if (e.pointerType!=='touch') move(hit(e)); return }
    const dx=e.clientX-drag.x, dy=e.clientY-drag.y
    if (Math.hypot(dx,dy)>4) drag.active=true
    if (!drag.active) return
    if (zoom>1) { camera(zoom,drag.cx-dx/scale,drag.cy-dy/scale); move(null) }
    else move(hit(e))
  }
  function up(e: PointerEvent) {
    if (!drag || drag.id!==e.pointerId) return
    if (!drag.active || zoom===1) { move(null); pick(hit(e)) }
    drag=null
  }
</script>

<div class="route-map" data-base={theme} bind:clientWidth={width} bind:clientHeight={height}>
  {#if geometry.d}
    {#if run.gps}
      <Basemap {run} {theme} {width} {height} {base} {scale} {tx} {ty} bind:ready={mapped}/>
    {/if}
    <div class="surface" class:pan={zoom>1} class:dragging={drag?.active && zoom>1}
      tabindex="0" role="slider" aria-label="Položaj na ruti trčanja"
      aria-valuemin={0} aria-valuemax={km} aria-valuenow={(fraction??0)*km}
      aria-valuetext={label+windText}
      aria-describedby={id+'-hint'}
      onpointerdown={down} onpointermove={track} onpointerup={up}
      onpointercancel={()=>{ drag=null; move(null) }} onpointerleave={()=>{ if (!drag) move(null) }}
      onkeydown={key}>
      <svg aria-hidden="true" width="100%" height="100%" viewBox={'0 0 '+width+' '+height}>
        <defs>
          <pattern id={id+'-grid'} patternUnits="userSpaceOnUse" width={cell*4} height={cell*4}
            x={tx} y={ty}>
            {#each [1,2,3] as j}
              <path d={'M0 '+cell*j+'h'+cell*4+' M'+cell*j+' 0v'+cell*4}
                stroke="#638796" stroke-opacity=".09" stroke-width=".8"/>
            {/each}
            <path d={'M0 '+cell*4+'V0H'+cell*4} fill="none" stroke="#799ca8" stroke-opacity=".24"/>
            <path d={'M0 5V0H5 M'+(cell*4-5)+' 0h5v5 M0 '+(cell*4-5)+'v5h5 M'+(cell*4-5)+' '+cell*4+'h5v-5'}
              fill="none" stroke="#98c9ce" stroke-opacity=".45" stroke-width="1.6"/>
          </pattern>
        </defs>
        {#if !mapped}<rect width="100%" height="100%" fill={'url(#'+id+'-grid)'}/>{/if}
        <g data-route-theme={theme} transform={'translate('+tx+' '+ty+') scale('+scale+')'} fill="none" stroke-linecap="round" stroke-linejoin="round">

          {#if selection}
            <path d={selection} stroke={theme==='light'?'#004342':'#d7fff1'} stroke-width="12" opacity=".92" vector-effect="non-scaling-stroke"/>
          {/if}
          <path class="route-casing" d={geometry.d} stroke="var(--map-casing)" stroke-width="8" vector-effect="non-scaling-stroke"/>
          <path class="route-track" d={geometry.d} stroke={paint?paint.neutralColor:'var(--ui-teal)'} stroke-width="4"
            opacity={range||paint ? .32 : 1} vector-effect="non-scaling-stroke"/>
          {#each pieces as p}
            <path class="intensity-segment" d={p.d} stroke={p.color} stroke-dasharray={p.level<0?'4 9':undefined} stroke-width="4.7" opacity={range ? .42 : 1} vector-effect="non-scaling-stroke"/>
          {/each}
          {#if selection&&range}
            <path class="route-selection" d={selection} stroke={paint?'var(--map-casing)':'var(--ui-teal)'} stroke-width="5" vector-effect="non-scaling-stroke"/>
            {#each pieces as p}
              {@const lo=Math.max(Math.min(...range),p.from)}
              {@const hi=Math.min(Math.max(...range),p.to)}
              {#if hi>lo}<path d={section(lo,hi)} stroke={p.color} stroke-dasharray={p.level<0?'4 9':undefined} stroke-width="5" vector-effect="non-scaling-stroke"/>{/if}
            {/each}
          {/if}
        </g>
        {#each tags as t}
          {@const last = t.f===0 || t.f===1}
          {@const color = t.f===0?'#b8ec85':t.f===1?'#f4fcff':'#79e3cc'}
          <g opacity={range&&!last&&(t.f<Math.min(...range)||t.f>Math.max(...range))?.66:1}>
            {#if t.x!==t.u || t.y!==t.v}
              <line x1={t.x} y1={t.y} x2={t.u} y2={t.v} stroke={color} stroke-width="1.3"/>
              <circle cx={t.x} cy={t.y} r={last?5:3} fill={color} stroke="#102027" stroke-width="2"/>
            {/if}
            <rect x={t.u-t.w/2} y={t.v-11} width={t.w} height="22" rx={last?6:11}
              fill={last?color:'#14272f'} stroke={last?'#14272f':color} stroke-width="1.35"/>
            <text x={t.u} y={t.v+3.9} text-anchor="middle" fill={last?'#11212a':'#edfff8'}
              font-weight="700" font-size={last?10:11} letter-spacing={last?.6:0}>{t.text}</text>
          </g>
        {/each}
        {#if cursor}
          <circle cx={cursor[0]} cy={cursor[1]} r="16" fill="#79e3cc" fill-opacity=".26"/>
          <circle cx={cursor[0]} cy={cursor[1]} r="7" stroke="white" stroke-width="2.5" fill="#0c333a"/>
          <circle cx={cursor[0]} cy={cursor[1]} r="3" fill="#79e3cc"/>
        {/if}
      </svg>
    </div>
    <div class="north" title="Sjever" aria-hidden="true">
      N<svg viewBox="0 0 20 24"><path d="M10 1 1 23 10 18Z" fill="#e1edee"/><path d="M10 1 19 23 10 18Z" fill="#6c9099"/></svg>
    </div>
    {#if wind}
      <div class="wind" data-route-wind={wind.point?'estimate':'segment'} aria-hidden="true">
        {#if wind.angle!==null}
          <svg viewBox="0 0 24 24">
            <path transform={'rotate('+wind.angle+' 12 12)'} d="M12 21V3M5 10l7-7 7 7"/>
          </svg>
        {/if}
        <div><small>Vjetar · {wind.point?'procjena':wind.km+'. km'}</small>
          <strong>{wind.label} <span>{num(wind.speed,1)} km/h</span></strong>
        </div>
      </div>
    {/if}
    {#if !run.gps&&(!cursor || width>=306)}<div class="city">GPS · OTKOR</div>{/if}
    {#if cursor}<div class="marker" title="Vrijeme od prve GPS točke">{label}</div>{/if}
    <div class="tools">
      <button type="button" aria-label="Približi kartu" title="Povećaj" onclick={()=>magnify(1.5)} disabled={zoom>=8}>
        <svg viewBox="0 0 24 24"><path d="M4 12H20M12 4V20"/></svg>
      </button>
      <button type="button" aria-label="Udalji kartu" title="Smanji" onclick={()=>magnify(1/1.5)} disabled={zoom<=1}>
        <svg viewBox="0 0 24 24"><path d="M4 12H20"/></svg>
      </button>
      <button type="button" aria-label="Prikaži cijelu rutu" title="Cijela ruta" onclick={()=>camera(1,250,180)}>
        <svg viewBox="0 0 24 24"><path d="M9 4H4V9M15 4H20V9M20 15V20H15M9 20H4V15"/><circle cx="12" cy="12" r="2"/></svg>
      </button>
    </div>
    <span id={id+'-hint'} class="hint">Strelice pomiču odabir za 100 m, uz Shift za kilometar. Plus i minus mijenjaju povećanje, 0 vraća cijelu rutu. Esc poništava odabir. Vrijeme GPS-a mjeri se od prve točke.</span>
  {:else}
    <span>Nema zapisa rute.</span>
  {/if}
</div>

<style>
  .route-map {
    width:100%;height:var(--route-height,100%);min-height:var(--route-min-height,300px);
    position:relative;display:grid;place-items:center;isolation:isolate;overflow:hidden;
    --map-casing:#091820;background:#192b33;
    color:var(--ui-soft);font-variant-numeric:tabular-nums;user-select:none;-webkit-user-select:none;
  }
  .route-map[data-base=light]{--map-casing:#fffefa;background:#f1f0ec}
  .surface{position:absolute;inset:0;cursor:crosshair;touch-action:pan-y;outline-offset:-3px}
  .surface.pan{cursor:grab;touch-action:none}
  .surface.dragging{cursor:grabbing}
  .surface svg{display:block;max-width:none;pointer-events:none}
  .tools{position:absolute;right:11px;top:11px;display:grid;background:var(--ui-panel);border:1px solid var(--ui-edge);
    border-radius:10px;overflow:hidden;box-shadow:0 3px 10px #06121a33}
  .tools button{background:transparent;border:0;border-radius:0;color:var(--ui-ink);display:grid;place-items:center;
    padding:0;width:36px;height:36px;min-width:0;min-height:0;cursor:pointer;outline-offset:-3px}
  .tools button+button{border-top:1px solid var(--ui-edge)}
  .tools button:disabled{color:var(--ui-soft);cursor:default}
  .tools button:hover:enabled{color:var(--ui-teal);background:var(--ui-raised)}
  .tools button:focus-visible,.surface:focus-visible{outline:2px solid var(--ui-teal)}
  .tools svg{fill:none;width:18px;height:18px;stroke:currentColor;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}
  .north,.city,.marker{position:absolute;pointer-events:none;line-height:1;text-shadow:none}

  .north{top:10px;left:11px;background:var(--ui-panel);padding:6px;border-radius:var(--studio-ui-radius-control);display:grid;justify-items:center;gap:4px;font-size:var(--studio-axis);font-weight:650;color:var(--ui-ink)}
  .wind{position:absolute;pointer-events:none;top:10px;left:46px;display:flex;align-items:center;
    gap:6px;border-radius:var(--studio-ui-radius-control);line-height:1.25;color:var(--ui-ink);background:var(--ui-panel);
    padding:5px 8px;max-width:calc(100% - 108px);border:1px solid var(--ui-edge)}
  .wind svg{width:21px;height:21px;flex-shrink:0;fill:none;stroke:var(--ui-teal);stroke-width:2;
    stroke-linecap:round;stroke-linejoin:round}
  .wind small{display:block;color:var(--ui-soft);font-size:var(--studio-axis);line-height:1.25}
  .wind strong{display:block;font-weight:650;font-size:13px}
  .wind span{font-size:var(--studio-axis);white-space:nowrap;font-weight:500}
  .north svg{width:17px;height:21px}
  .city{bottom:17px;left:17px;text-transform:uppercase;letter-spacing:1.75px;font-size:var(--studio-axis);font-weight:650;color:var(--ui-soft)}
  .marker{bottom:26px;right:10px;color:var(--ui-ink);background:var(--ui-panel);border:1px solid var(--ui-edge);font-size:var(--studio-axis);
    font-weight:650;padding:7px 10px;border-radius:var(--studio-ui-radius-control)}
  .hint{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
</style>
