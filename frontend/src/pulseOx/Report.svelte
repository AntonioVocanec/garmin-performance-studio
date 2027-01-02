<script lang="ts">
  import { untrack } from 'svelte';
  import { shift, summarize, windowPoints, type Point, type Series } from './model';
  import Plot, {intervalLabel} from './Plot.svelte';

  let { personal, note = '', offline = false }: {
    personal: Series | null; note?: string; offline?: boolean;
  } = $props();
  type Span = 7 | 28 | 24;
  const profiles = $derived(personal?.profiles ?? []);
  const lastMeasured = (rows:Point[]) => {
    const oxygen = rows.map(p => p.spo2 != null).lastIndexOf(true);
    return oxygen >= 0 ? oxygen : Math.max(0, rows.map(p => p.elevation != null).lastIndexOf(true));
  };
  // The parent remounts this report on a global date change.
  const defaultIndex = $derived(Math.max(0, profiles.map(d => !d.through).lastIndexOf(true)));
  let pickedDate = $state(untrack(() => profiles[defaultIndex]?.date));
  const index = $derived.by(() => {
    const found = profiles.findIndex(d => d.date === pickedDate);
    return found < 0 ? defaultIndex : found;
  });
  const selection = (span:Span, selected:number) => ({
    span, selected, elevation:true, tableOpen:false, helpOpen:false, samplesOpen:false
  });
  const view = $state(untrack(() => offline && profiles[index] ? selection(24, lastMeasured(profiles[index].hours)) : selection(7,6)));
  const span = $derived(view.span);
  const series = $derived<Series>(personal ?? {end:'',days:[],hours:[]});
  const hourly = $derived(span === 24);
  const profile = $derived(hourly ? profiles[index] : undefined);
  const windowRows = $derived(profile?.hours ?? windowPoints(series, span));
  // Daily plots stop at the last sourced metric. Keep the requested window for
  // coverage and keep hourly profiles (including DST) unchanged.
  const points = $derived.by(()=>{
    if(hourly)return windowRows;
    const last=windowRows.map(p=>p.spo2!==null || p.elevation!==null).lastIndexOf(true);
    return windowRows.slice(0,last+1);
  });
  const hasElevation = $derived(points.some(p => p.elevation != null));
  const showElevation = $derived(hasElevation && view.elevation);
  const selected = $derived(Math.min(view.selected, points.length - 1));
  const latest = $derived(profile ? profile.latest : series.latest);
  const heights = $derived(points.flatMap(p => p.samples?.map(pair => pair[1]) ?? []));
  const measuredHeight = $derived(points.filter(p => p.elevation != null).length);
  const dailyAverage = $derived(profile?.average ?? series.days.find(d => d.date === profile?.date)?.spo2);
  const canOpen = $derived(!hourly && profiles.some(d => d.date === points[selected]?.date));
  const stats = $derived(summarize(points));
  const focus = $derived(points[selected]);
  const previous = $derived(summarize(windowPoints({...series, end:shift(series.end, -span)}, span)));
  const change = $derived(stats.count === span && previous.count === span ?
    stats.mean! - previous.mean! : null);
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
  const ranges = $derived<Span[]>(profiles.length ? (offline ? [24,7,28] : [7,28,24]) : [7,28]);
  function chooseDay(i:number) {
    if (i < 0 || i >= profiles.length) return;
    pickedDate = profiles[i].date;
    chooseSpan(24);
  }
  function chooseSpan(value: Span) {
    view.span = value;
    view.selected = value === 24 && profiles[index] ? lastMeasured(profiles[index].hours) : value - 1;
  }
</script>

