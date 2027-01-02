<script lang="ts">
  import { elapsedLabel } from '../../../lib/sessionPacePulse'
  import type { Lap as WatchLap } from './data'

  const kinds = {warmup:'Zagrijavanje', work:'Rad', recovery:'Oporavak', rest:'Odmor', cooldown:'Rastrčavanje'}
  type Lap = WatchLap & {
    km?: number
    end?: number
    measuredPace?: number | null
    target?: number | null
  }
  let { rows, pace, active, pick, preview, children }: {
    rows: Lap[]
    pace: number
    active: number | null
    pick?: (i: number | null) => void
    preview?: (i: number) => void
    children?: import('svelte').Snippet
  } = $props()

  const km = new Intl.NumberFormat('hr-HR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const work=$derived(rows[0]?.end!=null)
  const title=$derived(work?'Radni intervali':rows[0]?.km?'Puni kilometri':'Dionice sata')
  const label=$derived(work?'Radni intervali':rows[0]?.km?'Puni kilometri':'Garminove dionice')
  const numberOf = (i:number)=>rows[i]?.km??(i+1)
  const known = (v: number | null): v is number => v !== null && Number.isFinite(v)
  const time = (v: number | null) => known(v) && v >= 0 ? elapsedLabel(Math.round(v)) : '—'
  const value = (v: number | null, unit: string) => known(v) ? Math.round(v) + ' ' + unit : '—'
  function distance(m: number) {
    if (!known(m) || m < 0) return '—'
    return m < 100 ? value(m, 'm') : km.format(m / 1000) + ' km'
  }
  function delta(b: number | null, a: number | null, unit: string) {
    if (!known(a) || !known(b)) return '—'
    const n = Math.round(b - a)
    return (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n) + ' ' + unit
  }

  const laps = $derived.by(() => {
    let total = 0
    const typical = rows.map(r => r.distanceMeters).filter(m => m > 0).sort((a,b) => a - b)
    const median = typical[Math.floor(typical.length / 2)]
    return rows.map((r, i) => {
      if(r.km!==undefined&&r.km!==i+1)total=NaN
      total += known(r.durationSeconds) && r.durationSeconds >= 0 ? r.durationSeconds : NaN
      const speedPace = r.measuredPace!==undefined ? r.measuredPace : r.distanceMeters > 0 && r.durationSeconds > 0
        ? r.durationSeconds * 1000 / r.distanceMeters : null
      const difference = known(speedPace) && known(pace) && pace > 0 ? speedPace - pace : null
      const kindName = r.kind ? kinds[r.kind] : undefined
      return { ...r, kindName, pace: speedPace, difference, total, short: !work && i === rows.length - 1 && r.distanceMeters < median / 2 }
    })
  })
  // The incomplete last lap must not change the chart scale for full laps.
  const extent = $derived(Math.max(1, ...laps.filter(l => !l.short).map(l => Math.abs(l.difference ?? 0))))
  let comparing = $state(false)
  let a = $state(0)
  let b = $state(1)
  const first = $derived(laps[a])
  const second = $derived(laps[b])
  function changeA(i:number) {
    if (i===b) b=a
    a=i
    preview?.(a)
  }
  function choose(i:number) {
    const next=active===i?null:i
    if(comparing&&next!==null)changeA(next)
    pick?.(next)
  }
  function toggleComparison() {
    if (!comparing) {
      a = active !== null && laps[active] ? active : 0
      b = laps.length - 1
      if (laps[b]?.short && b > 1) b--
      if (b === a) b = a === 0 ? 1 : 0
    }
    comparing = !comparing
  }
</script>

{#snippet difference(lap: (typeof laps)[number])}
  {@const diff = lap.difference}
  {@const d = Math.round(diff ?? 0)}
  <span class="gap" class:fast={d < 0} class:slow={d > 0}>
    {#if lap.kindName}<span class="kind" data-kind={lap.kind}>{lap.kindName}</span>{/if}
    {#if diff !== null && !lap.short}
      <span class="bar" aria-hidden="true">
        <i class:left={d < 0} style:width={d === 0 ? '0%' : 50 * Math.abs(diff) / extent + '%'}></i>
      </span>
    {/if}
    <span>{delta(diff, 0, 's')}</span>
  </span>
{/snippet}

<div class="laps">
  <div class="heading">
    <h2>{title}</h2>
    <div class="options">
      {#if active !== null}
        <button type="button" class="reset" onclick={() => pick?.(null)}>Sve dionice</button>
      {/if}
      {#if laps.length > 1}
        <button type="button" class="compare" aria-expanded={comparing} onclick={toggleComparison}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M3 7h17m-4-4 4 4-4 4M21 17H4m4 4-4-4 4-4" />
          </svg>
          {comparing ? 'Zatvori usporedbu' : 'Usporedi'}
        </button>
      {/if}
    </div>
  </div>
  {@render children?.()}
  {#if !laps.length}
    <p>Nema zabilježenih dionica.</p>
  {:else}
    {#if comparing && first && second}
      <div class="comparison">
        <div class="pair">
          <label>A
            <select value={a} onchange={event=>changeA(Number(event.currentTarget.value))} aria-label="Dionica A">
              {#each laps as lap, i}
                <option value={i} disabled={i === b}>{numberOf(i)}. {lap.kindName??''} · {distance(lap.distanceMeters)}</option>
              {/each}
            </select>
          </label>
          <button type="button" class="swap" aria-label="Zamijeni dionice A i B" onclick={() => changeA(b)}>⇄</button>
          <label>B
            <select bind:value={b} aria-label="Dionica B">
              {#each laps as lap, i}
                <option value={i} disabled={i === a}>{numberOf(i)}. {lap.kindName??''} · {distance(lap.distanceMeters)}</option>
              {/each}
            </select>
          </label>
        </div>
        <div aria-live="polite">
          <p>Dionica {numberOf(b)} u odnosu na dionicu {numberOf(a)}</p>
          <dl>
            <div><dt>Tempo</dt><dd>{delta(second.pace, first.pace, 's/km')}</dd></div>
            <div><dt>Vrijeme</dt><dd>{delta(second.durationSeconds, first.durationSeconds, 's')}</dd></div>
            <div><dt>Puls</dt><dd>{delta(second.avgHeartRate, first.avgHeartRate, 'bpm')}</dd></div>
            <div><dt>Snaga</dt><dd>{delta(second.power, first.power, 'W')}</dd></div>
            <div><dt>Uspon</dt><dd>{delta(second.elevationGain, first.elevationGain, 'm')}</dd></div>
          </dl>
        </div>
      </div>
    {/if}
    <p class="guide">
      {#if known(pace) && pace > 0}
        {pick?'Prosjek':'Prosjek dionica'} <strong>{time(pace)} min/km</strong>
        <span class="fast">− brže</span><span class="slow">+ sporije</span>
      {/if}
    </p>
      <div class="mobile-laps">
        <div class="mobile-head" aria-hidden="true">
          <span>Br.</span><span>Duljina</span><span>Vrijeme</span><span>Tempo/km</span>
        </div>
        <ol aria-label={label}>
          {#each laps as lap, i}
            <li class:selected={active === i}>
              <details>
                <summary aria-label={'Dionica ' + numberOf(i) + (lap.kindName?', '+lap.kindName:'') + ', ' + distance(lap.distanceMeters) +
                  ', vrijeme ' + time(lap.durationSeconds) + ', tempo ' + time(lap.pace) +
                  ' po kilometru, razlika ' + delta(lap.difference,0,'s')}>
                  <span class="lap-number">{numberOf(i)}</span>
                  <span>{distance(lap.distanceMeters)}</span>
                  <span>{time(lap.durationSeconds)}</span>
                  <strong>{time(lap.pace)}</strong>
                  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                    <path d="M3 6l5 5 5-5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
                  </svg>
                  {@render difference(lap)}
                </summary>
                <dl>
                  <div><dt>{work?'Kraj':'Prolaz'}</dt><dd>{lap.end!=null?distance(lap.end):time(lap.total)}</dd></div>
                  <div><dt>Puls</dt><dd>{value(lap.avgHeartRate, 'bpm')}</dd></div>
                  <div><dt>{work?'Cilj /km':'Snaga'}</dt><dd>{work?time(lap.target??null):value(lap.power, 'W')}</dd></div>
                  <div><dt>Uspon</dt><dd>{value(lap.elevationGain, 'm')}</dd></div>
                </dl>
                {#if pick}
                  <button type="button" aria-label={'Odaberi dionicu ' + numberOf(i)} aria-pressed={active === i}
                    onclick={() => choose(i)}>
                    {active === i ? 'Poništi odabir' : 'Odaberi dionicu ' + numberOf(i)}
                  </button>
                {/if}
              </details>
            </li>
          {/each}
        </ol>
      </div>
    <table aria-label={label+' i odstupanje od prosječnog tempa'}>
      <thead>
        <tr>
          <th scope="col">Br.</th><th scope="col">Duljina</th><th scope="col">Vrijeme</th>
          <th scope="col">Tempo <span>/km</span></th><th scope="col" class="diff">Razlika</th>
          <th scope="col" class="extra">{work?'Kraj':'Prolaz'}</th><th scope="col" class="extra">Puls</th>
          <th scope="col" class="extra">{work?'Cilj /km':'Snaga'}</th><th scope="col" class="extra">Uspon</th>
        </tr>
      </thead>
      <tbody>
        {#each laps as lap, i}
          <tr class:selected={active === i} class:short={lap.short}>
            <th scope="row">
              {#if pick}
                <button type="button" aria-pressed={active === i} aria-label={'Dionica ' + numberOf(i) + (lap.kindName?', '+lap.kindName:'') + ', ' + distance(lap.distanceMeters)}
                  onclick={() => choose(i)}>{numberOf(i)}</button>
              {:else}
                {numberOf(i)}
              {/if}
            </th>
            <td>{distance(lap.distanceMeters)}</td>
            <td>{time(lap.durationSeconds)}</td>
            <td><strong>{time(lap.pace)}</strong></td>
            <td class="diff">{@render difference(lap)}</td>
            <td class="extra"><small>{work?'Kraj':'Prolaz'}</small>{lap.end!=null?distance(lap.end):time(lap.total)}</td>
            <td class="extra"><small>Puls</small>{value(lap.avgHeartRate, 'bpm')}</td>
            <td class="extra"><small>{work?'Cilj /km':'Snaga'}</small>{work?time(lap.target??null):value(lap.power,'W')}</td>
            <td class="extra"><small>Uspon</small>{value(lap.elevationGain, 'm')}</td>
          </tr>
        {/each}
      </tbody>
    </table>
    {#if laps[laps.length - 1].short}
      <p>Zadnja kratka dionica prikazana je bez stupca usporedbe tempa.</p>
    {/if}
  {/if}
</div>

<style>
  .laps { container-type:inline-size; color:var(--ui-ink); font-variant-numeric:tabular-nums }
  .heading, .options, .pair, label, .guide, .gap, .compare { display:flex; align-items:center }
  .heading { justify-content:space-between; flex-wrap:wrap; gap:8px }
  h2 { font-size:var(--studio-section); line-height:1.35; letter-spacing:-.03em; margin:0 }
  .options, .guide { gap:12px; flex-wrap:wrap }
  p, dt, thead th, small { color:var(--ui-soft); font-size:var(--studio-label); line-height:1.5; font-weight:500; margin:12px 0 0 }
  strong { color:var(--ui-ink); font-weight:650 }
  .guide { margin:12px 0 10px; gap:6px; font-size:13px }
  .guide span { margin-left:8px }
  .fast { color:var(--ui-teal) }
  .slow { color:var(--ui-rose) }
  button, select { font:inherit; font-size:13px; font-weight:600; color:inherit; cursor:pointer; padding:0; background:none; border:none; min-height:36px }
  .reset, .swap { color:var(--ui-teal) }
  .swap { min-width:32px; font-size:var(--studio-section) }
  .compare, select { border:1px solid var(--ui-edge); border-radius:9px; background:var(--ui-raised); padding:0 12px; gap:8px; color-scheme:var(--ui-scheme)}
  .compare:hover, .compare[aria-expanded=true], select:hover { border-color:var(--ui-teal); color:var(--ui-teal) }
  button:focus-visible, select:focus-visible { outline:2px solid var(--ui-green); outline-offset:2px }
  .comparison { margin-top:14px; padding:14px; border:1px solid var(--ui-edge); background:var(--ui-panel); border-radius:var(--studio-ui-radius-card) }
  .pair, label { gap:8px }
  label { min-width:0; font-size:13px; color:var(--ui-teal); font-weight:700 }
  select { min-width:0; max-width:100%; color:var(--ui-ink) }
  .pair label:last-child { color:var(--ui-green) }
  dl { display:grid; grid-template-columns:repeat(auto-fit,minmax(98px,1fr)); gap:10px; margin:10px 0 0 }
  dt, dd { margin:0 }
  dd { margin-top:3px; font-weight:650; font-size:15px }
  table { width:100%; border-collapse:collapse; font-size:13px; white-space:nowrap; text-align:right }
  th, td { padding:8px 6px; border-bottom:1px solid var(--ui-edge); text-align:right; font-weight:450 }
  th:first-child { width:34px; padding-left:0; text-align:center }
  th:last-child, td:last-child { padding-right:0 }
  tbody th { padding-block:0 }
  tbody tr { position:relative }
  tbody tr:last-child > * { border-bottom:none }
  tbody tr:hover, tbody tr:focus-within { background:var(--ui-raised) }
  tbody tr.selected { background:var(--ui-raised) }
  tbody button { width:100%; min-height:40px; color:var(--ui-soft) }
  tbody button::after { content:''; position:absolute; inset:0; z-index:1 }
  .selected button { color:var(--ui-teal); box-shadow:inset 3px 0 var(--ui-teal) }
  .diff { width:25% }
  .gap { justify-content:flex-end; gap:6px }
  .kind { color:var(--ui-blue); font-size:var(--studio-axis); font-weight:600; margin-right:auto }
  .kind[data-kind=work] { color:var(--ui-teal) }
  .kind[data-kind=recovery] { color:var(--ui-yellow) }
  .kind[data-kind=rest] { color:var(--ui-soft) }
  .gap > span:last-child { min-width:42px }
  .bar { flex:1; position:relative; height:7px; background:var(--ui-edge); border-radius:var(--studio-ui-radius-mark) }
  .bar::after { content:''; position:absolute; top:-3px; left:50%; height:13px; width:1px; background:var(--ui-soft) }
  .bar i { position:absolute; height:100%; left:50%; background:currentColor; border-radius:0 var(--studio-ui-radius-mark) var(--studio-ui-radius-mark) 0 }
  .bar i.left { left:auto; right:50%; border-radius:var(--studio-ui-radius-mark) 0 0 var(--studio-ui-radius-mark) }
  .extra small { display:none }
  .mobile-laps { display:none }
  @container (max-width:760px) {
    table { min-width:0 }
    table, thead, tbody { display:block }
    tr { display:grid; grid-template-columns:30px 1.15fr 1fr 1fr 1.65fr; align-items:center; border-bottom:1px solid var(--ui-edge) }
    tbody tr { padding:3px 0 10px }
    th, td, th:first-child, .diff { width:auto; padding:0; border:none }
    thead tr { padding:7px 0 }
    thead .extra, thead span { display:none }
    .extra { font-size:var(--studio-label); margin-top:2px }
    .extra:nth-child(6) { grid-column:2 }
    .extra small { display:block; font-size:var(--studio-label); margin:0 }
    .gap { padding-left:8px; gap:2px }
    .gap > span:last-child { min-width:35px }
    .selected button { box-shadow:inset 2px 0 var(--ui-teal) }
  }
  @container (max-width:415px) {
    .heading { align-items:flex-start }
    .options { gap:8px }
    .compare, select { font-size:var(--studio-label); padding:0 7px }
    .pair, label { gap:4px }
    .comparison { padding:10px }
    table { font-size:var(--studio-label) }
    tr { grid-template-columns:23px 1.22fr 1fr 1fr 1.28fr }
    .extra { font-size:var(--studio-label) }
    .guide { font-size:var(--studio-label); gap:5px }
    .guide span { margin-left:2px }
    .gap { padding-left:3px }
  }
  @container (max-width:330px) {
    .gap { flex-wrap:wrap; gap:3px }
    .bar { flex:0 0 95%; order:1; height:4px }
    .bar::after { height:8px; top:-2px }
    .pair { display:grid; grid-template-columns:1fr 32px }
    .pair label { grid-column:1 }
    .swap { grid-row:1/3; grid-column:2 }
    select { flex:1 }
  }
  @container (max-width:620px) {
    .laps table { display:none }
    .mobile-laps { display:block }
    .mobile-laps ol { list-style:none; padding:0; margin:0 }
    .mobile-laps li { margin:0; padding:0; border-top:1px solid var(--ui-edge) }
    .mobile-head, .mobile-laps summary {
      display:grid; grid-template-columns:30px 1.15fr 1fr 1fr 16px;
      align-items:center; gap:4px 6px; padding:9px 5px;
      text-align:right; font-size:14px; line-height:1.35; overflow-wrap:anywhere;
    }
    .mobile-head { color:var(--ui-soft); font-weight:550; font-size:var(--studio-label); padding-block:4px 8px }
    .mobile-head span:first-child { text-align:center }
    .mobile-laps summary { list-style:none; cursor:pointer; min-height:54px }
    summary::-webkit-details-marker { display:none }
    .mobile-laps summary:focus-visible { outline:2px solid var(--ui-teal); outline-offset:-2px; border-radius:var(--studio-ui-radius-control) }
    .mobile-laps summary svg { color:var(--ui-soft); grid-column:5; grid-row:1 / 3 }
    details[open] summary svg { transform:rotate(180deg); color:var(--ui-teal) }
    .lap-number { display:grid; place-items:center; grid-row:1 / 3; min-height:30px; border-radius:9px;
      background:var(--ui-raised); color:var(--ui-blue); font-size:13px; font-weight:650 }
    .mobile-laps .gap { grid-column:2 / 5; font-size:var(--studio-label); padding:0; gap:7px; flex-wrap:nowrap }
    .mobile-laps .gap > span:last-child { min-width:40px }
    .mobile-laps .bar { flex:1; order:0; height:5px }
    .mobile-laps .bar::after { top:-2px; height:9px }
    .mobile-laps details[open] { background:var(--ui-panel); border-radius:10px; padding-bottom:10px }
    .mobile-laps dl { grid-template-columns:repeat(4,minmax(0,1fr)); margin:0 10px; gap:8px; border-top:1px solid var(--ui-edge); padding-top:9px }
    .mobile-laps dd { font-size:14px; overflow-wrap:anywhere }
    .mobile-laps button { color:var(--ui-teal); background:var(--ui-raised); min-height:44px; margin:10px 10px 0; width:calc(100% - 20px); border-radius:var(--studio-ui-radius-control) }
    .mobile-laps .selected .lap-number { color:var(--ui-bg); background:var(--ui-teal) }
    .laps .pair { display:grid; grid-template-columns:minmax(0,1fr) 44px minmax(0,1fr) }
    .laps .pair label { grid-column:auto }
    .laps .swap { grid-row:auto; grid-column:auto; width:44px; height:44px }
    .laps select { flex:1; width:0; min-height:44px }
    .laps .compare, .laps .reset { min-height:44px }
  }
  @container (max-width:360px) {
    .mobile-laps dl { grid-template-columns:repeat(2,minmax(0,1fr)) }
    .mobile-head, .mobile-laps summary { grid-template-columns:27px 1.16fr 1fr 1fr 16px; gap:3px; padding-inline:1px }
    .mobile-laps summary { font-size:13px }
    .laps .pair { grid-template-columns:minmax(0,1fr) 44px }
    .laps .pair label { grid-column:1 }
    .laps .swap { grid-row:1/3; grid-column:2 }
  }
</style>
