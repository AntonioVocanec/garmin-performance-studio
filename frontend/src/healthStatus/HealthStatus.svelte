<script lang="ts">
  import Icon from './Icon.svelte';
  import History from './History.svelte';
  import { ids, type Metric, type Report, type Status } from './model';
  import { dateLabel, examples, fmt, labels, last, metrics, outside, rangeText } from './demo';
  import Outliers from './Outliers.svelte';
  import './health.css';

  let {standalone = false, history:original, personal=true}: {standalone?: boolean; history: Report[]; personal?:boolean} = $props();
  let selected = $state(last);
  let metric = $state<Metric>('heart');
  let days = $state(14);
  const night = $derived(original[selected]);
  const date = $derived(night.date);
  // A simulated reading belongs only to its source snapshot, even after a silent sync.
  let simulation = $state.raw<{source:Report; value:number} | null>(null);
  const adjustment = $derived(simulation?.source===night ? simulation.value : null);
  const edited = $derived(adjustment!==null && adjustment!==night.readings[metric].value);
  const rows = $derived(ids.map(id=>{
    const reading = night.readings[id];
    if (metric!==id || !edited || adjustment===null) return {id,...reading};
    const status: Status = reading.low===null || reading.high===null ? reading.status :
      adjustment < reading.low ? 'low' : adjustment > reading.high ? 'high' : 'within';
    return {id,...reading,value:adjustment,status};
  }));
  const current = $derived(rows.find(row=>row.id===metric)!);
  const info = $derived(metrics[metric]);
  const count = $derived(personal && !edited ? night.outliers : rows.filter(outside).length);
  const compared = $derived(rows.filter(row=>outside(row)||row.status==='within').length);
  const summary = $derived(!compared ? (personal ? night.outliers===null ? 'Bez zapisa' : 'Bez usporedbe' :
    rows.every(r=>r.status==='missing') ? 'Bez mjerenja' : 'Kalibracija')
    : count===0 ? 'Bez odstupanja' : count===1 ? '1 odstupanje' : count+' odstupanja');
  const difference = $derived(current.status==='high' ? current.value! - current.high! :
    current.status==='low' ? current.low! - current.value! : null);
  let overview: HTMLDivElement;
  let detail: HTMLElement;

  function choose(index: number, id = metric) {
    selected = index;
    metric = id;
    simulation = null;
  }

  function showMetric(id:Metric, event:MouseEvent) {
    if (metric!==id) choose(selected,id);
    if (event.detail>0 && detail.getBoundingClientRect().top > window.innerHeight*.45) {
      detail.scrollIntoView({block:'nearest'});
    }
  }
  function focusReport(target:HTMLElement | null) {
    if (!target) return;
    target.focus({preventScroll:true});
    const align=()=>target.scrollIntoView({block:'start',behavior:'instant'});
    align();
    // WebKit can restore the old scroll position at the end of a touch gesture.
    requestAnimationFrame(()=>{
      if (target.isConnected && document.activeElement===target) align();
    });
  }
  function jump(index:number, id:Metric) {
    choose(index,id);
    focusReport(overview);
  }
</script>

