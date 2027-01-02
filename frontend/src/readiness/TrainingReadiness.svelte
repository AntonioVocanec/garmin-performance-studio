<script lang="ts">
  import { tick, untrack } from 'svelte';
  import { description } from './intelligence';
  import Gauge from './Gauge.svelte';
  import Intelligence from './Intelligence.svelte';
  import Research from './Research.svelte';
  import type { Archive } from './readiness';
  import { comparison, level, levels, morning, morningStats, remaining, type Snapshot } from './readiness';
  import './readiness.css';
  import './intelligence.css';
  import './research.css';

  let {archive, standalone = false}: {archive: Archive; standalone?: boolean} = $props();
  const {days, syncedAt} = $derived(archive);
  const research = $derived(days.some(d => d.study != null));
  const completeStudy = $derived(days.every(d => d.study?.food && d.study.runs && d.work));
  let view = $state('details');
  let returnView = $state('details');
  function showView(name:string) {
    if (name==='calendar' && view!=='calendar') returnView=view;
    view=name;
  }
  const latest = $derived(days.reduce((last,d,i) => d.readings.length ? i : last, -1));
  const lastReading = $derived(days[latest]?.readings.at(-1));
  const total = $derived(days.reduce((sum,d) => sum + d.readings.length, 0));
  const empty: Snapshot = {time:'—',moment:'Bez očitanja',score:null,recovery:null,load:null};
  // Follow the newest day until the user chooses one. A first morning reading
  // can arrive while the user is already looking at yesterday's result.
  let chosenDay = $state<number>();
  const selected = $derived(chosenDay ?? (latest < 0 ? days.length - 1 : latest));
  let period = $state(untrack(() => syncedAt && !archive.scoresOnly ? days.length : 14));
  let lastWake = $state(false);
  const start = $derived(Math.max(0,days.length - period));
  const windowDays = $derived(days.slice(start));
  // The short plot is a morning-score trend, not the full calendar. Preserve
  // the calendar and separate detail navigation for plan-only/unmeasured days.
  const trendDays = $derived.by(()=>{
    if (standalone || !syncedAt || period>14) return windowDays;
    let last=windowDays.length-1;
    while(last>=0 && !level(morning(windowDays[last],lastWake)?.score??null)) last--;
    return windowDays.slice(0,last+1);
  });
  const day = $derived(days[selected]);
  const end = $derived(days.at(-1));
  // Keep the chosen reading when a sync inserts earlier measurements.
  let pinned = $state<{date:string; time:string; moment:string; index:number}>();
  const sample = $derived.by(() => {
    const readings = day.readings;
    if (pinned?.date === day.date) {
      const same = (r: Snapshot) => r.time === pinned?.time && r.moment === pinned?.moment;
      if (readings[pinned.index] && same(readings[pinned.index])) return pinned.index;
      const match = readings.findIndex(same);
      if (match >= 0) return match;
    }
    const run = day.work?.plans.find(p=>p.activity!=null && p.match!=='distance')?.activity;
    return (run != null ? day.work?.activities[run]?.after : null) ?? Math.max(0,readings.length - 1);
  });
  const selectedActivity = $derived(day.work?.activities.find(a => a.after === sample));
  function pin(index:number) {
    const entry = day.readings[index];
    pinned = entry ? {date:day.date, time:entry.time, moment:entry.moment, index} : undefined;
  }
  const reading = $derived(day.readings[sample] ?? empty);
  const zone = $derived(level(reading.score));
  const stats = $derived(morningStats(windowDays,lastWake));
  const sleep = $derived(syncedAt ? reading.sleep : day.sleep);
  const morningIndex = $derived(day.readings.findIndex(item => item.moment === 'Buđenje'));
  const repeated = $derived(new Set(days.filter(d => d.readings.filter(r => r.moment === 'Buđenje').length > 1)));
  const repeatCount = $derived(windowDays.filter(d => repeated.has(d)).length);
  const baseline = $derived(morning(day,lastWake));
  const dateFormat = new Intl.DateTimeFormat('hr-HR', {day:'numeric', month:'long', year:'numeric', timeZone:'UTC'});
  const monthFormat = new Intl.DateTimeFormat('hr-HR', {month:'long',year:'numeric',timeZone:'UTC'});
  const dateText = (date:string) => dateFormat.format(new Date(date));
  const dayNumber = (date:string) => Number(date.slice(-2));
  const shortDate = (date:string) => dayNumber(date) + '. ' + Number(date.slice(5,7)) + '.';
  function dayLabel(i:number) {
    const d = days[i];
    const wake = morning(d,lastWake);
    const count = d.readings.length;
    return [dateText(d.date), count ? count + ' očitanja' : 'Bez očitanja',
      repeated.has(d) ? 'Više buđenja' : '',
      wake ? 'Buđenje ' + wake.time + ', ' + (wake.score ?? 'bez ocjene') : count ? 'Bez jutarnje ocjene' : '',
      level(wake?.score ?? null)?.name,
      d.work?.plans.map(description).join(', ')].filter(Boolean).join(' · ');
  }
  const months = $derived.by(() => {
    const groups = new Map<string,number[]>();
    for (let i=start; i<days.length; i++) {
      const month = monthFormat.format(new Date(days[i].date));
      if (!groups.has(month)) groups.set(month,[]);
      groups.get(month)!.push(i);
    }
    return [...groups];
  });
  const syncText = $derived(syncedAt ? new Intl.DateTimeFormat('hr-HR',{timeZone:'Europe/Zagreb',dateStyle:'medium',timeStyle:'short'}).format(new Date(syncedAt)) : '');
  function changePeriod(length:number) {
    period = length;
    if (selected < days.length - length) void select(days.length - 1);
  }
  function chooseWake(last:boolean) {
    lastWake = last;
    if (repeated.has(day)) pin(day.readings.indexOf(morning(day,last)!));
  }
  let heading = $state<HTMLDivElement>();
  let intelligence = $state<HTMLDivElement>();
  function openRun(index:number,readingIndex:number) {
    chosenDay=index;
    pin(readingIndex);
    if (index < start) period=days.length;
  }
  async function step(index: number, event: MouseEvent) {
    await select(index);
    if (event.detail === 0 && (index === 0 || index === days.length - 1)) {
      heading?.querySelector<HTMLButtonElement>('.tr-date button:enabled')?.focus({preventScroll:true});
    }
  }
  async function select(index: number, event?: MouseEvent, latest = false) {
    const leaving = research && view==='calendar' && !!event;
    if (leaving) view=returnView;
    chosenDay = index;
    if (index < start) period = days.length;
    const entries = days[index].readings;
    const wake = morning(days[index],lastWake);
    pin(Math.max(0, latest ? entries.length - 1 : wake ? entries.indexOf(wake) : 0));
    await tick();
    if (event) {
      if (leaving || latest) revealSelection();
      else if (event.detail > 0) heading?.scrollIntoView({block:'start',behavior:'instant'});
    }
  }
  function revealSelection() {
    heading?.focus({preventScroll:true});
    heading?.scrollIntoView({block:'start',behavior:'instant'});
  }
  function openLatest(event:MouseEvent) {
    if (!lastReading) return;
    view='details';
    void select(latest,event,true);
  }
  function showReading(i:number) {
    pin(i);
    if (view === 'calendar') {
      view='details';
      void tick().then(revealSelection);
    }
  }
  const factors = $derived([
    {label:'Ocjena sna', period:'Zadnja noć', value:sleep == null ? null : sleep + ' / 100',
      icon:'M20 14A9 9 0 0 1 10 3a9 9 0 1 0 10 11Z',
      info:'Ocjena opisuje koliko si dobro spavao zadnje noći. Trajanje sna samo je dio te ocjene.'},
    {label:'Vrijeme oporavka', period:reading.conflict ? 'Nesklad u zapisu' : 'Preostalo', value:reading.conflict ? 'Neusklađeno' : remaining(reading.recovery),
      icon:'M12 7v5l3 2M4 5v5h5M4 10a8.5 8.5 0 1 1 1 7',
      info:'Procjena vremena do oporavka za sljedeći težak trening. Nakon aktivnosti može porasti, a zatim se tijekom dana smanjivati.'},
    {label:'HRV status', period:syncedAt ? '7-dnevni prosjek' : '7 noći', value:syncedAt ? (reading.hrvMs ? reading.hrvMs + ' ms' : null) : day.hrv,
      icon:'M2 12h5l3-8 4 16 3-8h5',
      info:'Garmin uspoređuje sedmodnevni prosjek noćne varijabilnosti srčanog ritma s tvojim uobičajenim rasponom.'},
    {label:'Akutno opterećenje', period:'Nedavni treninzi', value:reading.load,
      icon:'M4 20v-6h3v6zM11 20V9h3v11zM18 20V4h3v16z',
      info:'Nedavni treninzi nose veću težinu. Vrijednost se tumači u odnosu na tvoje uobičajeno opterećenje. Veći broj sam po sebi ne znači veću spremnost.'},
    {label:'Povijest sna', period:'3 noći', value:reading.factors?.[4]?.grade ?? day.nights,
      icon:'M3 19V6M3 16h18v3M3 11h18v5M6 11V8h5v3',
      info:'Posljednje tri noći daju kontekst sinoćnjem snu. Jedna dobra noć može uslijediti nakon dvije lošije.'},
    {label:'Povijest stresa', period:'3 dana', value:reading.factors?.[5]?.grade ?? day.stress,
      icon:'M3 7q4-4 9 0t9 0M3 12q4-4 9 0t9 0M3 17q4-4 9 0t9 0',
      info:'Garmin vrednuje stres u budnom dijelu posljednja tri dana. Povoljnija ocjena znači povoljniji utjecaj na spremnost.'},
  ]);
