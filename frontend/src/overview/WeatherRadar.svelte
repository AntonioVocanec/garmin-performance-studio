<script lang="ts">
  import {untrack} from 'svelte';
  import {requestJson} from '../lib/api';
  import Mark from './Mark.svelte';
  import {rainLayer,rainScale,usableForecast,type RadarForecast} from './radarForecast';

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
  let outlook=$state.raw<RadarForecast>();
  let modelTime=$state(0);
  let forecastFailed=$state(false);
  let forecastRetry=$state(0);
  const observed=$derived(feed?.frames??[]);
  const last=$derived(observed.at(-1)??0);
  const future=$derived(outlook?.frames??[]);
  const prediction=$derived(future.find(f=>f.time===modelTime));
  const rain=$derived(prediction?.mm.some(v=>v>=rainScale[0][0])??false);
  const overlay=$derived(prediction&&rain?rainLayer(prediction.mm):null);
  const times=$derived([...observed,...future.map(f=>f.time)]);
  const selected=$derived(prediction?.time??stamp);
  const index=$derived(Math.max(0,times.indexOf(selected)));
  const interval=(end:number)=>clock(end-900)+'–'+clock(end);
  const mm=new Intl.NumberFormat('hr-HR',{maximumFractionDigits:2});

  function choose(i:number){
    if(i<0||i>=times.length)return;
    if(i<observed.length){stamp=observed[i];modelTime=0}
    else modelTime=times[i];
  }
  function select(i:number){playing=false;choose(i)}
  function toggle(){
    if(!playing&&index===times.length-1)choose(0);
    playing=!playing;
  }

  $effect(()=>{
    if(!visible)return;
    const job=new AbortController();
    let timer:number;
    async function update(){
      let next=300;
      try{
        const data=await requestJson<RadarForecast>(path+'/forecast',{signal:job.signal});
        if(job.signal.aborted)return;
        if(!usableForecast(data))throw new Error();
        const prior=modelTime;
        outlook=data;
        if((prior&&!data.frames.some(f=>f.time===prior))||(!prior&&!last&&(missing||feed)))modelTime=data.frames[0].time;
        forecastFailed=false;
        next=900-data.now%900;
      }catch{
        if(job.signal.aborted)return;
        if(modelTime)playing=false;
        forecastFailed=true;
        outlook=undefined;
        modelTime=0;
      }
      timer=window.setTimeout(update,(next+1)*1000);
    }
    void forecastRetry;
    void update();
    return ()=>{clearTimeout(timer);job.abort()};
  });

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
        if(!stamp){
          frame=undefined;
          if(!modelTime){playing=false;modelTime=future[0]?.time??0}
        }
      }catch{if(!job.signal.aborted){missing=true;if(!modelTime){playing=false;if(!last)modelTime=future[0]?.time??0}}}
    };
    void retry;
    void update();
    if(!untrack(()=>base)) void requestJson<Base>(path+'/base',{signal:job.signal})
      .then(data=>{if(!job.signal.aborted&&data.available)base=data}).catch(()=>{});
    const timer=setInterval(update,300000);
    return ()=>{clearInterval(timer);job.abort()};
  });
  $effect(()=>{
    if(!stamp||!visible||modelTime)return;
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
    if(!visible||!playing)return;
    if(!prediction&&(failed||missing||loading||!frame||frame.ts!==stamp))return;
    if(index>=times.length-1){playing=false;return}
    const timer=setTimeout(()=>choose(index+1),900);
    return ()=>clearTimeout(timer);
  });
</script>

