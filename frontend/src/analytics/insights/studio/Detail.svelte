<script module lang="ts">
  // Keep the display choice while browsing. No activity information or preferences are written to disk.
  let mapTheme:'dark'|'light'='dark';
</script>
<script lang="ts">
  import { tick, setContext, untrack, type Snippet } from 'svelte';
  import ActivityOverview from '../overview/ActivityOverview.svelte';
  import Icon from '../overview/Icon.svelte';
  import {num,recoveryNote,recoveryValue} from '../overview/metrics';
  import {type WatchData,watchFeelNames} from '../../WatchRating.svelte';
  import Graph from './Graph.svelte';
  import Route from './Route.svelte';
  import {mapWind} from './routeWind';
  import RunPager from './RunPager.svelte';
  import {intensity,type Metric} from './intensity';
  import Laps from './Laps.svelte';
  import LapChart from './LapChart.svelte';
  import Distribution from './Distribution.svelte';
  import {makeModel,iso,clock,type Run,type Archive,type Range,type Model,type AnalysisView,type LapMode,type WorkBlock} from './data';
  import {factsFor} from './facts';
  import Interval from '../Interval.svelte';
  import type {RunWeather} from '../../RunConditions.svelte';
  let {run,profile,inspect,review,weather,rating,work=[],view,navigate,hasRecovery,observations,
       lapMode=$bindable(''),group=$bindable(''),range=$bindable(null)}:{
    run:Run;inspect:(start:number,len:number)=>void;review:(model:Model)=>void;profile:Archive['profile'];weather?:RunWeather;
    rating:WatchData&{manualRpe:number|null;manualFeel:number|null};work?:WorkBlock[];
    view:AnalysisView;navigate:(view:AnalysisView,mode?:LapMode)=>void;hasRecovery:boolean;observations?:Snippet;
    lapMode?:LapMode|'';group?:string;range?:Range|null
  }=$props();
  const rpe=$derived(rating.manualRpe??rating.watchRpe??run.s.rpe);
  const feel=$derived(rating.manualFeel??rating.watchFeel??run.s.feel);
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
  const {math,signals,mainKeys,groups,pace,distance,duration,axisConvert,axisDuration,gpsGap}=$derived(model);
  const separate=$derived(model.watchRanges.length?[]:run.laps.length?run.laps:run.unalignedLaps??[]);
  const lapMeters=$derived(separate.reduce((n,r)=>n+r.distanceMeters,0));
  const lapSeconds=$derived(separate.reduce((n,r)=>n+r.durationSeconds,0));
  const facts=$derived(factsFor(model));
  const available=$derived(groups.filter(g=>{
    if(g.id==='uvjeti'&&run.indoor)return false;
    if(g.id==='puls')return true;
    return g.options.length||facts[g.id].some(([,value])=>value!=='—');
  }));
  const categories=$derived([
    ...available.map(g=>({id:g.id,name:g.name})),
    ...(hasRecovery?[{id:'recovery',name:'Priprema i oporavak'}]:[])
  ]);
  const activeGroup=$derived(categories.find(c=>c.id===group)?.id??categories[0]?.id??'');
  let chosen=$state<Record<string,string>>({});
  let more=$state(true),expanded=$state(false),together=$state(false),compareRange=$state(false);
  let body:HTMLDivElement;
  let byTime=$state(false),hover=$state<number|null>(null),pin=$state<number|null>(null);

  // The graph uses the original watch boundaries. Switching tables must never replace them.
  const watchWork=$derived(!work.length&&model.watchRanges.length?run.watchWork:undefined);
  const blocks=$derived((watchWork??work).filter(b=>b.startMeters>=0&&b.endMeters>b.startMeters&&
    b.endMeters<=run.s.distanceMeters&&b.seconds>0&&Number.isFinite(b.seconds)));
  const workRows=$derived(blocks.map(b=>({
    distanceMeters:b.endMeters-b.startMeters,durationSeconds:b.seconds,avgHeartRate:b.pulse,
    power:null,elevationGain:null,end:b.endMeters,measuredPace:b.pace,target:b.target
  })));
  const workRanges=$derived(blocks.map(b=>[b.startMeters/run.s.distanceMeters,b.endMeters/run.s.distanceMeters] as Range));
  const sources:Record<LapMode,string>={watch:'Dionice sata',km:'Puni kilometri',work:'Radni intervali',wind:'Vjetar po kilometrima'};
  const archivedWind=$derived(!run.indoor&&!weather?.showKilometers&&!!signals.head);
  const haveWind=$derived(archivedWind||(!run.indoor&&!!weather?.showKilometers));
  const lapChoices=$derived((Object.keys(sources) as LapMode[]).filter(k=>
    k==='watch'?separate.length||run.laps.length:k==='km'?model.kmLaps.length:k==='work'?blocks.length:haveWind));
  const mode=$derived(lapMode&&lapChoices.includes(lapMode)?lapMode:lapChoices[0]);
  const lapItems=$derived(lapChoices.map(id=>({id,name:sources[id]})));
  const unaligned=$derived(mode==='watch'&&!!separate.length);
  const rows=$derived(mode==='work'?workRows:mode==='km'?model.kmLaps:unaligned?separate:run.laps);
  const spans=$derived(mode==='work'?workRanges:mode==='km'?model.kmRanges:model.watchRanges);
  const lap=$derived.by(()=>{
    if(!range||mode==='wind')return null;
    const i=spans.findIndex(([a,b])=>Math.abs(a-range![0])<1e-8&&Math.abs(b-range![1])<1e-8);
    return i>=0?i:null;
  });
  let visitedLaps=$state(false);
  $effect(()=>{
    if(view==='laps'){
      visitedLaps=true;
      if(mode&&lapMode!==mode)lapMode=mode;
    }
    if(view==='metrics'&&group!==activeGroup)group=activeGroup;
  });
  async function chooseMode(k:LapMode){
    if(k!=='wind'){lapMode=k;return}
    if(weather?.showKilometers){weather.showKilometers();return}
    if(archivedWind){
      navigate('laps','wind');
      await tick();
      body.querySelector<HTMLElement>('.archived-wind')?.focus();
    }
  }
  async function showRange(){
    navigate('overview');
    await tick();
    const target=body.querySelector<HTMLElement>('#tijek');
    target?.scrollIntoView({block:'start'});
    body.querySelector<HTMLElement>('#clear')?.focus({preventScroll:true});
  }
  function jumpTo(id:'tijek'|'karta'){
    const target=body.querySelector<HTMLElement>('#'+id);
    target?.scrollIntoView({block:'start'});
    target?.querySelector<HTMLElement>('button[aria-pressed=true],button')?.focus({preventScroll:true});
  }
  function preview(i:number){
    const span=spans[i];
    if(span&&span[0]<span[1])select(span);
  }
  function pickLap(i:number|null){
    if(i===null)select(null);
    else{preview(i);void showRange()}
  }
  const cursor=$derived(hover??pin);
  const sample=$derived.by(()=>{
    const f=cursor
    if(!paint||f===null||gpsGap(f))return null
    return paint.segments.find(s=>s.from<=f&&(f<s.to||f===1&&s.to===1))??null
  })
  const wind=$derived(mapWind(run,cursor??0,weather?.readings??run.weather,weather?.segments??run.km));
  const windText=$derived(wind
    ? `, ${wind.km}. km, ${wind.point?'procjena na ruti':'prosjek dionice'}, vjetar ${wind.label.toLowerCase()} ${num(wind.speed,1)} km/h`
    : '');
  const cursorSeconds=$derived(axisConvert(cursor??0)*axisDuration);
  let keys=$state(untrack(()=>mainKeys.slice(0,2)));
  const act=(f:number|null)=>hover=f;
  function pick(f:number|null){pin=f;hover=null}
  function select(r:Range|null){range=r;pin=null;hover=null;compareRange=false}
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
    uvjeti:'Model Open-Meteo i smjer GPS rute. Procjena po punom kilometru s najmanje 95 % pokrića. Plus (+) označava vjetar u prsa, a minus (−) vjetar u leđa.',
    puls:'Udio HRmax računa se prema posljednjoj dostupnoj postavci trčanja. Pa:Hr i Pw:Hr uspoređuju brzinu ili snagu po otkucaju između vremenskih polovica treninga.'
  };
