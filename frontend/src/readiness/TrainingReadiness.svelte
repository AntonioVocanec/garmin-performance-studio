<script lang="ts">
  import { tick, untrack } from 'svelte';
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
  const research = $derived(!!days[0].study);
  let view = $state('details');
  let returnView = $state('details');
  function showView(name:string) {
    if (name==='calendar' && view!=='calendar') returnView=view;
    view=name;
  }
  const latest = $derived(days.reduce((last,d,i) => d.readings.length ? i : last, 0));
  const total = $derived(days.reduce((sum,d) => sum + d.readings.length, 0));
  const empty: Snapshot = {time:'—',moment:'Bez očitanja',score:null,recovery:null,load:null};
  let selected = $state(untrack(() => latest));
  let period = $state(untrack(() => syncedAt ? days.length : 14));
  let lastWake = $state(false);
  const start = $derived(Math.max(0,days.length - period));
  const windowDays = $derived(days.slice(start));
  const day = $derived(days[selected]);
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
  let heading: HTMLDivElement;
  let intelligence = $state<HTMLDivElement>();
  function openRun(index:number,readingIndex:number) {
    selected=index;
    pin(readingIndex);
    if (index < start) period=days.length;
  }
  async function step(index: number, event: MouseEvent) {
    await select(index);
    if (event.detail === 0 && (index === 0 || index === days.length - 1)) {
      heading.querySelector<HTMLButtonElement>('.tr-date button:enabled')?.focus({preventScroll:true});
    }
  }
  async function select(index: number, event?: MouseEvent, latest = false) {
    if (research && view==='calendar' && event) view=latest ? 'details' : returnView;
    selected = index;
    if (index < start) period = days.length;
    const entries = days[index].readings;
    const wake = morning(days[index],lastWake);
    pin(Math.max(0, latest ? entries.length - 1 : wake ? entries.indexOf(wake) : 0));
    await tick();
    if (event) {
      // Touch and pointer users need to see the result above the chart.
      // Keep keyboard focus in the chart for comparing consecutive mornings.
      const top = heading.closest('#app-content')?.getBoundingClientRect().top ?? 0;
      if (event.detail > 0 && heading.getBoundingClientRect().top < top) {
        heading.scrollIntoView({block:'start', behavior:'instant'});
      }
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
    {label:'Povijest sna', period:'3 noći', value:reading.factors?.[4].grade ?? day.nights,
      icon:'M3 19V6M3 16h18v3M3 11h18v5M6 11V8h5v3',
      info:'Posljednje tri noći daju kontekst sinoćnjem snu. Jedna dobra noć može uslijediti nakon dvije lošije.'},
    {label:'Povijest stresa', period:'3 dana', value:reading.factors?.[5].grade ?? day.stress,
      icon:'M3 7q4-4 9 0t9 0M3 12q4-4 9 0t9 0M3 17q4-4 9 0t9 0',
      info:'Garmin vrednuje stres u budnom dijelu posljednja tri dana. Povoljnija ocjena znači povoljniji utjecaj na spremnost.'},
  ]);
</script>

