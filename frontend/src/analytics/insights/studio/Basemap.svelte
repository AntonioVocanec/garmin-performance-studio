<script lang="ts">
  import type {Run} from './data'
  import {analytics} from '../../../lib/analyticsApi'
  import {drawMap,type MapPacket} from './osm'
  let {run,theme,width,height,base,scale,tx,ty,ready=$bindable(false)}:{
    run:Run;theme:'dark'|'light';width:number;height:number;base:number;scale:number;tx:number;ty:number;ready:boolean
  }=$props()
  let canvas:HTMLCanvasElement
  let packet=$state.raw<MapPacket|null>(null)
  let failed=$state(false)
  // At higher zoom the camera remains inside the initial footprint. Only a resize can enlarge it.
  const extent=(n:number,min:number)=>Math.min(1400,Math.max(min,Math.ceil(n/(2*base*50))*50+50))
  const halfW=$derived(extent(width,300)), halfH=$derived(extent(height,250))
  // An inactive view reports a zero size. Reuse the loaded extent on return.
  const visible=$derived(width>0&&height>0)
  let drawn=''
  $effect(()=>{
    if(!visible)return
    const key=encodeURIComponent(run.id)
    const params=new URLSearchParams({day:run.day,type:run.type,w:String(halfW),h:String(halfH)})
    const url='/run-map/'+key+'?'+params
    if(drawn===url)return
    const job=new AbortController()
    failed=false
    const timer=setTimeout(async()=>{
      try{
        const data=await analytics<MapPacket|{available:false}>(url,job.signal)
        if(!data.available||!data.features?.length)throw Error()
        if(!job.signal.aborted){packet=data;drawn=url}
      }catch{
        if(!job.signal.aborted){failed=true;packet=null;ready=false;drawn=''}
      }
    },80)
    return ()=>{clearTimeout(timer);job.abort()}
  })
  $effect(()=>{
    const data=packet,w=width,h=height,x=tx,y=ty,z=scale,palette=theme
    if(!data||!w||!h)return
    const frame=requestAnimationFrame(()=>{
      const dpr=Math.min(3,window.devicePixelRatio||1)
      if(canvas.width!==Math.round(w*dpr))canvas.width=Math.round(w*dpr)
      if(canvas.height!==Math.round(h*dpr))canvas.height=Math.round(h*dpr)
      const ctx=canvas.getContext('2d')
      if(!ctx){failed=true;packet=null;ready=false;return}
      ctx.setTransform(dpr,0,0,dpr,0,0)
      ctx.save()
      try{drawMap(ctx,data,palette,w,h,x,y,z);ready=true}
      catch{failed=true;packet=null;ready=false}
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
<canvas class="osm-base" bind:this={canvas} style:opacity={ready?1:0} aria-hidden="true"></canvas>
{#if ready&&bar}
  <div class="ruler" style:width={bar.pixels+'px'}>{bar.text}</div>
  <a class="osm-credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer"
    title="OpenStreetMap · ODbL · Lokalni izvadak Geofabrik za Hrvatsku">© OpenStreetMap contributors</a>
{:else}
  <span class="status" role="status">{failed?'Lokalna podloga nije dostupna':'Učitavam lokalnu kartu…'}</span>
{/if}
<style>
  .osm-base{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
  .ruler,.status,.osm-credit{position:absolute;z-index:1;bottom:0;background:var(--ui-panel);
    font:500 12px/1.35 var(--studio-font);color:var(--ui-ink);white-space:nowrap;pointer-events:none}
  .ruler{left:10px;bottom:7px;text-align:center;border:solid var(--ui-ink);border-width:0 1px 2px;padding:1px 0}
  .osm-credit{right:0;pointer-events:auto;padding:3px 6px;border-radius:4px 0 0 0;text-decoration:none}
  .osm-credit:hover,.osm-credit:focus-visible{text-decoration:underline;color:var(--ui-action);outline-offset:-2px}
  .status{padding:3px 8px;left:0;border-radius:0 4px 0 0}
</style>