<div class="hs" class:standalone>
  {#if standalone}
    <div class="hs-brand">
      <div><Icon name="logo" size={34}/> Garmin Performance Studio <span>Trening &amp; Load</span></div>
      <span><Icon name="offline" size={17}/> {personal?'Privatno · offline':'Izvanmrežna proba'}</span>
    </div>
  {/if}

  <div class="hs-heading" bind:this={overview} tabindex="-1">
    <div>
      {#if standalone}<h1>Health Status</h1>{:else}<h2>Noćna mjerenja</h2>{/if}
      {#if personal}
        <p>Garmin Connect · {dateLabel(original[0].date,true)} – {dateLabel(original[last].date)}</p>
      {:else}
        <p>Ogledni podaci · lokalna procjena raspona</p>
      {/if}
    </div>
    {#if personal}<button class="hs-jump" onclick={()=>focusReport(document.getElementById('hs-outliers'))}>Sve noći s odstupanjima <Icon name="down" size={16}/></button>{/if}
    <div class="hs-date" role="group" aria-label={personal?'Garminov datum buđenja':'Datum buđenja u oglednom primjeru'}>
      <button aria-label="Prethodna noć" disabled={selected===0} onclick={()=>choose(selected-1)}><Icon name="left" size={19}/></button>
      <label>
        <Icon name="calendar" size={17}/>{dateLabel(date)}
        <select aria-label="Datum buđenja" value={selected} onchange={event=>choose(Number(event.currentTarget.value))}>
          {#each original as night,i}<option value={i}>{dateLabel(night.date)}</option>{/each}
        </select>
      </label>
      <button aria-label="Sljedeća noć" disabled={selected===last} onclick={()=>choose(selected+1)}><Icon name="right" size={19}/></button>
    </div>
  </div>

  <div class="hs-grid">
    <div class="hs-overview hs-box">
      <div class="hs-summary" role="status">
        <span class="hs-moon"><Icon name="moon" size={29}/></span>
        <div>
          <strong>{summary}</strong>
          {#if personal && edited}<p class="hs-warning">Simulacija · izvorni zapis je sačuvan</p>{/if}
          <p>Uspoređeno {compared} od 5 pokazatelja</p>
        </div>
      </div>
      <div class="hs-rows" role="group" aria-label="Noćni pokazatelji">
        {#each rows as row}
          {@const def = metrics[row.id]}
          <button class="hs-row" data-status={row.status} aria-pressed={metric===row.id}
            aria-controls="hs-detail" onclick={event=>showMetric(row.id,event)}>
            <span class="hs-icon"><Icon name={row.id} size={23}/></span>
            <span class="hs-name">{def.name}<span>{row.status==='high'?'↑ ':row.status==='low'?'↓ ':''}{labels[row.status]}</span></span>
            <span class="hs-amount">{fmt(row.id,row.value)}{#if row.value!=null} <small>{def.unit}</small>{/if}</span>
            <Icon name="right" size={16}/>
          </button>
        {/each}
      </div>
    </div>

    <div class="hs-detail hs-box" id="hs-detail" bind:this={detail} data-status={current.status}>
      <div class="hs-top">
        <h3>{info.name}</h3>
        <div class="hs-period" role="group" aria-label="Razdoblje grafa">
          {#each [7,14,28] as n}
            <button aria-pressed={days===n} onclick={()=>days=n}>{n} noći</button>
          {/each}
        </div>
      </div>
      <div class="hs-values" aria-live="polite" aria-atomic="true">
        <span class="hs-hidden">{info.name}, {dateLabel(date)}</span>
        <div><strong>{fmt(metric,current.value)}</strong> {current.value===null?'':info.unit}</div>
        <span class="hs-badge">
          {#if difference!=null}
            {current.status==='high'?'↑':'↓'} {fmt(metric,difference,false)} {metric==='oxygen'?'p. b.':info.unit} {current.status==='high'?'iznad':'ispod'} raspona
          {:else}{labels[current.status]}{/if}
        </span>
        {#if edited}<span class="hs-edited">{personal?'Simulacija':'Izmijenjeno'}</span>{/if}
      </div>
      <p class="hs-baseline">
        {#if current.low!==null}
          Osobni raspon <b>{rangeText(metric,current)}</b> · {personal?'Garmin Connect':current.count+' od 28 noći'}
        {:else if personal}
          {night.outliers===null?'Garmin Connect nema zapis za ovu noć.':'Osobni raspon nije dostupan.'}
        {:else}
          Za raspon treba 21 mjerenje u prethodnih 28 noći. Dostupno je {current.count}.
        {/if}
      </p>
      <div class="hs-step" role="group" aria-label="Odabir noći na grafu">
        <button aria-label="Prethodna noć na grafu" disabled={selected===0} onclick={()=>choose(selected-1)}><Icon name="left" size={18}/></button>
        <time datetime={date}>{dateLabel(date)}</time>
        <button aria-label="Sljedeća noć na grafu" disabled={selected===last} onclick={()=>choose(selected+1)}><Icon name="right" size={18}/></button>
      </div>
      <History nights={original} {current} {selected} {metric} {days} choose={index=>choose(index)}/>
      <div class="hs-key">
        <span><i></i>Osobni raspon</span><span><i></i>Odstupanje</span>
        {#if personal}<span>× Bez mjerenja</span>{:else if current.low===null}<span>● Kalibracija</span>{/if}
        <span>Odaberi noć na grafu</span>
      </div>
      <div class="hs-sim">
        {#if current.value!==null && current.status!=='unknown'}
          <label for="hs-value"><Icon name="sliders" size={17}/> {personal?'Simulacija':'Isprobaj vrijednost'}</label>
          <input type="range" id="hs-value" min={Math.min(info.min,night.readings[metric].value!)} max={Math.max(info.max,night.readings[metric].value!)} step={info.step}
            value={current.value} aria-label={'Isprobaj vrijednost · '+info.name}
            aria-valuetext={fmt(metric,current.value)+' '+info.unit}
            oninput={event=>simulation={source:night,value:event.currentTarget.valueAsNumber}}/>
          <button disabled={!edited} onclick={()=>simulation=null}><Icon name="reset" size={16}/>Vrati</button>
        {:else}
          <span>Odaberi noć s dostupnim mjerenjem.</span>
        {/if}
      </div>
      {#if personal && current.value!==null}
        <p class="hs-source">Garmin · {fmt(metric,night.readings[metric].value)} {info.unit} · {labels[night.readings[metric].status]}</p>
      {/if}
    </div>
  </div>

  {#if personal}
    <Outliers nights={original} {jump} {selected} {metric}/>
  {:else}
  <div class="hs-examples" role="group" aria-label="Ogledne noći">
    <b>Primjeri</b>
    {#each examples as example}
      <button aria-pressed={selected===example.index && !edited}
        onclick={()=>choose(example.index,example.id)}>{example.title}</button>
    {/each}
  </div>
  {/if}

  <details class="hs-help">
    <summary><Icon name="info" size={18}/> Kako čitati Health Status?<Icon name="down" size={16}/></summary>
    <div>
      <p><b>{info.name}.</b> {info.note}</p>
      {#if personal}
      {#if standalone}
        <p>Ova privatna datoteka sadrži podatke preuzete iz Garmin Connecta. Otvara se bez interneta i ne osvježava se automatski. Datum označava jutro nakon spavanja.</p>
      {:else}
        <p>Datum označava jutro nakon spavanja. Prikaz obuhvaća 56 noći do datuma odabranog u aplikaciji. Unutar grafa možeš pregledati druge noći bez promjene datuma aplikacije. Dok je alat otvoren, najnoviji tjedan provjerava se svakih pet minuta, a stariji tjedni svakih šest sati.</p>
      {/if}
      <p>Vrijednosti, granice, statusi i broj odstupanja dolaze iz Garminova zapisa za svaku noć. Plavi pojas označava tadašnji osobni raspon. Narančaste točke označavaju odstupanja. Razlika uz vrijednost računa se do prekoračene granice. Za Pulse Ox razlika je u postotnim bodovima.</p>
      <p>Klizač privremeno simulira drukčije mjerenje prema istim granicama. Gumb Vrati ili promjena odabira vraća izvorno mjerenje. Popis odstupanja uvijek prikazuje izvorne podatke. Odstupanje samo po sebi ne utvrđuje uzrok ni dijagnozu.</p>
      {:else}
      <p>Datum označava jutro nakon spavanja. Ova proba koristi 56 izmišljenih noći, neovisno o datumu u aplikaciji. Promjene klizačem vrijede samo za odabranu noć i pokazatelj. Promjenom odabira vraćaju se ogledne vrijednosti.</p>
      <p>Garmin obično treba 3 do 4 tjedna noćnih mjerenja. U ovoj probi za svaku noć zasebno uzimamo prethodnih 28 noći. Ako imamo barem 21 mjerenje, plavi pojas pokazuje raspon od 5. do 95. percentila, uključujući granice. To je procjena za probu. Garminova točna formula nije potvrđena.</p>
      <p>Plave točke su unutar raspona, narančaste izvan njega. Sive označavaju kalibraciju, a × izostanak mjerenja. U sažetak ulaze samo pokazatelji s mjerenjem i rasponom. Odstupanje samo po sebi ne utvrđuje uzrok ni dijagnozu.</p>
      {/if}
    </div>
  </details>
</div>