</script>

<div class="tr-preview">
  {#if !day || !end}
    <p class="tr-empty" role="status">Snimka spremnosti nema dostupnih dana.</p>
  {:else}
  {#snippet latestLink()}
    <button class="tr-latest" disabled={!lastReading} onclick={openLatest}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l3 2"/></svg>
      {#if lastReading}
        <span>Zadnje očitanje · {shortDate(days[latest].date)} u {lastReading.time}{#if research}<small>Otvori Garmin i Runna</small>{/if}</span>
      {:else}Nema dostupnih očitanja{/if}
    </button>
  {/snippet}
  {#snippet readings()}
    {#if day.readings.length}
      <div class="tr-times" role="group" aria-label="Očitanja tijekom dana">
        {#each day.readings as item, i}
          {@const sport=day.work?.activities.find(a=>a.after===i)?.sport}
          <button aria-pressed={i === sample} onclick={() => showReading(i)}>
            <strong>{sport ?? (item.moment === 'Buđenje' && i !== morningIndex ? 'Drugo buđenje' : item.moment)}</strong>
            <span>{item.time} · {item.score ?? '—'}/100</span>
          </button>
        {/each}
      </div>
    {/if}
  {/snippet}
  <div class="tr-heading" bind:this={heading} tabindex="-1" role="group" aria-label="Odabrani dan spremnosti">
    <div>
      {#if standalone}<h1>Spremnost za trening</h1>{/if}
      <div class="tr-source">
        {#if syncedAt}
          Garmin Connect{archive.runna ? ' · Runna' : ''}{research?' · Prehrana':''}
          <span>{archive.scoresOnly ? 'Zadnji dohvat' : 'Osvježeno'} {syncText}</span>
        {:else}
          Offline proba · ogledni podaci
        {/if}
      </div>
    </div>
    <div class="tr-date">
      <button aria-label="Prethodni dan" disabled={selected === 0} onclick={event => step(selected - 1, event)}>‹</button>
      <div><small>Odabrani dan</small><time datetime={day.date}>{dateText(day.date)}</time></div>
      <button aria-label="Sljedeći dan" disabled={selected === days.length - 1} onclick={event => step(selected + 1, event)}>›</button>
    </div>
  </div>
  <div class="tr-toolbar">
    {#if research}
      <div class="pr-nav rd-options" role="group" aria-label="Prikaz spremnosti">
        {#each [['details','Garmin i Runna'],['research','Istraživanje'],['calendar','Kalendar']] as item}
          <button aria-pressed={view===item[0]} onclick={()=>showView(item[0])}>{item[1]}</button>
        {/each}
      </div>
      {@render latestLink()}
    {/if}
  </div>
  <div class="tr-coverage">{archive.scoresOnly?'Razdoblje do':'Kraj snimke'} {shortDate(end.date)} {end.date.slice(0,4)}. · {days.length} dana · {total} očitanja</div>
  {#if !total}<p class="tr-empty" role="status">Garmin u ovom razdoblju nema očitanja spremnosti.</p>{/if}
  {#if research}
    <div hidden={view!=='research'}>
      {#if completeStudy}
      <Research {days} {selected} {standalone} go={(i,reading,detail)=>{
        openRun(i,reading);
        if (detail) view='details';
        void tick().then(revealSelection);
      }}/>
      {:else}
        <p class="tr-empty">Za istraživanje nema dovoljno podataka. Pogledaj očitanja u Kalendaru.</p>
      {/if}
    </div>
  {/if}
  <div hidden={view!=='details'}>
  <div class="tr-main" class:scores-only={archive.scoresOnly}>
    <section class="tr-score" aria-label="Spremnost za trening">
      <div class="tr-stamp">
        <strong>{reading.time}</strong>
        <span>{reading.moment}{selectedActivity ? ' · '+selectedActivity.sport : ''}</span>
      </div>
      <div class="tr-summary" role="status" aria-atomic="true">
        <span class="tr-sr">{dateText(day.date)} {reading.moment} {reading.time}</span>
        <Gauge score={reading.score}/>
        <div class="tr-verdict">
          <strong class="tr-level score-ink" style:--class-ink={zone?.color}>{zone?.name ?? 'Nema ocjene'}</strong>
          {#if reading.message}<div class="tr-message">Garmin · {reading.message}</div>{/if}
          <p>{comparison(day, reading,lastWake)}</p>
          {#if baseline}<small>{repeated.has(day) ? lastWake ? 'Zadnje buđenje' : 'Prvo buđenje' : 'Buđenje'} u {baseline.time} · {baseline.score ?? '—'}/100</small>{/if}
          {#if reading.primary === false}<small>Zapis sa sporednog uređaja.</small>{/if}
        </div>
      </div>
      {@render readings()}
      {#if archive.runna && day.work}
        <button class="tr-intel-link" onclick={() => { intelligence?.focus({preventScroll:true}); intelligence?.scrollIntoView({block:'start'}); }}>Runna i objašnjenje ↓</button>
      {/if}
    </section>
    {#if !archive.scoresOnly}
    <section class="tr-factors" aria-label="Čimbenici spremnosti">
      <div class="tr-line">
        <svelte:element this={standalone ? 'h2' : 'h3'}>Šest čimbenika</svelte:element>
        <span>{day.readings.length ? 'Očitanje u '+reading.time : 'Bez očitanja'}</span>
      </div>
      {#if !day.readings.length}
        <p class="tr-absent">Za odabrani dan nema očitanja ni pripadajućih čimbenika.</p>
      {:else}
      {#each factors as factor, i}
        {@const evaluation = reading.factors?.[i]}
        <details>
          <summary>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d={factor.icon}/></svg>
            <span>{factor.label}<small>{factor.period}</small></span>
            <strong>{factor.value ?? 'Nema podatka'}
              {#if evaluation?.grade && i < 4 && !(i === 1 && reading.conflict)}
                <small>{evaluation.grade}</small>
              {/if}
            </strong>
          </summary>
          <p>{factor.info}</p>
          {#if i === 1 && reading.conflict}
            <p>Garmin je istodobno poslao trajanje od {remaining(reading.recovery)} i oznaku završenog oporavka. Trajanje je izostavljeno iz usporedbe.</p>
          {/if}
          {#if evaluation?.percent != null}
            <p>Garminova ocjena čimbenika iznosi {evaluation.percent} %. Postotak ne označava udio u ukupnoj ocjeni spremnosti.</p>
          {/if}
        </details>
      {/each}
      {/if}
    </section>
    {:else}
      <p class="tr-coverage">Garmin je poslao ocjene i vrijeme mjerenja. Za ova očitanja nema detaljnih ocjena šest čimbenika.</p>
    {/if}
  </div>
  {#if archive.runna && day.work}
    <div bind:this={intelligence} tabindex="-1">
      <Intelligence {days} {selected} {sample} {lastWake} runna={archive.runna} choose={pin} openDay={openRun} {standalone}/>
    </div>
  {/if}
  </div>
  <div hidden={research && view!=='calendar'}>
  {#if research}
    <div class="tr-day-detail">
      <div class="tr-line">
        <strong>{dateText(day.date)} · {day.readings.length ? reading.moment+' u '+reading.time : 'Bez očitanja'}</strong>
        <button onclick={()=>showReading(sample)}>Otvori detalje dana →</button>
      </div>
      {#each day.work?.plans ?? [] as plan}<p>Runna · {description(plan)}</p>{/each}
      {@render readings()}
    </div>
  {/if}
  <section class="tr-trend" aria-label="Jutarnji trend">
    <div class="tr-line">
      <svelte:element this={standalone ? 'h2' : 'h3'}>Spremnost pri buđenju</svelte:element>
      <span>{stats.count} od {windowDays.length} dana · Prosjek <b>{stats.mean ?? '—'}</b></span>
    </div>
    {#if syncedAt}
      <div class="tr-line tr-period">
        {#if trendDays.length}<span>{shortDate(trendDays[0].date)} – {shortDate(trendDays[trendDays.length - 1].date)} {trendDays[trendDays.length - 1].date.slice(0,4)}.</span>{/if}
        <div class="rd-options" role="group" aria-label="Razdoblje trenda">
          {#each [14,30,90] as length}
            <button aria-pressed={period === length} onclick={() => changePeriod(length)}>{length} dana</button>
          {/each}
        </div>
      </div>
      {#if repeatCount}
        <div class="tr-line tr-period tr-wakes">
        <span>Više buđenja u danu · {repeatCount} {repeatCount === 1 ? 'dan' : 'dana'} s oznakom *</span>
          <div class="rd-options" role="group" aria-label="Koje buđenje ulazi u trend">
            <button aria-pressed={!lastWake} onclick={() => chooseWake(false)}>Prvo buđenje</button>
            <button aria-pressed={lastWake} onclick={() => chooseWake(true)}>Zadnje buđenje</button>
          </div>
        </div>
      {/if}
    {/if}
    <p class="tr-legend">Ocjena pri {lastWake ? 'zadnjem' : 'prvom'} buđenju · <b>••</b> više očitanja · * više buđenja · — bez jutarnje ocjene</p>
    {#if period > 14}
      <div class="tr-months">
        {#each months as [month, indices]}
          <div class="tr-month" role="group" aria-label={month}>
            <strong>{month}</strong>
            <div class="tr-calendar">
              {#each ['Po','Ut','Sr','Če','Pe','Su','Ne'] as weekday}<span aria-hidden="true">{weekday}</span>{/each}
              {#each indices as i,j}
                {@const d = days[i]}
                {@const score = morning(d,lastWake)?.score ?? null}
                {@const band = level(score)}
                <button aria-pressed={selected === i} onclick={event => select(i,event)}
                  style:grid-column={j === 0 ? (new Date(d.date).getUTCDay()+6)%7+1 : undefined}
                  style:--band={band?.color ?? '#8ba3af'}
                  aria-label={dayLabel(i)} title={dayLabel(i)}>
                  <small>{dayNumber(d.date)}.{repeated.has(d) ? '*' : ''}</small><b>{band ? score : '—'}</b>
                  <span class="tr-more">{d.readings.length > 1 ? '••' : d.readings.length ? '•' : ''}</span>
                </button>
              {/each}
            </div>
          </div>
        {/each}
      </div>
    {:else}
    <div class="tr-bars" role="group" aria-label="Odaberi dan za prikaz očitanja">
      {#each trendDays as d, n}
        {@const i = start+n}
        {@const score = morning(d,lastWake)?.score ?? null}
        {@const band = level(score)}
        <button aria-pressed={selected === i} onclick={event => select(i, event)}
          aria-label={dayLabel(i)} title={dayLabel(i)}>
          <span class="tr-more">{d.readings.length > 1 ? '••' : d.readings.length ? '•' : ''}</span>
          <b>{band ? score : '—'}</b>
          <span class="tr-track">
            {#if band}<span style:height={score + '%'} style:background={band.color}></span>{/if}
          </span>
          <span>{dayNumber(d.date)}.{repeated.has(d) ? '*' : ''}</span>
        </button>
      {/each}
    </div>
    {/if}
    <div class="tr-caption">
      <span>Odaberi dan za detalje. Dani bez očitanja nemaju točku.</span>
      {@render latestLink()}
    </div>
  </section>
  </div>
  <details class="tr-explain">
    <summary>O alatu i Garminovim razinama</summary>
    <p>Odabrani datum vrijedi samo za Spremnost.</p>
    <p>Sat tijekom dana ažurira ocjenu od 1 do 100. U obzir uzima svih šest čimbenika, osobito san zadnje noći i preostalo vrijeme oporavka. Garmin u opisu metode ne navodi točne pondere.</p>
    <div class="tr-scale">
      {#each levels as band}
        <span class="score-ink" style:--class-ink={band.color}>{band.min}–{band.max} · {band.name}</span>
      {/each}
    </div>
    {#if archive.scoresOnly}
      <p>Trend uspoređuje jutarnje ocjene zabilježene pri buđenju. Očitanja nakon treninga i tijekom dana možeš otvoriti zasebno.</p>
    {:else if syncedAt}
      <p>Ocjene i procjene čimbenika preuzete su iz Garmin Connecta. Kratke Garminove poruke prevedene su na hrvatski. Za prosjek uzima se jedno buđenje po danu. Odaberi prvo za jutarnju usporedbu ili zadnje ako želiš uključiti kasnije buđenje. Vrijeme je lokalno za svaki zapis.</p>
      {#if standalone}<p>Ova privatna datoteka sadrži podatke do trenutka dohvata. Ne osvježava se automatski.</p>{/if}
    {:else}
      <p>Ocjene u ovoj probi su izmišljeni primjeri. Promjene možeš usporediti, ali iz njih se ne može odrediti koliko je bodova donio pojedini čimbenik. Prosjek obuhvaća samo prikazana jutra s ocjenom.</p>
    {/if}
  </details>
  {/if}
</div>
