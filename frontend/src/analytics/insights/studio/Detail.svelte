<script module lang="ts">
  // Keep the display choice while browsing. No activity information or preferences are written to disk.
  let mapTheme:'dark'|'light'='dark';
</script>
<script lang="ts">
  import { tick, setContext, untrack } from 'svelte';
  import ActivityOverview from '../overview/ActivityOverview.svelte';
  import Icon from '../overview/Icon.svelte';
  import {num} from '../overview/metrics';
  import Vista from '../Vista.svelte';
  import Graph from './Graph.svelte';
  import Route from './Route.svelte';
  import {intensity,type Metric} from './intensity';
  import Laps from './Laps.svelte';
  import Distribution from './Distribution.svelte';
  import {makeModel,stamp,iso,clock,type Run,type Archive,type Range,type Model} from './data';
  import {factsFor} from './facts';
  import Interval from '../Interval.svelte';
  import type {RunWeather} from '../../RunConditions.svelte';
  let {run,profile,inspect,review,weather}:{run:Run;inspect:(start:number,len:number)=>void;review:(model:Model)=>void;profile:Archive['profile'];weather?:RunWeather}=$props();
  // Conditions may arrive after the archived charts. Keep the route and selections mounted.
  const model=$derived(makeModel(weather?.readings?{...run,weather:weather.readings}:run,profile,weather?.kilometers));
  const layers=untrack(()=>({
    route:null,hr:intensity(run,'hr',profile),pace:intensity(run,'pace'),power:intensity(run,'power')
  }));
  const modes={route:'Ruta',hr:'Puls',pace:'Tempo',power:'Snaga'};
  const choices=Object.keys(modes) as (Metric|'route')[];
  let theme=$state<'dark'|'light'>(mapTheme);
  let metric=$state<Metric|'route'>(layers.hr?'hr':layers.pace?'pace':layers.power?'power':'route');
  const paint=$derived(layers[metric]);
  setContext('activity',untrack(()=>model));
  const {math,signals,mainKeys,groups,rows,pace,distance,duration,axisConvert,axisDuration,gpsGap}=$derived(model);
  const separate=$derived(run.unalignedLaps??[]);
  const lapMeters=$derived(separate.reduce((n,r)=>n+r.distanceMeters,0));
  const lapSeconds=$derived(separate.reduce((n,r)=>n+r.durationSeconds,0));
  const facts=$derived(factsFor(model));
  const available=$derived(groups.filter(g=>g.options.length||facts[g.id].some(f=>f[1]!=='—')));
  let body:HTMLDivElement;
  let byTime=$state(false),range=$state<Range|null>(null),hover=$state<number|null>(null),pin=$state<number|null>(null),lap=$state<number|null>(null);
  const cursor=$derived(hover??pin);
  const sample=$derived.by(()=>{
    const f=cursor
    if(!paint||f===null||gpsGap(f))return null
    return paint.segments.find(s=>s.from<=f&&(f<s.to||f===1&&s.to===1))??null
  })
  const cursorSeconds=$derived(axisConvert(cursor??0)*axisDuration);
  let keys=$state(untrack(()=>mainKeys.slice(0,2)));
  let chosen=$state<string[]>(untrack(()=>available.map(g=>g.options[0]??'distribution')));
  let expanded=$state(false),together=$state(false);
  const act=(f:number|null)=>hover=f;
  function pick(f:number|null){pin=f;hover=null}
  function select(r:Range|null){lap=null;range=r;pin=null;hover=null}
  async function pickLap(i:number|null){
    select(i===null?null:model.ranges[i]);lap=i;
    if(i!==null){
      await tick();
      body.querySelector<HTMLElement>('#tijek')?.scrollIntoView({block:'start'});
      body.querySelector<HTMLElement>('#clear')?.focus({preventScroll:true});
    }
  }
  function toggle(k:string){
    if(keys.includes(k)){if(keys.length>1)keys=keys.filter(v=>v!==k)}
    else keys=[keys[0],k];
  }
  const graphProps=$derived({model,byTime,range,cursor,move:act,pick,select});
  const fmt=(n:number|null,k=0)=>n===null?'—':num(n,k);
  const note:Record<string,string>={
    snaga:'Relativna snaga i učinkovitost prikazuju se kad je za dan trčanja dostupna jednoznačna izmjerena masa.',
    tempo:'Tempo prema nagibu procjenjuje se za dijelove od 100 m s dostupnim visinskim profilom i detaljnim intervalima.',
    dinamika:'Kadenca je u koracima u minuti. Preračun iz ciklusa (×2) primjenjuje se samo za potvrđenu jedinicu. Koraci su procijenjeni iz prosječne kadence i trajanja. Vrijeme leta dobiveno je oduzimanjem dodira s tlom od trajanja koraka.',
    visina:'Relativna visina prati visinsku razliku od prve poznate točke. Nagib je izračunat za dionice od 100 m.',
    uvjeti:'Procjena po punom kilometru s najmanje 95 % pokrića. Plus (+) označava vjetar u prsa, a minus (−) vjetar u leđa.',
    puls:'Zone prikazuju vrijeme spremljeno uz aktivnost. Omjer HRmax računa se prema posljednjoj dostupnoj postavci trčanja. Pa:Hr i Pw:Hr uspoređuju brzinu ili snagu po otkucaju između vremenskih polovica treninga.'
  };
