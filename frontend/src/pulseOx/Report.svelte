<script lang="ts">
  import { tick, untrack } from 'svelte';
  import { shift, summarize, windowPoints, type Point, type Series } from './model';
  import { ascent } from './scenario';
  import Plot from './Plot.svelte';

  let { personal, note = '', offline = false }: {
    personal: Series | null; note?: string; offline?: boolean;
  } = $props();
  type Span = 7 | 28 | 24;
  let demo = $state(untrack(() => !personal));
  const profiles = $derived(personal?.profiles ?? []);
  let index = $state(untrack(() => Math.max(0, profiles.map(d => !d.through).lastIndexOf(true))));
  let span = $state<Span>(untrack(() => personal && !profiles.length ? 7 : 24));
  const series = $derived(demo || !personal ? ascent : personal);
  const hourly = $derived(span === 24);
  const profile = $derived(!demo && hourly ? profiles[index] : undefined);
  const points = $derived(profile?.hours ?? windowPoints(series, span));
  const showElevation = $derived(points.some(p => p.elevation != null));
  const lastMeasured = () => Math.max(0, points.map(p => p.spo2 != null).lastIndexOf(true));
  let selected = $state(untrack(() => demo ? 15 : profile ? lastMeasured() : 6));
  const latest = $derived(profile ? profile.latest : series.latest);
  const heights = $derived(points.flatMap(p => p.samples?.map(pair => pair[1]) ?? []));
  const measuredHeight = $derived(points.filter(p => p.elevation != null).length);
  const dailyAverage = $derived(profile?.average ?? series.days.find(d => d.date === profile?.date)?.spo2);
  const canOpen = $derived(!demo && !hourly && profiles.some(d => d.date === points[selected]?.date));
  const stats = $derived(summarize(points));
  const focus = $derived(points[selected]);
  const previous = $derived(summarize(windowPoints({...series, end:shift(series.end, -span)}, span)));
  const change = $derived(!demo && stats.count === span && previous.count === span ?
    stats.mean! - previous.mean! : null);
  let simulationButton = $state<HTMLButtonElement>();
  function difference(value: number) {
    if (Math.abs(value) < 1e-10) return 'Bez promjene';
    if (Math.abs(value) < 0.05) return (value > 0 ? 'Porast' : 'Pad') + ' manji od 0,1 postotnog boda';
    return (value > 0 ? '+' : '') + fmt(value) + ' post. bod.';
  }
  const fmt = (n: number | null, digits = 1) => n == null ? '—' :
    n.toLocaleString('hr-HR', {maximumFractionDigits:digits});
  const day = (date: string) => new Date(date+'T12:00Z').toLocaleDateString('hr-HR', {
    day:'numeric', month:'short', year:'numeric', timeZone:'UTC'
  });
  const pad = (n: number) => String(n).padStart(2,'0');
  const label = (p: Point) => p.hour == null ? day(p.date) :
    pad(p.hour) + ':00 – ' + pad(p.hour) + ':59' + (p.zone ? ' ' + p.zone : '');
  const ranges = $derived<Span[]>(demo || profiles.length ? [24,7,28] : [7,28]);
  function chooseDay(i:number) {
    if (i < 0 || i >= profiles.length) return;
    index = i;
    chooseSpan(24);
  }
  function chooseSpan(value: Span) {
    span = value;
    selected = value === 24 ? demo ? 15 : lastMeasured() : value - 1;
  }
  function chooseSource(value: boolean) {
    if (demo === value) return;
    demo = value;
    chooseSpan(demo || profiles.length ? 24 : 7);
  }
  async function openSimulation() {
    chooseSource(true);
    await tick();
    simulationButton?.focus({preventScroll:true});
    simulationButton?.scrollIntoView({block:'center', behavior:'instant'});
  }
</script>

