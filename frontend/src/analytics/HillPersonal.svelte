<script lang="ts">
  import './hillPersonal.css';
  import { numberText as fmt, shift } from '../lib/analyticsApi';
  import { dayLabel, trend, type Reading } from './hill';
  import { overview, compareEfforts, clock, signed, slope, km, sportName, type HillSnapshot, type HillActivity } from './hillPersonal';

  let {snapshot, days, selected, onSelect}: {
    snapshot: HillSnapshot, days: Reading[], selected:string, onSelect:(date:string)=>void
  } = $props();

  let all = $state(false);
  let picked = $state.raw<HillActivity>();
  let order = $state('date');
  const start = $derived(days[0].date);
  const end = $derived(days[days.length-1].date);
  const prevStart = $derived(shift(start,-days.length));
  const compare = $derived(prevStart >= snapshot.start);
  const sessions = $derived(snapshot.activities.filter(a=>all || a.kind==='run'));
  const current = $derived(sessions.filter(a=>a.date>=start && a.date<=end));
  const previous = $derived(sessions.filter(a=>a.date>=prevStart && a.date<start));
  const now = $derived(overview(current));
  const prev = $derived(overview(previous));
  const matched = $derived(compareEfforts(current,previous));
  const firstKm = $derived(now.climbs.filter(c=>c.start<1000).length);
  const early = $derived(matched.pairs.filter(p=>p.now.start<1000).length);
  const score = $derived(trend(days,'score'));
  const strength = $derived(trend(days,'strength'));
  const endurance = $derived(trend(days,'endurance'));
  const vo2 = $derived(trend(days,'vo2'));
  const stats = $derived([
    ['Ukupna udaljenost',km(now.distance),km(prev.distance)],
    ['Ukupan uspon · Garmin',now.total==null?'—':fmt(now.total)+' m',prev.total==null?'—':fmt(prev.total)+' m'],
    ['Dionice iznad 2 %',km(now.uphill),km(prev.uphill)],
    ['Uzbrdo · min:s',clock(now.time),clock(prev.time)],
    ['Visina na tim dionicama',fmt(now.rise)+' m',fmt(prev.rise)+' m'],
    ['Dionice od 4 % i više',km(now.steep),km(prev.steep)],
  ]);
  const sorted = $derived([...current].sort((a,b)=>{
    if (order==='date') return b.date.localeCompare(a.date);
    const x=overview([a]),y=overview([b]);
    if (order==='long') return y.longest-x.longest;
    if (order==='steep') return y.steep-x.steep;
    return y.rise-x.rise;
  }));
  const activity = $derived.by(()=>{
    const sameDay = current.filter(a=>a.date===selected);
    if (!picked || picked.date!==selected) return sameDay[0];
    if (sameDay.includes(picked)) return picked;
    return sameDay.find(a=>picked!.key ? a.key===picked!.key :
      a.kind===picked!.kind && a.distance===picked!.distance && a.gain===picked!.gain) ?? sameDay[0];
  });
  function pick(a:HillActivity) {
    picked=a;
    onSelect(a.date);
  }
  let picker = $state<HTMLSelectElement>();
  const latest = $derived(current.filter(a=>a.covered).sort((a,b)=>b.date.localeCompare(a.date))[0]);
  const profile = $derived(activity?.profile ?? []);
  const heights = $derived(profile.filter((v): v is number=>v!=null));
  const low = $derived(heights.length ? Math.min(...heights) : 0);
  const high = $derived(heights.length ? Math.max(...heights) : 0);
  const x = (n:number) => n*100/Math.max(1,profile.length-1);
  const y = (v:number) => high===low ? 50 : 92-(v-low)*84/(high-low);
  const breaks = $derived(new Set(activity?.breaks));
  // Close the fill at every recorded break to avoid bridging unmeasured slopes.
  const paths = $derived.by(()=>{
    let line = '', area = '';
    profile.forEach((v,i)=>{
      if (v==null) return;
      const from = profile[i-1]==null || breaks.has(i);
      line += (from?'M':'L')+x(i)+' '+y(v);
      if (from) area += 'M'+x(i)+' 100';
      area += 'L'+x(i)+' '+y(v);
      if (profile[i+1]==null || breaks.has(i+1)) area += 'L'+x(i)+' 100Z';
    });
    return {line,area};
  });
  const exercise = (a:HillActivity) => dayLabel(a.date)+' · '+sportName[a.kind]+' · '+km(a.distance);
  function slopeShare(a:ReturnType<typeof overview>) {
    return a.distance ? fmt(100*a.uphill/a.distance,2)+' %' : '—';
  }
</script>

