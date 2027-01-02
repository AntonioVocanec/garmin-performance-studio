<script lang="ts">
  import {dailyLevel,collect,withLocal,type LocalDay} from './battery133';
  import {scopeOf,vaultReset} from './vault132';
  import {trend,batteryAt,batteryComparison,coverageLabel} from './personal13';
  import {hhmm} from './signalsV1';
  import {onMount,tick} from 'svelte';
  import {analytics,healthHistory,type HealthHistory} from '../lib/analyticsApi';
  import {dateText,duration,fmt,shift,type Snapshot} from './day';
  import Mark from './Mark.svelte';
  import {
    archiveField,comparison,eventFraction,indicators,isArchive,isSignal,measureLabel,
    metadata,nearest,reference,sleepTimes,sleepDebt7,sliderKeys,type SignalKey
  } from './signalsV1';
  import {chart,dailyRows,seriesRows,spark} from './signalsV1History';

  import {observe} from './day13';
  import {sweatLoss} from './sweat';
  import type {Preference} from './presentation';
  let {s,metrics,days,detail,openLoss}:{s:Snapshot;metrics:string[];days:number;detail:Preference['detail'];openLoss:()=>void}=$props();
  const loss=$derived(sweatLoss(s.payload));
  const lossCaption=$derived.by(()=>{
    const delta=observe(s,model.values.bb).delta;
    const last=[...loss.entries].sort((a,b)=>a.time.localeCompare(b.time)).at(-1);
    return ['Ukupno · '+loss.label,loss.count?loss.covered+'/'+loss.count+' aktivnosti':loss.status,delta==null?'Nema usporedbe':(delta>0?'+':'')+fmt(delta,' ml'),last?last.name+' · '+fmt(last.ml,' ml'):'Nema aktivnosti'][detail.loss]
  });
  const day=$derived(s.payload.date);
  const model=$derived(indicators(s));
  const summaryLevel=$derived(dailyLevel(s));
  const debt=$derived(sleepDebt7(s));
  const times=$derived(sleepTimes(s,model.clock));
  const phases=$derived([
    ['Duboki',model.h.deepSeconds],['REM',model.h.remSeconds],['Lagani',model.h.lightSeconds]
  ] as const);
  const cards=$derived(metrics.filter(isSignal).map(k=>{
    const v=model.values[k];
    const ref=reference(s,k);
    const trace=k==='bb'||k==='hr'?model.traces[k]:null;
    const dots=k==='stress'?[]:trace?.points??(isArchive(k)?dailyRows(s,k,7,v,null):[]);
    const more=metadata[k];
    const target=s.movement?.stepGoal;
    const high=trace?.observed.length?Math.max(...trace.observed.map(p=>p.v)):null;
    let caption=k==='sleep'?model.h.sleepScore==null?'Nema ocjene':'Ocjena '+fmt(model.h.sleepScore,' / 100'):
      k==='steps'?target?'Cilj '+fmt(target):'Bez cilja':
      trace?trace.latest?'Zadnje mjerenje · '+model.clock.label(trace.latest.t):'Dnevni sažetak':
      ref?'Medijan '+measureLabel(k,ref.median):'Bez osobne baze';
    if(k==='bb'&&trace?.latest){
      const wake=s.payload.sources?.sleep?.freshness==='stale'?undefined:times?.end;
      const start=wake?trace.observed.filter(p=>Math.abs(p.t-wake)<=600000).sort((a,b)=>Math.abs(a.t-wake)-Math.abs(b.t-wake))[0]:null;
      const b=trace.stale||model.clock.at(hhmm(trace.latest.t))==null?null:batteryAt(s,hhmm(trace.latest.t)),delta=b?trace.latest.v-b.median:null;
      caption=[wake!=null&&trace.latest.t<wake?'Zadnji uzorak prethodi buđenju':start?fmt(trace.latest.v-start.v)+' od buđenja':'Nema uzorka buđenja',delta==null?'Nema usporedbe':fmt(delta,'',1)+' prema medijanu',caption,
        fmt(Math.min(...trace.observed.map(p=>p.v)))+' – '+fmt(high)+' · min / maks'][detail.bb];
    }
    if(k==='hrv'){
      const a=trend(s,'hrv',v);
      caption=[comparison(k,v,ref)||'Bez osobne baze',a.average==null?'Nema prosjeka':'Prosjek 7 d · '+fmt(a.average,' ms',1),ref&&v!=null?v<ref.low?'Ispod raspona':v>ref.high?'Iznad raspona':'Unutar raspona':'Nema usporedbe',a.n?a.out+'/'+a.n+' izvan raspona':'Nema usporedbe'][detail.hrv];
    }
    if(k==='stress')caption=day===s.today?'Prosjek dana do sada':'Prosjek za 24 sata';
    if(k==='debt')caption='Zadnjih 7 dana · '+debt.days+'/7 noći';
    if(k==='bb'&&trace?.stale&&trace.latest)caption='Zadnje mjerenje · '+model.clock.label(trace.latest.t);
    const coverage=k==='debt'?(debt.stale?'stale':debt.partial?'partial':'available'):model.h.coverage[{sleep:'totalSeconds',bb:'bodyBattery',hrv:'hrvLastNight',rhr:'restingHeartRate',
                                    hr:'hr',stress:'stressLevel',steps:'steps'}[k]];
    const tag=coverage==='stale'||trace?.stale?'Spremljeno':
      coverage==='partial'||trace?.partial?'Dio zapisa':
      k==='debt'?'7 dana':k==='stress'?'Dnevni prosjek':
      k==='sleep'?comparison(k,v,ref)||'Povijest ↗':
      k==='steps'&&target&&v!=null?fmt(Math.round(100*v/target),' % cilja'):
      k==='bb'&&high!=null?'Najviše '+fmt(high):
      trace?'Mjerenja ↗':
      ref&&v!=null?v<ref.low?'Ispod raspona':v>ref.high?'Iznad raspona':'Unutar raspona':'Detalji ↗';
    return {k,v,more,caption,tag,warn:!!(ref&&v!=null&&(v<ref.low||v>ref.high)),spark:spark(dots,trace?.gap??Infinity)};
  }));

  let dialog:HTMLDialogElement;
  let key=$state<SignalKey>('sleep'),span=$state(1),selected=$state<number|null>(null);
  let history=$state.raw<HealthHistory|null>(null);
  let busy=$state(false),notice=$state(''),readingDay=$state('');
  let request:AbortController|undefined;
  const active=$derived(metadata[key]);
  const healthTabs:SignalKey[]=['sleep','debt','bb','hrv','rhr','stress'];
  let relative=$state(false),local=$state.raw<LocalDay[]>([]);
  $effect(()=>{const snapshot=s;const selectedKey=key;const dayOpen=readingDay;local=[];let live=true;
    if(selectedKey==='bb'&&dayOpen===day&&!$vaultReset&&scopeOf(snapshot)){const handle=setTimeout(()=>void collect(snapshot,()=>live).then(days=>{if(live)local=days}).catch(()=>{}),400);return ()=>{live=false;clearTimeout(handle)}}
  });
  const ref=$derived(reference(s,key));
  const intraday=$derived(span===1&&key==='bb'&&model.traces.bb.observed.length>0);
  const values=$derived(model.values);
  const sourceRows=$derived(intraday?seriesRows(model.traces.bb,model.clock):
    isArchive(key)?dailyRows(s,key,span,key==='bb'&&span>1&&day<s.today?summaryLevel:values[key],history):[{t:0,label:dateText(day),v:values[key],date:day}]);
  // A requested date range still drives coverage. The chart ends at the last
  // observation; retain interior empty slots for honest keyboard inspection.
  const rows=$derived.by(()=>{
    if(intraday||span===1)return sourceRows;
    const last=sourceRows.map(p=>p.v!==null).lastIndexOf(true);
    return last<0 ? sourceRows : sourceRows.slice(0,last+1);
  });
  const display=$derived(chart(rows,isArchive(key)?key:'bb',ref,intraday?model.traces.bb.gap:Infinity));
  const index=$derived(Math.max(0,Math.min(rows.length-1,selected??(intraday?nearest(rows,model.traces.bb.latest!.t):rows.length-1))));
  const current=$derived(rows[index]);
  const missing=$derived(isArchive(key)&&history?history.coverage[archiveField[key]]?.missingDates??[]:[]);
  const series=$derived(key==='hr'||key==='bb'?model.traces[key]:null);
  const wake=$derived(s.payload.sources?.sleep?.freshness==='stale'?undefined:times?.end);
  const batteryCompare=$derived(intraday&&current?.v!=null&&!model.traces.bb.stale?batteryComparison(withLocal(s,local),hhmm(current.t),relative&&wake!=null?(current.t-wake)/60000:undefined):null);
  const observed=$derived(series?.observed.map(p=>p.v)??[]);

  function cancel(){
    request?.abort();
    request=undefined;
    busy=false;
  }
  function close(){
    cancel();
    readingDay='';
    if(dialog?.open)dialog.close();
  }
  $effect(()=>{if(readingDay&&readingDay!==day)close()});
  onMount(()=>{
    const target=document.getElementById('v1-dialog-root');
    const mounted=dialog;
    target?.appendChild(mounted);
    function show(event:Event) {
      const detail=(event as CustomEvent).detail;
      if(isSignal(detail?.key))void open(detail.key,detail.days);
    }
    window.addEventListener('overview:indicator',show);
    return ()=>{
      cancel();
      window.removeEventListener('overview:indicator',show);
      if(mounted.open)mounted.close();
      if(target)mounted.remove();
    };
  });

  async function open(k:SignalKey,preferred=days) {
    if(day>s.today)return;
    readingDay=day;
    change(k,[1,7,28,90].includes(preferred)?preferred:1);
    await tick();
    if(readingDay===day&&dialog?.isConnected&&!dialog.open)dialog.showModal();
  }
  function change(k:SignalKey,count:number) {
    cancel();
    key=k;
    span=isArchive(k)?count:1;
    relative=false;
    selected=null;
    history=null;
    notice='';
    if(dialog)dialog.scrollTop=0;
    if(span>1)void load();
  }
  async function load(refresh=false){
    if(!isArchive(key)||span===1)return;
    cancel();
    const c=request=new AbortController();
    const metric=archiveField[key],range={start:shift(day,1-span),end:day};
    busy=true;notice='';
    async function read(){
      const result=await healthHistory(range,metric,c.signal);
      const pending=result.coverage?.[metric]?.missingDates;
      if(!result.ok||result.start!==range.start||result.end!==range.end||!Array.isArray(result.rows)||
        !Array.isArray(pending)||pending.some(d=>typeof d!=='string'||d<range.start||d>range.end))
        throw Error('Nevaljan raspon podataka.');
      if(!c.signal.aborted)history=result;
      return [...new Set(pending)].sort();
    }
    try{
      let pending=await read();
      if(c.signal.aborted||!refresh||key==='stress')return;
      while(pending.length){
        if(!dialog?.open||document.hidden){notice='Dopuna je zaustavljena. Možeš je nastaviti kada želiš.';break}
        const start=pending[0];
        let end=start;
        for(let i=1;i<Math.min(pending.length,14)&&pending[i]===shift(end,1);i++)end=pending[i];
        const result=await analytics<{rateLimited:boolean;sources:Record<string,{ok:boolean;partial:boolean}>}>(
          '/health/fetch',c.signal,{start,end,metrics:[metric]});
        if(c.signal.aborted)return;
        pending=(await read()).filter(d=>d>end);
        if(c.signal.aborted)return;
        if(result.rateLimited){notice='Garmin je ograničio broj zahtjeva. Pokušaj kasnije.';break}
        if(Object.values(result.sources).some(src=>!src.ok||src.partial)){
          notice='Dostupan je samo dio povijesti. Spremljeni podaci ostaju vidljivi.';break
        }
      }
    }catch{
      if(!c.signal.aborted)notice='Povijest nije učitana u cijelosti. Prikazani su dostupni zapisi.';
    }finally{
      if(request===c)busy=false;
    }
  }
  function pointer(e:PointerEvent&{currentTarget:HTMLDivElement}){
    if(e.type==='pointerdown'){
      if(e.button!==0)return;
      e.currentTarget.setPointerCapture(e.pointerId);
      e.currentTarget.focus({preventScroll:true});
    }else if(!e.currentTarget.hasPointerCapture(e.pointerId))return;
    selected=nearest(rows,rows[0].t+eventFraction(e)*(rows.at(-1)!.t-rows[0].t));
  }
  function jump(){
    close();
    window.dispatchEvent(new CustomEvent('overview:jump',{detail:{key:'ciljevi',metric:key}}));
  }
