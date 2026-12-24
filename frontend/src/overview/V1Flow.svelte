<script lang="ts">
  import {collect,withLocal,type LocalDay} from './battery133';
  import {scopeOf,vaultReset} from './vault132';
  import {batteryComparison,batteryBand,coverageLabel} from './personal13';
  import {hhmm,sleepTimes} from './signalsV1';
  import {onMount,tick} from 'svelte';
  import {overviewTraining,overviewRunHref,openOverviewAnalysis,openOverviewActivity,type OverviewWorkout} from '../lib/overviewTraining';
  import {overviewHealth} from '../lib/overviewHealth';
  import {checkIn,fmt,type Snapshot} from './day';
  import Mark from './Mark.svelte';
  import {dayClock,eventFraction,metadata,near,nearest,plot,series,sliderKeys,streams,type Series,type Stream} from './signalsV1';
  import {around,closestEventSample,eventRows,groups,type FlowEntry} from './signalsV1Events';

  let {s}:{s:Snapshot}=$props();
  const day=$derived(s.payload.date);
  const clock=$derived(dayClock(day));
  let relative=$state(false);
  const wake=$derived(s.payload.sources?.sleep?.freshness==='stale'?undefined:sleepTimes(s,clock)?.end);
  const origin=$derived(relative?wake:undefined);
  let local=$state.raw<LocalDay[]>([]);
  let noStorage=$state(false);
  $effect(()=>{
    const snapshot=s;
    let live=true;
    local=[];noStorage=false;
    if(!$vaultReset&&scopeOf(snapshot)){
      const handle=setTimeout(()=>void collect(snapshot,()=>live).then(days=>{if(live)local=days}).catch(()=>{if(live)noStorage=true}),400);
      return ()=>{live=false;clearTimeout(handle)};
    }
  });
  const comparisonData=$derived(withLocal(s,local));
  const band=$derived(batteryBand(comparisonData,clock,origin));
  const training=$derived(overviewTraining(s.payload,s.today));
  const health=$derived(overviewHealth(day,s.payload,null,s.today));
  const entries=$derived(eventRows(s,clock,health,training.activities,$checkIn?.date===day?$checkIn.events??[]:[]));
  const sports=$derived(entries.filter(e=>!!e.workout));
  const bands=$derived(groups.map((group,i)=>({...group,i,events:entries.filter(e=>e.group===i&&e.start!=null)})).filter(b=>b.events.length));
  const filters=[['Sve',-1],['Aktivnosti',1],['Odmor',0],['Dnevnik',2],['Unosi',3]] as const;
  let filter=$state(-1);
  const availableFilters=$derived(filters.filter(([,v])=>v===-1||entries.some(e=>e.group===v)));
  const activeFilter=$derived(availableFilters.length>2 && availableFilters.some(([,v])=>v===filter)?filter:-1);
  const ticks=$derived([0,...['06:00','12:00','18:00'].map(k=>clock.position(clock.at(k)!)),1]);
  const guides=$derived('M0 0H1000M0 50H1000M0 100H1000'+ticks.slice(1,-1).map(v=>'M'+1000*v+' 0V100').join(''));
  const traces=$derived(streams.map(k=>{
    const data=series(s,clock,k);
    const max=k==='hr'?Math.max(180,...data.observed.map(p=>Math.ceil(p.v/20)*20)):100;
    const y=(v:number)=>100-100*v/max;
    return {...data,max,y,label:k==='hr'?'Puls':metadata[k].label,
      color:k==='bb'?'#c7b5ff':metadata[k].color,
      path:plot(data.points,t=>1000*clock.position(t),y,data.gap)};
  }));
  const valid=$derived(traces.filter(d=>d.observed.length>0));
  const timeline=$derived([...new Set(valid.flatMap(d=>d.observed.map(p=>p.t)))].sort((a,b)=>a-b).map(t=>({t,v:null})));
  const hasMissing=$derived(valid.some(x=>x.gaps||x.partial));
  const stale=$derived(valid.filter(x=>x.stale).map(x=>x.label));
  let chosen=$state<Stream[]>([]),cursor=$state<number|null>(null),selected=$state('');
  let markers=$state(false),hidden=$state<number[]>([]);
  let detail=$state<HTMLDivElement>();
  const visible=$derived(valid.some(d=>chosen.includes(d.key))?valid.filter(d=>chosen.includes(d.key)):valid.slice(0,1));
  const active=$derived(entries.find(e=>e.id===selected));
  const comparisons=$derived(active?around(timeline,active):[]);
  const stamp=$derived(active?closestEventSample(timeline,active.time):null);
  // Sources finish at different times. Until the user picks a shared instant,
  // each lane shows its last measured point. Keyboard navigation starts in the first visible lane.
  const anchor=$derived(cursor??visible[0]?.latest?.t);
  const index=$derived(anchor==null?-1:nearest(timeline,anchor));
  const current=$derived(timeline[index]?.t??null);
  const comparison=$derived.by(()=>{
    const observed=sample(traces[0]);
    if(!observed||traces[0].stale)return null;
    const time=hhmm(observed.t);
    if(origin==null&&clock.at(time)==null)return null;
    return batteryComparison(comparisonData,time,origin==null?undefined:(observed.t-origin)/60000);
  });
  const at=$derived(comparison?.ref);
  const moments=$derived.by(()=>{
    const list:{t:number;title:string;latest?:boolean}[]=wake?[{t:wake,title:'Buđenje'}]:[];
    for(const e of sports){
      if(e.start!=null)list.push({t:e.start,title:e.title+' · početak'});
      if(e.end!=null&&e.end<clock.end)list.push({t:e.end,title:e.title+' · kraj'});
    }
    const last=timeline.at(-1);
    if(last)list.push({t:last.t,title:'Zadnji uzorak',latest:true});
    return list.sort((a,b)=>a.t-b.t)
  });
  const offset=(stamp:number,t:number)=>{
    const diff=Math.round((stamp-t)/60000);
    return readTime(stamp)+' · '+(stamp===t?'točno':diff===0?'< 1 min':(diff>0?'+':'')+diff+' min')
  };
  $effect(()=>{if(selected&&!active){reset();removed=true}});
  let removed=$state(false);
  const morning=$derived(wake?traces[0].observed.filter(p=>Math.abs(p.t-wake!)<=600000).sort((a,b)=>Math.abs(a.t-wake!)-Math.abs(b.t-wake!))[0]:null);
  const separateTimes=$derived(cursor==null&&valid.some(d=>d.latest?.t!==current));
  function sample(d:Series){return cursor==null?d.latest:near(d,current)}
  const ariaText=$derived(current==null?'Nema mjerenja':(separateTimes?'Zadnja mjerenja':clock.label(current))+' · '+valid.map(d=>{
    const p=sample(d);
    return d.label+' '+(p?fmt(p.v,' '+metadata[d.key].unit)+' u '+clock.label(p.t):'nema mjerenja');
  }).join(' · '));

  function readTime(at:number|null){return at==null?'—':clock.label(at)}
  function reset(){cursor=null;selected=''}
  function showMetric(k:Stream,ensure=false) {
    const keys=visible.map(d=>d.key);
    if(!keys.includes(k))chosen=[...keys,k];
    else if(!ensure&&keys.length>1)chosen=keys.filter(key=>key!==k);
  }
  async function pick(e:FlowEntry,fromList=false,ensure=false) {
    if(selected===e.id&&!ensure){reset();return}
    removed=false;selected=e.id;
    cursor=closestEventSample(timeline,e.time);
    if(cursor==null&&e.workout)cursor=around(timeline,e)[1]?.at??null;
    if(filter!==e.group)filter=-1;
    if(fromList){
      await tick();
      if(detail?.isConnected)detail.scrollIntoView({block:'center'});
    }
  }
  function pointer(e:PointerEvent&{currentTarget:HTMLDivElement}){
    if(e.type==='pointerdown'){
      if(e.button!==0)return;
      e.currentTarget.focus({preventScroll:true});
      const next=clock.start+eventFraction(e)*(clock.end-clock.start);
      if(cursor!=null&&timeline.length&&nearest(timeline,next)===nearest(timeline,cursor)){reset();return}
      e.currentTarget.setPointerCapture(e.pointerId);
    }else if(!e.currentTarget.hasPointerCapture(e.pointerId))return;
    cursor=clock.start+eventFraction(e)*(clock.end-clock.start);
  }
  onMount(()=>{
    function jump(e:Event) {
      const d=(e as CustomEvent).detail;
      if(d?.key!=='tijek'||(d.date&&d.date!==day))return;
      if(d.activityId) {
        const match=sports.find(entry=>entry.workout?.id===String(d.activityId));
        if(match)void pick(match,false,true);
      }else if(d.metric) {
        const trace=valid.find(t=>t.key===d.metric);
        if(trace){reset();showMetric(trace.key,true);cursor=trace.latest?.t??null}
      }
    }
    window.addEventListener('overview:jump',jump);
    return ()=>window.removeEventListener('overview:jump',jump);
  });