</script>
<div class="outer detail-body" bind:this={body} id="pregled">
  <div hidden={view!=='overview'}>
    <div class="overview-tools">
      <button type="button" class="more" aria-expanded={more} onclick={()=>more=!more}>
        {more?'Manje pokazatelja':'Više pokazatelja'} <Icon name="right" size={16}/>
      </button>
      {#if keys.length||run.path.length}
        <div class="shortcuts" role="group" aria-label="Brzi skok u pregledu">
          {#if keys.length}<button type="button" onclick={()=>jumpTo('tijek')}><Icon name="pace" size={17}/> Graf</button>{/if}
          {#if run.path.length}<button type="button" onclick={()=>jumpTo('karta')}><Icon name="pin" size={17}/> Karta</button>{/if}
        </div>
      {/if}
    </div>
    <ActivityOverview data={math.overview} {more}/>
    <div class="summary-actions">
      <button class="quick-review" aria-label="Napor i osjećaj" onclick={()=>review(model)}>
        Napor i osjećaj
        {#if rpe!=null}<strong>{rpe}/10</strong>{/if}
        {#if feel!=null}<span>{watchFeelNames[feel]??feel+' / 100'}</span>{/if}
        <Icon name="right" size={16}/>
      </button>
      {#if haveWind}
        <button onclick={()=>chooseMode('wind')}>Vjetar po kilometrima <Icon name="right" size={16}/></button>
      {/if}
    </div>
    {@render observations?.()}
    {#if more}
  <details class="report" id="izracun">
    <summary>
      <span class="report-title"><Icon name="calculator" size={19}/> Izračuni i podaci</span>
      <span class="diff">Pojedinosti <Icon name="right" size={17}/></span>
    </summary>
    <div class="report-body">
      <div>
        <h3>Efektivni VO₂max</h3>
        <p>Procjena iz punog zapisa udaljenosti, vremena mjerača i prosječnog pulsa uz HRmax od {profile.max??'—'} bpm. Osobni faktor je 1, bez prilagodbe za visinu. Garminova zasebna procjena VO₂max ne ulazi u račun.</p>
        <p>HRmax je preuzet iz postavki trčanja{profile.date?' očitanih '+iso(profile.date):'.'} Za starije aktivnosti postavke na sam datum treninga nisu potvrđene.</p>
      </div>
      <div>
        <h3>Vrijeme oporavka</h3>
        <p>{math.overview.recoveryHours===null?'Nema pouzdanog očitanja za ovo trčanje.':'Garmin · nakon vježbe · '+recoveryValue(math.overview.recoveryHours)+' h'}</p>
        <p>{recoveryNote}</p>
      </div>
      <div class="scope">
        <h3>Dostupno za ovo trčanje</h3>
        <p>{run.bins.length} intervala · {run.laps.length||separate.length} dionica sata · {run.km.length} punih kilometara · {run.hill.points?.length??0} točaka visinskog profila · {run.path.length} GPS točaka.</p>
        {#if !run.path.length}
          <p class="gps-note">{run.gpsState==='no_gps'?(run.indoor?'Trčanje na traci · potvrđeno bez GPS zapisa.':'Za ovo trčanje potvrđen je izostanak GPS zapisa.'):'GPS zapis za ovo trčanje nije dostupan ili se ne može potvrditi.'}</p>
        {/if}
        <p>{run.gps?'Vrijeme na grafu i karti računa se od prve GPS točke, uključujući pauze. Prikazani kilometri slijede udio GPS puta u ukupnoj udaljenosti treninga. Vrijeme mjerača ostaje izvor za tempo i opterećenje.':'Vremenska os između poznatih točaka je približna.'}</p>
      </div>
    </div>
  </details>
  {/if}
  <section id="tijek" class="lead" class:solo={!keys.length||!run.path.length}>
    {#if keys.length||range}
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
          <p class="guide">Stupci prikazuju prosjek svake dionice sata. Promjene unutar dionice nisu poznate.</p>
        {/if}
        {#if run.gps}
          <p class="guide">{byTime?'Vrijeme od prve GPS točke uključuje pauze.':'Kilometri prate udaljenost zabilježenu na satu.'}</p>
        {/if}
      {/if}
        {#if range}
          {@const d=(range[1]-range[0])*distance}
          {@const seconds=(axisConvert(range[1])-axisConvert(range[0]))*axisDuration}
          <div class="selected">
            <div class="line"><strong>{num(range[0]*distance,2)} – {num(range[1]*distance,2)} km</strong><button class="jump" id="clear" onclick={()=>select(null)}>Poništi <Icon name="x" size={15}/></button></div>
            {#if lap!==null}
              {@const l=rows[lap]}
              <div class="numbers">
                <b>{num(l.distanceMeters/1000,2)} km</b><b>{clock(l.durationSeconds)}</b>
                {#if 'measuredPace' in l}
                  {#if l.measuredPace!=null}<b>{clock(l.measuredPace)} /km</b>{/if}
                {:else}
                  <b>{clock(l.durationSeconds*1000/l.distanceMeters)} /km</b>
                {/if}
                {#if l.avgHeartRate!=null}<b>{fmt(l.avgHeartRate)} bpm</b>{/if}
                {#if l.power!=null}<b>{fmt(l.power)} W</b>{/if}
              </div>
            {:else}
              <div class="numbers"><span>{run.gps?'Procjena · GPS vrijeme':'Procjena'}</span><b>{num(d,2)} km</b><b>{clock(seconds)}</b><b>{d?clock(seconds/d):'—'} /km</b></div>
            {/if}
            {#if (run.km.length||!run.indoor)&&d>=.99999}
              <button type="button" class="jump" aria-expanded={compareRange} onclick={()=>compareRange=!compareRange}>
                {compareRange?'Zatvori usporedbu':'Usporedi dionicu'}
              </button>
              {#if compareRange&&view==='overview'}<Interval {run} {range} {inspect}/>{/if}
            {/if}
          </div>
        {:else}
          <div class="line guide"><span><Icon name="hand" size={15}/> Povuci po grafu za odabir dijela.</span>
            {#if pin!==null}<button class="jump" onclick={()=>pick(null)}>Ukloni točku <Icon name="x" size={14}/></button>{:else}<span>{[...new Set(keys.map(k=>signals[k].origin))].join(' · ')}</span>{/if}
          </div>
        {/if}
    </article>
    {/if}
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
          <Route {run} {theme} {paint} {wind} {windText} km={distance} path={run.path} fractions={run.gps?.fractions} times={run.gps?.times} breaks={run.gps?.breaks} fraction={cursor} {range} move={act} {pick}/>
        </div>
        {#if run.gps}
          {#if paint}
            <div class="intensity-legend">
              <div class="key-title">
                <strong>{modes[metric]} · {paint.unit}</strong>
                {#if cursor!==null}
                  <b style:color={paint.colors[sample?.level??-1]??'var(--ui-soft)'}>
                    {sample?.value!=null?(metric==='pace'?clock(sample.value):num(sample.value,0))+' '+paint.unit:'Bez mjerenja'}
                  </b>
                {:else}
                  <span>{metric==='pace'?'Sporije → Brže':'Niže → Više'}</span>
                {/if}
              </div>
              <div class="swatches">
                {#each paint.legend as label,i}
                  <span class:matched={sample?.level===i}>
                    <i data-route-theme={theme} style:background-color={paint.colors[i]}></i>{label}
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
             value={cursorSeconds} aria-valuetext={clock(cursorSeconds)+windText} oninput={e=>pick(axisConvert(+e.currentTarget.value/axisDuration,true))}/>
          </div>
          {#if wind}
            <p class="wind-line" data-wind-km={wind.km}>
              <b>{wind.km}. km</b>
              {#if wind.average} · Prosječno {wind.average}{:else if !wind.point} · Prosjek dionice{:else} · Procjena na ruti{/if}
              <span>{wind.point?'Strelica pokazuje kako puše u odnosu na tebe. Procjena iz prosječnog vjetra na ruti.':'Vjetar u odnosu na smjer trčanja.'}</span>
            </p>
          {/if}
          <p class="guide">{run.path.length} GPS točaka · {clock(axisDuration)} od prve točke{run.gps.breaks.length?' · Prekidi zapisa '+run.gps.breaks.length:''}</p>
        {:else}
          <p class="guide">GPS · {run.path.length} točaka. Položaj prema udjelu duljine rute.</p>
        {/if}
      </article>
    {/if}
  </section>
  {#if !keys.length&&!run.path.length}
    <p class="guide">Dostupan je sažetak bez niza mjerenja za graf.</p>
  {/if}
  </div>
  {#if view!=='overview'&&(range||pin!==null)}
    <div class="range-bar">
      <button type="button" onclick={showRange}>
        {range?num(range[0]*distance,2)+' – '+num(range[1]*distance,2)+' km':num((pin??0)*distance,2)+' km · '+clock(axisConvert(pin??0)*axisDuration)}
        · Pogledaj u pregledu <Icon name="right" size={16}/>
      </button>
      <button onclick={()=>select(null)}>Poništi odabir <Icon name="x" size={15}/></button>
    </div>
  {/if}
  {#if visitedLaps||view==='laps'}
    <div hidden={view!=='laps'}>
      {#if lapChoices.length}
        <div class="lap-modes">
          <RunPager buttons items={lapItems} value={mode} label="Prikaz dionica" previous="Prethodni prikaz dionica" next="Sljedeći prikaz dionica"
            select={id=>lapMode=id}/>
        </div>
        {#if mode!=='wind'}
          <article class="card lap-card" id="dionice">
            {#key mode==='work'&&watchWork?'watch-work':mode}
              <Laps {rows} pace={unaligned?lapSeconds*1000/lapMeters:pace} active={lap}
                    pick={unaligned?undefined:pickLap} preview={unaligned?undefined:preview}>
                {#if unaligned}
                  <p class="guide">Zbroj dionica iznosi <strong>{num(lapMeters,1)} m · {clock(lapSeconds)}</strong>.
                    Sažetak trčanja bilježi {num(run.s.distanceMeters,1)} m · {clock(duration)}.
                    Dionice možeš usporediti zasebno. Zbog razlike u zapisu ne ulaze u izračun opterećenja, tijek trčanja ni kartu.</p>
                  <LapChart laps={separate}/>
                {:else if mode==='km'}
                  <p class="guide">Samo puni kilometri s pouzdanim zapisom. Broj označava kilometar od početka trčanja.</p>
                {:else if mode==='work'}
                  <p class="guide">{watchWork?'Prema potvrđenim dionicama sata.':'Prema Garminovim prijelazima.'} Kraj označava udaljenost od početka treninga.</p>
                {/if}
              </Laps>
            {/key}
          </article>
        {:else if archivedWind}
          <article class="card">
            <h2>Čeoni vjetar po kilometrima</h2>
            <p class="guide">Arhivirana procjena za pune kilometre. Podaci o bočnom vjetru i pokrivenosti rute nisu dostupni.</p>
            <ol class="archived-wind" tabindex="-1" aria-label="Arhivirani čeoni vjetar po kilometrima">
              {#each run.km as point}
                {@const v=point.head}
                <li><b>{point.km}. km</b>
                  {#if v==null||!Number.isFinite(v)}<span>Nema podatka</span>
                  {:else if Math.abs(v)<.05}<span>0,0 km/h</span>
                  {:else}<span>{v>0?'U prsa':'U leđa'} {num(Math.abs(v),1)} km/h</span>{/if}
                </li>
              {/each}
            </ol>
          </article>
        {/if}
      {:else}
        <p class="guide">Za ovo trčanje nema zabilježenih dionica ni potpunih kilometara.</p>
      {/if}
    </div>
  {/if}
  {#if view==='metrics'}
    {#if categories.length}
      <div class="line view-options">
        <RunPager items={categories} value={activeGroup} label="Skupina pokazatelja" previous="Prethodna skupina pokazatelja"
          next="Sljedeća skupina pokazatelja" select={id=>{group=id;together=false}}/>
        {#if Object.keys(signals).length}
          <button class="jump" aria-pressed={together} onclick={()=>{together=!together;if(together&&activeGroup==='recovery')group=available[0].id}}>
            {together?'Prikaži odabranu skupinu':'Prikaži sve grafove'}
          </button>
        {/if}
      </div>
    {:else}
      <p class="guide">Dostupan je samo sažetak trčanja.</p>
    {/if}
  <div class="groups">
    {#each available.filter(g=>together||g.id===activeGroup) as group (group.id)}
      {@const zones=group.id==='puls'}
      {@const distribution=group.id==='tempo'&&signals.pace?'pace':group.id==='snaga'&&signals.power?'power':null}
      {@const choices=distribution?[...group.options,'distribution']:group.options}
      {@const key=choices.includes(chosen[group.id])?chosen[group.id]:choices[0]}
      <article class="card group" id={group.id} style:--tone={group.accent} class:small={!choices.length&&!zones}>
        <div class="line"><h2><Icon name={group.icon} size={21}/>{group.name}</h2><span class="origin">{!choices.length?(zones&&run.zones.length===5?(run.zoneSource==='fit'?'FIT':'Garmin'):'Sažetak'):together?'Svi grafovi':key==='distribution'?'Raspodjela':signals[key].origin}</span></div>
        <div class="content">
          <div class="facts">
            <dl>{#each facts[group.id] as [k,v]}{#if v!=='—'}<div><dt>{k}</dt><dd>{v}</dd></div>{/if}{/each}</dl>
            {#if group.id==='uvjeti'&&haveWind}
              <button type="button" class="jump" onclick={()=>chooseMode('wind')}>Vjetar po kilometrima <Icon name="right" size={16}/></button>
            {/if}
            {#if group.id==='uvjeti'&&!choices.length}<p class="guide">{weather?.readings?'Procjena Open-Meteo za područje trčanja.':'Sažetak vremenskih uvjeta iz arhive.'}</p>{/if}
          </div>
          {#if choices.length||zones}
            <div class="detail-charts">
              {#if !together&&choices.length>1}
                <div class="tabs" role="group" aria-label={group.name}>
                  {#each choices as metric}
                    <button aria-pressed={key===metric} style:--tone={signals[metric]?.accent??group.accent} onclick={()=>chosen[group.id]=metric}>{metric==='distribution'?'Raspodjela':signals[metric].title}</button>
                  {/each}
                </div>
              {/if}
              {#if zones}
                <h3>Raspodjela zona pulsa</h3>
                {#if run.zones.length===5}
                  <Distribution {model} metric="hr"/>
                {:else}
                  <p class="guide unavailable-zones" role="status">Udio vremena u zonama Z1–Z5 još nije dostupan.
                    {#if !run.bins.length}
                      Čekamo Garminove zone ili FIT zapis pulsa. Prosjeci dionica nisu dovoljni za izračun.
                    {:else if !model.thresholds.hr}
                      Za izračun iz FIT zapisa nedostaju pragovi zona pulsa u profilu.
                    {:else}
                      Nema potvrđenih vremena iz Garmina ni dovoljno potpunog FIT zapisa pulsa.
                    {/if}
                  </p>
                {/if}
              {/if}
              {#each (together?choices:key?[key]:[]) as metric}
                {#if metric==='distribution'&&distribution}
                  {#if together}<h3>Raspodjela</h3>{/if}
                  <Distribution {model} metric={distribution} {range}/>
                {:else}
                  {#if together}<h3 style:color={signals[metric].accent}>{signals[metric].title} · {signals[metric].origin}</h3>{/if}
                  <Graph keys={[metric]} {...graphProps} scatter={group.id==='dinamika'||metric==='head'} bands={false}/>
                {/if}
              {/each}
              {#if group.id==='uvjeti'&&archivedWind}
                <p class="guide">Arhivirani čeoni vjetar po punom kilometru. Plus (+) označava vjetar u prsa, a minus (−) vjetar u leđa.</p>
              {:else if note[group.id]}<p class="guide">{note[group.id]}</p>{/if}
            </div>
          {/if}
        </div>
      </article>
    {/each}
  </div>
  {/if}
</div>

<style>
  .unavailable-zones{padding-bottom:14px}
  .summary-actions,.range-bar{display:flex;align-items:center;gap:4px 16px;flex-wrap:wrap;margin:7px 0 12px}
  .summary-actions button,.range-bar button{min-height:40px;font-size:13px;font-weight:600;color:var(--accent);line-height:1.35}
  .overview-tools,.shortcuts{display:flex;align-items:center;gap:4px;flex-wrap:wrap}
  .overview-tools{justify-content:space-between;margin:4px 0 11px;gap:0 10px}
  .overview-tools button{border-radius:10px;min-height:44px;font-size:13px;font-weight:600;line-height:1.3}
  .shortcuts button{background:var(--ui-panel);border:1px solid var(--ui-edge);padding:0 14px}
  .overview-tools .more{color:var(--ui-action)}
  .shortcuts button:hover{background:var(--ui-raised)}
  .overview-tools .more[aria-expanded=true] :global(svg){transform:rotate(-90deg)}
  .overview-tools .more[aria-expanded=false] :global(svg){transform:rotate(90deg)}
  :global(#run-analysis-panel .new-insights) .summary-actions button.quick-review{
    position:static;margin:0;padding:0 12px;background:var(--ui-panel);border:1px solid var(--ui-edge);border-radius:10px;
    color:var(--ui-action);flex-wrap:wrap;gap:4px 8px
  }
  .summary-actions .quick-review :is(strong,span){color:var(--text);font-weight:550}
  .summary-actions button:hover,.range-bar button:hover{color:var(--ui-ink)}
  .range-bar{background:var(--ui-raised);border:1px solid var(--ui-edge);border-radius:var(--studio-ui-radius-card);padding:3px 14px;justify-content:space-between}
  .lead.solo{grid-template-columns:100%}
  .detail-body .view-options,.detail-body .lap-modes{margin:4px 0 14px;display:flex;flex-wrap:wrap;gap:0 14px;align-items:flex-end}
  .archived-wind{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,235px),1fr));gap:0 20px;list-style:none;padding:0;margin:12px 0 0;scroll-margin-block-start:var(--analysis-offset,150px)}
  .archived-wind li{display:flex;flex-wrap:wrap;justify-content:space-between;gap:6px;border-bottom:1px solid var(--ui-edge);font-size:14px;padding-block:10px}
  .archived-wind b{color:var(--muted)}
  .archived-wind:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
  .view-options .jump,.group .jump{min-height:44px}
  .view-options .jump{margin-left:auto}
  .detail-body .group:only-child{grid-column:span 2}
  .detail-body .group:only-child .facts{border-top:none}
  .detail-body #tijek{scroll-margin-block-start:var(--analysis-offset,150px)}
  @media(max-width:680px){
    .summary-actions{gap:4px 12px;justify-content:space-between}
    .summary-actions button,.range-bar button{font-size:var(--studio-axis);min-height:44px}
    .shortcuts button{padding:0 8px;gap:4px}
    .range-bar{gap:0 10px}
  }
  @media(max-width:370px){.shortcuts button :global(svg){display:none}}
  .map-card{container-type:inline-size}
  .map-bar,.key-title,.mode-group{display:flex;align-items:center}
  .map-bar,.key-title{justify-content:space-between;gap:6px;flex-wrap:wrap}
  .map-bar{margin:0 0 10px}
  .mode-group{border-radius:10px;background:var(--ui-panel);padding:3px;box-shadow:inset 0 0 0 1px var(--ui-edge)}
  .mode-group button{font-size:13px;font-weight:600;min-height:33px;padding:0 12px;color:var(--ui-soft);border-radius:var(--studio-ui-radius-control);line-height:1.2}
  .mode-group button:disabled{color:var(--ui-soft);text-decoration:line-through}
  .mode-group button:hover:enabled{color:var(--ui-ink);background:var(--ui-raised)}
  .mode-group button[aria-pressed=true]{color:var(--ui-bg);background:var(--ui-teal)}
  .scheme button{padding:0;width:36px}
  .scheme svg{width:17px;height:17px;fill:none;stroke:currentColor;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}
  .map-space{border-radius:11px;overflow:hidden;border:1px solid var(--ui-edge)}
  .intensity-legend{font-size:13px;padding:12px 4px 10px;border-bottom:1px solid var(--ui-edge);color:var(--ui-soft)}
  .key-title strong{color:var(--ui-ink)}
  .swatches{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:3px;font-size:var(--studio-label);margin:9px 0}
  .swatches span{display:flex;flex-direction:column;align-items:center;text-align:center;gap:4px;line-height:1.35;color:var(--ui-soft)}
  .swatches i{width:100%;height:6px;box-shadow:inset 0 0 0 1px var(--ui-wash);border-radius:var(--studio-ui-radius-line)}
  .swatches .matched{color:var(--ui-ink);font-weight:650}
  .swatches .matched i{outline:1.5px solid var(--ui-ink);outline-offset:1px}
  .map-source{font-size:var(--studio-label);line-height:1.45}
  .map-source span{display:inline-flex;align-items:center;gap:5px;margin-left:5px}
  .map-source i{width:20px;border-top:4px dashed}
  @container (max-width:405px){
    .mode-group button{font-size:var(--studio-label);padding:0 7px;min-height:35px}
    .scheme button{width:31px}
    .swatches{font-size:var(--studio-label)}
    .intensity-legend{padding-inline:0}
  }
  @container (max-width:310px){
    .mode-group:not(.scheme){flex:1}
    .mode-group button{padding:0 4px;flex:1}
    .scheme button{width:28px}
  }
</style>
