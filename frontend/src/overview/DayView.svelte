<script lang="ts">
  import type {OverviewHealth} from '../lib/overviewHealth';
  import {openOverviewAnalysis,overviewTraining} from '../lib/overviewTraining';
  import {type Snapshot, type Concept, archived, checkIn, fmt, duration, progress,dateText} from './day';
  import Mark from './Mark.svelte';
  import Ridge from './Ridge.svelte';
  import Measurements from './Measurements.svelte';
  import Signals from './Signals.svelte';
  import Energy from './Energy.svelte';
  import Session from './Session.svelte';
  import Weather from './Weather.svelte';
  import Plan from './Plan.svelte';

  let {s,h,mode}:{s:Snapshot;h:OverviewHealth;mode:Concept}=$props();
  const date=$derived(s.payload.date);
  const today=$derived(s.today);
  const t=$derived(overviewTraining(s.payload,today,$archived));
  const entry=$derived($checkIn?.date===date?$checkIn.entry:null);
  const past=$derived(date<today);
  const future=$derived(date>today);
  const activities=$derived([...t.activities].sort((a,b)=>(a.time||'24').localeCompare(b.time||'24')));
  const scales=$derived([
    {name:'Koraci',value:s.movement?.steps??null,goal:s.movement?.stepGoal??null,unit:'',color:'var(--ui-green)'},
    {name:'Voda',value:h.hydrationMl,goal:h.hydrationGoalMl,unit:' ml',color:'var(--ui-blue)'},
    {name:'Intenzitet · 7 d',value:s.movement?.minutes??null,goal:s.movement?.goal??null,unit:' min',color:'var(--ui-violet)'}
  ]);
  const sources=$derived(Object.values(s.payload.sources??{}).filter(v=>v.configured!==false));
  const complete=$derived(sources.filter(v=>v.ok&&!v.partial&&(!('freshness' in v)||!['stale','partial','unavailable'].includes(String(v.freshness)))).length);
  const updated=$derived(Math.max(...sources.flatMap(v=>v.ok&&v.fetchedAt&&Number.isFinite(Date.parse(v.fetchedAt))?[Date.parse(v.fetchedAt)]:[])));