</script>

{#snippet destination(w:OverviewWorkout)}
  {#if w.canAnalyse}
    <a class="fl-analysis" href={overviewRunHref(w)} data-ana={w.id} onclick={()=>openOverviewAnalysis(w)}>Analiza trčanja <Mark name="arrow" size={15}/></a>
  {/if}
  {#if w.id}
    <a class="fl-analysis" href="#activity-details" data-activity={w.id} onclick={()=>openOverviewActivity(w)}>Detalji aktivnosti <Mark name="arrow" size={15}/></a>
  {/if}
{/snippet}

<div class="flow">
  <div class="fl-title">
    <h2>Tijek dana</h2>

  </div>
  {#if timeline.length}
    <div class="fl-switch" role="group" aria-label="Pokazatelji na grafu">
      {#each traces as d (d.key)}
        {@const point=sample(d)}
        <button class="fl-metric" style:--fl-color={d.color} data-metric={d.key} aria-pressed={visible.includes(d)}
          disabled={!d.observed.length} onclick={()=>showMetric(d.key)}>
          <span><Mark name={metadata[d.key].icon} size={16}/>{d.label}</span>
          <strong>{point?fmt(point.v):'—'} <small>{metadata[d.key].unit}</small></strong>
          {#if point}<small>u {readTime(point.t)}</small>
          {:else if !point&&d.latest}<small>Zadnje u {readTime(d.latest.t)}</small>{/if}
        </button>
      {/each}
    </div>
    <div class="fl-board">
      <div class="fl-plot" class:fl-single={visible.length===1} role="slider" tabindex="0"
        aria-label="Mjerenja tijekom dana" aria-valuemin={1} aria-valuemax={timeline.length} aria-valuenow={index+1} aria-valuetext={ariaText}
        onpointerdown={pointer} onpointermove={pointer}
        aria-keyshortcuts="Escape" title="Escape vraća prikaz na zadnja mjerenja" onkeydown={e=>{if(e.key==='Escape'){e.preventDefault();reset();return}const i=sliderKeys(e,index,timeline.length,4);if(i!=null)cursor=timeline[i].t}}>
        {#each visible as d (d.key)}
          {@const point=sample(d)}
          {@const lineAt=cursor==null?point?.t:current}
          <div class="fl-lane" data-lane={d.key} style:--fl-color={d.color} aria-hidden="true">
            <span class="fl-scale">{d.max}</span><span class="fl-scale">0</span>
            {#if visible.length>1}<span class="fl-name">{d.label}</span>{/if}
            <svg viewBox="0 0 1000 100" preserveAspectRatio="none">
              <defs>
                <linearGradient id={'fl-fill-'+d.key} x1="0" x2="0" y1="0" y2="1">
                  <stop stop-color={d.color} stop-opacity=".26"/><stop offset="1" stop-color={d.color} stop-opacity=".01"/>
                </linearGradient>
              </defs>
              <path d={guides} fill="none" stroke="var(--fl-rule)" stroke-dasharray="3 4" vector-effect="non-scaling-stroke"/>
              {#if d.key==='bb'&&band.line}
                <path d={band.area} fill="#b9a4ff" opacity=".19"/>
                {#each band.dots as dot}
                  <path d={'M'+dot.x+' '+dot.high+'V'+dot.low} stroke="#ded3ff" opacity=".58" stroke-width="2" vector-effect="non-scaling-stroke"/>
                  <path d={'M'+dot.x+' '+dot.y+'h.01'} stroke="#ded3ff" stroke-width="5" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
                {/each}
                <path d={band.line} stroke="#ded3ff" stroke-dasharray="5 5" vector-effect="non-scaling-stroke" fill="none"/>
              {/if}
              <path d={d.path.fill} fill={'url(#fl-fill-'+d.key+')'}/>
              <path d={d.path.line} fill="none" stroke="currentColor" stroke-width="2.4" vector-effect="non-scaling-stroke"/>
              {#each d.path.isolated as pt}
                <path d={'M'+pt.x+' '+pt.y+'h.01'} stroke-linecap="round" stroke="currentColor" stroke-width="5" vector-effect="non-scaling-stroke"/>
              {/each}
            </svg>
            {#each sports as e (e.id)}
              {#if e.start!=null&&e.end!=null}
                <i class="fl-span" class:fl-on={active?.id===e.id} style:left={clock.position(e.start)*100+'%'} style:width={(clock.position(e.end)-clock.position(e.start))*100+'%'}></i>
              {/if}
            {/each}
            {#if lineAt!=null}<i class="fl-cross" style:left={clock.position(lineAt)*100+'%'}></i>{/if}
            {#if point}<i class="fl-dot" style:left={clock.position(point.t)*100+'%'} style:top={d.y(point.v)+'%'}></i>{/if}
          </div>
        {/each}
      </div>
      <div class="fl-times" aria-hidden="true">{#each ticks as pos,i}<span style:left={pos*100+'%'}>{String(i*6).padStart(2,'0')} h</span>{/each}</div>
      {#if markers}
        <div class="fl-bands">
          {#each bands.filter(b=>!hidden.includes(b.i)) as b (b.i)}
            <div class="fl-band" style:--band={b.color}>
              <Mark name={b.icon} size={15}/>
              {#each b.events as e (e.id)}
                {@const left=clock.position(e.start!)}
                <button class="fl-mark" class:picked={active?.id===e.id} title={readTime(e.time)+' · '+e.title}
                  style:left={left*100+'%'} style:width={(e.end?clock.position(e.end)-left:0)*100+'%'}
                  aria-label={readTime(e.time)+' · '+e.title} aria-pressed={active?.id===e.id} onclick={()=>{filter=-1;void pick(e)}}></button>
              {/each}
            </div>
          {/each}
        </div>
      {/if}
    </div>
      {#if visible.some(d=>d.key==='bb')}
        {@const point=sample(traces[0])}
        <div class="moments" role="group" aria-label="Usporedba energije">
          <button data-basis="clock" aria-pressed={origin==null} onclick={()=>relative=false}>Prema satu</button>
          <button data-basis="wake" aria-pressed={origin!=null} disabled={!wake} onclick={()=>relative=true}>Od buđenja</button>
        </div>
        <p class="v1-note" aria-live="polite">
          {#if s.payload.sources?.bodyBatteryIntraday?.ok===false&&!s.payload.continuation&&!s.payload.continuationDeferred&&traces[0].observed.length&&traces[0].origin==='bodyBattery'}
            <span data-battery-fallback>Detaljna mjerenja nisu dostupna. Prikazani su uzorci iz Garminova dnevnog izvještaja. </span>
          {/if}
          {#if traces[0].gaps}<span data-battery-density>{traces[0].observed.length} uzoraka · razmaci bez mjerenja ostaju prazni. </span>{/if}
          {#if noStorage}Lokalna dopuna usporedbe nije dostupna. {/if}
          {#if comparisonData!==s&&local.some(d=>d.date<day)}Usporedba uključuje i spremljene uzorke s ovog uređaja. {/if}
          {#if !wake}Vrijeme buđenja nije potvrđeno.{/if}
          {#if band.line}Točke · osobni medijan. Raspon P20–P80 · {origin==null?'prema satu':'prema vremenu od buđenja'} (±10 min).{/if}
          {#if at}Medijan {fmt(at.median,'',1)} · raspon {fmt(at.low,'',1)}–{fmt(at.high,'',1)} · {coverageLabel(at.days)} ({at.days}/28).
          {:else if point&&origin!=null&&point.t<origin}Odabrani uzorak prethodi buđenju.
          {:else if comparison}Nedovoljno mjerenja za usporedbu · {comparison.count}/28 dana, potrebno 7.
          {:else}Nema potvrđenog uzorka za usporedbu.{/if}
          {#if point&&morning&&wake!=null&&point.t>=wake&&point.t>=morning.t}Od buđenja ({hhmm(morning.t)}) · {point.v>morning.v?'+':''}{fmt(point.v-morning.v)}.{/if}
        </p>
      {/if}
      <div class="moments" role="group" aria-label="Vrijeme događaja">
        {#each moments as event}
          {@const stamp=closestEventSample(timeline,event.t)}
          <button disabled={stamp==null} onclick={()=>{if(event.latest)reset();else{cursor=stamp;selected=''}}}>
            {event.title} · {readTime(event.t)}
            <small>{stamp==null?'Bez uzorka ±15 min':offset(stamp,event.t)}</small>
          </button>
        {/each}
      </div>
    {#if markers}
      <div class="fl-legend">
        {#each bands as b (b.i)}
          <button data-track={b.i} style:--band={b.color} aria-pressed={!hidden.includes(b.i)}
            onclick={()=>hidden=hidden.includes(b.i)?hidden.filter(x=>x!==b.i):[...hidden,b.i]}>
            <i></i>{b.label}
          </button>
        {/each}
      </div>
    {/if}
    {#if hasMissing}<p class="fl-note">Nedostaju pojedina mjerenja. Prekidi su ostavljeni prazni.</p>{/if}
    {#if stale.length}<p class="fl-note">Stariji zapis · {stale.join(', ')}</p>{/if}
  {:else}
    <p class="fl-note">{day>s.today?'Mjerenja će biti dostupna nakon sinkronizacije.':'Za ovaj dan nema mjerenja s vremenom.'}</p>
  {/if}
  {#if removed}<p class="fl-note" role="status">Odabrani događaj više nije dostupan. Prikazano je zadnje mjerenje.</p>{/if}
  <div class="fl-toggles">
    <div class="fl-shortcuts">
      {#each sports as e (e.id)}
        <button data-action={e.id} data-activity-id={e.workout?.id} aria-pressed={active?.id===e.id} onclick={()=>pick(e)}>
          <Mark name={e.icon} size={16}/>{readTime(e.time)} · {e.title}
        </button>
      {/each}
    </div>
    {#if timeline.length&&bands.length}
      <button aria-expanded={markers} onclick={()=>markers=!markers}>Oznake događaja <Mark name="down" size={15}/></button>
    {/if}
  </div>
  {#if active}
    <div class="fl-context" bind:this={detail}>
      <div class="fl-title">
        <b>{active.title}</b><button class="fl-dismiss" aria-label="Zatvori detalje događaja" onclick={reset}><Mark name="close"/></button>
      </div>
      {#if active.id!=='sleep'||active.time==null}<small>{active.time==null?'Vrijeme nije zabilježeno':readTime(active.time)}{active.end&&active.end<clock.end?' – '+readTime(active.end):''}</small>{/if}
      {#if active.description}<p>{active.description}</p>{/if}
      {#if comparisons.some(c=>c.at!=null)}
        <div class="fl-compare">
          <span>Uzorak</span>
          {#each comparisons as c}
            <button data-point={c.at} disabled={c.at==null} aria-pressed={c.at!=null&&current===c.at}
              onclick={()=>cursor=c.at}>{c.label}<small>{readTime(c.at)}</small></button>
          {/each}
          {#each valid as d (d.key)}
            <span style:color={d.color}>{d.label}<small>{metadata[d.key].unit}</small></span>
            {#each comparisons as c}
              {@const p=near(d,c.at,c.from,c.to)}
              <b>{p?fmt(p.v):'—'}{#if p&&p.t!==c.at}<small>{readTime(p.t)}</small>{/if}</b>
            {/each}
          {/each}
        </div>
        <small>Mjerenja najbliža početku i kraju unutar 30 min te sredini aktivnosti. Crtica označava da mjerenja nema.</small>
      {:else if stamp!=null}
        <button class="fl-reset" onclick={()=>cursor=stamp}>Najbliže mjerenje · {readTime(stamp)}</button>
        <div class="fl-readings">
          {#each valid as d (d.key)}
            {@const point=near(d,stamp)}
            <span style:color={d.color}>{d.label} {point?fmt(point.v,' '+metadata[d.key].unit):'—'}
              {#if point&&point.t!==stamp}<small>u {readTime(point.t)}</small>{/if}
            </span>
          {/each}
        </div>
      {:else if active.time!=null}
        <small>Nema mjerenja u blizini događaja.</small>
      {/if}
      {#if active.workout}{@render destination(active.workout)}{/if}
    </div>
  {/if}
  {#if entries.length}
    {#if availableFilters.length>2}
    <div class="fl-filters" role="group" aria-label="Filtriraj događaje">
      {#each availableFilters as [name,value]}
        <button aria-pressed={activeFilter===value}
          onclick={()=>{filter=value;if(active&&value!==-1&&active.group!==value)reset()}}>{name}</button>
      {/each}
    </div>
    {/if}
    <div class="fl-list">
      {#each entries.filter(e=>activeFilter===-1||activeFilter===e.group) as e (e.id)}
        <div class="fl-item" style:--fl-color={groups[e.group].color}>
          <button class="fl-event" data-action={e.id} aria-pressed={active?.id===e.id} onclick={()=>pick(e,true)}>
            <time>{readTime(e.time)}</time><i><Mark name={e.icon} size={16}/></i>
            <span><b>{e.title}</b>{#if e.description}<small>{e.description}</small>{/if}</span>
            <Mark name="right" size={15}/>
          </button>
          {#if e.workout}<div class="fl-actions">{@render destination(e.workout)}</div>{/if}
        </div>
      {/each}
    </div>
  {:else if timeline.length}
    <p class="fl-note">Nema zabilježenih događaja.</p>
  {/if}
</div>
<style>
  .moments{display:flex;flex-wrap:wrap;gap:6px;margin-block:10px}
  .moments button{border:1px solid var(--divider);border-radius:10px;padding:8px;max-width:100%;font-size:13px;text-align:left;overflow-wrap:anywhere}
  .moments small{display:block;color:var(--muted)}

.flow{container-type:inline-size;font-variant-numeric:tabular-nums;overflow-wrap:anywhere;--fl-rule:#384556}
.fl-title,.fl-shortcuts,.fl-filters,.fl-analysis,.fl-reset,.fl-metric span,.fl-shortcuts button{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
.fl-title{justify-content:space-between;gap:2px 6px}
.fl-title h2{margin:0}
.moments button[data-basis][aria-pressed=true]{color:var(--mint);border-color:var(--mint)}
:where(.flow button){cursor:pointer;line-height:1.35;text-align:inherit;background:none;border:none;padding:0}
.flow>.fl-title{padding-right:40px}
.flow a{text-decoration:none}
.flow .fl-metric>small{font-size:11px;color:var(--muted)}
.flow .fl-reset{display:flex;align-items:center}
.flow button:disabled{opacity:.48;cursor:default}
.flow button:enabled:hover{filter:brightness(1.15)}
.flow button:focus-visible,.fl-plot:focus-visible{outline:2px solid #8cebce;outline-offset:3px}
.flow button.fl-reset{min-height:36px;font-size:13px;font-weight:580;color:var(--purple);padding:4px 0}
.fl-switch{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;margin:12px 0 17px}
.flow button.fl-metric{display:flex;flex-direction:column;justify-content:center;align-items:start;gap:4px;background:#ffffff03;border:1px solid var(--fl-rule);color:var(--muted);padding:10px 13px;border-radius:12px;text-align:left}
.flow .fl-metric[aria-pressed=true]{background:color-mix(in srgb,var(--fl-color) 9%,transparent);border-color:color-mix(in srgb,var(--fl-color) 67%,transparent);color:var(--fl-color)}
.fl-metric span{font-size:13px;font-weight:580;gap:6px;flex-wrap:nowrap}
.fl-metric span :global(svg){color:var(--fl-color);flex:none}
.fl-metric strong{font-size:clamp(23px,4.4cqw,29px);line-height:1.15;font-weight:670;letter-spacing:-.04em}
.fl-metric strong small{font-size:12px;font-weight:500;letter-spacing:normal;color:var(--muted)}
.fl-board{margin:0 6px 12px 31px}
.fl-plot{position:relative;cursor:crosshair;touch-action:pan-y;user-select:none;outline-offset:5px;border-radius:4px}
.fl-lane{height:80px;color:var(--fl-color);position:relative}
.fl-single .fl-lane{height:clamp(110px,22cqw,150px)}
.fl-lane+.fl-lane{margin-top:27px}
.fl-lane:not(.fl-single *){margin-top:25px}
.fl-lane svg{display:block;width:100%;height:100%;overflow:visible}
.fl-name{position:absolute;bottom:calc(100% + 3px);left:0;line-height:1.25;font-size:12px}
.fl-scale{position:absolute;right:calc(100% + 9px);font-size:11px;color:var(--muted);line-height:1}
.fl-scale:first-child{top:-3px}
.fl-scale:nth-child(2){bottom:-3px}
.fl-cross,.fl-span{position:absolute;inset-block:0;pointer-events:none}
.fl-cross{width:1px;background:currentColor}
.fl-span{background:#83e5bd0e;border-inline:1px dashed #88efc551}
.fl-span.fl-on{background:#83e5bd21;border-color:#88efc5bb}
.fl-dot{position:absolute;pointer-events:none;transform:translate(-50%,-50%);border-radius:100%;width:11px;height:11px;background:#142539;border:3px solid currentColor;box-shadow:0 0 0 5px color-mix(in srgb,currentColor 14%,transparent)}
.fl-times{position:relative;height:27px;color:var(--muted);font-size:12px}
.fl-times span{position:absolute;top:8px;transform:translateX(-50%);white-space:nowrap}
.fl-times span:first-child{transform:none}
.fl-times span:last-child{transform:translateX(-100%)}
.flow .fl-note,.fl-context p{margin:6px 0 12px;color:#c5d3dc;font-size:14px;line-height:1.5}
.fl-shortcuts:empty{display:none}
.fl-shortcuts button,.fl-filters button,.fl-compare button{border:1px solid var(--fl-rule);border-radius:10px;justify-content:center;padding:7px 12px;min-height:40px;font-size:13px;color:#c9d6e1;background:#ffffff03;font-weight:580}
.fl-shortcuts button[aria-pressed=true],.fl-filters button[aria-pressed=true],.fl-compare button[aria-pressed=true]{color:#e6dcff;border-color:#9583c7;background:#8b6ddb25}
.fl-filters{margin-top:16px;border-top:1px solid var(--fl-rule);padding-top:16px;gap:6px}
.fl-filters button{border-color:transparent;background:none}
.fl-filters button:not(:disabled):hover,.fl-shortcuts button:hover,.fl-compare button:hover{background:#ffffff0b}
.fl-list{margin-top:6px}
.fl-item{position:relative;padding-block:6px}
.flow .fl-event{position:relative;width:100%;border:0;display:grid;grid-template-columns:46px 32px minmax(0,1fr) 16px;gap:10px;text-align:left;padding:8px 0;align-items:center;color:#edf4f6;min-height:52px}
.fl-event>:global(svg){color:var(--muted)}
.fl-event[aria-pressed=true] b,.fl-event:hover b,.fl-event time{color:var(--fl-color)}
.fl-event time{font-weight:550;font-size:13px}
.fl-event i{position:relative;display:grid;place-items:center;width:32px;height:32px;border-radius:50%;border:1px solid color-mix(in srgb,var(--fl-color) 42%,transparent);color:var(--fl-color);background:#182637}
.fl-event b{font-size:15px;letter-spacing:-.01em;line-height:1.35;font-weight:620}
.fl-event small,.fl-context small{display:block;font-size:13px;color:var(--muted);line-height:1.45;font-weight:450;margin-top:3px}
.fl-item:before{content:'';position:absolute;left:72px;top:0;bottom:0;border-left:1px solid var(--fl-rule)}
.fl-item:not([hidden]):not(.fl-item:not([hidden])~.fl-item):before{top:29px}
.fl-item:not(:has(~.fl-item:not([hidden]))):before{bottom:auto;height:32px}
.fl-item:not([hidden]):not(.fl-item:not([hidden])~.fl-item):not(:has(~.fl-item:not([hidden]))):before{display:none}
.flow .fl-analysis{min-height:39px;font-size:13px;gap:7px;font-weight:630;justify-content:center;color:#d9cfff;padding:6px 10px;background:#987eee15;border-radius:9px}
.fl-actions{display:flex;flex-wrap:wrap;gap:4px;margin-left:98px}
.fl-actions .fl-analysis{flex:1 1 auto}
.fl-context{margin-top:14px;padding:12px 16px;border:1px solid #464565;border-radius:14px;background:#161e32}
.fl-context .fl-title{flex-wrap:nowrap;gap:6px}
.fl-context .fl-title b{font-size:16px;letter-spacing:-.025em}
.flow .fl-dismiss{color:#c6cddd;display:grid;place-items:center;padding:0;width:36px;height:36px;flex:none}
.fl-context .fl-analysis{margin-top:10px}
.fl-readings{display:flex;flex-wrap:wrap;gap:6px 12px;font-size:13px;font-weight:600}
.fl-context p{margin:1px 0 8px}
.fl-compare{display:grid;grid-template-columns:1.1fr repeat(3,minmax(0,1fr));gap:4px 6px;align-items:center;text-align:center;margin:15px 0 12px;font-size:14px}
.fl-compare span:nth-child(4n+1){text-align:left}
.fl-compare button{padding:5px 2px;width:100%;display:block}
.fl-compare b,.fl-compare span{padding:6px 0;font-weight:520}
.fl-compare small{font-size:12px}
@container(max-width:450px){
  .fl-switch{gap:5px}
  .flow button.fl-metric{padding:9px 7px}
  .fl-metric span{font-size:12px;gap:4px}
  .fl-metric strong small{font-size:11px}
  .fl-title h2{font-size:20px}
  .fl-filters{justify-content:space-between;gap:1px}
  .fl-filters button,.fl-shortcuts button{font-size:12px;padding:6px 7px;gap:4px}
  .fl-context{padding:8px 10px}
  .fl-compare{gap:3px;font-size:12px;grid-template-columns:1fr repeat(3,minmax(0,1fr))}
  .fl-compare button,.fl-compare small{font-size:11px}
  .flow .fl-event{grid-template-columns:38px 28px minmax(0,1fr) 12px;gap:7px}
  .fl-event i{width:28px;height:28px}
  .fl-event b{font-size:14px}
  .fl-event time,.fl-event small{font-size:12px}
  .fl-item:before{left:59px}
  .fl-actions{margin-left:80px}
}
@container(max-width:350px){
  .fl-metric span :global(svg),.fl-event>:global(svg),.fl-reset :global(svg){display:none}
  .fl-metric span{font-size:11px}
  .fl-metric strong{font-size:20px}
  .flow button.fl-reset{font-size:12px}
  .fl-shortcuts{gap:4px}
  .fl-filters button{padding-inline:6px}
  .flow .fl-event{grid-template-columns:37px 28px minmax(0,1fr)}
  .fl-context p,.fl-context small{font-size:12px}
  .fl-item .fl-analysis{font-size:12px}
}
.fl-scale{width:max-content;white-space:nowrap;overflow-wrap:normal}
.fl-bands{display:grid;gap:3px;margin-top:8px}
.fl-band{position:relative;width:100%;height:13px;border-radius:4px;background:#a2b9cb09}
.fl-band :global(svg){position:absolute;left:-24px;top:-1px;color:var(--band)}
.fl-mark{position:absolute;top:3px;border-radius:5px;height:7px;min-width:5px;background:var(--band);cursor:pointer}
.fl-mark.picked{outline:2px solid #fff;outline-offset:1px}
.fl-legend{display:flex;align-items:center;gap:5px;flex-wrap:wrap;margin:8px 0 6px}
.fl-legend button{display:inline-flex;align-items:center;gap:6px;min-height:32px;color:#90a2ad;font-size:12px;padding:3px 7px;border-radius:8px;border:1px solid #344655}
.fl-legend button[aria-pressed=true]{color:var(--band);border-color:color-mix(in srgb,var(--band) 30%,transparent);background:color-mix(in srgb,var(--band) 6%,transparent)}
.fl-legend button i{border-radius:50%;width:7px;height:7px;background:currentColor}
.fl-toggles{margin:0 0 8px;display:flex;justify-content:space-between;align-items:center;gap:5px;flex-wrap:wrap}
.fl-toggles>button{display:flex;align-items:center;gap:5px;color:#cfbeff;font-weight:600;min-height:38px;font-size:13px}
.fl-toggles>button[aria-expanded=true] :global(svg){transform:rotate(180deg)}
.fl-toggles .fl-shortcuts{margin-top:0}
.fl-legend:empty{display:none}
.fl-bands:empty{display:none}
</style>