<div class="tr-preview">
  <div class="tr-heading" bind:this={heading}>
    <div>
      <span class="tr-tag">{research ? 'Garmin × Runna × Prehrana · V2.0' : archive.runna ? 'Garmin × Runna · offline V1.2' : syncedAt ? 'Garmin Connect · offline V1.1' : 'Offline proba · ogledni podaci'}</span>
      {#if standalone}<h1>{research?'Personal Readiness Research':'Training Readiness'}</h1>{:else}<h3>Spremnost za trening</h3>{/if}
      {#if syncedAt}<div class="tr-source">{total} očitanja · Dohvaćeno {syncText}</div>{/if}
    </div>
    <div class="tr-date">
      <button aria-label="Prethodni dan" disabled={selected === 0} onclick={event => step(selected - 1, event)}>‹</button>
      <time datetime={day.date}>{dateText(day.date)}</time>
      <button aria-label="Sljedeći dan" disabled={selected === days.length - 1} onclick={event => step(selected + 1, event)}>›</button>
    </div>
  </div>
  {#if research}
    <div class="pr-nav" role="group" aria-label="Prikaz spremnosti">
      {#each [['details','Garmin i Runna'],['research','Istraživanje'],['calendar','Kalendar']] as item}
        <button aria-pressed={view===item[0]} onclick={()=>showView(item[0])}>{item[1]}</button>
      {/each}
      <button onclick={()=>{ void select(latest,undefined,true); if (view==='calendar') view='details'; }}>Najnoviji dan</button>
    </div>
    <div hidden={view!=='research'}>
      <Research {days} {selected} {standalone} go={(i,reading,detail)=>{
        openRun(i,reading);
        if (detail) view='details';
        heading.scrollIntoView({block:'start'});
      }}/>
    </div>
  {/if}
  <div hidden={view!=='details'}>
  <div class="tr-main">
    <section class="tr-score" aria-label="Spremnost za trening">
      {#if day.readings.length}
      <div class="tr-times" class:tr-many={syncedAt && day.readings.length > 2} role="group" aria-label="Očitanja tijekom dana">
        {#each day.readings as item, i}
          {@const sport=day.work?.activities.find(a=>a.after===i)?.sport}
          <button aria-pressed={i === sample} onclick={() => pin(i)}>
            <strong>{sport ?? (item.moment === 'Buđenje' && i !== morningIndex ? 'Drugo buđenje' : item.moment)}</strong><span>{item.time} · {item.score ?? '—'}/100</span>
          </button>
        {/each}
      </div>
      {/if}
      <div class="tr-summary" role="status" aria-atomic="true">
        <span class="tr-sr">{dateText(day.date)} {reading.moment} {reading.time}</span>
        <Gauge score={reading.score}/>
        <strong class="tr-level" style:color={zone?.color}>{zone?.name ?? 'Nema ocjene'}</strong>
        {#if reading.message}<div class="tr-message">Garmin · {reading.message}</div>{/if}
        <p>{comparison(day, reading,lastWake)}</p>
        {#if archive.runna}
          <button class="tr-intel-link" onclick={() => { intelligence?.focus({preventScroll:true}); intelligence?.scrollIntoView({block:'start'}); }}>Runna i objašnjenje ↓</button>
        {/if}
        {#if repeated.has(day)}<small>Za trend se koristi {lastWake ? 'zadnje' : 'prvo'} buđenje u {baseline?.time}.</small>{/if}
        {#if reading.primary === false}<small>Zapis sa sporednog uređaja.</small>{/if}
      </div>
    </section>
    <section class="tr-factors" aria-label="Čimbenici spremnosti">
      <div class="tr-line">
        <svelte:element this={standalone ? 'h2' : 'h3'}>Šest čimbenika</svelte:element>
        <span>Očitanje u {reading.time}</span>
      </div>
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
    </section>
  </div>
  {#if archive.runna && day.work}
    <div bind:this={intelligence} tabindex="-1">
      <Intelligence {days} {selected} {sample} {lastWake} runna={archive.runna} choose={pin} openDay={openRun} {standalone}/>
    </div>
  {/if}
  </div>
  <div hidden={research && view!=='calendar'}>
  <section class="tr-trend" aria-label="Jutarnji trend">
    <div class="tr-line">
      <svelte:element this={standalone ? 'h2' : 'h3'}>Spremnost pri buđenju</svelte:element>
      <span>{stats.count} od {windowDays.length} dana · Prosjek <b>{stats.mean ?? '—'}</b></span>
    </div>
    {#if syncedAt}
      <div class="tr-line tr-period">
        <span>{shortDate(windowDays[0].date)} – {shortDate(days[days.length - 1].date)} {days[days.length - 1].date.slice(0,4)}.</span>
        <div role="group" aria-label="Razdoblje trenda">
          {#each [14,30,90] as length}
            <button aria-pressed={period === length} onclick={() => changePeriod(length)}>{length} dana</button>
          {/each}
        </div>
      </div>
      {#if repeatCount}
        <div class="tr-line tr-period tr-wakes">
          <span>Više buđenja u danu · {repeatCount} {repeatCount === 1 ? 'dan' : 'dana'} s oznakom *</span>
          <div role="group" aria-label="Koje buđenje ulazi u trend">
            <button aria-pressed={!lastWake} onclick={() => chooseWake(false)}>Prvo buđenje</button>
            <button aria-pressed={lastWake} onclick={() => chooseWake(true)}>Zadnje buđenje</button>
          </div>
        </div>
      {/if}
    {/if}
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
                  aria-label={dateText(d.date) + (repeated.has(d) ? ' Više buđenja.' : '') + (band ? ' Buđenje ' + score + ' od 100, ' + band.name : ' Bez jutarnje ocjene')}>
                  <small>{dayNumber(d.date)}.{repeated.has(d) ? '*' : ''}</small><b>{band ? score : '—'}</b>
                </button>
              {/each}
            </div>
          </div>
        {/each}
      </div>
    {:else}
    <div class="tr-bars" role="group" aria-label="Odaberi dan za prikaz očitanja">
      {#each windowDays as d, n}
        {@const i = start+n}
        {@const score = morning(d,lastWake)?.score ?? null}
        {@const band = level(score)}
        <button aria-pressed={selected === i} onclick={event => select(i, event)}
          aria-label={dateText(d.date) + (band ? ' Buđenje ' + score + ' od 100, ' + band.name : ' Bez jutarnje ocjene')}>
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
      <span>Odaberi dan za detalje. {period > 14 ? 'Podebljana je ocjena pri buđenju.' : ''} Crtica označava dan bez ocjene pri buđenju.</span>
      <button onclick={event => select(latest, event, true)}>Zadnje očitanje ↑</button>
    </div>
  </section>
  </div>
  <details class="tr-explain">
    <summary>Kako Garmin određuje spremnost?</summary>
    <p>Sat tijekom dana ažurira ocjenu od 1 do 100. U obzir uzima svih šest čimbenika, osobito san zadnje noći i preostalo vrijeme oporavka. Garmin u opisu metode ne navodi točne pondere.</p>
    <div class="tr-scale">
      {#each levels as band}
        <span style:color={band.color}>{band.min}–{band.max} · {band.name}</span>
      {/each}
    </div>
    {#if syncedAt}
      <p>Ocjene i procjene čimbenika preuzete su iz Garmin Connecta. Kratke Garminove poruke prevedene su na hrvatski. Za prosjek uzima se jedno buđenje po danu. Odaberi prvo za jutarnju usporedbu ili zadnje ako želiš uključiti kasnije buđenje. Vrijeme je lokalno za svaki zapis.</p>
      {#if standalone}<p>Ova privatna datoteka sadrži podatke do trenutka dohvata. Ne osvježava se automatski.</p>{/if}
    {:else}
      <p>Ocjene u ovoj probi su izmišljeni primjeri. Promjene možeš usporediti, ali iz njih se ne može odrediti koliko je bodova donio pojedini čimbenik. Prosjek obuhvaća samo prikazana jutra s ocjenom.</p>
    {/if}
  </details>
</div>
