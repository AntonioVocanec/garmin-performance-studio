<script lang="ts">
  import {untrack} from 'svelte';
  import {requestJson} from '../lib/api';
  import Mark from './Mark.svelte';

  let {visible}:{visible:boolean}=$props();
  type Feed={frames:number[];stale:boolean};
  type Base={available:boolean;roads:string;rivers:string;highways:string};
  // Pixel coordinates from the public OSM place layer, on the same 512 px tile.
  const places=[['Bjelovar',256,256],['Zagreb',99,279],['Varaždin',165,149],['Koprivnica',254,187],
    ['Virovitica',355,273],['Sisak',171,363],['Daruvar',326,336],['Slatina',413,308],['Krapina',79,187]] as const;
  const timeFormatter=new Intl.DateTimeFormat('hr-HR',{timeZone:'Europe/Zagreb',hour:'2-digit',minute:'2-digit'});
  const dayFormatter=new Intl.DateTimeFormat('hr-HR',{timeZone:'Europe/Zagreb',day:'numeric',month:'numeric'});
  const clock=(ts:number)=>timeFormatter.format(ts*1000);
  const title=(ts:number)=>dayFormatter.format(ts*1000)+' · '+clock(ts);
  const path='/api/weather/radar';
  let base=$state<Base>();
  let feed=$state<Feed>();
  let stamp=$state(0);
  let frame=$state<{ts:number;url:string;empty:boolean}>();
  let retry=$state(0);
  let playing=$state(false);
  let failed=$state(false);
  let loading=$state(false);
  let missing=$state(false);
  const times=$derived(feed?.frames??[]);
  const last=$derived(times.at(-1)??0);
  const index=$derived(Math.max(0,times.indexOf(stamp)));
  function select(i:number){playing=false;stamp=times[i]}
  function toggle(){
    if(!playing&&stamp===last)stamp=times[0];
    playing=!playing;
  }

  $effect(()=>{
    if(!visible){playing=false;return}
    const job=new AbortController();
    const update=async()=>{
      try{
        const data=await requestJson<Feed>(path,{signal:job.signal});
        if(job.signal.aborted)return;
        if(!Array.isArray(data.frames)||!data.frames.every(n=>Number.isSafeInteger(n)&&n>0&&n<1e11))throw new Error();
        const current=stamp;
        const follow=!current||current===last||!data.frames.includes(current);
        feed=data;
        if(follow)stamp=data.frames.at(-1)??0;
        missing=false;
        if(!stamp){playing=false;frame=undefined}
      }catch{if(!job.signal.aborted){missing=true;playing=false}}
    };
    void retry;
    void update();
    if(!untrack(()=>base)) void requestJson<Base>(path+'/base',{signal:job.signal})
      .then(data=>{if(!job.signal.aborted&&data.available)base=data}).catch(()=>{});
    const timer=setInterval(update,300000);
    return ()=>{clearInterval(timer);job.abort()};
  });
  $effect(()=>{
    if(!stamp||!visible)return;
    const ts=stamp;
    const image=new Image();
    const url=path+'/'+ts+(retry?'?retry='+retry:'');
    loading=true;
    failed=false;
    const error=()=>{failed=true;loading=false;playing=false};
    const timeout=setTimeout(error,12000);
    image.onerror=()=>{clearTimeout(timeout);error()};
    image.onload=()=>{
      clearTimeout(timeout);
      if(image.naturalWidth!==512||image.naturalHeight!==512){error();return}
      const canvas=document.createElement('canvas');
      canvas.width=canvas.height=512;
      const ctx=canvas.getContext('2d');
      let empty=false;
      try {
        if(ctx){
          ctx.drawImage(image,0,0);
          // Match the visible part of the tile. Privacy settings may block a pixel read.
          const pixels=ctx.getImageData(0,92,512,328).data;
          empty=true;
          for(let i=3;i<pixels.length;i+=4)if(pixels[i]){empty=false;break}
        }
      } catch { /* Still display the image without inferring an empty map. */ }
      frame={ts,url,empty};
      failed=false;
      loading=false;
    };
    image.src=url;
    return ()=>{clearTimeout(timeout);image.onload=image.onerror=null};
  });
  $effect(()=>{
    if(!visible||!playing||failed||loading||!frame||frame.ts!==stamp)return;
    if(stamp===last){playing=false;return}
    const next=times[index+1];
    const timer=setTimeout(()=>stamp=next,900);
    return ()=>clearTimeout(timer);
  });
</script>