{#snippet arrow(back: boolean)}
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d={back ? 'M12 4 6 10l6 6' : 'm8 4 6 6-6 6'}/>
  </svg>
{/snippet}

<div class="ox" class:offline>
  <div class="toolbar">
    {#if personal}
      <div class="toggle" role="group" aria-label="Izvor podataka">
        <button aria-pressed={!demo} onclick={() => chooseSource(false)}>
          <svg aria-hidden="true" width="19" height="19" viewBox="0 0 20 20"><path d="M1 10h4l3-7 4 14 3-7h4"/></svg>
          Moji podaci
        </button>
        <button bind:this={simulationButton} aria-pressed={demo} onclick={() => chooseSource(true)}>
          <svg aria-hidden="true" width="19" height="19" viewBox="0 0 20 20"><path d="m1 16 7-12 4 7 3-5 4 10H1Z"/></svg>
          Simulacija uspona
        </button>
      </div>
    {/if}
    <span class="source" class:demo>{demo ? 'Simulacija · izmišljeni podaci' : profiles.length ? 'Garmin Connect · osobna mjerenja' : offline ? 'Garmin · lokalna arhiva' : 'Garmin · dnevni sažeci'}</span>
  </div>
  <div class="card">
    <div class="top">
      <div>
        <h2>{hourly ? 'SpO₂ tijekom dana' : 'Dnevni prosjeci SpO₂'}</h2>
        {#if profile && profiles.length > 1}
          <div class="date-picker">
            <button aria-label="Prethodni dan" disabled={index===0} onclick={() => chooseDay(index-1)}>{@render arrow(true)}</button>
            <select aria-label="Dan mjerenja" value={index} onchange={e => chooseDay(Number(e.currentTarget.value))}>
              {#each profiles as d,i}<option value={i}>{day(d.date)}{d.through ? ' · do ' + d.through : ''}</option>{/each}
            </select>
            <button aria-label="Sljedeći dan" disabled={index===profiles.length-1} onclick={() => chooseDay(index+1)}>{@render arrow(false)}</button>
          </div>
        {:else}
          <div class="dates">{#if !hourly && points.length}{day(points[0].date)} – {/if}{day(series.end)}{hourly ? profile?.through ? ' · do ' + profile.through : ' · 00 – 24 h' : ''}</div>
        {/if}
      </div>
      <div class="toggle periods" role="group" aria-label="Razdoblje">
        {#each ranges as range}
          <button aria-pressed={range === span} onclick={() => chooseSpan(range)}>{range === 24 ? demo ? '24 h' : 'Po satu' : range + ' dana'}</button>
        {/each}
      </div>
    </div>

    {#if !demo && note}<p role="status">{note}</p>{/if}
    <div class="stats">
      <div><span>{profile ? 'Prosjek po satima' : 'Prosjek SpO₂'}</span><strong>{fmt(stats.mean)}{#if stats.mean != null}<small> %</small>{/if}</strong></div>
      <div><span>Raspon SpO₂</span><strong>{#if stats.min != null}{fmt(stats.min)}{stats.min !== stats.max ? '–' + fmt(stats.max) : ''}<small> %</small>{:else}—{/if}</strong></div>
      <div><span>{hourly ? 'Sati' : 'Dani'} sa SpO₂</span><strong>{stats.count}<small> / {points.length}</small></strong></div>
      {#if profile && heights.length}
        <div><span>Raspon visine</span><strong>{fmt(Math.min(...heights),0)}–{fmt(Math.max(...heights),0)}<small> m</small></strong></div>
      {:else if latest}
        <div><span>Zadnje očitanje {latest.time ?? ''}</span><strong>{fmt(latest.value)}<small> %</small></strong></div>
      {/if}
    </div>

    {#if stats.count || showElevation}
      <div class="legend">
        <span>SpO₂</span>
        {#if showElevation}<span class="alt">Nadmorska visina</span>{/if}
        {#if profile}<span class="change">Visina u {measuredHeight} od {points.length} sati · {heights.length} uzoraka</span>{/if}
        {#if change != null}
          <span class="change">{difference(change)} u odnosu na prethodnih {span} dana</span>
        {/if}
      </div>
      <Plot {points} {selected} {showElevation} onselect={i => selected = i}/>
      <div class="cursor">
        <button aria-label="Prethodno razdoblje na grafu" disabled={!selected} onclick={() => selected--}>{@render arrow(true)}</button>
        <div class="reading" aria-live="polite" aria-atomic="true">
          <b>{demo ? 'Simulacija · ' : ''}{label(focus)}</b>
          <span>{focus.spo2 == null ? 'Nema mjerenja SpO₂' : 'SpO₂ ' + fmt(focus.spo2) + ' %'}</span>
          {#if showElevation}<span class="alt">{focus.elevation == null ? 'Nema visine' : 'Visina ' + fmt(focus.elevation,0) + ' m'}</span>{/if}
        </div>
        <button aria-label="Sljedeće razdoblje na grafu" disabled={selected === points.length-1} onclick={() => selected++}>{@render arrow(false)}</button>
      </div>
      {#if canOpen}
        <button class="drill" onclick={() => chooseDay(profiles.findIndex(d => d.date === focus.date))}>Prikaži sate za {day(focus.date)} ↗</button>
      {/if}
    {:else}
      <p class="empty">Nema dnevnih prosjeka SpO₂ za odabrano razdoblje.</p>
    {/if}
    <p class="hint">
      {#if demo}
        {hourly ? 'Usporedi satne prosjeke SpO₂ s visinom. U 10 i 17 sati nedostaju očitanja SpO₂.' : 'Obje krivulje prikazuju dnevne prosjeke u simulaciji uspona.'}
      {:else if profile}
        {#if dailyAverage != null}Garminov dnevni prosjek iznosi <b>{fmt(dailyAverage)} %</b>. {/if}
        {#if latest}Zadnje očitanje u {latest.time} iznosi <b>{fmt(latest.value)} %</b>. {/if}
        {#if profile.through}Podaci su dostupni do {profile.through}. {/if}
        {#if showElevation}{points.some(p => p.calculated) ? 'Za sate bez Garminove satne visine prikazan je prosjek dostupnih uzoraka.' : 'Satne visine preuzete su iz Garmina.'}{/if}
      {:else if profiles.length}
        {profiles.length > 1 ? 'Odaberi dan na grafu pa otvori satni prikaz. Visina je prosjek dostupnih uzoraka za taj dan.' : 'Satni prikaz dostupan je za datum odabran u aplikaciji.'}
      {:else}
        Dostupni su samo dnevni sažeci. <button class="link" onclick={openSimulation}>Pogledaj simulaciju uspona s visinom i satnim prosjecima</button>.
      {/if}
    </p>
    {#if profile && showElevation}
      <details class="samples">
        <summary>Uzorci visine · {pad(focus.hour!)} h ({focus.samples?.length ?? 0})</summary>
        <div>
          {#each focus.samples ?? [] as pair}
            <span>{pad(focus.hour!)}:{pad(pair[0])}<b>{fmt(pair[1])} m</b></span>
          {:else}<p>Za ovaj sat nema pojedinačnih uzoraka visine.</p>{/each}
        </div>
      </details>
    {/if}
    {#if stats.count || showElevation}
      <details>
        <summary>Tablica mjerenja{demo ? ' · simulacija' : ''}</summary>
        <table>
          <thead><tr><th>{hourly ? 'Sat' : 'Datum'}</th><th>SpO₂</th>{#if showElevation}<th>Visina</th>{/if}</tr></thead>
          <tbody>
            {#each points as p, i}
              <tr class:active={i === selected}>
                <th scope="row">{label(p)}</th>
                <td>{p.spo2 == null ? '—' : fmt(p.spo2) + ' %'}</td>
                {#if showElevation}<td>{p.elevation == null ? '—' : fmt(p.elevation,0) + ' m'}</td>{/if}
              </tr>
            {/each}
          </tbody>
        </table>
      </details>
    {/if}
    <details>
      <summary>Kako čitati graf?</summary>
      <p>SpO₂ je procjena zasićenosti krvi kisikom. Odaberi točku dodirom, mišem ili strelicama na tipkovnici. Praznina znači da za taj interval nema mjerenja.</p>
      <p>Svaki {hourly ? 'sat' : 'dan'} s podatkom jednako doprinosi prosjeku. Raspon obuhvaća najniži i najviši {hourly ? 'satni' : 'dnevni'} prosjek. Zadnje pojedinačno očitanje, kad je dostupno, prikazujemo zasebno.</p>
      {#if profile}
        <p>Satne prosjeke SpO₂ šalje Garmin. Njihova aritmetička sredina može se razlikovati od Garminova dnevnog prosjeka. Dani su prikazani po zagrebačkom vremenu.</p>
        <p>{points.some(p => p.calculated) ? 'Za sate bez Garminove satne visine računamo prosjek dostupnih uzoraka u tom satu.' : 'Satnu visinu šalje Garmin.'} Raspon visine obuhvaća pojedinačne uzorke. Visina i SpO₂ mogu biti zabilježeni u različitim trenucima istog sata.</p>
      {:else if !demo}<p>Promjenu prosjeka u postotnim bodovima prikazujemo samo ako postoje podaci za svaki dan u oba razdoblja. Današnji se prosjek može mijenjati.</p>{/if}
      <p>Visina daje kontekst promjenama SpO₂. Iz grafa se ne može utvrditi stupanj aklimatizacije ni uzrok promjene. Mjerenja na zapešću nisu namijenjena medicinskoj procjeni.</p>
    </details>
  </div>
</div>

<style>
  .ox {--mint:#51e4c4; --ink:#f0f6fc; --muted:#a9bfce; --line:#2a404e; --alt:#c2b9ff; color:var(--ink); margin-top:18px; font-size:15px; line-height:1.45; font-variant-numeric:tabular-nums; container-type:inline-size}
  .offline {margin:0}
  .ox * {box-sizing:border-box}
  .toolbar,.top,.legend,.reading,.cursor,.toggle,button,.source {display:flex; align-items:center}
  .toolbar,.top {gap:12px; flex-wrap:wrap; justify-content:space-between}
  .toolbar {margin-bottom:15px}
  .toggle {background:#0b1621; border-radius:14px; padding:3px; border:1px solid var(--line); gap:3px}
  .ox button {margin:0; justify-content:center; gap:8px; min-height:44px; padding:0 16px; border:none; font:inherit; font-weight:600; font-size:14px; border-radius:10px; background:transparent; color:var(--muted); cursor:pointer}
  .toggle svg {stroke:currentColor; fill:none; stroke-width:1.65; stroke-linejoin:round; stroke-linecap:round}
  .ox button:enabled:hover {color:white; background:#1c3140}
  .date-picker {display:flex; align-items:center; gap:4px; margin-top:8px}
  .date-picker button,.ox .drill {background:#1a3040; color:var(--mint); padding:0 12px}
  .date-picker button {width:44px; padding:0; flex-shrink:0}
  .date-picker button:disabled {opacity:.45;cursor:default}
  .date-picker select {min-width:0; flex:1; height:44px; padding:0 10px; font:inherit; font-size:14px; color:var(--ink); background:#0b1722; border:1px solid var(--line); border-radius:10px}
  .top>div {min-width:0; max-width:100%}
  .ox .drill {margin:10px auto 0}
  .samples div {display:flex; gap:6px; flex-wrap:wrap; padding:0 0 12px}
  .samples span {flex:1; white-space:nowrap; text-align:center; font-size:13px; padding:7px; color:var(--muted); background:#0b1722; border-radius:8px}
  .samples b {display:block; color:var(--alt)}
  .ox .toggle button[aria-pressed=true] {color:var(--mint); background:#183d40}
  .ox .periods button[aria-pressed=true] {background:#304858; color:white}
  .periods button {padding:0 14px}
  .ox :is(button,summary):focus-visible {outline:2px solid #7ddfff; outline-offset:3px}
  .source {color:var(--muted); gap:8px; font-size:14px}
  .source.demo {color:#ffd69b}
  .source:before {content:''; width:7px; height:7px; background:currentColor; border-radius:50%}
  .card {background:linear-gradient(115deg,#142536,#101d29 60%); border:1px solid var(--line); padding:22px 26px 4px; border-radius:21px}
  .ox h2 {margin:0; font-size:21px; line-height:1.3; color:var(--ink); font-weight:650; letter-spacing:-.02em}
  .ox p,.dates {margin:5px 0; color:var(--muted); font-size:14px; line-height:1.5}
  .stats {display:grid; grid-auto-flow:column; grid-auto-columns:1fr; margin:20px 0; padding:17px 0; border-block:1px solid var(--line)}
  .stats>div {padding-left:clamp(12px,4cqw,52px); border-left:1px solid var(--line)}
  .stats>div:first-child {padding:0; border:none; color:var(--mint)}
  .stats span {font-size:14px; color:var(--muted)}
  .stats strong {display:block; font-size:clamp(23px,3.8cqw,34px); font-weight:600; letter-spacing:-.04em; line-height:1.3; margin-top:3px; white-space:nowrap}
  .stats small {font-size:.64em; letter-spacing:-.01em; font-weight:500; margin-left:.15em}
  .legend {gap:8px 18px; flex-wrap:wrap; font-size:14px; margin-bottom:8px}
  .legend span:not(.change):before {content:''; display:inline-block; width:15px; height:3px; border-radius:3px; margin:0 7px 4px 0; background:var(--mint)}
  .legend .alt:not(.change):before {background:var(--alt)}
  .change {color:var(--muted); margin-left:auto; font-size:13px}
  .cursor {margin-top:12px; background:#0b1722; border-radius:13px; justify-content:space-between; padding:6px; gap:6px}
  .cursor button {padding:0; background:#1a3040; width:44px; flex-shrink:0; color:white}
  .cursor button:disabled {opacity:.4; cursor:default}
  .reading {gap:4px 22px; justify-content:center; flex-wrap:wrap; font-size:15px; font-weight:600}
  .reading span {color:var(--mint)}
  .reading .alt {color:var(--alt)}
  .ox p.hint {margin:13px 0 16px}
  .ox button.link {display:inline; min-height:0; font-size:inherit; padding:0; color:var(--mint); text-decoration:underline; text-underline-offset:3px}
  .empty {padding:24px 0; text-align:center}
  .ox details {border-top:1px solid var(--line); background:none; padding:0; margin:0}
  .ox summary {display:flex; justify-content:space-between; align-items:center; min-height:50px; font-size:14px; font-weight:600; list-style:none; cursor:pointer}
  .ox summary::-webkit-details-marker {display:none}
  .ox summary:after {content:'+'; color:var(--muted); font-size:20px}
  .ox details[open] summary:after {content:'−'}
  .ox details p {margin:0 0 14px; max-width:80ch}
  .ox table {border-collapse:collapse; width:100%; min-width:0; color:inherit; font-size:14px; margin-bottom:14px}
  .ox td,.ox th {padding:8px; text-align:right; border-bottom:1px solid var(--line); font-weight:400; white-space:normal}
  .ox th:first-child {text-align:left}
  .ox thead th {color:var(--muted)}
  .active {background:#193840; color:var(--mint)}
  @container(max-width:720px) {
    .card {padding:16px 14px 0}
    .stats {grid-auto-flow:row; grid-template-columns:repeat(2,1fr); gap:14px 0; margin:14px 0; padding:14px 0}
    .stats>div:nth-child(odd) {border:none; padding:0}
    .stats span,.change,.source {font-size:13px}
    .stats>div:last-child:nth-child(3) {grid-column:span 2; display:flex; align-items:center; gap:8px}
    .stats>div:last-child:nth-child(3) strong,.stats>div:last-child:nth-child(3) small {font-size:15px; margin:0}
    .change {width:100%}
    .reading {font-size:14px; gap:2px 12px}
    .reading b {width:100%; text-align:center}
    .toolbar {gap:9px}
  }
  @container(max-width:470px) {
    .toggle {width:100%}
    .toggle button {padding:0 6px; font-size:13px; flex:auto; gap:5px}
    .ox h2 {font-size:19px}
    .ox table {font-size:13px}
    .ox td,.ox th {padding:8px 3px}
  }
  @container(max-width:345px) {
    .toggle svg {display:none}
    .stats span {font-size:12px}
    .stats strong {font-size:20px}
    .card {padding-inline:9px}
    .stats>div {padding-left:8px}
  }
</style>