</script>
{#snippet feeling()}
  <a class="ov-journal" href="#daily-check-in">
    <Mark name="pen"/>
    {#if entry}
      {[entry.mood!=null?'Raspoloženje '+fmt(entry.mood,'/5'):'',entry.fatigue!=null?'Umor '+fmt(entry.fatigue,'/10'):''].filter(Boolean).join(' · ')||'Uredi dnevni zapis'}
    {:else}{past?'Otvori dnevnik':'Kako se osjećaš danas?'}{/if} <Mark name="arrow" size={16}/>
  </a>
{/snippet}
{#snippet insight(illustrated=false)}
  {#if s.insight}
    <article class="ov-card ov-summary" class:ov-landscape={illustrated}>
      {#if illustrated}<Ridge/>{/if}
      <div>
        <span class="ov-kicker"><Mark name="pulse"/>Garmin · {s.insight.title.startsWith('Sleep Debt')?'san kroz 14 noći':past?'odabrani dan':'dnevni uvid'}</span>
        <h1>{s.insight.title.replace(/^Sleep Debt · /,'')}</h1>
        <p>{s.insight.copy}</p>
        {#if s.insight.hrv}
          <details class="ov-inline">
            <summary>HRV · {s.insight.status}</summary>
            <p>{s.insight.hrv}</p>
          </details>
        {/if}
        <div class="ov-links">
          {@render feeling()}
          {#if s.insight.week}<a href="#health-weekly-trends">Tjedni trend ↗</a>{/if}
        </div>
      </div>
    </article>
  {/if}
{/snippet}
{#snippet movement()}
  <article class="ov-card ov-move" id="day-movement" data-nav-group="day-movement">
    <div class="ov-between">
      <span class="ov-kicker"><Mark name="dial"/>Aktivnost i ciljevi</span>
      <a href="#activity-goals">Ciljevi ↗</a>
    </div>
    <div class="ov-move-body">
      <svg viewBox="0 0 124 124" aria-hidden="true">
        {#each scales as item,i}
          <circle cx="62" cy="62" r={54-i*14} fill="none" stroke="#ffffff13" stroke-width="10"/>
          {#if item.value!=null&&item.value>0&&item.goal}
            <circle cx="62" cy="62" r={54-i*14} fill="none" stroke={item.color} stroke-width="10" stroke-linecap="round" transform="rotate(-90 62 62)" pathLength="100" stroke-dasharray={progress(item.value,item.goal)+' 100'}/>
          {/if}
        {/each}
      </svg>
      <div>
        {#each scales as item,i}
          <div class="ov-between">
            <span style:color={item.color}>{item.name}</span>
            <b>{fmt(item.value)} <small>/ {fmt(item.goal,item.unit)}</small></b>
          </div>
        {/each}
      </div>
    </div>
    {#if s.movement?.partial}<p>Intenzitet je djelomičan{s.movement.days!=null?' · '+s.movement.days+'/7 dana':''}.</p>{/if}
    {#if h.coverage.hydrationMl==='partial'}<p>Unos vode pokriva dio dana.</p>{/if}
    <p>Aktivno <b>{fmt(s.calories?.active,' kcal')}</b> · {past?'ukupno':'procjena ukupno'} <b>{fmt(s.calories?.total,' kcal')}</b></p>
  </article>
{/snippet}
{#snippet comparison()}
  {#if t.selectedPlans.length}
    <div class="ov-vs">
      <div><small>Plan{t.selectedPlans[0].archived?' · arhiva':''}</small><b>{fmt(t.plannedKm,' km',2)}</b></div>
      <Mark name="arrow"/>
      <div><small>Otrčano</small><b>{fmt(t.actualKm,' km',2)}</b></div>
    </div>
    {#if t.selectedPlans[0].archived}<p>{t.selectedPlans.map(plan=>plan.title).join(' · ')}</p>{/if}
  {/if}
{/snippet}
{#snippet completed()}
  <article class="ov-card ov-completed">
    <div class="ov-between">
      <span class="ov-kicker"><Mark name="flag"/>{past?'Aktivnosti':'Odrađeno danas'}</span>
      <a href="#training-decision">Izvještaj ↗</a>
    </div>
    {@render comparison()}
    {#if t.partial}<p>Dostupan je dio zapisa o aktivnostima.</p>{/if}
    {#each t.activities.slice(0,3) as a}
      <Session {a}/>
    {:else}
      <p>{!t.available||t.partial?'Aktivnosti za odabrani dan nisu potvrđene.':'Nema zabilježenih aktivnosti.'}</p>
    {/each}
    {#if t.activities.length>3}
      <details><summary>Još aktivnosti · {t.activities.length-3}</summary>
        {#each t.activities.slice(3) as a}<Session {a}/>{/each}
      </details>
    {/if}
    {#if t.latestRun && t.latestRun.date<date}
      {@const run=t.latestRun}
      <a href="#run-analysis" onclick={()=>openOverviewAnalysis(run)}>Analiza zadnjeg trčanja · {dateText(run.date)} ↗</a>
    {/if}
  </article>
{/snippet}
{#snippet load()}
  <article class="ov-card ov-load">
    <div class="ov-between">
      <span class="ov-kicker"><Mark name="graph"/>Garmin · trening</span>
      <a href="#training-load">Trening &amp; Load ↗</a>
    </div>
    <h2>{t.status.label||'Status nije dostupan'}</h2>
    {#if t.status.focus}<p>{t.status.focus}</p>{/if}
    <div class="ov-grid3">
      <div><small>Akutno</small><b>{fmt(t.status.acute)}</b></div>
      <div><small>Kronično</small><b>{fmt(t.status.chronic)}</b></div>
      <div><small>ACWR</small><b>{fmt(t.status.ratio,'',2)}</b></div>
    </div>
    <p>Trčanje · 7 dana{t.partial?' · dio zapisa':''}</p>
    <div class="ov-grid3">
      <div><small>Trčanja</small><b>{fmt(t.week.count)}</b></div>
      <div><small>Udaljenost</small><b>{fmt(t.week.km,' km',1)}</b></div>
      <div><small>Opterećenje</small><b>{fmt(t.week.load)}</b></div>
    </div>
    <div class="ov-links"><a href="#running-comparison">Usporedbe ↗</a><a href="#performance-plan">Plan i izvedba ↗</a></div>
  </article>
{/snippet}
{#snippet timeline()}
  <div class="ov-timeline">
    <h1>{past?'Zapisi dana':'Tvoj dan u pokretu'}</h1>
    <section>
      <span class="ov-kicker"><Mark name="moon"/>Noć · san</span>
      <h2>{h.totalSeconds!=null?duration(h.totalSeconds):'Bez zapisa o snu'}</h2>
      <p>Duboki san {duration(h.deepSeconds)} · REM {duration(h.remSeconds)} · Lagani {duration(h.lightSeconds)}</p>
      {#if h.napSeconds!=null}<p>Drijemanje tijekom dana · {duration(h.napSeconds)}</p>{/if}
      <a href="#lab-recovery-panel-sleep">Detalji noći ↗</a>
    </section>
    {#each activities as a}
      <section>
        <span class="ov-kicker"><Mark name={a.isRun?'run':'watch'}/>{a.time||'Bez satnice'} · odrađeno</span>
        <Session {a}/>
      </section>
    {:else}
      <section><span class="ov-kicker"><Mark name="watch"/>Aktivnosti</span><p>{!t.available||t.partial?'Zapisi nisu potvrđeni.':'Nema zapisa za ovaj dan.'}</p>
        {#if t.latestRun}
          {@const last=t.latestRun}
          <a href="#run-analysis" onclick={()=>openOverviewAnalysis(last)}>Zadnje trčanje · {dateText(last.date)} ↗</a>
        {/if}
      </section>
    {/each}
    <section>
      <span class="ov-kicker"><Mark name="flag"/>Plan i izvedba{t.partial?' · nepotpuno':''}</span>
      {@render comparison()}
      <a href="#training-decision">Dnevni izvještaj ↗</a>
    </section>
    <section>
      <span class="ov-kicker"><Mark name="run"/>Na rasporedu</span>
      <Plan {t} {today}/>
    </section>
  </div>
{/snippet}

{#if future}
  <article class="ov-card" id="day-movement" data-nav-group="day-movement">
    <h1>Plan za {dateText(date,true)}</h1>
    <p>Mjerenja za ovaj dan tek slijede.</p>
  </article>
  <div class="ov-pair"><Plan {t} {today}/><Weather {date} {today} plan={t.selectedPlans[0]}/></div>
{:else}
  {#if mode==='dan'}
    <div class="ov-pair ov-first">
      {@render insight(true)}
      <Signals {s} {h}/>
    </div>
    <div class="ov-pair">
      <div class="ov-stack"><Plan {t} {today}/><Weather {date} {today} plan={t.next}/>{@render load()}</div>
      <div class="ov-stack">{@render completed()}{@render movement()}<Energy {h}/></div>
    </div>
  {:else if mode==='tijek'}
    <div class="ov-pair ov-flow">
      {@render timeline()}
      <div class="ov-stack">
        <Energy {h}/>
        {@render insight()}
        <Signals {s} {h}/>
        {@render movement()}
        <Weather {date} {today} plan={t.next}/>
        {@render load()}
      </div>
    </div>
  {:else}
    <div class="ov-pair ov-coach">
      <div class="ov-stack"><Plan {t} {today}/><Weather {date} {today} plan={t.next}/></div>
      <div class="ov-stack">{@render completed()}{@render load()}</div>
    </div>
    <Signals {s} {h}/>
    <div class="ov-pair">
      <div class="ov-stack">{@render insight()}{@render movement()}</div>
      <Energy {h}/>
    </div>
  {/if}
  <article class="ov-card">
    <div class="ov-between">
      <h2>Mjerenja dana</h2>
      <a href="#overview-details">Svi detalji ↗</a>
    </div>
    <Measurements {h}/>
  </article>
{/if}
<div class="ov-between ov-footer">
  <small>{Number.isFinite(updated)?'Zadnji dohvat · '+new Date(updated).toLocaleString('hr-HR',{timeZone:'Europe/Zagreb',day:'numeric',month:'numeric',hour:'2-digit',minute:'2-digit'}):'Vrijeme dohvata nije dostupno'}</small>
  <a href="#data-sources" title={complete+'/'+sources.length+' dostupnih izvora'}>{sources.length?(complete===sources.length?'Svi izvori dostupni':'Dio podataka nedostaje'):'Izvori nisu dostupni'} ↗</a>
</div>
