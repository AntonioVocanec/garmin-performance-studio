<script lang="ts">
  import { untrack } from 'svelte';
  import Icon from './Icon.svelte';
  import History from './History.svelte';
  import { ids, observedMcp, previousObservedNight, type Metric, type Report } from './model';
  import { dateLabel, delta, deviation, examples, fmt, fmtObserved, labels, metrics, outside, rangeText, readingLabel } from './demo';
  import Outliers from './Outliers.svelte';
  import './health.css';

  let {standalone = false, history:original, personal=true, measuredOnly=false}: {standalone?: boolean; history: Report[]; personal?:boolean; measuredOnly?:boolean} = $props();
  let selectedDate = $state(untrack(()=>original.at(-1)?.date ?? ''));
  const last = $derived(original.length-1);
  // When older verified history is appended to the front of the window, the
  // selected calendar date—not its old array index—remains authoritative.
  const selected = $derived.by(()=>{
    const index=original.findIndex(row=>row.date===selectedDate);
    return index>=0?index:last;
  });
  $effect(()=>{if(original[selected] && original[selected].date!==selectedDate) selectedDate=original[selected].date;});
  let metric = $state<Metric>('heart');
  let days = $state(7);
  const periods = $derived([7,28,90,365].filter(n=>n<=original.length));
  // Existing default remains the last 56 nights; the same controls expose a
  // wider local archive only after a longer period or older date is selected.
  const logLength=$derived(Math.min(original.length,Math.max(56,days)));
  const logEnd=$derived(Math.min(last,selected+logLength-1));
  const logStart=$derived(Math.max(0,logEnd-logLength+1));
  const logNights=$derived(original.slice(logStart,logEnd+1));
  const night = $derived(original[selected]);
  const date = $derived(night.date);
  const current = $derived(night.readings[metric]);
  const info = $derived(metrics[metric]);
  const readings = $derived(Object.values(night.readings));
  const measured = $derived(readings.filter(r=>r.value!==null).length);
  const previous = $derived(measuredOnly?previousObservedNight(original,selected,metric):null);
  const historyCompared = $derived(measuredOnly?ids.filter(id=>previousObservedNight(original,selected,id)).length:0);
  const comparable = (r:Report['readings'][Metric])=>outside(r)||r.status==='within';
  const compared = $derived(readings.filter(comparable).length);
  const count = $derived(personal ? night.outliers : readings.filter(outside).length);
  const summary = $derived(!measured ? 'Bez mjerenja' : measuredOnly ?
    (historyCompared?'Usporedba s prethodnim mjerenjima':'Nema prethodnih potvrđenih mjerenja') : !compared || count===null ?
    (personal ? 'Bez usporedbe' : 'Kalibracija') : count===0 ? 'Bez odstupanja' :
    count===1 ? '1 odstupanje' : count+' odstupanja');
  const past = $derived(original.slice(0,selected+1).map(n=>n.readings[metric]).filter(comparable));
  const occurrences = $derived(past.filter(outside).length);
  const hasRange = $derived(current.low!==null && current.high!==null);

  // The graph, summary and historical events always read the original snapshot.
  let simulation = $state.raw<{source:Report; value:number} | null>(null);
  const adjustment = $derived(simulation?.source===night && simulation.value!==current.value ? simulation.value : null);
  const simulatedStatus = $derived(adjustment===null || current.low===null || current.high===null ? null :
    adjustment<current.low ? 'low' : adjustment>current.high ? 'high' : 'within');
  let overview: HTMLDivElement;
  let detail: HTMLElement;
  let log = $state<HTMLDetailsElement>();

  function pulseDetails(event:MouseEvent) {
    if(event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey)return;
    const picker=document.getElementById('date') as HTMLInputElement|null;
    if(!picker||picker.value===date)return;
    // Use the night selected in the card, not the global date that opened its history.
    const panel=document.querySelector<HTMLDetailsElement>('#health-status-panel');
    if(panel)panel.open=false;
    picker.value=date;
    picker.dispatchEvent(new Event('change',{bubbles:true}));
  }

  function openLog() {
    if (!log) return;
    log.open = true;
    focusReport(log.querySelector('summary'));
  }

  function choose(index: number, id = metric) {
    if(!original[index])return;
    selectedDate = original[index].date;
    metric = id;
    simulation = null;
  }

  function showMetric(id:Metric, event:MouseEvent) {
    if (metric!==id) choose(selected,id);
    if (event.detail>0 && detail.getBoundingClientRect().top > window.innerHeight*.45) {
      detail.scrollIntoView({block:'start'});
    }
  }
  function focusReport(target:HTMLElement | null) {
    if (!target) return;
    target.focus({preventScroll:true});
    const align=()=>target.scrollIntoView({block:'start',behavior:'instant'});
    align();
    requestAnimationFrame(()=>{
      if (target.isConnected && document.activeElement===target) align();
    });
  }
  function jump(index:number, id:Metric) {
    choose(index,id);
    focusReport(overview);
  }
</script>