<section id="hill-personal" tabindex="-1" aria-label="Osobna analiza uspona">
  <div class="hill-personal-top">
    <div>
      <h2>Moji usponi</h2>
      <p>Lokalna analiza · {dayLabel(start)} – {dayLabel(end,true)}</p>
    </div>
    <div class="hill-personal-modes" role="group" aria-label="Vrste aktivnosti">
      <button type="button" aria-pressed={!all} onclick={()=>all=false}>Trčanje</button>
      <button type="button" aria-pressed={all} onclick={()=>all=true}>Sve aktivnosti na nogama</button>
    </div>
  </div>

  <div class="hill-personal-inspect">
    {#if current.length}
      <div class="hill-personal-controls">
        <label>Profil aktivnosti
          <select class="hill-personal-picker" aria-label="Odaberi aktivnost" bind:this={picker}
            value={activity ? sorted.indexOf(activity) : -1}
            onchange={e=>pick(sorted[Number(e.currentTarget.value)])}>
            <option disabled value={-1}>{dayLabel(selected)} · Odaberi aktivnost</option>
            {#each sorted as a,i}
              <option value={i}>{exercise(a)} · {a.covered ? overview([a]).uphill+' m uzbrdo' : 'Bez profila'}</option>
            {/each}
          </select>
        </label>
        <label>Redoslijed aktivnosti
          <select aria-label="Redoslijed aktivnosti" bind:value={order}>
            <option value="date">Najnovije</option><option value="rise">Najviše visine iznad 2 %</option>
            <option value="long">Najdulji uspon</option><option value="steep">Najviše metara od 4 %</option>
          </select>
        </label>
      </div>
      {#if activity && heights.length>1}
        {@const totals = overview([activity])}
        <h3 aria-live="polite">
          <span class="hill-personal-name">{exercise(activity)}</span>
          {km(totals.uphill)} uzbrdo · +{fmt(totals.rise)} m
        </h3>
        <div class="hill-personal-legend">
          <span>Relativna visina · raspon {fmt(high-low)} m</span>
          <span>Nagib iznad 2 %</span>
        </div>
        <div class="hill-personal-plot">
          <div class="hill-personal-scale">
            {#each high===low ? [low] : [high,low] as level}
              <span style:top={y(level)+'%'}>{fmt(level)} m</span>
            {/each}
          </div>
          <svg class="hill-personal-profile" viewBox="0 0 100 100" preserveAspectRatio="none" role="img"
            aria-label={'Visinski profil · '+exercise(activity)+' · broj uspona '+activity.climbs.length}>
            <defs>
              <linearGradient id="hill-personal-fill" x1="0" x2="0" y1="0" y2="100%">
                <stop offset="0%" stop-color="#87e8cb" stop-opacity=".32" />
                <stop offset="100%" stop-color="#87e8cb" stop-opacity=".02" />
              </linearGradient>
            </defs>
            {#each [8,50,92] as tick}
              <path d={'M0 '+tick+'H100'} stroke="#304851" vector-effect="non-scaling-stroke" stroke-dasharray="4 4"/>
            {/each}
            <path d={paths.area} fill="url(#hill-personal-fill)" />
            <path d={paths.line} fill="none" stroke="#87e8cb" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>
            {#each activity.climbs as climb}
              <rect x={x(climb.start/100)} y="0" width={x(climb.length/100)} height="100" fill="#ffb466" fill-opacity=".09"/>
              {#each climb.bins as _,i}
                {@const j=climb.start/100+i}
                {#if profile[j]!=null && profile[j+1]!=null && !breaks.has(j+1)}
                  <line x1={x(j)} x2={x(j+1)} y1={y(profile[j]!)} y2={y(profile[j+1]!)} stroke="#ffb466" stroke-width="4" vector-effect="non-scaling-stroke" stroke-linecap="round"/>
                {/if}
              {/each}
            {/each}
          </svg>
          <div class="hill-personal-axis">
            {#each [0,.5,1] as f}<span>{km((profile.length-1)*100*f)}</span>{/each}
          </div>
        </div>
        {#if breaks.size || heights.length < profile.length}
          <p>Prekidi u profilu označuju dionice bez dovoljno mjerenja.</p>
        {/if}
        {#each activity.climbs as c}
          <div class="hill-personal-segment">
            <span><small>Dionica</small>{fmt(c.start/1000)} – {km(c.start+c.length)}</span>
            <span><small>Duljina i uspon</small>{c.length} m · +{fmt(c.gain)} m</span>
            <span><small>Nagib</small><b>{fmt(slope(c))} %</b></span>
            <span><small>Trajanje</small>{clock(c.seconds)} min</span>
            <span><small>Tempo</small>{clock(1000*c.seconds/c.length)} /km</span>
            <span><small>Puls</small>{c.hr==null ? '—' : c.hr+' bpm'}</span>
          </div>
        {:else}
          <p>Na obrađenim dionicama nema uspona koji prelaze 2 %.</p>
        {/each}
      {:else}
        <div class="hill-personal-empty">
          <p>{activity ? 'Nedostaje visinski profil.' : 'Za odabrani dan nema aktivnosti u ovom filtru. Odaberi drugi datum ili aktivnost.'}</p>
          {#if latest && latest!==activity}
            <button type="button" onclick={()=>{pick(latest); picker?.focus();}}>Prikaži zadnji profil · {dayLabel(latest.date)}</button>
          {/if}
        </div>
      {/if}
    {:else}
      <p role="status">{all ? 'Nema aktivnosti na nogama u ovom razdoblju.' : 'Nema trčanja u ovom razdoblju. Provjeri sve aktivnosti na nogama.'}</p>
    {/if}
  </div>

  <h3>Sažetak za {days.length} dana</h3>
  <div class="hill-personal-insight">
    {#if score.first && score.last && score.change!=null}
      <strong>Hill Score {score.first.value} → {score.last.value}</strong>
      <span>Snaga {strength.change==null?'—':signed(strength.change)} · Izdržljivost {endurance.change==null?'—':signed(endurance.change)} · VO₂ max {vo2.change==null?'—':signed(vo2.change)}</span>
    {/if}
    {#if now.covered}
      <p>{#if now.coverage < 95 || (compare && prev.coverage < 95)}
        Nedovoljna pokrivenost za usporedbu udjela uspona. Prikazane su samo izmjerene dionice.
      {:else if compare}
        Udio dionica iznad 2 % iznosi <b>{slopeShare(now)}</b> ukupne udaljenosti. U prethodnom razdoblju bio je <b>{slopeShare(prev)}</b>.
      {:else}
        Na usponima iznad 2 % prijeđeno je <b>{slopeShare(now)}</b> ukupne udaljenosti.
      {/if}
      {#if now.climbs.length}
        Broj uspona s početkom u prvom kilometru iznosi <b>{firstKm} od {now.climbs.length}</b>. Najdulji neprekinuti uspon imao je <b>{now.longest} m</b>.
      {/if}</p>
    {/if}
  </div>
  <div class="hill-personal-facts">
    {#each stats as stat,i}
      <div><span>{stat[0]}</span><strong>{now.covered || (i<2 && current.length) ? stat[1] : '—'}</strong>
        {#if compare}<span>Prije · {prev.covered || (i<2 && previous.length) ? stat[2] : '—'}</span>{/if}
      </div>
    {/each}
  </div>
  <p class="hill-personal-foot">
    {now.measured}/{current.length} aktivnosti · obuhvaćeno {now.distance ? fmt(now.coverage)+' %' : '—'} udaljenosti.
    {#if compare}Usporedba s razdobljem {dayLabel(prevStart)} – {dayLabel(shift(start,-1),true)} ({prev.measured}/{previous.length} aktivnosti).
    {:else}Za prethodnih {days.length} dana nema potpune povijesti u ovoj snimci.{/if}
  </p>

  {#if compare}
    <details class="hill-personal-guide">
      <summary>Puls na sličnim usponima{early && early===matched.pairs.length ? ' u prvom kilometru' : ''} · {matched.median==null?'premalo parova':signed(matched.median)+' bpm'}</summary>
      <p>Usporedba trčanja s prethodnim razdobljem. Broj parova od 100 m je {matched.pairs.length}, od toga u prvom kilometru {early}. Za medijan razlike pulsa potrebno je najmanje pet parova. Na početku trčanja puls još raste, pa ove razlike same po sebi ne dokazuju promjenu forme.</p>
      <p>Svako trčanje ulazi najviše jednom. Prvo se biraju najsličniji parovi po nagibu (do 0,5 postotnih bodova razlike) i tempu (do 15 s/km razlike). Početne udaljenosti razlikuju se do 200 m. Prvi kilometar uspoređuje se samo s prvim kilometrom.</p>
      {#each matched.pairs as pair}
        <div class="hill-personal-pair">
          {#each [pair.then,pair.now] as p}
            <span>{dayLabel(p.a.date)} · od {p.start} m · {fmt(p.grade)} % · {clock(p.pace)} /km · {p.hr} bpm</span>
          {/each}
          <b>{signed(pair.change)} bpm</b>
        </div>
      {/each}
    </details>
  {/if}
  <details class="hill-personal-guide">
    <summary>Izvori i ograničenja analize</summary>
    <p>Garmin Connect · {dayLabel(snapshot.start,true)} – {dayLabel(snapshot.end,true)}. Hill Score, snaga i izdržljivost su dnevni zapisi s Garmina. Trkački VO₂ max dolazi iz zasebnog izvora. U odabranom razdoblju ima {vo2.count} od {days.length} dana s tim podatkom. Promjene uspoređuju prvi i zadnji dostupni dan svakog pokazatelja. Filtar aktivnosti mijenja samo lokalnu analizu.</p>
    <p>Za lokalnu procjenu dijelimo zapis na pune dionice od 100 m. Na svakoj granici uzimamo medijan visina u krugu od 10 m duž staze. Porast viši od 2 m označava uspon. Spajamo susjedne uzlazne dionice iznad praga, a prekide i nepotpune dionice izostavljamo. Vrijeme je prikazano u minutama i sekundama. Puls je vremenski ponderiran uz najmanje 80 % podataka.</p>
    <p>Za nagib koristimo prijeđenu udaljenost kao približnu vodoravnu udaljenost. Kratki usponi, šum visinomjera i mjesto podjele mogu utjecati na rezultat. Garminov ukupni uspon uključuje i druge promjene visine. Lokalna procjena ne otkriva koje je točno dionice sat bodovao ni uzrok promjene rezultata.</p>
  </details>
</section>
