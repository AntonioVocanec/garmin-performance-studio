<script lang="ts">
  import type {Run} from './data'
  import {analytics} from '../../../lib/analyticsApi'
  import {drawMap,type MapPacket} from './osm'
  let {run,theme,width,height,base,scale,tx,ty,ready=$bindable(false)}:{
    run:Run;theme:'dark'|'light';width:number;height:number;base:number;scale:number;tx:number;ty:number;ready:boolean
  }=$props()
  let canvas:HTMLCanvasElement
  type Layer={scope:string;w:number;h:number;packet:MapPacket}
  let layer=$state.raw<Layer|null>(null)
  let failure=$state<'connection'|'area'|'canvas'|null>(null)
  let attempt=$state(0)
  const scope=$derived('/run-map/'+encodeURIComponent(run.id)+'?'+new URLSearchParams({day:run.day,type:run.type}))
  const local=$derived(layer?.scope===scope?layer:null)
  const packet=$derived(local?.packet)
  // The initial rectangle includes a margin. Small layout changes can use that margin.
  const extent=(n:number,min:number)=>Math.min(1400,Math.max(min,Math.ceil(n/50)*50+50))
  const halfW=$derived(width/(2*base)), halfH=$derived(height/(2*base))
  const w=$derived(extent(halfW,300)), h=$derived(extent(halfH,250))
  const covered=$derived(!!local&&local.w>=halfW&&local.h>=halfH)
  const url=$derived(!width||!height||covered?'':scope+'&w='+w+'&h='+h)
  function reconnect(){
    if(failure==='connection'&&document.visibilityState==='visible')attempt++
  }
  $effect(()=>{
    window.addEventListener('analytics:dashboard',reconnect)
    return ()=>window.removeEventListener('analytics:dashboard',reconnect)
  })
  $effect(()=>{
    if(!local)ready=false
  })
  $effect(()=>{
    void attempt
    failure=null
    if(!url)return
    const request={scope,w,h,url}
    const job=new AbortController()
    const timer=setTimeout(async()=>{
      try{
        const data=await analytics<MapPacket|{available:false}>(request.url,job.signal)
        if(job.signal.aborted)return
        if(!data.available||!data.features?.length){failure='area';return}
        layer={...request,packet:data}
      }catch{
        // A failed resize must not discard a valid layer from this activity.
        if(!job.signal.aborted)failure='connection'
      }
    },80)
    return ()=>{clearTimeout(timer);job.abort()}
  })
  $effect(()=>{
    const data=packet,w=width,h=height,x=tx,y=ty,z=scale,palette=theme
    if(!data||!w||!h)return
    void attempt
    const frame=requestAnimationFrame(()=>{
      const dpr=Math.min(3,window.devicePixelRatio||1)
      if(canvas.width!==Math.round(w*dpr))canvas.width=Math.round(w*dpr)
      if(canvas.height!==Math.round(h*dpr))canvas.height=Math.round(h*dpr)
      const ctx=canvas.getContext('2d')
      if(!ctx){failure='canvas';ready=false;return}
      ctx.setTransform(dpr,0,0,dpr,0,0)
      ctx.save()
      try{
        drawMap(ctx,data,palette,w,h,x,y,z)
        ready=true
        if(failure==='canvas')failure=null
      }
      catch{failure='canvas';ready=false}
      finally{ctx.restore()}
    })
    return ()=>cancelAnimationFrame(frame)
  })
  const bar=$derived.by(()=>{
    if(!packet)return null
    const mpp=packet.metersPerUnit/scale
    const target=mpp*Math.min(90,width*.23)
    const power=10**Math.floor(Math.log10(target))
    const meters=power*(target>=power*5?5:target>=power*2?2:1)
    return {pixels:meters/mpp,text:meters>=1000?meters/1000+' km':meters.toLocaleString('hr-HR')+' m'}
  })
</script>
<svelte:window ononline={reconnect} onfocus={reconnect}/>
<svelte:document onvisibilitychange={reconnect}/>
<canvas class="osm-base" bind:this={canvas} style:opacity={ready?1:0} aria-hidden="true"></canvas>
{#if ready&&bar}
  <div class="ruler" style:width={bar.pixels+'px'}>{bar.text}</div>
  <a class="osm-credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer"
    title="OpenStreetMap · ODbL · Lokalni izvadak Geofabrik za Hrvatsku">© OpenStreetMap contributors</a>
{/if}
{#if failure}
  <div class="status problem" class:partial={ready}>
    <span role="status">{failure==='area'?'Za ovo područje nema lokalne podloge.':failure==='canvas'?'Kartu nije moguće iscrtati.':ready?'Prikazana je zadnja učitana karta.':'Prekinuta je veza s lokalnom kartom.'}</span>
    <button type="button" aria-label="Ponovno učitaj kartu" onclick={()=>attempt++}>
      <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 1 0-2 6M20 4v7h-7"/></svg>
      Pokušaj ponovo
    </button>
  </div>
{:else if !ready}
  <span class="status" role="status">Učitavam lokalnu kartu…</span>
{/if}
<style>
  .osm-base{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
  .ruler,.status,.osm-credit{position:absolute;z-index:1;bottom:0;background:var(--ui-panel);
    font:500 12px/1.35 var(--studio-font);color:var(--ui-ink);white-space:nowrap;pointer-events:none}
  .ruler{left:10px;bottom:7px;text-align:center;border:solid var(--ui-ink);border-width:0 1px 2px;padding:1px 0}
  .osm-credit{right:0;pointer-events:auto;padding:3px 6px;border-radius:var(--studio-ui-radius-mark) 0 0 0;text-decoration:none}
  .osm-credit:hover,.osm-credit:focus-visible{text-decoration:underline;color:var(--ui-action);outline-offset:-2px}
  .status{padding:3px 8px;left:0;border-radius:0 var(--studio-ui-radius-mark) 0 0}
  .problem{z-index:2;display:flex;align-items:center;gap:4px 10px;justify-content:space-between;flex-wrap:wrap;
    white-space:normal;right:0;border-top:1px solid var(--ui-edge);padding:3px 6px 3px 12px}
  .problem.partial{bottom:29px}
  .problem span{flex:1 1 100px}
  .problem button{display:inline-flex;align-items:center;gap:5px;color:var(--ui-action);padding:6px;min-height:44px;
    background:none;border:0;pointer-events:auto;font:inherit;font-weight:650;cursor:pointer}
  .problem button:focus-visible{outline:2px solid currentColor;outline-offset:-2px}
</style>