{#snippet nightNav(graph:boolean)}
  <div class="hs-date" role="group" aria-label={graph?'Odabir noći na grafu':'Datum buđenja'}>
    <button aria-label={graph?'Prethodna noć na grafu':'Prethodna noć'} disabled={selected===0} onclick={()=>choose(selected-1)}><Icon name="left" size={18}/></button>
    {#if graph}
      <time datetime={date}>{dateLabel(date)}</time>
    {:else}
      <label>
        <Icon name="calendar" size={17}/>{dateLabel(date)}
        <select aria-label="Datum buđenja" value={selected} onchange={event=>choose(Number(event.currentTarget.value))}>
          {#each original as item,i}<option value={i}>{dateLabel(item.date)}</option>{/each}
        </select>
      </label>
    {/if}
    <button aria-label={graph?'Sljedeća noć na grafu':'Sljedeća noć'} disabled={selected===last} onclick={()=>choose(selected+1)}><Icon name="right" size={18}/></button>
  </div>
{/snippet}

<div class="night-report" class:standalone>
  <div class="hs-heading" bind:this={overview} tabindex="-1">
    <div>
      {#if standalone}
        <span class="hs-path">Trening &amp; Load <span>›</span> Oporavak</span>
        <h1>Health Status</h1>
      {:else}
        <h2>Noćna mjerenja</h2>
      {/if}
      <p>{measuredOnly?'Garmin · lokalna mjerenja':personal ? (standalone?'Garmin Connect · offline':'Garmin Connect') : 'Ogledni podaci · offline'} · {dateLabel(original[logStart].date,true)} – {dateLabel(original[logEnd].date)}</p>
    </div>
    <div class="hs-morning">
      <span>Jutro nakon spavanja</span>
      {@render nightNav(false)}
        {#if measuredOnly && night.producer}<small>Izvor: {night.producer==='mcp'?'Garmin MCP':'Personal API'}</small>{/if}
    </div>
  </div>

  <div class="hs-summary" role="status" aria-atomic="true">
    <strong class:flagged={compared>0 && !!count}><Icon name="moon" size={22}/>{summary}</strong>
    <span class:partial={measured<ids.length}>{measured<ids.length && measured>0?'Nepotpuno · ':''}{measured} od 5 mjerenja</span>
    {#if measuredOnly && historyCompared}<span>Uspoređeno {historyCompared} od 5 sa zadnjim potvrđenim mjerenjem</span>{:else if !measuredOnly && compared!==measured}<span>Uspoređeno {compared} od 5</span>{/if}
    {#if personal && !measuredOnly}<button class="hs-jump" onclick={openLog}>Povijest odstupanja <Icon name="down" size={16}/></button>{/if}
  </div>

  <div class="hs-layout">
    <div class="hs-readings hs-box">
      <h3>Pokazatelji</h3>
      <div class="hs-rows" role="group" aria-label="Noćni pokazatelji">
        {#each ids as id}
          {@const r = night.readings[id]}
          {@const def = metrics[id]}
          <button class="hs-row" data-status={r.status} aria-pressed={metric===id}
            aria-controls="hs-detail" onclick={event=>showMetric(id,event)}>
            <span class="hs-icon"><Icon name={id} size={22}/></span>
            <span class="hs-name">{def.name}</span>
            <span class="hs-amount">{fmtObserved(id,r.value,measuredOnly,observedMcp(night))}{#if r.value!==null}<small>{def.unit}</small>{/if}</span>
            <span class="hs-state">{readingLabel(r)}{#if outside(r)} · {deviation(id,r)}{/if}</span>
            {#if r.low!==null && r.high!==null}<span class="hs-limits">Raspon {rangeText(id,r,observedMcp(night))}</span>{/if}
          </button>
          {#if id==='oxygen' && personal && !standalone}<a class="hs-pulse-detail" href="#pulse-ox-acclimation" aria-label="Detalji za Pulse Ox" onclick={pulseDetails}>Detalji <span aria-hidden="true">→</span></a>{/if}
        {/each}
      </div>
    </div>

    <section class="hs-detail hs-box" id="hs-detail" aria-label="Detalj pokazatelja" bind:this={detail} data-status={current.status}>
      <div class="hs-top">
        <h3>{info.name}</h3>
        <div class="hs-window" role="group" aria-label="Razdoblje grafa">
          {#each periods as n}
            <button aria-pressed={days===n} onclick={()=>days=n}>{n} noći</button>
          {/each}
        </div>
      </div>
      {#if personal && !measuredOnly && !standalone && !periods.includes(365)}<p class="hs-baseline hs-history-coverage">Graf koristi Garminove noćne vrijednosti i granice. Prikaz za {periods.includes(90)?'365 dana još nije dostupan.':'90 i 365 dana još nije dostupan.'}</p>{/if}
      <div class="hs-values" aria-live="polite" aria-atomic="true">
        <span class="hs-hidden">{info.name}, {dateLabel(date)}</span>
        <div><strong>{fmtObserved(metric,current.value,measuredOnly,observedMcp(night))}</strong> {current.value===null?'':info.unit}</div>
        <span class="hs-badge">{readingLabel(current)}{#if outside(current)} · {deviation(metric,current)}{/if}</span>
      </div>
      <p class="hs-baseline">
        {#if hasRange}
          Osobni raspon <b>{rangeText(metric,current,observedMcp(night))}</b>
        {:else if !personal}
          Za raspon treba 21 mjerenje u prethodnih 28 noći. Dostupno je {current.count}.
        {:else if measuredOnly}Osobni raspon nije dostupan.
        {:else if night.outliers===null}Nema Garminova zapisa za ovu noć.
        {:else if current.value===null}Osobni raspon nije dostupan.{/if}
        {#if current.value!==null}<span>Noćno mjerenje · točan sat nije dostupan</span>{/if}
      </p>
      {#if previous}
        <p class="hs-baseline" data-measured-comparison>Prethodno potvrđeno mjerenje {dateLabel(previous.date)}: <b>{fmtObserved(metric,previous.value,measuredOnly,observedMcp(night))} {info.unit}</b>. Razlika: <b>{delta(metric,previous.change)}</b>.</p>
      {/if}
      {#if outside(current)}
        <p class="hs-repeat">{past.length===1 ? 'Jedina usporediva noć' : occurrences===1 ? 'Pojedinačno odstupanje' : 'Ponovljeno odstupanje'} · {occurrences} od {past.length} usporedivih noći do odabranog jutra</p>
      {/if}
      <div class="hs-step">
        <b>Povijest mjerenja</b>
        {@render nightNav(true)}
      </div>
      <History nights={original} {current} {selected} {metric} {days} choose={index=>choose(index)}/>
      <div class="hs-sim" class:active={adjustment!==null}>
        {#if current.value!==null && hasRange && comparable(current)}
          <div class="hs-track">
            <label for="hs-value"><Icon name="sliders" size={17}/> Simulacija</label>
            <input type="range" id="hs-value" min={Math.min(info.min,current.value)} max={Math.max(info.max,current.value)} step={info.step}
              value={adjustment??current.value} aria-label={'Isprobaj vrijednost · '+info.name}
              aria-valuetext={fmt(metric,adjustment??current.value)+' '+info.unit}
              oninput={event=>simulation={source:night,value:event.currentTarget.valueAsNumber}}/>
            <button disabled={adjustment===null} onclick={()=>simulation=null}><Icon name="reset" size={16}/>Vrati</button>
          </div>
          {#if adjustment!==null && simulatedStatus}
            <div class="hs-warning" role="status">
              <div>Izvorno mjerenje <b>{fmtObserved(metric,current.value,measuredOnly,observedMcp(night))} {info.unit}</b></div>
              <div>Simulirana vrijednost <b>{fmt(metric,adjustment)} {info.unit}</b></div>
              <div>Razlika <b>{delta(metric,adjustment-current.value)}</b></div>
              <p>Simulirano stanje · {labels[simulatedStatus]}</p>
            </div>
          {/if}
        {:else}
          <p>Za simulaciju su potrebni mjerenje i usporediv osobni raspon.</p>
        {/if}
      </div>
    </section>
  </div>

  {#if personal && !measuredOnly}
    <details class="hs-help hs-log" bind:this={log}>
      <summary>Povijest odstupanja i nepotpuni podaci <Icon name="down" size={16}/></summary>
      <Outliers nights={logNights} jump={(index,id)=>jump(index+logStart,id)} selected={selected-logStart} {metric}/>
    </details>
  {:else if !personal}
    <div class="hs-examples" role="group" aria-label="Ogledne noći">
      <b>Primjeri</b>
      {#each examples as example}
        <button aria-pressed={selected===example.index && adjustment===null}
          onclick={()=>choose(example.index,example.id)}>{example.title}</button>
      {/each}
    </div>
  {/if}

  {#if standalone || !personal}
  <details class="hs-help">
    <summary><Icon name="info" size={18}/> Kako čitati Health Status?<Icon name="down" size={16}/></summary>
    <div>
      <p><b>{info.name}.</b> {info.note}</p>
      {#if measuredOnly}
        <p>Lokalna Garmin mjerenja prenose potvrdene vrijednosti. Osobne granice i odstupanja nisu dostupni.</p>
      {:else if personal}
        <p>Garmin Connect daje mjerenja, granice i odstupanja za svaku noć. {standalone?'Ova privatna snimka ne osvježava se automatski.':'Datum aplikacije određuje kraj razdoblja od 56 noći. Odabir jutra u alatu ostaje lokalan.'}</p>
      {:else}
        <p>Primjer koristi 56 izmišljenih noći. Raspon je lokalna procjena od 5. do 95. percentila najmanje 21 mjerenja u prethodnih 28 noći. Garminove osobne granice dostupne su u privatnom prikazu.</p>
      {/if}
      <p>Razlika uz stanje mjeri se do prekoračene granice. Kod Pulse Ox izražena je u postotnim bodovima. Ponavljanje broji noći s odstupanjem tog pokazatelja u dostupnoj povijesti do odabranog jutra, u oba smjera.</p>
      <p>Klizač uspoređuje simuliranu vrijednost s izvornim mjerenjem. Promjena noći ili pokazatelja poništava simulaciju. Sažetak i graf ostaju izvorni.</p>
    </div>
  </details>
  {/if}
</div>
