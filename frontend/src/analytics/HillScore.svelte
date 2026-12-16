<script lang="ts">
  import { tick } from 'svelte';
  import { numberText } from '../lib/analyticsApi';
  import { zagrebToday } from '../lib/api';
  import HillLandscape from './HillLandscape.svelte';
  import HillTrend from './HillTrend.svelte';
  import HillPersonal from './HillPersonal.svelte';
  import type { HillSnapshot } from './hillPersonal';
  import { exampleHistory, dayLabel, metrics, windowDays, zoneOf, zones, type Metric, type Reading } from './hill';
  import './hill.css';

  let { standalone = false, snapshot = null }: { standalone?: boolean, snapshot?:HillSnapshot|null } = $props();
  const source = $derived(snapshot?.days ?? exampleHistory());
  function lastDay() { return source.at(-1)!.date; }
  const parts: Metric[] = ['strength', 'endurance', 'vo2'];
  const opened = zagrebToday();
  let today = $state(opened);
  let custom = $state<Reading[]>([]);
  let useCustom = $state(false);
  let formOpen = $state(false);
  let formDate = $state(opened);
  let formInput = $state<HTMLInputElement>();
  let trigger = $state<HTMLButtonElement>();
  let span = $state(28);
  let end = $state(lastDay());
  let selected = $state(lastDay());
  let metric = $state<Metric>('score');
  const history = $derived(useCustom ? custom : source);
  const days = $derived(windowDays(history, end, span));
  const index = $derived(days.findIndex(d => d.date === selected));
  const day = $derived(days[index]);
  const zone = $derived(zoneOf(day.score));
  const next = $derived(zones.find(z => z.start > (day.score ?? 100)));
  const duplicate = $derived(custom.some(row => row.date === formDate));
  const validDate = $derived(/^\d{4}-\d{2}-\d{2}$/.test(formDate) &&
    formDate >= '1990-01-01' && formDate <= today &&
    Number.isFinite(Date.parse(formDate)) && new Date(formDate).toISOString().slice(0, 10) === formDate);
  let rise = $state(30);
  let length = $state(500);

  function chooseEnd(date: string) {
    selected = end = date;
  }
  function changeSource(manual: boolean) {
    useCustom = manual;
    chooseEnd((manual ? custom : source).at(-1)!.date);
    formOpen = false;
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
    chooseEnd(formDate);
    metric = 'score';
    void toggleForm();
  }
</script>

<div class="hs">
  {#if standalone}
  <div class="hs-tools">
    <div class="hs-title">Trening &amp; Load<h1>Hill Score</h1></div>
    <div class="hs-source">
      <span class="hs-light" style:background={snapshot && !useCustom ? '#81e1b4' : undefined}></span>
      {useCustom ? 'Ručni unos' : snapshot ? 'Garmin Connect · do '+dayLabel(snapshot.end,true) : 'Ogledni podaci'}
      {#if custom.length}
        <button onclick={() => changeSource(!useCustom)}>{useCustom ? (snapshot ? 'Prikaži Garmin' : 'Prikaži primjer') : 'Moji unosi'}</button>
      {/if}
    </div>
    <div class="hs-controls">
      {#if useCustom}
        <label>Završni datum
          <select value={end} onchange={event => chooseEnd(event.currentTarget.value)}>
            {#each custom as row}
              <option value={row.date}>{dayLabel(row.date,true)}</option>
            {/each}
          </select>
        </label>
      {/if}
      <button bind:this={trigger} aria-expanded={formOpen} onclick={toggleForm}>
        {formOpen ? 'Zatvori unos' : '＋ Unesi sa sata'}
      </button>
    </div>
  </div>
  {/if}
  {#if formOpen}
    <form class="hs-form" autocomplete="off" onsubmit={addReading}>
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

  <div class="hs-overview">
    <div class="hs-hero">
      <HillLandscape />
      <div class="hs-readout" aria-live="polite" aria-atomic="true">
        <time datetime={selected}>{dayLabel(selected, true)}</time>
        <div class="hs-score"><b>{day.score ?? '—'}</b> / 100</div>
        <strong style:color={zone?.color}>{zone?.name ?? (day.score == null ? 'Bez mjerenja' : 'Izvan zona')}</strong>
      </div>
      <div class="hs-scale">
        <div aria-hidden="true">
          {#each zones as z}
            <i style:background={z.color} style:flex={z.end-z.start+1}></i>
          {/each}
          {#if zone && day.score != null}
            <b style:left={day.score-0.5+'%'}></b>
          {/if}
        </div>
        <span>1</span>
        {#if zone && next}Sljedeća zona od {next.start}{snapshot && day.score != null ? ' (+'+(next.start-day.score)+')' : ''}
        {:else if zone}Najviša zona{/if}
        <span>100</span>
      </div>
    </div>

    <div class="hs-parts">
      {#each parts as part}
        <button class="hs-part" style:--accent={metrics[part].color} aria-pressed={metric===part}
          aria-label={'Prikaži trend · '+metrics[part].name+' · '+numberText(day[part])+' · '+metrics[part].note}
          onclick={() => metric = part}>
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

  <HillTrend {days} {index} bind:metric onSelect={d => selected = d}
    onSpan={n => { span = n; selected = end; }} />

  {#if snapshot && !useCustom}
    <HillPersonal {snapshot} {days} {selected} onSelect={date => selected = date} />
  {/if}

  <details class="hs-guide">
    <summary>Kako Garmin određuje Hill Score?</summary>
    <div class="hs-info">
      <div>
        <p>Hill Score opisuje sposobnost trčanja uzbrdo. Garmin uzima u obzir intenzivne napore, trajanje uspona, svladanu visinu i procjenu trkačkog VO₂ max iz posljednja dva mjeseca. Noviji treninzi imaju veći utjecaj u višemjesečnoj povijesti.</p>
        <p>Garmin ne navodi točne pondere. Ovaj prikaz koristi gotov rezultat. Promjena na grafu pokazuje razliku između dvaju mjerenja, bez pripisivanja bodova pojedinom treningu.</p>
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
  <details class="hs-guide">
    <summary>Isprobaj nagib uspona</summary>
    <p>Garmin pri trčanju, hodanju i planinarenju na otvorenom prepoznaje uzbrdice. Primjer prati hrvatski priručnik i koristi prag iznad 2 %. Neki priručnici uključuju i točno 2 %.</p>
    <div class="hs-slope">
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