<div class="radar">
  <header>
    <h3>Radar oborina</h3>
    {#if frame}<time datetime={new Date(frame.ts*1000).toISOString()}>{title(frame.ts)}</time>{/if}
  </header>
  <div class="map" aria-busy={loading}>
    <svg viewBox="0 92 512 328" role="img" aria-label={frame?'Bjelovar i okolica · radarska snimka '+title(frame.ts):'Područje Bjelovara'}>
      {#if base}
        <g fill="none" stroke-linecap="round" stroke-linejoin="round">
          <path d={base.rivers} class="water" stroke-width="2.1"/>
          <path d={base.roads} class="roads" stroke-width="1.25"/>
          <path d={base.highways} class="motor" stroke-width="2.8"/>
        </g>
      {/if}
      {#if frame}<image href={frame.url} width="512" height="512" opacity=".88"/>{/if}
      {#each places as [name,x,y],i}
        <g class:city={i===0} class:minor={i>=7}>
          <circle cx={x} cy={y} r={i?3.2:5.5} stroke-width="2"/>
          <text x={x} y={y-10} text-anchor="middle">{name}</text>
        </g>
      {/each}
    </svg>
    {#if failed||missing||feed&&!last}
      <div class="status" role="status">
        {frame?'Prikazana je zadnja učitana snimka.':'Radarska snimka nije dostupna.'}
        <button type="button" class="v1-link" onclick={()=>{playing=false;retry++}}><Mark name="refresh" size={15}/> Pokušaj ponovno</button>
      </div>
    {:else if !frame}<span class="status" role="status">Učitavam radar…</span>
    {:else if feed?.stale}<span class="status">Zadnji dostupni podaci</span>
    {:else if frame.empty}<span class="status">Bez odraza na snimci</span>
    {/if}
  </div>
  {#if times.length>1}
    <div class="playback">
      <button type="button" class="v1-icon" aria-label={playing?'Pauziraj radar':'Pokreni radar'} disabled={failed||missing} onclick={toggle}>
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d={playing?'M3 2h3v12H3zM10 2h3v12h-3z':'M3 1l11 7-11 7z'}/></svg>
      </button>
      <span>{clock(times[0])}</span>
      <input type="range" min="0" max={times.length-1} step="1" value={index} aria-label="Vrijeme radarske snimke"
        aria-valuetext={title(stamp)} oninput={e=>select(e.currentTarget.valueAsNumber)}/>
      <button type="button" class="latest" aria-label="Najnovija snimka" onclick={()=>select(times.length-1)}>{clock(last)}</button>
    </div>
  {/if}
  <div class="legend">
    <span>Slabije</span>
    <div aria-hidden="true">
      {#each ['#88ddee','#00a3e0','#0077aa','#005588','#ffee00','#ffaa00','#ff4400','#c10000','#ffaaff'] as tint}<i style:background={tint}></i>{/each}
    </div>
    <span>Jače</span>
  </div>
  <p>Snimke iz posljednja dva sata · <a href="https://www.rainviewer.com/" target="_blank" rel="noopener noreferrer">Weather data by RainViewer</a>
    · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a></p>
</div>
<style>
  .radar{container-type:inline-size;min-width:0;font-variant-numeric:tabular-nums}
  header,.playback,.legend,.legend div{display:flex;align-items:center;gap:10px}
  header{justify-content:space-between;flex-wrap:wrap;padding-right:40px;margin-bottom:12px;min-height:32px}
  h3{margin:0;font-size:var(--studio-lead);letter-spacing:-.02em;color:var(--ui-ink);font-weight:640}
  time,.playback,.status{font-size:13px;font-weight:550}
  .map{--land:color-mix(in srgb,var(--ui-panel) 84%,var(--ui-teal));position:relative;overflow:hidden;
    border-radius:var(--studio-ui-radius-control,10px);background:var(--land);border:1px solid var(--line);isolation:isolate}
  .map>svg{display:block;width:100%;height:auto;max-height:340px}
  .roads{stroke:color-mix(in srgb,var(--land) 72%,var(--ui-ink))}
  .motor{stroke:color-mix(in srgb,var(--land) 63%,var(--ui-yellow))}
  .water{stroke:color-mix(in srgb,var(--land) 48%,var(--ui-blue))}
  circle,text{fill:var(--ui-ink);stroke:var(--land)}
  text{font-size:16px;font-weight:570;paint-order:stroke;stroke-width:4px;stroke-linejoin:round}
  .city circle{fill:var(--ui-ink);stroke:var(--ui-panel)}
  .city text{font-size:20px;font-weight:750}
  .status{position:absolute;bottom:7px;left:8px;max-width:calc(100% - 16px);font-size:var(--studio-label);line-height:1.35;
    border-radius:var(--studio-ui-radius-control,9px);padding:4px 8px;color:var(--ui-ink);background:var(--ui-panel);display:flex;gap:5px;align-items:center;flex-wrap:wrap}
  .status button{font-size:13px}
  .playback{gap:9px;padding:4px 0}
  .playback button{min-width:44px;min-height:44px}
  .latest{color:var(--ui-blue);font-weight:620;font-variant-numeric:tabular-nums}
  input[type=range]{accent-color:var(--ui-teal);min-width:0;width:0;flex:1;margin:0;height:44px;cursor:pointer;padding:0;background:none;border:0}
  .legend,p{font-size:var(--studio-label);color:var(--muted)}
  .legend{margin:6px 0;gap:7px}
  .legend div{flex:1;gap:2px;max-width:155px}
  .legend i{height:7px;flex:1}
  p{margin:8px 0 0;line-height:1.5}
  a{color:inherit;text-underline-offset:2px}
  @container(max-width:365px){text{font-size:19px}.city text{font-size:22px}.minor{display:none}.playback{gap:6px}header{padding-right:0}}
</style>