</script>

<div class="v1-metrics" data-count={metrics.length}>
  {#each metrics as name (name)}
    {@const c=cards.find(item=>item.k===name)}
    {#if name==='loss'}
      <button type="button" class="metric" data-health="loss" style="--tone:var(--ui-blue)" onclick={openLoss}>
        <span class="metric-title"><Mark name="drop" size={17}/>Gubitak znojem</span>
        <span class="metric-value"><strong>{loss.label}</strong></span>
        <span class="metric-caption">{lossCaption}</span><span class="metric-state">{loss.status}</span>
      </button>
    {:else if c}
    <button type="button" class="metric" data-health={c.k} style:--tone={c.more.color}
            aria-haspopup="dialog"
            onclick={()=>open(c.k)}>
      <span class="metric-title"><Mark name={c.more.icon} size={17}/>{c.more.label}</span>
      <span class="metric-value">
        <strong>{measureLabel(c.k,c.v,false)}{#if c.v!=null&&c.more.unit}<small>{c.more.unit}</small>{/if}</strong>
        {#if c.v!=null&&c.spark}
          <svg class="spark" viewBox="0 0 100 34" aria-hidden="true">
            <path d={c.spark.line} fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
            {#each c.spark.isolated as p}<circle cx={p.x} cy={p.y} r="1.8" fill="currentColor"/>{/each}
          </svg>
        {/if}
      </span>
      <span class="metric-caption">{c.v==null&&c.k!=='debt'?'Nema mjerenja':c.caption}</span>
      <span class="metric-state" class:attention={c.warn}>{c.v==null?isArchive(c.k)?'Povijest ↗':'Detalji ↗':c.tag}</span>
    </button>
    {/if}
  {/each}
</div>

<dialog bind:this={dialog} class="v1-history" aria-labelledby="signals-title"
        onclose={()=>{if(!dialog?.open)close()}}
        onclick={e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close()}}}>
  <header>
    <h2 id="signals-title">{isArchive(key)||key==='debt'?'Mjerenja i trendovi':active.label}</h2>
    <button class="dismiss" type="button" aria-label="Zatvori mjerenja" onclick={close}><Mark name="close" size={21}/></button>
  </header>
  <div class="hx-wrap" style:--hx-main={active.color}>
    {#if isArchive(key)||key==='debt'}
      <div class="hx-modes" role="group" aria-label="Pokazatelj">
        {#each healthTabs as k}
          <button type="button" data-hx-key={k} style:--hx-c={metadata[k].color} aria-pressed={key===k} onclick={()=>change(k,span)}>
            <Mark name={metadata[k].icon} size={17}/>{metadata[k].label}
          </button>
        {/each}
      </div>
      {#if isArchive(key)}<div class="hx-periods" role="group" aria-label="Razdoblje">
        {#each [1,7,28,90] as count}
          <button type="button" data-hx-span={count} aria-pressed={span===count} onclick={()=>change(key,count)}>
            {count===1?(day===s.today?'Danas':'Dan'):count+' dana'}
          </button>
        {/each}
      </div>{/if}
    {/if}
    <div class="hx-top" aria-live="polite" aria-atomic="true">
      <div><small>{current.label}</small><strong>{measureLabel(key,current.v)}</strong></div>
      <div>
        <small>{key==='stress'&&span===1?(day===s.today?'Prosjek dana do sada':'Prosjek za 24 sata'):key==='debt'?'Zadnjih 7 dana':key==='bb'&&span===1&&intraday?'Vrijeme uzorka':active.label}</small>
        <b>{current.v==null?'Nema mjerenja':'legacy' in current&&current.legacy?'Ranije spremljeno · profil nije potvrđen':comparison(key,current.v,ref)||(intraday?'Body Battery':span===1&&series?.latest?model.clock.label(series.latest.t):'')}</b>
      </div>
    </div>
    {#if (span>1||rows.length>1)&&display.vals.length}
      <div class="hx-chart">
        <div class="hx-plot" role="slider" tabindex="0" aria-label={intraday?'Vrijeme uzorka':'Dan mjerenja'}
             aria-valuemin={1} aria-valuemax={rows.length} aria-valuenow={index+1}
             aria-valuetext={current.label+' · '+(current.v==null?'nema mjerenja':measureLabel(key,current.v))+('legacy' in current&&current.legacy?' · ranije spremljeno; profil nije potvrđen':'')}
             onpointerdown={pointer} onpointermove={pointer}
             onkeydown={e=>{const i=sliderKeys(e,index,rows.length,7);if(i!=null)selected=i}}>
          <svg width="100%" viewBox="0 0 600 160" preserveAspectRatio="none" aria-hidden="true">
            {#if ref}
              <rect y={display.y(ref.high)} width="600" height={display.y(ref.low)-display.y(ref.high)} fill="currentColor" opacity=".12"/>
              {#each [ref.low,ref.high] as v}<path d={'M0 '+display.y(v)+'H600'} opacity=".28" stroke="currentColor"/>{/each}
              <path d={'M0 '+display.y(ref.median)+'H600'} opacity=".55" stroke="currentColor" stroke-dasharray="4 4"/>
            {/if}
            <path d={display.graph.line} stroke="currentColor" fill="none" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.4"/>
          </svg>
          {#each display.graph.isolated as dot}
            <i class="hx-dot" style:left={dot.x/6+'%'} style:top={dot.y/1.6+'%'}></i>
          {/each}
          {#if rows.length<=7}{#each rows as r}
            {#if r.v!=null}<i class="hx-dot" style:left={display.x(r.t)/6+'%'} style:top={display.y(r.v)/1.6+'%'}></i>{/if}
          {/each}{/if}
          <span class="hx-guide" style:left={display.x(current.t)/6+'%'}>
            {#if current.v!=null}<i style:top={display.y(current.v)/1.6+'%'}></i>{/if}
          </span>
        </div>
        <div class="hx-axis"><span>{rows[0].label}</span><span>{rows.at(-1)?.label}</span></div>
      </div>
      <div class="hx-chart-actions">
        <button type="button" data-hx-jump="-1" aria-label="Prethodno mjerenje" disabled={index===0} onclick={()=>selected=index-1}><Mark name="left"/></button>
        {#if ref}<div class="hx-legend"><span>Osobni raspon</span><span>Medijan</span></div>{:else}<small>{intraday?'Vrijeme uzorka':'Dnevne vrijednosti'}</small>{/if}
        <button type="button" data-hx-jump="1" aria-label="Sljedeće mjerenje" disabled={index===rows.length-1} onclick={()=>selected=index+1}><Mark name="right"/></button>
      </div>
    {:else if key!=='stress'&&ref&&current.v!=null&&!('legacy' in current&&current.legacy)}
      <div class="hx-meter" aria-hidden="true">
        <span style:left={display.ratio(ref.low)+'%'} style:width={display.ratio(ref.high)-display.ratio(ref.low)+'%'}></span>
        <b style:left={display.ratio(ref.median)+'%'}></b><i style:left={display.ratio(current.v)+'%'}></i>
      </div>
    {/if}

    {#if intraday}
      <div class="hx-detail"><h3>Usporedba energije</h3>
        <div class="hx-periods" role="group" aria-label="Usporedba energije">
          <button data-basis="clock" aria-pressed={!relative} onclick={()=>relative=false}>Prema satu</button>
          <button data-basis="wake" aria-pressed={relative} disabled={!wake} onclick={()=>relative=true}>Od buđenja</button>
        </div>
        {#if batteryCompare?.ref}<p>Medijan {fmt(batteryCompare.ref.median,'',1)} · raspon {fmt(batteryCompare.ref.low,'',1)}–{fmt(batteryCompare.ref.high,'',1)} · {batteryCompare.ref.days}/28 dana.</p>
        {:else if batteryCompare}<p>Nedovoljno mjerenja za usporedbu · {batteryCompare.count}/28 dana.</p>
        {:else}<p>Nema potvrđenog uzorka za usporedbu.</p>{/if}
      </div>
    {/if}
    {#if ref}
      <dl class="hx-ref">
        <div><dt>Osobni medijan</dt><dd>{measureLabel(key,ref.median)}</dd></div>
        <div><dt>Uobičajeni raspon</dt><dd>{measureLabel(key,ref.low)} – {measureLabel(key,ref.high)}</dd></div>
      </dl>
      <p data-reference>{coverageLabel(ref.days)} · {ref.days} od prethodnih 28 dana · {ref.percent===60?'P20–P80':'P25–P75 (ranija referenca)'}. Baza za {dateText(day)}.{ref.partial?' Dio povijesti nedostaje ili se zapisi razlikuju.':''}</p>
      {#if ref.percent===60&&isArchive(key)&&key!=='bb'}<p>{trend(s,archiveField[key],model.values[key]).description}</p>{/if}
    {:else if isArchive(key)&&key!=='bb'}
      {@const info=trend(s,archiveField[key],model.values[key])}
      <p>{info.stale?'Povijesni izvor nije osvježen.':'Nema dovoljno potvrđenih podataka za osobnu usporedbu. Dostupno '+info.count+'/28 dana.'}</p>
    {/if}
    {#if !display.vals.length&&!busy}
      <p class="hx-notice">Za odabrano razdoblje nema mjerenja.</p>
    {/if}
    {#if span>1}
      <div class="hx-detail">
        <h3>Sažetak razdoblja</h3>
        <dl><div><dt>Prosjek</dt><dd>{measureLabel(key,display.mean)}</dd></div>
          <div><dt>Dana s podacima</dt><dd>{display.vals.length} / {span}</dd></div></dl>
        {#if key==='bb'}<p>Dovršeni dani koriste Garminov dnevni sažetak. Za danas se prikazuje zadnji raspoloživi uzorak ili dnevni sažetak.</p>{/if}
        <div role="status">
          {#if busy}<p>Učitavam povijest mjerenja…</p>
          {:else if notice}<p class="hx-notice">{notice}</p>
          {:else if missing.length}<p>Za {missing.length} od {span} dana treba ponoviti provjeru svježine. Ranije potvrđeni podaci ostaju dostupni.</p>{/if}
        </div>
        {#if !busy&&(notice||missing.length)&&key!=='stress'}
          <button class="more" type="button" data-hx-refresh onclick={()=>load(!!history)}>
            <Mark name="refresh" size={16}/> {notice?'Pokušaj ponovno':'Dopuni povijest'}
          </button>
        {/if}
      </div>
    {:else if key==='debt'}
      <div class="hx-detail"><h3>Dug sna za 7 dana</h3><p>{debt.value==null?'Nema potpunih sedam noći za pouzdan izračun.':'Nadoknada sna smanjuje dug prema spremljenoj potrebi za snom.'} {debt.days}/7 noći.</p></div>
    {:else if key==='sleep'&&values.sleep!=null}
      <div class="hx-detail">
        <h3>Noćni san</h3>
        {#if phases.every(p=>p[1]!=null)}
          <div class="hx-phases" aria-hidden="true">
            {#each phases as phase}<i style:flex={phase[1]??0}></i>{/each}
          </div>
        {/if}
        <dl class="hx-stages">{#each phases as [name,v]}<div><dt>{name}</dt><dd>{duration(v)}</dd></div>{/each}</dl>
        <p>Ocjena sna <strong>{fmt(model.h.sleepScore,' / 100')}</strong> · Buđenje <strong>{times?model.clock.label(times.end):'—'}</strong></p>
        <a href="#sleep-analysis" onclick={close}>Otvori San i Sleep Coach</a>
      </div>
    {:else if key==='hrv'||key==='rhr'}
      {@const other=key==='rhr'?'hrv':'rhr'}
      <div class="hx-detail">
        <h3>Ista noć</h3>
        <dl><div><dt>San</dt><dd>{duration(values.sleep)}</dd></div>
          <div><dt>{metadata[other].label}</dt><dd>{measureLabel(other,values[other])}</dd></div></dl>
      </div>
    {:else if key==='steps'&&values.steps!=null}
      {@const goal=s.movement?.stepGoal}
      <dl>
        <div><dt>Dnevni cilj</dt><dd>{fmt(goal)}</dd></div>
        <div><dt>Ostvareno</dt><dd>{goal?fmt(values.steps*100/goal,' %',1):'—'}</dd></div>
        <div><dt>Do cilja</dt><dd>{goal?fmt(Math.max(0,goal-values.steps)):'—'}</dd></div>
      </dl>
      <button class="more" type="button" onclick={jump}>Aktivnost i ciljevi <Mark name="arrow"/></button>
    {:else if series&&observed.length}
      <div class="hx-detail">
        <h3>Mjerenja tijekom dana</h3>
        <dl>
          <div><dt>Najniže</dt><dd>{measureLabel(key,Math.min(...observed))}</dd></div>
          <div><dt>Najviše</dt><dd>{measureLabel(key,Math.max(...observed))}</dd></div>
          <div><dt>Broj uzoraka</dt><dd>{fmt(observed.length)}</dd></div>
        </dl>
        {#if key==='bb'&&series.latest&&summaryLevel!=null&&series.latest.v!==summaryLevel}
          <p data-battery-sources class="hx-notice">Zadnji uzorak u {hhmm(series.latest.t)} · {fmt(series.latest.v)}. Garminov dnevni sažetak · {fmt(summaryLevel)}. Višednevni graf za dovršene dane koristi dnevni sažetak.</p>
        {/if}
        {#if series.gaps||series.partial}<p class="hx-notice">Dio uzoraka nedostaje. Crta se prekida gdje nema mjerenja.</p>{/if}
        {#if series.stale}<p class="hx-notice">Prikazani su ranije spremljeni uzorci.</p>{/if}
        <button class="more" type="button" onclick={jump}>Prikaži u Tijeku dana <Mark name="arrow"/></button>
      </div>
    {:else if key==='bb'&&values.bb!=null}<p>Dostupan je dnevni sažetak bez pojedinačnih uzoraka.</p>{/if}
    {#if key==='stress'&&span===1}<p>{day===s.today?'Garminov prosjek svih dostupnih mjerenja za danas, do sada.':'Garminov dnevni prosjek stresa.'} {model.h.coverage.stressLevel==='stale'?'Prikazan je spremljeni zapis.':''}</p>{/if}
    <p class="hx-source">Garmin · {dateText(day,true)}{span>1?' · raspoloživi dnevni zapisi':''}</p>
  </div>
</dialog>
<style>

  .v1-metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));border-top:1px solid var(--ui-edge);background:var(--ui-panel)}
  .v1-metrics .metric{display:flex;flex-direction:column;justify-content:center;align-items:stretch;gap:5px;text-align:left;position:relative;container-type:inline-size;border:none;box-shadow:none;background:transparent;color:var(--ui-ink);min-width:0;padding:18px clamp(12px,1.16vw,20px);line-height:1.35;border-radius:0}
  .metric+.metric:before{content:'';position:absolute;inset:15% auto 15% 0;width:1px;background:var(--ui-edge)}
  .v1-metrics .metric:hover{background:var(--ui-raised)}
  .v1-metrics .metric:focus-visible{outline:2px solid var(--tone);outline-offset:-3px}
  .metric-title,.metric-value{display:flex;align-items:center;gap:6px;min-width:0}
  .metric-title{font-size:13px;font-weight:600;line-height:1.3}
  .metric-title :global(svg),.spark{color:var(--tone)}
  .metric-value{gap:4px;width:100%;margin:1px 0;justify-content:space-between}
  .metric-value strong{font-size:clamp(20px,1.67vw,28px);line-height:1.25;letter-spacing:-.035em;white-space:nowrap;flex:none}
  .metric-value small{margin-left:4px;font-size:var(--studio-label);font-weight:530;letter-spacing:0;color:var(--muted)}
  .metric-caption,.metric-state{font-size:var(--studio-label);color:var(--muted);font-weight:500;overflow-wrap:anywhere;white-space:normal}
  .metric-state{color:var(--ui-teal)}
  .metric-state.attention{color:var(--ui-yellow)}
  .metric .spark{width:31%;max-width:74px;min-width:0;flex-shrink:1}.metric:first-child .spark{width:23%}
  .v1-metrics[data-count="1"]{grid-template-columns:1fr}
  .v1-metrics[data-count="2"]{grid-template-columns:repeat(2,minmax(0,1fr))}
  .v1-metrics[data-count="3"],.v1-metrics[data-count="6"]{grid-template-columns:repeat(3,minmax(0,1fr))}
  .v1-metrics[data-count="5"]{grid-template-columns:repeat(3,minmax(0,1fr))}
  .v1-metrics:is([data-count="5"],[data-count="6"]) .metric:nth-child(n+4){border-top:1px solid var(--line)}
  .v1-metrics:is([data-count="5"],[data-count="6"]) .metric:nth-child(4):before{display:none}
  :global(.v1[data-density=compact]) .metric{padding-block:11px;gap:3px}
  :global(.v1[data-density=compact]) .metric:not([data-health=debt],[data-health=bb],[data-health=hrv],[data-health=loss],[data-health=stress],[data-health=hr]) .metric-caption{display:none}
  :global(.v1[data-density=compact]) .metric-value strong{font-size:var(--studio-section)}
  @container(max-width:670px){
    .v1-metrics:is([data-count="4"],[data-count="5"],[data-count="6"]){grid-template-columns:repeat(2,minmax(0,1fr))}
    .v1-metrics:is([data-count="5"],[data-count="6"]) .metric:nth-child(n+3){border-top:1px solid var(--line)}
    .v1-metrics:is([data-count="5"],[data-count="6"]) .metric:nth-child(odd):before{display:none}
    .v1-metrics:is([data-count="5"],[data-count="6"]) .metric:nth-child(4):before{display:block}
    .v1-metrics[data-count="4"] .metric:nth-child(n+3){border-top:1px solid var(--line)}
    .v1-metrics[data-count="4"] .metric:nth-child(3):before{display:none}
  }
  @container(max-width:500px){
    .v1-metrics[data-count="3"]{grid-template-columns:repeat(2,minmax(0,1fr))}
    .v1-metrics[data-count="3"] .metric:last-child{grid-column:span 2;border-top:1px solid var(--line)}
    .v1-metrics[data-count="3"] .metric:last-child:before{display:none}
  }
  @container(max-width:144px){.metric .spark{display:none}.metric .metric-title{font-size:var(--studio-label)}}
  @container(max-width:130px){.v1-metrics .metric-value strong{font-size:clamp(var(--studio-control),21cqw,var(--studio-section))}.metric-title,.metric-caption,.metric-state{font-size:var(--studio-label)}}
  .v1-history{width:min(760px,calc(100vw - 24px));max-width:none;max-height:min(90dvh,960px);padding:0;border:1px solid var(--ui-edge);border-radius:var(--studio-ui-radius-dialog);color:var(--ui-ink);background:var(--ui-panel);box-shadow:var(--ui-popup);overscroll-behavior:contain}
  .v1-history::backdrop{background:var(--ui-scrim);backdrop-filter:blur(5px)}
  .v1-history header{position:sticky;z-index:2;top:0;display:flex;align-items:center;justify-content:space-between;gap:var(--studio-ui-space-tight,10px);padding:12px 20px;background:var(--ui-panel);border-bottom:1px solid var(--line)}
  .v1-history header h2{margin:0;color:inherit;font-size:var(--studio-section);letter-spacing:-.03em}
  .v1-history .dismiss{display:grid;place-items:center;flex:none;width:40px;height:40px;background:var(--ui-raised);border-radius:var(--studio-ui-radius-card,14px);padding:0;border:1px solid var(--ui-edge);box-shadow:none;color:var(--muted)}
  .v1-history .hx-wrap{padding:16px 22px 22px;overflow-wrap:anywhere}
  .hx-wrap button.more{background:var(--ui-raised);color:var(--mint);padding:10px 15px;margin-top:12px}
  @media(max-width:500px){
    .v1-history .hx-wrap{padding:12px 14px 18px}
    .v1-history header{padding:9px 14px}
    .v1-history header h2{font-size:var(--studio-section)}
    .v1-metrics .metric{padding:13px 10px}
  }
.hx-wrap {
  --hx-border:var(--line,var(--ui-edge));
  --hx-mid:var(--muted,var(--ui-soft));
  container-type:inline-size;
  font-variant-numeric:tabular-nums;
  line-height:1.4;
  color:var(--ui-ink);
  margin-top:5px;
  min-width:0;
}
.hx-wrap *{min-width:0;box-sizing:border-box}
.hx-wrap button{appearance:none;display:flex;align-items:center;justify-content:center;gap:7px;min-height:var(--studio-ui-touch,44px);background:transparent;color:var(--hx-mid);font:inherit;font-size:14px;font-weight:600;line-height:1.2;padding:7px;cursor:pointer;border:1px solid transparent;border-radius:var(--studio-ui-radius-control,10px);box-shadow:none}
.hx-wrap button:hover:not(:disabled){background:var(--ui-wash)}
.hx-wrap button:disabled{opacity:.35;cursor:default}
.hx-wrap :is(button,.hx-plot):focus-visible{outline:2px solid var(--hx-main);outline-offset:3px}
.hx-modes,.hx-periods{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px}
.hx-modes{grid-template-columns:repeat(3,minmax(0,1fr))}
.hx-wrap .hx-modes button{border-color:var(--hx-border);padding-inline:3px}
.hx-wrap .hx-modes button :global(svg){flex:none;color:var(--hx-c)}
.hx-wrap .hx-modes button[aria-pressed=true]{border-color:var(--hx-c);color:var(--hx-c);background:color-mix(in srgb,var(--hx-c) 8%,transparent)}
.hx-periods{background:color-mix(in srgb,var(--ui-inset) 20%,transparent);gap:2px;padding:3px;border-radius:var(--studio-ui-radius-card,14px);margin:12px 0 15px}
.hx-wrap .hx-periods button{font-size:13px;padding:4px 1px}
.hx-wrap .hx-periods button[aria-pressed=true]{color:var(--ui-bg);background:var(--hx-main)}
.hx-top,.hx-axis,.hx-chart-actions,.hx-legend,.hx-legend span{display:flex;align-items:center;justify-content:space-between;gap:var(--studio-ui-space-2,8px)}
.hx-top{min-height:66px}
.hx-top div:last-child{text-align:right}
.hx-top small,.hx-axis,.hx-legend,.hx-wrap dt,.hx-wrap p{font-size:13px;color:var(--hx-mid);line-height:1.5}
.hx-top small,.hx-top strong,.hx-top b{display:block}
.hx-top strong{font-size:var(--studio-value);line-height:1.15;letter-spacing:-.04em;color:var(--hx-main);font-weight:650;white-space:nowrap}
.hx-top b{font-size:15px;font-weight:620}
.hx-chart{margin:12px 7px 0}
.hx-plot{height:clamp(124px,28cqi,169px);position:relative;cursor:crosshair;touch-action:pan-y;color:var(--hx-main);user-select:none;border-block:1px solid var(--hx-border);border-radius:var(--studio-ui-radius-line)}
.hx-plot svg{display:block;width:100%;height:100%;overflow:visible}
.hx-axis{margin-block:5px}
.hx-guide,.hx-guide i,.hx-dot,.hx-meter>*{position:absolute;pointer-events:none}
.hx-guide{background:var(--hx-main);width:1px;top:0;bottom:0}
.hx-dot,.hx-guide i,.hx-meter i{width:7px;height:7px;background:var(--hx-main);border-radius:50%;transform:translate(-50%,-50%)}

.hx-guide i,.hx-meter i{height:13px;width:13px;background:var(--ui-panel);border:3px solid var(--hx-main);box-shadow:0 0 0 4px color-mix(in srgb,var(--hx-main) 15%,transparent)}
.hx-chart-actions{margin-top:-2px}
.hx-chart-actions button{width:44px;border:1px solid var(--hx-border);color:var(--hx-main)}
.hx-legend{gap:var(--studio-ui-space-4,16px);flex-wrap:wrap;justify-content:center}
.hx-legend span{gap:5px;line-height:1.15}
.hx-legend span:before{content:'';width:14px;display:inline-block}
.hx-legend span:first-child:before{background:color-mix(in srgb,var(--hx-main) 28%,transparent);height:10px;border-radius:var(--studio-ui-radius-line)}
.hx-legend span:last-child:before{border-top:1px dashed var(--hx-main)}
.hx-meter{position:relative;margin:20px 4px 22px;height:8px;border-radius:var(--studio-ui-radius-inner);background:var(--ui-wash)}
.hx-meter span{border-radius:var(--studio-ui-radius-inner);height:100%;background:color-mix(in srgb,var(--hx-main) 36%,transparent)}
.hx-meter b{height:16px;top:-4px;width:1px;background:var(--hx-main)}
.hx-meter i{top:50%}
.hx-wrap dl{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));margin:12px 0;gap:var(--studio-ui-space-3,12px)}
.hx-wrap dd,.hx-wrap dt{margin:0;padding:0}
.hx-wrap dd{margin-top:3px;font-size:var(--studio-control);line-height:1.4;font-weight:650;letter-spacing:-.02em}
.hx-wrap dd,.hx-wrap h3,.hx-detail strong{color:var(--ui-ink)}
.hx-wrap p{margin:7px 0 0}
.hx-wrap .hx-notice{margin:15px 0;color:var(--ui-yellow)}
.hx-detail{border-top:1px solid var(--hx-border);padding-top:16px;margin-top:18px}
.hx-wrap h3{margin:0;font-size:var(--studio-control);letter-spacing:-.015em}
.hx-wrap .hx-phases{display:flex;gap:4px;height:9px;margin:12px 0 0}
.hx-wrap .hx-phases i{border-radius:var(--studio-ui-radius-mark)}
.hx-wrap .hx-stages{grid-template-columns:repeat(3,minmax(0,1fr));gap:5px}
.hx-wrap .hx-stages dt:before{display:inline-block;content:'';width:8px;height:8px;border-radius:50%;margin-right:5px}
.hx-phases i:nth-child(1),.hx-stages div:nth-child(1) dt:before{background:var(--ui-violet)}
.hx-phases i:nth-child(2),.hx-stages div:nth-child(2) dt:before{background:var(--ui-blue)}
.hx-phases i:nth-child(3),.hx-stages div:nth-child(3) dt:before{background:var(--ui-blue)}
.hx-wrap .hx-source{margin-top:17px;font-size:var(--studio-label)}
@container(max-width:570px){
  .hx-modes{grid-template-columns:repeat(2,minmax(0,1fr))}
  .hx-wrap .hx-modes button{font-size:13px;gap:5px}
  .hx-top b{font-size:14px}
  .hx-top small,.hx-wrap dt,.hx-legend,.hx-axis{font-size:var(--studio-axis)}
  .hx-wrap dd{font-size:14px}
  .hx-legend{gap:5px 12px}
}
@container(max-width:350px){
  .hx-wrap .hx-periods button,.hx-wrap .hx-modes button{font-size:var(--studio-label)}
  .hx-wrap .hx-modes button{padding-inline:1px;gap:3px}
  .hx-wrap .hx-modes button :global(svg){width:14px}
  .hx-wrap .hx-stages dd{font-size:var(--studio-label)}
  .hx-top b{font-size:var(--studio-label)}
  .hx-top strong{font-size:22px}
  .hx-top div:first-child{min-width:43%}
  .hx-wrap .hx-legend{flex-direction:column;align-items:start}
  .hx-wrap dt,.hx-top small,.hx-axis{font-size:var(--studio-axis)}
  .hx-wrap .hx-ref{gap:7px}
}
</style>