</script>
<div class="outer detail-body" bind:this={body} id="pregled">
  <div class="banner">
    <Vista/>
    <div class="title">
      <div class="course"><Icon name="run" size={18}/>{run.indoor?'Trčanje na traci':'Trčanje na otvorenom'} <i></i> {num(distance,2)} km</div>
      <h1>{run.name}</h1>
      <div class="date"><Icon name="calendar" size={15}/>{stamp(run)} <Icon name="time" size={15}/>{clock(duration)}</div>
    </div>
    <button class="quick-review" onclick={()=>review(model)}>Napor i osjećaj ↗</button>
  </div>
  <ActivityOverview data={math.overview}/>
  <details class="report" id="izracun">
    <summary>
      <span class="report-title"><Icon name="calculator" size={19}/> Izračuni i podaci</span>
      <span>VO₂max <samp>{fmt(math.overview.vo2,2)}</samp></span>
      <span>TRIMP <samp>{math.overview.trimp??'—'}</samp> <small>{math.method}</small></span>
      <span class="diff">Pojedinosti <Icon name="right" size={17}/></span>
    </summary>
    <div class="report-body">
      <div>
        <h3>Efektivni VO₂max</h3>
        <p>Procjena iz punog zapisa udaljenosti, vremena mjerača i prosječnog pulsa uz HRmax od {profile.max??'—'} bpm. Osobni faktor je 1, bez prilagodbe za visinu. Garminova zasebna procjena VO₂max ne ulazi u račun.</p>
        <p>HRmax i puls u mirovanju preuzeti su iz postavki trčanja{profile.date?' očitanih '+iso(profile.date):'.'} Za starije aktivnosti postavke na sam datum treninga nisu potvrđene.</p>
      </div>
      <div>
        <h3>TRIMP · {math.method}</h3>
        <p>Broj ulaznih intervala je {math.parts}. Procjena prije odbacivanja decimala iznosi <b>{fmt(math.raw,3)}</b>. Usporedna procjena iz prosječnog pulsa iznosi {fmt(math.mean,2)}. Puls u mirovanju je {profile.rest??'—'} bpm.</p>
        <p>{#if math.method.includes('ostatak')}Za ostatak nakon zadnjeg punog kilometra uzima se prosjek aktivnosti.{:else if math.parts===1}Ova grublja procjena ne obuhvaća promjene intenziteta.{:else}Formula računa doprinos svakog dijela prema trajanju i rezervi pulsa.{/if}</p>
      </div>
      <div class="scope">
        <h3>Dostupno za ovo trčanje</h3>
        <p>{run.bins.length} intervala · {run.laps.length||separate.length} dionica sata · {run.km.length} punih kilometara · {run.hill.points?.length??0} točaka visinskog profila · {run.path.length} GPS točaka.</p>
        <p>Sažeci i serije prikazuju se prema dostupnosti. Signal disanja, ravnoteža kontakta s tlom, temperatura senzora i osobni pragovi tempa i snage nisu u ovom izvozu. {run.gps?'Vrijeme na grafu i karti računa se od prve GPS točke, uključujući pauze. Prikazani kilometri slijede udio GPS puta u ukupnoj udaljenosti treninga. Vrijeme mjerača ostaje izvor za tempo i opterećenje.':'Vremenska os između poznatih točaka je približna.'}</p>
      </div>
    </div>
  </details>
  <section id="tijek" class="lead">
    <article class="card lead-chart">
      {#if keys.length}
        <div class="line"><h2>Tijek trčanja</h2>
          <div class="seg" role="group" aria-label="Vodoravna os svih grafova">
            <button aria-pressed={!byTime} onclick={()=>byTime=false}>Udaljenost</button>
            <button aria-pressed={byTime} onclick={()=>byTime=true}>Vrijeme</button>
          </div>
        </div>
        <div class="tabs" role="group" aria-label="Do dvije metrike na grafu">
          {#each mainKeys as k}
            <button style:--tone={signals[k].accent} aria-pressed={keys.includes(k)} disabled={keys.includes(k)&&keys.length===1} onclick={()=>toggle(k)}><i></i>{signals[k].title}</button>
          {/each}
        </div>
        <Graph {keys} {...graphProps} hero/>
        {#if keys.some(k=>signals[k].points[0]?.lap!==undefined)}
          <p class="guide">Vodoravne crte prikazuju prosjek svake dionice sata. Promjene unutar dionice nisu poznate.</p>
        {/if}
        {#if run.gps&&byTime}<p class="guide">Vrijeme od prve GPS točke uključuje pauze.</p>{/if}
        {#if range}
          {@const d=(range[1]-range[0])*distance}
          {@const seconds=(axisConvert(range[1])-axisConvert(range[0]))*axisDuration}
          <div class="selected">
            <div class="line"><strong>{num(range[0]*distance,2)} – {num(range[1]*distance,2)} km</strong><button class="jump" id="clear" onclick={()=>select(null)}>Poništi <Icon name="x" size={15}/></button></div>
            {#if lap!==null}
              {@const l=rows[lap]}
              <div class="numbers"><b>{num(l.distanceMeters/1000,2)} km</b><b>{clock(l.durationSeconds)}</b><b>{clock(l.durationSeconds*1000/l.distanceMeters)} /km</b><b>{fmt(l.avgHeartRate)} bpm</b><b>{fmt(l.power)} W</b></div>
            {:else}
              <div class="numbers"><span>{run.gps?'Procjena · GPS vrijeme':'Procjena'}</span><b>{num(d,2)} km</b><b>{clock(seconds)}</b><b>{d?clock(seconds/d):'—'} /km</b></div>
            {/if}
            <Interval {run} {range} {inspect}/>
          </div>
        {:else}
          <div class="line guide"><span><Icon name="hand" size={15}/> Povuci po grafu za odabir dijela.</span>
            {#if pin!==null}<button class="jump" onclick={()=>pick(null)}>Ukloni točku <Icon name="x" size={14}/></button>{:else}<span>{[...new Set(keys.map(k=>signals[k].origin))].join(' · ')}</span>{/if}
          </div>
        {/if}
      {:else}
        <h2>Vrijeme u zonama pulsa</h2>
        <Distribution {model}/>
        <p class="guide">Arhiva ima sažetak ovog trčanja bez niza mjerenja po vremenu ili kilometrima.</p>
      {/if}
      {#if run.gps&&keys.length&&run.zones.length}
        <details class="gps-zones"><summary>Vrijeme u zonama pulsa</summary><Distribution {model}/></details>
      {/if}
    </article>
    {#if run.path.length}
      <article id="karta" class="card map-card" class:expanded>
        <div class="line"><h2>GPS ruta</h2>
          <button class="jump" aria-expanded={expanded} onclick={()=>expanded=!expanded}>{expanded?'Smanji kartu':'Povećaj kartu'}<Icon name="axes" size={16}/></button>
        </div>
        {#if run.gps}
          <div class="map-bar">
            <div class="mode-group" role="group" aria-label="Boja rute">
              {#each choices as k}
                {@const missing=k!=='route'&&!layers[k]}
                <button type="button" data-metric={k} aria-pressed={metric===k} disabled={missing}
                  title={missing?'Nema mjerenja za ovu rutu':k==='route'?'Prikaži samo rutu':modes[k]}
                  onclick={()=>metric=k}>{modes[k]}</button>
              {/each}
            </div>
            <div class="mode-group scheme" role="group" aria-label="Podloga karte">
              {#each ['dark','light'] as k}
                {@const title=k==='dark'?'Tamna karta':'Svijetla karta'}
                <button type="button" data-theme={k} aria-label={title} {title}
                  aria-pressed={theme===k} onclick={()=>{theme=k==='dark'?'dark':'light';mapTheme=theme}}>
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    {#if k==='dark'}<path d="M20.9 13A9 9 0 1 1 11 3.1 7 7 0 0 0 20.9 13Z"/>
                    {:else}<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>{/if}
                  </svg>
                </button>
              {/each}
            </div>
          </div>
        {/if}
        <div class="map-space">
          <Route {run} {theme} {paint} km={distance} path={run.path} fractions={run.gps?.fractions} times={run.gps?.times} breaks={run.gps?.breaks} fraction={cursor} {range} move={act} {pick}/>
        </div>
        {#if run.gps}
          {#if paint}
            <div class="intensity-legend">
              <div class="key-title">
                <strong>{modes[metric]} · {paint.unit}</strong>
                {#if cursor!==null}
                  <b style:color={paint.colors[sample?.level??-1]??'#b4c2ca'}>
                    {sample?.value!=null?(metric==='pace'?clock(sample.value):num(sample.value,0))+' '+paint.unit:'Bez mjerenja'}
                  </b>
                {:else}
                  <span>{metric==='pace'?'Sporije → Brže':'Niže → Više'}</span>
                {/if}
              </div>
              <div class="swatches">
                {#each paint.legend as label,i}
                  <span style:--swatch={paint.colors[i]} class:matched={sample?.level===i}>
                    <i></i>{label}
                  </span>
                {/each}
              </div>
              <div class="map-source">{paint.basis} · {paint.source} · Pokriveno {paint.coverage<.99999&&paint.coverage>=.9995?'< 100':num(paint.coverage*100,1)} %
                {#if paint.coverage<.99999}<span><i style:border-color={paint.neutralColor}></i> Bez mjerenja</span>{/if}
              </div>
            </div>
          {:else if !layers.hr&&!layers.power&&!layers.pace}
            <p class="guide">Za ovu rutu nema mjerenja intenziteta po dionicama.</p>
          {/if}
          <div class="gps-line">
            <label for="gps-time">GPS vrijeme <b>{clock(cursorSeconds)}</b></label>
            <span>{#if cursor!==null&&gpsGap(cursor)}Prekid zapisa{:else}{num((cursor??0)*distance,2)} km{/if}</span>
            <input id="gps-time" aria-label="Vrijeme na GPS ruti" type="range" min="0" max={axisDuration} step="any"
             value={cursorSeconds} aria-valuetext={clock(cursorSeconds)} oninput={e=>pick(axisConvert(+e.currentTarget.value/axisDuration,true))}/>
          </div>
          <p class="guide">{run.path.length} GPS točaka · {clock(axisDuration)} od prve točke{run.gps.breaks.length?' · Prekidi zapisa '+run.gps.breaks.length:''}</p>
        {:else}
          <p class="guide">GPS · {run.path.length} točaka. Položaj prema udjelu duljine rute.</p>
        {/if}
      </article>
    {:else}
      <article class="card secondary">
        {#if keys.length}
          <h2><Icon name="heart" size={19}/>Vrijeme u zonama pulsa</h2>
          <Distribution {model}/>
        {:else}
          <h2>Učinak treninga</h2>
          {#each ['trainingEffect','anaerobicEffect'] as effect,i}
            {@const v=run.s[effect]}
            {#if v!=null}
              <div class="impact"><div class="line">{i?'Anaerobni':'Aerobni'}<strong>{num(v,1)} / 5</strong></div><meter min="0" max="5" value={v} aria-label={i?'Anaerobni učinak':'Aerobni učinak'}></meter></div>
            {/if}
          {/each}
        {/if}
        <div class="gps-note"><Icon name="pin" size={18}/><span>{run.gpsState==='no_gps'?(run.indoor?'Trčanje na traci · potvrđeno bez GPS zapisa.':'Za ovo trčanje potvrđen je izostanak GPS zapisa.'):'GPS zapis za ovo trčanje nije dostupan ili se ne može potvrditi.'}</span></div>
      </article>
    {/if}
  </section>
  {#if range||pin!==null}
    <div class="sticky-selection">
      <button type="button" onclick={()=>{body.querySelector<HTMLElement>('#tijek')?.scrollIntoView()}}>{range?num(range[0]*distance,2)+' – '+num(range[1]*distance,2)+' km':num((pin??0)*distance,2)+' km · '+(run.gps?'GPS ':'')+clock(axisConvert(pin??0)*axisDuration)}</button>
      <button onclick={()=>select(null)}>Poništi odabir <Icon name="x" size={15}/></button>
    </div>
  {/if}
  {#if separate.length}
    <article class="card lap-card" id="dionice">
      <Laps rows={separate} pace={lapSeconds*1000/lapMeters} active={null}>
        <p class="guide">Zbroj dionica iznosi <strong>{num(lapMeters,1)} m · {clock(lapSeconds)}</strong>.
          Sažetak trčanja bilježi {num(run.s.distanceMeters,1)} m · {clock(duration)}.
          Dionice možeš usporediti zasebno. Zbog razlike u zapisu ne utječu na izračune, grafove ni kartu.</p>
      </Laps>
    </article>
  {/if}
  {#if rows.length}
    <article class="card lap-card" id={separate.length?'puni-kilometri':'dionice'}>
      <Laps {rows} {pace} pick={pickLap} active={lap}/>
      {#if !run.laps.length}<p class="guide">Prikazani su samo puni kilometri s pouzdanim zapisom. Nedostupni kilometri i završni ulomak nisu uključeni u tablicu.</p>{/if}
    </article>
  {/if}
  <div class="line view-options">
    <h2>Analiza pokazatelja</h2>
    {#if Object.keys(signals).length}
      <button class="jump" aria-pressed={together} onclick={()=>together=!together}>{together?'Jedan graf po skupini':'Prikaži sve grafove'}</button>
    {/if}
  </div>
  <div class="groups">
    {#each available as group,j}
      {@const key=group.id==='uvjeti'?group.options[0]:chosen[j]}
      {@const distribution=group.id==='puls'&&run.zones.length?'hr':group.id==='tempo'&&signals.pace?'pace':group.id==='snaga'&&signals.power?'power':null}
      {@const choices=distribution&&group.options.length?[...group.options,'distribution']:group.options}
      <article class="card group" id={group.id} style:--tone={group.accent} class:small={!choices.length}>
        <div class="line"><h2><Icon name={group.icon} size={21}/>{group.name}</h2><span class="origin">{!choices.length?'Sažetak':together?'Svi grafovi':key==='distribution'?'Raspodjela':signals[key].origin}</span></div>
        <div class="content">
          <div class="facts">
            <dl>{#each facts[group.id] as [k,v]}{#if v!=='—'}<div><dt>{k}</dt><dd>{v}</dd></div>{/if}{/each}</dl>
            {#if group.id==='uvjeti'&&weather?.showKilometers}
              <button type="button" class="jump" onclick={weather.showKilometers}>Vjetar po kilometrima <Icon name="right" size={16}/></button>
            {/if}
          </div>
          {#if choices.length}
            <div class="detail-charts">
              {#if !together}
                <div class="tabs" role="group" aria-label={group.name}>
                  {#each choices as metric}
                    <button aria-pressed={key===metric} style:--tone={signals[metric]?.accent??group.accent} onclick={()=>chosen[j]=metric}>{metric==='distribution'?(distribution==='hr'?'Zone':'Raspodjela'):signals[metric].title}</button>
                  {/each}
                </div>
              {/if}
              {#each (together?choices:[key]) as metric}
                {#if metric==='distribution'&&distribution}
                  {#if together}<h3>{distribution==='hr'?'Zone pulsa':'Raspodjela'}</h3>{/if}
                  <Distribution {model} metric={distribution} {range}/>
                {:else}
                  {#if together}<h3 style:color={signals[metric].accent}>{signals[metric].title} · {signals[metric].origin}</h3>{/if}
                  <Graph keys={[metric]} {...graphProps} scatter={group.id==='dinamika'||metric==='head'} bands={false}/>
                {/if}
              {/each}
              {#if note[group.id]}<p class="guide">{note[group.id]}</p>{/if}
            </div>
          {/if}
        </div>
      </article>
    {/each}
  </div>
</div>

<style>
  .map-card{container-type:inline-size}
  .map-bar,.key-title,.mode-group{display:flex;align-items:center}
  .map-bar,.key-title{justify-content:space-between;gap:6px;flex-wrap:wrap}
  .map-bar{margin:0 0 10px}
  .mode-group{border-radius:10px;background:#0b171f;padding:3px;box-shadow:inset 0 0 0 1px #30444f}
  .mode-group button{font-size:13px;font-weight:600;min-height:33px;padding:0 12px;color:#b9c9d1;border-radius:7px;line-height:1.2}
  .mode-group button:disabled{color:#647782;text-decoration:line-through}
  .mode-group button:hover:enabled{color:white;background:#243740}
  .mode-group button[aria-pressed=true]{color:#10262b;background:#89e5ce}
  .scheme button{padding:0;width:36px}
  .scheme svg{width:17px;height:17px;fill:none;stroke:currentColor;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}
  .map-space{border-radius:11px;overflow:hidden;border:1px solid #334956}
  .intensity-legend{font-size:13px;padding:12px 4px 10px;border-bottom:1px solid #2a3c47;color:#adc2cb}
  .key-title strong{color:#e1eeee}
  .swatches{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:3px;font-size:12px;margin:9px 0}
  .swatches span{display:flex;flex-direction:column;align-items:center;text-align:center;gap:4px;line-height:1.35;color:#c5d5da}
  .swatches i{width:100%;height:6px;background:var(--swatch);border-radius:2px}
  .swatches .matched{color:white;font-weight:700}
  .swatches .matched i{outline:1.5px solid white;outline-offset:1px}
  .map-source{font-size:12px;line-height:1.45}
  .map-source span{display:inline-flex;align-items:center;gap:5px;margin-left:5px}
  .map-source i{width:20px;border-top:4px dashed}
  @container (max-width:405px){
    .mode-group button{font-size:12px;padding:0 7px;min-height:35px}
    .scheme button{width:31px}
    .swatches{font-size:11px}
    .intensity-legend{padding-inline:0}
  }
  @container (max-width:310px){
    .mode-group:not(.scheme){flex:1}
    .mode-group button{padding:0 4px;flex:1}
    .scheme button{width:28px}
  }
</style>
