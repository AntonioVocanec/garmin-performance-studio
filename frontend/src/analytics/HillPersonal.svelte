<script lang="ts">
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
  const profile = $derived(activity?.profile ?? []);
  const heights = $derived(profile.filter((v): v is number=>v!=null));
  const low = $derived(Math.min(...heights));
  const high = $derived(Math.max(...heights));
  const x = (n:number) => n*100/(profile.length-1);
  const y = (v:number) => 93-(v-low)*86/Math.max(1,high-low);
  const breaks = $derived(new Set(activity?.breaks));
  const path = $derived(profile.map((v,i)=>v==null?'':(profile[i-1]==null || breaks.has(i)?'M':'L')+x(i)+' '+y(v)).join(' '));
  const exercise = (a:HillActivity) => dayLabel(a.date)+' · '+sportName[a.kind]+' · '+km(a.distance);
  function slopeShare(a:ReturnType<typeof overview>) {
    return a.distance ? fmt(100*a.uphill/a.distance,2)+' %' : '—';
  }
</script>

<section class="personal" aria-label="Osobna analiza uspona">
  <div class="top">
    <div><small>LOKALNA ANALIZA · {dayLabel(start)} – {dayLabel(end,true)}</small>
      <h2>Moji usponi</h2></div>
    <div class="modes">
      <button aria-pressed={!all} onclick={()=>all=false}>Trčanje</button>
      <button aria-pressed={all} onclick={()=>all=true}>Sve aktivnosti na nogama</button>
    </div>
  </div>
  <div class="insight">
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
        Na usponima iznad 2 % pređeno je <b>{slopeShare(now)}</b> ukupne udaljenosti.
      {/if}
      {#if now.climbs.length}
        U prvom kilometru počelo je <b>{firstKm} od {now.climbs.length}</b> uspona. Najdulji neprekinuti uspon imao je <b>{now.longest} m</b>.
      {/if}</p>
    {/if}
  </div>
  <div class="facts">
    {#each stats as stat,i}
      <div><span>{stat[0]}</span><strong>{now.covered || (i<2 && current.length) ? stat[1] : '—'}</strong>
        {#if compare}<span>Prije · {prev.covered || (i<2 && previous.length) ? stat[2] : '—'}</span>{/if}
      </div>
    {/each}
  </div>
  <p class="foot">
    {now.measured}/{current.length} aktivnosti · obuhvaćeno {fmt(now.coverage)} % udaljenosti.
    {#if compare}Usporedba s razdobljem {dayLabel(prevStart)} – {dayLabel(shift(start,-1),true)} ({prev.measured}/{previous.length} aktivnosti).
    {:else}Za prethodnih {days.length} dana nema potpune povijesti u ovoj snimci.{/if}
  </p>

  <div class="inspect">
    <div class="top">
      <h3>Profil aktivnosti</h3>
      <select aria-label="Redoslijed aktivnosti" bind:value={order}>
        <option value="date">Najnovije</option><option value="rise">Najviše visine iznad 2 %</option>
        <option value="long">Najdulji uspon</option><option value="steep">Najviše metara od 4 %</option>
      </select>
    </div>
    <select class="picker" aria-label="Odaberi aktivnost" value={activity ? sorted.indexOf(activity) : -1}
      onchange={e=>pick(sorted[Number(e.currentTarget.value)])}>
      <option disabled value={-1}>{dayLabel(selected)} · Odaberi aktivnost</option>
      {#each sorted as a,i}
        <option value={i}>{exercise(a)} · {a.covered ? overview([a]).uphill+' m uzbrdo' : 'Bez profila'}</option>
      {/each}
    </select>
    {#if activity && heights.length}
      <div class="profile-head">
        <span>Relativna visina · raspon {fmt(high-low)} m</span>
        <b>Istaknuto · nagib iznad 2 %</b>
      </div>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={'Visinski profil · '+exercise(activity)+' · broj uspona '+activity.climbs.length}>
        {#each [20,50,80] as tick}
          <path d={'M0 '+tick+'H100'} stroke="#263c47" vector-effect="non-scaling-stroke" stroke-dasharray="4 4"/>
        {/each}
        <path d={path} fill="none" stroke="#65cde0" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>
        {#each activity.climbs as climb}
          <rect x={x(climb.start/100)} y="0" width={x(climb.length/100)} height="100" fill="#ffb466" fill-opacity=".12"/>
          {#each climb.bins as _,i}
            {@const j=climb.start/100+i}
            <line x1={x(j)} x2={x(j+1)} y1={y(profile[j]!)} y2={y(profile[j+1]!)} stroke="#ffb466" stroke-width="4" vector-effect="non-scaling-stroke" stroke-linecap="round"/>
          {/each}
        {/each}
      </svg>
      <div class="axis">{#each [0,.5,1] as f}<span>{km((profile.length-1)*100*f)}</span>{/each}</div>
      {#each activity.climbs as c}
        <div class="segment">
          <strong>{fmt(c.start/1000)} – {km(c.start+c.length)}</strong>
          <span>{c.length} m · +{fmt(c.gain)} m</span>
          <b>{fmt(slope(c))} %</b>
          <span>{clock(c.seconds)} min</span>
          <span>{clock(1000*c.seconds/c.length)} /km</span>
          <span>{c.hr ?? '—'} bpm</span>
        </div>
      {:else}<p>Na obrađenim dionicama nema uspona koji prelaze 2 %.</p>{/each}
    {:else}
      <p>{activity ? 'Nedostaje visinski profil.' : 'Za odabrani dan nema aktivnosti u ovom filtru. Odaberi drugi datum ili aktivnost.'}</p>
    {/if}
  </div>

  {#if compare}
    <details class="hs-guide">
      <summary>Puls na sličnim usponima{early && early===matched.pairs.length ? ' u prvom kilometru' : ''} · {matched.median==null?'premalo parova':signed(matched.median)+' bpm'}</summary>
      <p>Usporedba trčanja s prethodnim razdobljem. Broj parova od 100 m je {matched.pairs.length}, od toga u prvom kilometru {early}. Za medijan razlike pulsa potrebno je najmanje pet parova. Na početku trčanja puls još raste, pa ove razlike same po sebi ne dokazuju promjenu forme.</p>
      <p>Svako trčanje ulazi najviše jednom. Prvo se biraju najsličniji parovi po nagibu (do 0,5 postotnih bodova razlike) i tempu (do 15 s/km razlike). Početne udaljenosti razlikuju se do 200 m. Prvi kilometar uspoređuje se samo s prvim kilometrom.</p>
      {#each matched.pairs as pair}
        <div class="pair">
          {#each [pair.then,pair.now] as p}
            <span>{dayLabel(p.a.date)} · od {p.start} m · {fmt(p.grade)} % · {clock(p.pace)} /km · {p.hr} bpm</span>
          {/each}
          <b>{signed(pair.change)} bpm</b>
        </div>
      {/each}
    </details>
  {/if}
  <details class="hs-guide">
    <summary>Izvori i ograničenja analize</summary>
    <p>Garmin Connect · {dayLabel(snapshot.start,true)} – {dayLabel(snapshot.end,true)}. Hill Score, snaga i izdržljivost su dnevni zapisi s Garmina. Trkački VO₂ max dolazi iz zasebnog izvora. U odabranom razdoblju ima {vo2.count} od {days.length} dana s tim podatkom. Promjene uspoređuju prvi i zadnji dostupni dan svakog pokazatelja. Filtar aktivnosti mijenja samo lokalnu analizu.</p>
    <p>Za lokalnu procjenu dijelimo zapis na pune dionice od 100 m. Na svakoj granici uzimamo medijan visina u krugu od 10 m duž staze. Porast viši od 2 m označava uspon. Spajamo susjedne uzlazne dionice iznad praga, a prekide i nepotpune dionice izostavljamo. Vrijeme je prikazano u minutama i sekundama. Puls je vremenski ponderiran uz najmanje 80 % podataka.</p>
    <p>Za nagib koristimo prijeđenu udaljenost kao približnu vodoravnu udaljenost. Kratki usponi, šum visinomjera i mjesto podjele mogu utjecati na rezultat. Garminov ukupni uspon uključuje i druge promjene visine. Lokalna procjena ne otkriva koje je točno dionice sat bodovao ni uzrok promjene rezultata.</p>
  </details>
</section>

<style>
  .personal {margin:24px 0 0}
  .top,.profile-head,.axis,.modes,.insight {display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
  .top {margin-bottom:14px}
  h2,h3 {margin:0;letter-spacing:-.03em;color:var(--pale)}
  h2 {font-size:28px}
  h3 {font-size:19px}
  small {font-size:12px;letter-spacing:.08em;font-weight:650;color:var(--ice)}
  .personal .modes button[aria-pressed=true] {color:var(--ice);background:#193840;border-color:#37626e}
  .insight {padding:16px 18px;background:linear-gradient(110deg,#13323a,#10222c);border-radius:14px;border:1px solid #264952;gap:6px 12px}
  .insight strong {font-size:19px}
  .insight span {color:#b0dee5;font-size:14px}
  .insight p {max-width:none;margin:0;color:#ccdde2;flex-basis:100%}
  .insight b {color:#9aefc5}
  .facts {display:grid;grid-template-columns:repeat(6,1fr);gap:8px;margin:12px 0}
  .facts div,.inspect {background:#0e1a22;border:1px solid var(--edge);border-radius:14px;padding:14px}
  .facts div {display:grid;gap:5px;grid-template-rows:1fr auto auto}
  .facts strong {font-size:23px;letter-spacing:-.035em}
  .facts span,.axis,.profile-head,.personal .foot {font-size:13px;color:var(--dim);max-width:none}
  .inspect {margin:18px 0 14px;padding:18px}
  .personal select {max-width:100%;margin:0;font-size:14px}
  .picker {width:100%}
  .profile-head {margin-top:16px}
  .profile-head b,.segment b {color:#ffbd7c}
  .axis {margin-bottom:10px}
  svg {width:100%;height:155px;display:block;margin:6px 0}
  .segment,.pair {display:grid;gap:8px;align-items:center;padding:12px 0;border-top:1px solid var(--edge);font-size:14px}
  .segment {grid-template-columns:1.2fr 1.4fr repeat(4,1fr)}
  .pair {grid-template-columns:1fr 1fr auto}
  .pair b {color:var(--ice)}
  @container hill (max-width:990px) {
    .facts {grid-template-columns:repeat(3,1fr)}
    .segment {grid-template-columns:repeat(3,1fr)}
    .pair {grid-template-columns:1fr}
  }
  @container hill (max-width:580px) {
    .facts,.segment {grid-template-columns:repeat(2,1fr)}
    .facts div,.inspect,.insight {padding:11px}
    .facts strong {font-size:19px}
    .modes {gap:4px}
    .personal .modes button {font-size:13px;padding:6px}
    svg {height:112px}
  }
</style>
