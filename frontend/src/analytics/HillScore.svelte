<script lang="ts">
  import { tick } from 'svelte';
  import { numberText } from '../lib/analyticsApi';
  import { zagrebToday } from '../lib/api';
  import HillLandscape from './HillLandscape.svelte';
  import HillTrend from './HillTrend.svelte';
  import HillPersonal from './HillPersonal.svelte';
  import type { HillSnapshot } from './hillPersonal';
  import { exampleHistory, dayLabel, metrics, observedHillDays, trend, windowDays, zoneOf, zones, type Metric, type Reading } from './hill';
  import { createChartDayActivities } from '../training/chartDayActivities.js';
  import './hill.css';

  let { standalone = false, snapshot = null, updated = null, issues = [], yearHistory=null, archiveOnly=false }: {
    yearHistory?: Reading[]|null, archiveOnly?:boolean, standalone?: boolean, snapshot?: HillSnapshot|null, updated?: string|null, issues?: string[]
  } = $props();
  const source = $derived.by(()=>{
    if(!yearHistory)return snapshot?.days ?? exampleHistory();
    const rows=new Map(yearHistory.map(r=>[r.date,{...r}]));
    for(const r of snapshot?.days??[]){
      const old=rows.get(r.date);rows.set(r.date,{date:r.date,
        // A confirmed dated score owns its components, even when one is missing.
        score:old?.score??r.score??null,
        strength:old?.score!=null?old.strength:r.strength??old?.strength??null,
        endurance:old?.score!=null?old.endurance:r.endurance??old?.endurance??null,
        vo2:old?.vo2??r.vo2??null});
    }
    return [...rows.values()].sort((a,b)=>a.date.localeCompare(b.date));
  });
  // Dated VO2 is authoritative when present; don't prefer stale native snapshots.
  // Extend the chart window only when the verified archive contains an actual
  // newer measurement. A missing current day must never create a new point.
  const sourceEnd = $derived.by(()=>{
    const latestLocal=yearHistory?.filter(r=>r.score!=null || r.strength!=null || r.endurance!=null || r.vo2!=null).at(-1)?.date;
    return snapshot ? (latestLocal && latestLocal>snapshot.end ? latestLocal : snapshot.end) : source.at(-1)!.date;
  });
  const latest = $derived(source.filter(d => d.score != null).at(-1));
  const stamp = new Intl.DateTimeFormat('hr-HR',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Zagreb'});
  const parts: Metric[] = ['strength', 'endurance', 'vo2'];
  const opened = zagrebToday();
  let today = $state(opened);
  let custom = $state<Reading[]>([]);
  let useCustom = $state(false);
  let formOpen = $state(false);
  let formDate = $state(opened);
  let formInput = $state<HTMLInputElement>();
  let trigger = $state<HTMLButtonElement>();
  // Keep the manual exercise and the Garmin selection independent, including during a refresh.
  let chosenSpan = $state<number>();
  const personalSpan = $derived(chosenSpan ?? 7);
  let personalDate = $state('');
  let personalMetric = $state<Metric>('score');
  let manualSpan = $state(28);
  let manualDate = $state('');
  let manualEnd = $state('');
  let manualMetric = $state<Metric>('score');
  const personalDays = $derived(windowDays(source, sourceEnd, personalSpan));
  const profileDays = $derived(snapshot && snapshot.end<sourceEnd
    ? windowDays(source,snapshot.end,personalSpan) : personalDays);
  const personalChartDays = $derived(!standalone && snapshot ? observedHillDays(personalDays, personalMetric) : personalDays);
  const personalDay = $derived(personalChartDays.some(d => d.date === personalDate) ? personalDate :
    personalChartDays.filter(d => d[!standalone && snapshot ? personalMetric : "score"] != null).at(-1)?.date ?? personalDays.filter(d => d.score != null).at(-1)?.date ?? sourceEnd);
  const days = $derived(useCustom ? windowDays(custom, manualEnd, manualSpan) : personalDays);
  const selected = $derived(useCustom ? manualDate : personalDay);
  const metric = $derived(useCustom ? manualMetric : personalMetric);
  const index = $derived(days.findIndex(d => d.date === selected));
  const day = $derived(days[index]);
  const scoreTrend = $derived(trend(days,'score'));
  const zone = $derived(zoneOf(day.score));
  const next = $derived(zones.find(z => z.start > (day.score ?? 100)));
  const duplicate = $derived(custom.some(row => row.date === formDate));
  const validDate = $derived(/^\d{4}-\d{2}-\d{2}$/.test(formDate) &&
    formDate >= '1990-01-01' && formDate <= today &&
    Number.isFinite(Date.parse(formDate)) && new Date(formDate).toISOString().slice(0, 10) === formDate);
  let rise = $state(30);
  let length = $state(500);

  // Only an explicit chart interaction may offer archived activity detail. Example/manual
  // datasets and the redacted Hill profile keys are never matched to archive identities.
  let chartDate = $state('');
  function chartPicker(node: HTMLElement, value: {anchor: string, day: string, measured: boolean}) {
    const picker = createChartDayActivities(node, {mode:'hill-run'});
    picker.select(value);
    return {update: (next: typeof value) => picker.select(next), destroy: () => picker.destroy()};
  }
  function selectChartDate(date: string) {
    selectDate(date);
    chartDate = date;
  }
  function selectMetric(key: Metric) {
    chartDate = '';
    if (useCustom) manualMetric = key;
    else personalMetric = key;
  }
  function selectDate(date: string) {
    if (useCustom) manualDate = date;
    else personalDate = date;
  }
  function selectSpan(n: number) {
    chartDate = '';
    if (useCustom) {
      manualSpan = n;
      if (!days.some(d => d.date === manualDate)) manualDate = manualEnd;
    } else {
      chosenSpan = n;
      if (personalDate && !personalDays.some(d => d.date === personalDate)) personalDate = '';
    }
  }
  function jumpToClimbs() {
    const target = document.getElementById('hill-personal');
    target?.focus({preventScroll:true});
    target?.scrollIntoView({block:'start'});
  }
  async function toggleForm() {
    formOpen = !formOpen;
    if (formOpen && today !== zagrebToday()) {
      formDate = today = zagrebToday();
    }
    await tick();
    (formOpen ? formInput : trigger)?.focus();
  }
  function addReading(event: SubmitEvent & {currentTarget: HTMLFormElement}) {
    event.preventDefault();
    if (duplicate || !validDate || !event.currentTarget.checkValidity()) return;
    const fields = new FormData(event.currentTarget);
    const value = (key: Metric) => fields.get(key) ? Number(fields.get(key)) : null;
    custom = [...custom, { date: formDate, score: value('score'), strength: value('strength'),
      endurance: value('endurance'), vo2: value('vo2') }].sort((a,b) => a.date.localeCompare(b.date));
    useCustom = true;
    manualDate = manualEnd = formDate;
    manualMetric = 'score';
    if (custom.length === 1) manualSpan = personalSpan;
    void toggleForm();
  }
</script>

<div class="hill-v2">
  {#if standalone}
    <div class="hill-tools">
      <div class="hill-source">
        <span>{useCustom ? 'Ručni unos' : snapshot ? 'Garmin Connect' : 'Ogledni podaci'} · Offline</span>
        {#if snapshot && !useCustom}
          <span>Podaci do {dayLabel(snapshot.end,true)} · {#if updated}Preuzeto <time datetime={updated}>{stamp.format(new Date(updated))}</time>{:else}Vrijeme dohvata nije poznato{/if}</span>
          {#if issues.length}<span class="hill-alert">Nepotpuni izvori · {issues.join(', ')}</span>{/if}
        {/if}
      </div>
      <div class="hill-controls">
        {#if useCustom}
          <label>Završni datum
            <select value={manualEnd} onchange={event => manualDate = manualEnd = event.currentTarget.value}>
              {#each custom as row}
                <option value={row.date}>{dayLabel(row.date,true)}</option>
              {/each}
            </select>
          </label>
        {/if}
        {#if custom.length}
          <button onclick={() => {useCustom = !useCustom; formOpen = false;}}>{useCustom ? (snapshot ? 'Prikaži Garmin' : 'Prikaži primjer') : 'Moji unosi'}</button>
        {/if}
        <button bind:this={trigger} aria-expanded={formOpen} onclick={toggleForm}>
          {formOpen ? 'Zatvori unos' : '＋ Unesi sa sata'}
        </button>
      </div>
    </div>
  {/if}
  {#if formOpen}
    <form class="hill-form" autocomplete="off" onsubmit={addReading}>
      <p>Prepiši rezultat sa sata. Ostala su polja opcionalna. Unosi su odvojeni od {snapshot ? 'Garminovih zapisa' : 'primjera'} i nestaju nakon ponovnog učitavanja stranice.</p>
      <div>
        <label>Datum<input bind:this={formInput} type="date" placeholder="YYYY-MM-DD" min="1990-01-01"
          onfocus={() => today = zagrebToday()} oninput={() => today = zagrebToday()}
          max={today} required bind:value={formDate} /></label>
        <label>Hill Score<input required type="number" name="score" min="0" max="100" step="1" placeholder="0 – 100" /></label>
        {#each parts as part}
          <label>{metrics[part].name}
            <input type="number" name={part} min={part==='vo2'?1:0} max={part==='vo2'?120:100}
              step={part==='vo2'?0.1:1} placeholder={part==='vo2'?'ml/kg/min':'0 – 100'} />
          </label>
        {/each}
        <button disabled={duplicate || !validDate} type="submit">Dodaj mjerenje</button>
      </div>
      {#if duplicate}<p role="alert">Za taj datum već postoji unos. Odaberi drugi dan.</p>{/if}
      {#if !validDate}<p role="alert">Unesi valjan datum od 1. 1. 1990. do danas (YYYY-MM-DD).</p>{/if}
    </form>
  {/if}

  <div class="hill-overview">
    <div class="hill-hero hill-card">
      <div class="hill-readout" aria-live="polite" aria-atomic="true">
        <div class="hill-heading">
          <svelte:element this={standalone ? 'h1' : 'h2'}>Hill Score</svelte:element>
          {#if snapshot && !useCustom}
            <button disabled={archiveOnly || personalSpan>90} onclick={jumpToClimbs}>Moji usponi ↓</button>
          {/if}
        </div>
        <div class="hill-result-row">
          <div class="hill-result">
            <div class="hill-score"><b>{day.score ?? '—'}</b> / 100</div>
            <div>
              <strong class="score-ink" style:--class-ink={zone?.color}>{zone?.name ?? (day.score == null ? 'Bez mjerenja' : 'Izvan zona')}</strong>
              <time datetime={selected}>{day.score == null ? 'Odabrano' : 'Mjerenje'} · {dayLabel(selected,true)}</time>
            </div>
          </div>
          <div class="hill-art"><HillLandscape /></div>
        </div>
        {#if snapshot && !useCustom && metric==='score' && latest && latest.date !== sourceEnd && selected !== latest.date}
          <button class="hill-latest" onclick={() => {
            if (latest && latest.date < days[0].date) selectSpan(yearHistory && latest.date < source.at(-90)!.date ? 365 : 90);
            if (latest) selectDate(latest.date);
          }}>Zadnje mjerenje · {latest.score} · {dayLabel(latest.date,true)} ↗</button>
        {/if}
      </div>
      <div class="hill-scale">
        <div aria-hidden="true">
          {#each zones as z}
            <i style:background={z.color} style:flex={z.end-z.start+1}></i>
          {/each}
          {#if zone && day.score != null}
            <b style:left={day.score-0.5+'%'}></b>
          {/if}
        </div>
        <span>1</span>
        {#if zone && next && day.score != null}Sljedeća razina od {next.start} (+{next.start-day.score})
        {:else if zone}Najviša razina{/if}
        <span>100</span>
      </div>
      <div class="hill-change">
        {#if scoreTrend.change != null && scoreTrend.first && scoreTrend.last}
          <b>{scoreTrend.change>0?'+':''}{numberText(scoreTrend.change)}</b>
          <span>Promjena · {dayLabel(scoreTrend.first.date)} – {dayLabel(scoreTrend.last.date,true)}</span>
        {:else}
          <span>{scoreTrend.count ? 'Samo jedno mjerenje' : 'Nema mjerenja'} u {days.length} dana</span>
        {/if}
      </div>
    </div>
    <div class="hill-parts" role="group" aria-label="Sastavnice rezultata">
      {#each parts as part}
        <button class="hill-part" style:--accent={metrics[part].color} aria-pressed={metric===part}
          aria-label={'Prikaži trend · '+metrics[part].name+' · '+(day[part]==null?'Bez mjerenja':numberText(day[part]))+' · '+metrics[part].note}
          onclick={() => selectMetric(part)}>
          <svg aria-hidden="true" viewBox="0 0 24 24">
            {#if part==='strength'}<path d="M14 2 4 14h7l-1 8 10-13h-7z"/>
            {:else if part==='endurance'}<path d="m2 19 6-10 3 5 5-10 6 15H2m11-9 3 2 2-3"/>
            {:else}<path d="M2 12h5l3-9 4 18 3-9h5"/>{/if}
          </svg>
          <span><strong>{metrics[part].name}</strong><small>{metrics[part].note}</small></span>
          <b>{numberText(day[part])}</b>
        </button>
      {/each}
    </div>
  </div>

  <HillTrend trimTrailing={!standalone && !useCustom && !!snapshot} connectMissing={!standalone && !useCustom && !!snapshot} annual={!useCustom && !!yearHistory} {days} {index} {metric} onMetric={selectMetric} onSelect={selectChartDate} onSpan={selectSpan} />
  {#if !standalone && !useCustom && snapshot && chartDate === selected && day?.[metric] != null}
    <div use:chartPicker={{anchor: sourceEnd, day: selected, measured: true}}></div>
  {/if}

  {#if snapshot && (archiveOnly || personalSpan>90) && !useCustom}
    <p class="hill-history-note">{#if personalSpan>90}Godisnja arhiva prikazuje rezultat i sastavnice kad postoje. Profili aktivnosti nisu godisnje arhivirani.{:else}Arhiva prikazuje dostupne rezultate bez profila pojedinih aktivnosti.{/if}{#if !archiveOnly} <button type="button" onclick={()=>selectSpan(90)}>Profili za 90 dana</button>{/if}</p>
  {:else if snapshot}
    <div hidden={useCustom}>
      {#if snapshot.end<sourceEnd}
        <p class="hill-history-note">Ocjena i graf uključuju novija mjerenja. Profili aktivnosti dostupni su do {dayLabel(snapshot.end,true)}</p>
      {/if}
      <HillPersonal {snapshot} days={profileDays} selected={personalDay} onSelect={date => {
        chartDate = '';
        if(!personalDays.some(row=>row.date===date))chosenSpan=90;
        personalDate = date;
      }} />
    </div>
  {/if}

  <div class="hill-help hill-card">
  <details class="hill-guide">
    <summary>Kako Garmin određuje Hill Score?</summary>
    <div class="hill-info">
      <div>
        <p>Hill Score opisuje sposobnost trčanja uzbrdo. Garmin uzima u obzir intenzivne napore, trajanje uspona, svladanu visinu i procjenu trkačkog VO₂ max iz posljednja dva mjeseca. Noviji treninzi imaju veći utjecaj u višemjesečnoj povijesti.</p>
        <p>Promjena između mjerenja može obuhvatiti više treninga.</p>
      </div>
      <ul>
        {#each zones as z}
          <li style:--zone={z.color} class:current={z.start === zone?.start}>
            <span>{z.start} – {z.end}</span>{z.name}{z.start === zone?.start ? ' ✓' : ''}
          </li>
        {/each}
      </ul>
    </div>
  </details>
  <details class="hill-guide">
    <summary>Isprobaj nagib uspona · simulacija</summary>
    <p>Garmin pri trčanju, hodanju i planinarenju na otvorenom prepoznaje uzbrdice. Primjer prati hrvatski priručnik i koristi prag iznad 2 %. Neki priručnici uključuju i točno 2 %.</p>
    <div class="hill-slope">
      <label>Vodoravna udaljenost · {length} m
        <input type="range" min="100" max="1000" step="50" bind:value={length} />
      </label>
      <label>Visinska razlika · {rise} m
        <input type="range" min="0" max="50" step="1" bind:value={rise} />
      </label>
      <output>{numberText(100*rise/length,2)} % · {rise*100 > length*2 ? 'Iznad praga' : rise*100 === length*2 ? 'Na pragu' : 'Ispod praga'}</output>
    </div>
    <p>Nagib je omjer visinske razlike i vodoravne udaljenosti izražen u postocima. Ovaj primjer ne mijenja rezultat.</p>
  </details>
  </div>
</div>