<div class="radar">
  <header>
    <h3>Radar oborina</h3>
    {#if prediction}
      <time datetime={new Date(prediction.time*1000).toISOString()}>Prognoza · {interval(prediction.time)}</time>
    {:else if frame}
      <time datetime={new Date(frame.ts*1000).toISOString()}>{title(frame.ts)}</time>
    {/if}
  </header>
  <div class="map" aria-busy={!prediction&&loading}>
    <svg viewBox="0 92 512 328" role="img" aria-label={prediction?'Bjelovar i okolica · prognoza oborina '+interval(prediction.time):frame?'Bjelovar i okolica · radarska snimka '+title(frame.ts):'Područje Bjelovara'}>
      {#if base}
        <g fill="none" stroke-linecap="round" stroke-linejoin="round">
          <path d={base.rivers} class="water" stroke-width="2.1"/>
          <path d={base.roads} class="roads" stroke-width="1.25"/>
          <path d={base.highways} class="motor" stroke-width="2.8"/>
        </g>
      {/if}
      {#if prediction}
        {#if overlay}<image href={overlay} y="92" width="512" height="328" opacity=".78"/>{/if}
      {:else if frame}
        <image href={frame.url} width="512" height="512" opacity=".88"/>
      {/if}
      {#each places as [name,x,y],i}
        <g class:city={i===0} class:minor={i>=7}>
          <circle cx={x} cy={y} r={i?3.2:5.5} stroke-width="2"/>
          <text x={x} y={y-10} text-anchor="middle">{name}</text>
        </g>
      {/each}
    </svg>
    {#if prediction}
      {#if rain&&!overlay}
        <span class="status" role="status">Sloj prognoze nije dostupan.</span>
      {:else if outlook?.stale}
        <span class="status" role="status">Zadnja dostupna prognoza{outlook.fetchedAt?' · '+clock(outlook.fetchedAt):''}</span>
      {:else if !rain}<span class="status">Bez očekivanih oborina</span>{/if}
    {:else if failed||missing||feed&&!last}
      <div class="status" role="status">
        {frame?'Prikazana je zadnja učitana snimka.':'Radarska snimka nije dostupna.'}
        <button type="button" class="v1-link" onclick={()=>{playing=false;retry++}}><Mark name="refresh" size={15}/> Pokušaj ponovno</button>
      </div>
    {:else if !frame}<span class="status" role="status">Učitavam radar…</span>
    {:else if feed?.stale}<span class="status">Zadnji dostupni podaci</span>
    {:else if frame.empty}<span class="status">Bez odraza na snimci</span>
    {/if}
  </div>
  {#if future.length}
    <div class="radar-modes" role="group" aria-label="Razdoblje oborina">
      <button type="button" disabled={!last} aria-pressed={!prediction&&stamp!==last} onclick={()=>select(0)}>Snimke <span>−2 h</span></button>
      <button type="button" disabled={!last} aria-label="Najnovija snimka" aria-pressed={!prediction&&stamp===last} onclick={()=>select(observed.length-1)}>Sada</button>
      <button type="button" aria-pressed={!!prediction} onclick={()=>select(observed.length)}>Prognoza <span>+2 h</span></button>
    </div>
  {/if}
  {#if times.length>1}
    <div class="playback">
      <button type="button" class="v1-icon" aria-label={playing?'Pauziraj radar':'Pokreni radar'}
        disabled={!prediction&&(failed||missing)} onclick={toggle}>
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d={playing?'M3 2h3v12H3zM10 2h3v12h-3z':'M3 1l11 7-11 7z'}/></svg>
      </button>
      <span>{clock(times[0])}</span>
      <input type="range" min="0" max={times.length-1} step="1" value={index} aria-label="Vrijeme radarske snimke i prognoze"
        aria-valuetext={prediction?'Prognoza '+interval(prediction.time):'Snimka '+title(stamp)} oninput={e=>select(e.currentTarget.valueAsNumber)}/>
      {#if future.length}
        <button type="button" class="latest" aria-label="Kraj prognoze" onclick={()=>select(times.length-1)}>{clock(times[times.length-1])}</button>
      {:else}
        <button type="button" class="latest" aria-label="Najnovija snimka" onclick={()=>select(observed.length-1)}>{clock(last)}</button>
      {/if}
    </div>
  {/if}
  {#if prediction}
    <div class="rain-reading" aria-live="polite" aria-atomic="true">
      <b>Bjelovar</b><strong>{mm.format(prediction.mm[38])} mm <span>/ 15 min</span></strong>
    </div>
    <div class="rain-key" aria-label="Količina oborina u 15 minuta">
      {#each rainScale as [threshold,tint]}<span style:border-color={tint}>{mm.format(threshold)}+</span>{/each}
    </div>
    <p>Model · <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a>
      · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a></p>
    <details>
      <summary>Kako čitati prognozu?</summary>
      <p>Karta prikazuje oborine za odabranih 15 minuta. Broj za Bjelovar dolazi iz središnje od 77 točaka.
        Boje između njih su procjena. Gdje model daje samo satne podatke, Open-Meteo iz njih procjenjuje kraća razdoblja.</p>
    </details>
    {#if !last||missing}
      <p>Snimke nisu dostupne. <button class="v1-link" type="button" onclick={()=>retry++}>Učitaj snimke</button></p>
    {/if}
  {:else}
    <div class="legend">
      <span>Slabije</span>
      <div aria-hidden="true">
        {#each ['#88ddee','#00a3e0','#0077aa','#005588','#ffee00','#ffaa00','#ff4400','#c10000','#ffaaff'] as tint}<i style:background={tint}></i>{/each}
      </div>
      <span>Jače</span>
    </div>
    <p>Snimke iz posljednja dva sata · <a href="https://www.rainviewer.com/" target="_blank" rel="noopener noreferrer">Weather data by RainViewer</a>
      · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a></p>
    {#if forecastFailed}
      <p role="status">Prognoza oborina nije dostupna. <button type="button" class="v1-link" onclick={()=>{forecastFailed=false;forecastRetry++}}>Ponovno učitaj prognozu</button></p>
    {:else if !future.length}<p role="status">Učitavam prognozu za iduća dva sata…</p>{/if}
  {/if}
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
  .radar-modes{display:grid;grid-template-columns:1fr auto 1fr;gap:3px;padding:3px;margin-top:8px;
    border-radius:var(--studio-ui-radius-control,10px);border:1px solid var(--line);font-size:var(--studio-label)}
  .radar-modes button{min-width:0;padding:4px 7px;line-height:1.28;min-height:44px;background:transparent;
    border:0;border-radius:calc(var(--studio-ui-radius-control,10px) - 3px);color:var(--muted);font:inherit;
    font-weight:550;cursor:pointer;transition:background .15s ease-out,color .15s ease-out}
  .radar-modes button[aria-pressed=true]{color:var(--ui-ink);background:color-mix(in srgb,var(--ui-ink) 9%,transparent)}
  .radar-modes button:disabled{opacity:.55;cursor:default}
  .radar-modes span{white-space:nowrap}
  .radar-modes button:focus-visible,.playback button:focus-visible{outline:2px solid var(--ui-focus);outline-offset:1px}
  details{font-size:var(--studio-label);color:var(--muted)}
  summary{cursor:pointer;min-height:44px;line-height:1.35;padding:12px 0}
  .rain-reading,.rain-key{display:flex;justify-content:space-between;font-size:var(--studio-label);gap:3px}
  .rain-key{margin:8px 0 4px;color:var(--muted);font-variant-numeric:tabular-nums}
  .rain-key span{flex:1;text-align:center;padding-top:4px;border-top:6px solid}
  .rain-reading span{font-weight:450;color:var(--muted)}
  @container(max-width:345px){.radar-modes span{display:block}.rain-key{font-size:12px}}
  @media(prefers-reduced-motion:reduce){.radar-modes button{transition:none}}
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