{#snippet arrow(back: boolean)}
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d={back ? 'M12 4 6 10l6 6' : 'm8 4 6 6-6 6'}/>
  </svg>
{/snippet}

<div class="ox" class:offline>
  {#if personal}
  <div class="sources">
    <span class="source">{offline ? 'Garmin · lokalna arhiva' : profiles.length ? 'Garmin Connect' : 'Garmin · dnevni sažeci'}</span>
  </div>
  <div class="card">
    <div class="top">
      <div>
        <h2>{hourly ? 'SpO₂ po satima' : 'Dnevni prosjeci SpO₂'}</h2>
        <div class="context">{hourly ? 'Kalendarski dan · Zagreb' : 'Kalendarski dani · Zagreb'}</div>
        {#if profile && profiles.length > 1}
          <div class="date-picker">
            <button aria-label="Prethodni dan" disabled={index===0} onclick={() => chooseDay(index-1)}>{@render arrow(true)}</button>
            <select aria-label="Dan mjerenja" value={index} onchange={e => chooseDay(Number(e.currentTarget.value))}>
              {#each profiles as d,i}<option value={i}>{day(d.date)}{d.through ? ' · do ' + d.through : ''}</option>{/each}
            </select>
            <button aria-label="Sljedeći dan" disabled={index===profiles.length-1} onclick={() => chooseDay(index+1)}>{@render arrow(false)}</button>
          </div>
        {:else}
          <div class="dates">{#if !hourly && points.length}{day(points[0].date)} – {/if}{day(profile?.date ?? (!hourly ? points.at(-1)?.date : null) ?? series.end)}{hourly ? profile?.through ? ' · do ' + profile.through : ' · 00 – 24 h' : ''}</div>
        {/if}
      </div>
      <div class="toggle periods" role="group" aria-label="Razdoblje">
        {#each ranges as range}
          <button aria-pressed={range === span} onclick={() => chooseSpan(range)}>{range === 24 ? 'Po satu' : range + ' dana'}</button>
        {/each}
      </div>
    </div>

    {#if note}<p role="status">{note}</p>{/if}
    {#if profile && !profiles.some(p=>p.date===series.end)}
      <p role="status">Za {day(series.end)} nema satnih mjerenja. Prikazan je {day(profile.date)}</p>
    {/if}
    <div class="stats">
      <div><span>{profile ? 'Prosjek po satima' : 'Prosjek SpO₂'}</span><strong>{fmt(stats.mean)}{#if stats.mean != null}<small> %</small>{/if}</strong></div>
      <div><span>Raspon SpO₂</span><strong>{#if stats.min != null}{fmt(stats.min)}{stats.min !== stats.max ? '–' + fmt(stats.max) : ''}<small> %</small>{:else}—{/if}</strong></div>
      <div><span>{hourly ? 'Sati' : 'Dani'} sa SpO₂</span><strong>{stats.count}<small> / {windowRows.length}</small></strong></div>
      {#if profile && heights.length}
        <div><span>Raspon visine</span><strong>{fmt(Math.min(...heights),0)}–{fmt(Math.max(...heights),0)}<small> m</small></strong></div>
      {:else if latest}
        <div><span>Zadnje očitanje {latest.time ?? ''}</span><strong>{fmt(latest.value)}<small> %</small></strong></div>
      {/if}
    </div>

    {#if stats.count || hasElevation}
      <div class="legend">
        <span class="oxygen">SpO₂ (%)</span>
        {#if hasElevation}
          <button class="alt" aria-pressed={showElevation} onclick={() => view.elevation = !view.elevation}
            title={showElevation ? 'Sakrij visinu na grafu' : 'Prikaži visinu na grafu'}>
            Nadmorska visina (m)
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
              <path d="M2 12 Q12 -3 22 12 Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/>
              {#if !showElevation}<path d="M3 3 21 21"/>{/if}
            </svg>
          </button>
        {/if}
        {#if profile && hasElevation}<span class="change">Visina u {measuredHeight} od {points.length} sati · {heights.length} uzoraka</span>{/if}
        {#if change != null}
          <span class="change">{difference(change)} u odnosu na prethodnih {span} dana</span>
        {/if}
      </div>
      <Plot {points} {selected} {showElevation} joinDatedReadings={!hourly} onselect={i => view.selected = i}/>
      <div class="cursor">
        <button aria-label="Prethodno razdoblje na grafu" disabled={!selected} onclick={() => view.selected = selected-1}>{@render arrow(true)}</button>
        <div class="reading" aria-live="polite" aria-atomic="true">
          <b>{intervalLabel(focus)}</b>
          <span>{focus.spo2 == null ? 'Nema mjerenja SpO₂' : 'SpO₂ ' + fmt(focus.spo2) + ' %'}</span>
          {#if showElevation}<span class="alt">{focus.elevation == null ? 'Nema visine' : 'Visina ' + fmt(focus.elevation,0) + ' m'}</span>{/if}
        </div>
        <button aria-label="Sljedeće razdoblje na grafu" disabled={selected === points.length-1} onclick={() => view.selected = selected+1}>{@render arrow(false)}</button>
      </div>
      {#if canOpen}
        <button class="drill" onclick={() => chooseDay(profiles.findIndex(d => d.date === focus.date))}>Prikaži sate odabranog dana ↗</button>
      {/if}
    {:else}
      <p class="empty">Nema mjerenja SpO₂ ni visine za odabrano razdoblje.</p>
    {/if}
    <p class="hint">
      {#if profile}
        {#if dailyAverage != null}Garminov dnevni prosjek iznosi <b>{fmt(dailyAverage)} %</b>. {/if}
        {#if latest && heights.length}Zadnje očitanje u {latest.time} iznosi <b>{fmt(latest.value)} %</b>. {/if}
      {:else if profiles.length}
        {#if stats.count || hasElevation}
          {profiles.length > 1 ? 'Odaberi dan s mjerenjima za prikaz po satima.' : 'Satni prikaz dostupan je za datum odabran u aplikaciji.'}
          {#if hasElevation} Visina je prosjek dostupnih uzoraka tog dana.{/if}
        {/if}
      {:else}
        {#if stats.count}Dostupni su samo dnevni sažeci.{/if}
      {/if}
    </p>
    {#if profile && hasElevation}
      <details class="samples" bind:open={view.samplesOpen}>
        <summary>Uzorci visine · {intervalLabel(focus)} ({focus.samples?.length ?? 0})</summary>
        <div>
          {#each focus.samples ?? [] as pair}
            <span>{pad(focus.hour!)}:{pad(pair[0])}<b>{fmt(pair[1])} m</b></span>
          {:else}<p>Za ovaj sat nema pojedinačnih uzoraka visine.</p>{/each}
        </div>
      </details>
    {/if}
    {#if stats.count || hasElevation}
      <details bind:open={view.tableOpen}>
        <summary>Tablica mjerenja</summary>
        <div class="rows">
          <table>
            <caption>Odaberi redak za označavanje na grafu</caption>
            <thead><tr><th>{hourly ? 'Sat' : 'Datum'}</th><th>SpO₂ (%)</th>{#if hasElevation}<th>Visina (m)</th>{/if}</tr></thead>
            <tbody>
              {#each points as p, i}
                <tr class:active={i === selected}>
                  <th scope="row">
                    <button aria-pressed={i === selected} onclick={() => view.selected = i}>{intervalLabel(p)}</button>
                  </th>
                  <td>{p.spo2 == null ? 'Nema mjerenja' : fmt(p.spo2) + ' %'}</td>
                  {#if hasElevation}<td>{p.elevation == null ? 'Nema mjerenja' : fmt(p.elevation,0) + ' m'}</td>{/if}
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      </details>
    {/if}
    <details bind:open={view.helpOpen}>
      <summary>Kako čitati graf?</summary>
      <p>SpO₂ je procjena zasićenosti krvi kisikom. Odaberi točku dodirom, mišem ili strelicama na tipkovnici. Praznina znači da za taj interval nema mjerenja. {#if hourly}Oznaka sata prikazuje početak intervala.{/if} {#if hasElevation}Gumb u legendi uključuje ili isključuje visinu na grafu. Vrijednosti ostaju dostupne u tablici.{/if}</p>
      <p>Svaki {hourly ? 'sat' : 'dan'} s podatkom jednako doprinosi prosjeku. Raspon obuhvaća najniži i najviši {hourly ? 'satni' : 'dnevni'} prosjek. Zadnje pojedinačno očitanje, kad je dostupno, prikazujemo zasebno.</p>
      {#if profile}
        <p>Satne prosjeke SpO₂ šalje Garmin. Njihova aritmetička sredina može se razlikovati od Garminova dnevnog prosjeka.</p>
        {#if hasElevation}<p>{points.some(p => p.calculated) ? 'Za sate bez Garminove satne visine računamo prosjek dostupnih uzoraka u tom satu.' : 'Satnu visinu šalje Garmin.'} Raspon visine obuhvaća pojedinačne uzorke. Visina i SpO₂ mogu biti zabilježeni u različitim trenucima istog sata.</p>{/if}
      {:else}<p>Promjenu prosjeka u postotnim bodovima prikazujemo samo ako postoje podaci za svaki dan u oba razdoblja. Današnji se prosjek može mijenjati.</p>{/if}
      <p>Visina daje kontekst promjenama SpO₂. Iz grafa se ne može utvrditi stupanj aklimatizacije ni uzrok promjene. Mjerenja na zapešću nisu namijenjena medicinskoj procjeni.</p>
    </details>
  </div>
  {:else}
    <p class="empty">Nema dostupnih mjerenja SpO₂.</p>
  {/if}
</div>

<style>
  .ox {--mint:var(--ui-teal); --ink:var(--ui-ink); --muted:var(--ui-soft); --line:var(--ui-edge); --alt:var(--ui-violet); --gap:clamp(12px,1.4vw,22px); --pad:clamp(16px,1.55vw,24px);
    color:var(--ink); font-size:15px; line-height:1.45; font-variant-numeric:tabular-nums; container-type:inline-size; color-scheme:var(--ui-scheme); min-width:0; overflow-wrap:anywhere}
  .offline {margin:0}
  .ox * {box-sizing:border-box}
  .sources,.top,.legend,.reading,.cursor,.toggle,button,.source {display:flex; align-items:center}
  .sources,.top {gap:var(--gap); flex-wrap:wrap; justify-content:space-between}
  .sources:not(:empty) {margin-bottom:var(--gap)}
  .toggle {background:var(--ui-panel); border-radius:var(--studio-ui-radius-dialog); padding:4px; border:1px solid var(--line); gap:3px; max-width:100%}
  .ox button {margin:0; justify-content:center; gap:var(--studio-ui-space-2,8px); min-height:var(--studio-ui-touch,44px); padding:8px 16px; border:none; font:inherit; font-weight:630; font-size:14px; border-radius:var(--studio-ui-radius-card,14px); background:transparent; color:var(--muted); cursor:pointer; box-shadow:none; width:auto}
  .ox button:enabled:hover {color:var(--ui-ink); background:var(--ui-raised)}
  .date-picker {display:flex; align-items:center; gap:4px; margin-top:8px}
  .date-picker button,.ox .drill {background:var(--ui-raised); color:var(--mint); padding:0 12px}
  .date-picker button {width:44px; padding:0; flex-shrink:0}
  .date-picker button:disabled {opacity:.45;cursor:default}
  .date-picker select {min-width:0; flex:1; height:44px; padding:0 10px; font:inherit; font-size:14px; color:var(--ink); background:var(--ui-panel); border:1px solid var(--line); border-radius:var(--studio-ui-radius-control,10px)}
  .top>div {min-width:0; max-width:100%}
  .ox .drill {margin:10px auto 0}
  .samples div {display:flex; gap:6px; flex-wrap:wrap; padding:0 0 12px}
  .samples span {flex:1; white-space:nowrap; text-align:center; font-size:13px; padding:7px; color:var(--muted); background:var(--ui-panel); border-radius:var(--studio-ui-radius-control,10px)}
  .samples b {display:block; color:var(--alt)}
  .ox .toggle button[aria-pressed=true] {color:var(--mint); background:var(--ui-raised)}
  .ox .periods button[aria-pressed=true] {background:var(--mint); color:var(--ui-bg)}
  .periods button {padding:0 14px}
  .ox :is(button,summary,select):focus-visible {outline:2px solid var(--ui-blue); outline-offset:1px}
  .source {color:var(--muted); gap:var(--studio-ui-space-2,8px); font-size:14px}
  .source:before {content:''; width:7px; height:7px; background:currentColor; border-radius:50%}
  .card {background:var(--ui-panel); border:1px solid var(--line); padding:var(--pad); border-radius:var(--studio-ui-radius-dialog)}
  .ox h2 {margin:0; font-size:clamp(20px,2.1cqw,26px); line-height:1.3; color:var(--ink); font-weight:650; letter-spacing:-.02em}
  .ox p,.dates,.context {margin:5px 0; color:var(--muted); font-size:15px; line-height:1.45}
  .context {font-size:13px}
  .stats {display:grid; grid-auto-flow:column; grid-auto-columns:minmax(0,1fr); margin:var(--gap) 0; padding:var(--gap) 0; border-block:1px solid var(--line)}
  .stats>div {padding-left:clamp(12px,4cqw,52px); border-left:1px solid var(--line)}
  .stats>div:first-child {padding:0; border:none; color:var(--mint)}
  .stats span {font-size:14px; color:var(--muted)}
  .stats strong {display:block; font-size:clamp(var(--studio-number),3.2cqw,var(--studio-result)); font-weight:620; letter-spacing:-.04em; line-height:1.3; margin-top:3px}
  .stats small {font-size:.64em; letter-spacing:-.01em; font-weight:500; margin-left:.15em}
  .legend {gap:6px 16px; flex-wrap:wrap; font-size:14px; margin-bottom:8px}
  .legend .oxygen,.ox .legend button {display:flex; align-items:center; gap:var(--studio-ui-space-2,8px); color:var(--mint); font-weight:620}
  .ox .legend button {padding:4px 10px; color:var(--alt); border:1px solid var(--line); background:var(--ui-panel)}
  .ox .legend button[aria-pressed=false] {color:var(--muted)}
  .legend :is(.oxygen,.alt):before {content:''; flex:none; width:16px; height:3px; border-radius:var(--studio-ui-radius-mark); background:currentColor}
  .legend button[aria-pressed=false]:before {background:none; border-top:2px dashed}
  .change {color:var(--muted); margin-left:auto; font-size:13px}
  .cursor {margin-top:12px; background:var(--ui-panel); border-radius:var(--studio-ui-radius-card,14px); justify-content:space-between; padding:6px; gap:6px}
  .cursor button {padding:0; background:var(--ui-raised); width:44px; flex-shrink:0; color:var(--ui-ink)}
  .cursor button:disabled {opacity:.4; cursor:default}
  .reading {gap:4px 22px; justify-content:center; text-align:center; flex-wrap:wrap; font-size:15px; font-weight:600; min-width:0}
  .reading span {color:var(--mint)}
  .reading .alt {color:var(--alt)}
  .ox p.hint {margin:13px 0 16px}
  .ox p.hint:empty {display:none}
  .empty {padding:24px 0; text-align:center}
  .ox details {border-top:1px solid var(--line); background:none; padding:0; margin:0}
  .ox summary {display:flex; justify-content:space-between; align-items:center; min-height:50px; font-size:14px; font-weight:600; list-style:none; cursor:pointer}
  .ox summary::-webkit-details-marker {display:none}
  .ox summary:after {content:'+'; color:var(--muted); font-size:20px}
  .ox details[open] summary:after {content:'−'}
  .ox details p {margin:0 0 14px; max-width:80ch}
  .ox .rows {overflow-x:auto; min-width:0}
  .ox table {border-collapse:collapse; width:100%; min-width:260px; color:inherit; font-size:14px; margin-bottom:14px}
  .ox caption {text-align:left; color:var(--muted); padding:4px 0 12px}
  .ox tbody tr {position:relative}
  .ox tbody tr:hover {background:var(--ui-raised)}
  .ox tbody button {color:inherit; padding:0 5px}
  .ox tbody button:after {content:''; position:absolute; inset:0}
  .ox tbody th {padding-block:3px}
  .ox td,.ox th {padding:8px; text-align:right; border-bottom:1px solid var(--line); font-weight:400; white-space:normal}
  .ox th:first-child {text-align:left}
  .ox thead th {color:var(--muted)}
  .active {background:var(--ui-raised); color:var(--mint)}
  @container(max-width:720px) {
    .stats {grid-auto-flow:row; grid-template-columns:repeat(2,minmax(0,1fr)); gap:14px 0; margin:14px 0; padding:14px 0}
    .stats>div:nth-child(odd) {border:none; padding:0}
    .stats span,.change,.source {font-size:13px}
    .stats>div:last-child:nth-child(3) {grid-column:span 2; display:flex; align-items:center; gap:var(--studio-ui-space-2,8px)}
    .stats>div:last-child:nth-child(3) strong,.stats>div:last-child:nth-child(3) small {font-size:15px; margin:0}
    .change {width:100%}
    .reading {font-size:14px; gap:2px 12px}
    .reading b {width:100%; text-align:center}
    .sources {gap:9px}
  }
  @container(max-width:470px) {
    .toggle {width:100%}
    .toggle button {padding:0 6px; font-size:13px; flex:auto; gap:5px}
    .top>div {width:100%}
    .ox table {font-size:13px}
    .ox td,.ox th {padding:8px 3px}
  }
  @container(max-width:345px) {
    .stats span {font-size:var(--studio-label)}
    .stats strong {font-size:20px}
    .stats>div {padding-left:8px}
  }
</style>
