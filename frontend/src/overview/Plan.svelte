<script lang="ts">
  import {type OverviewTraining, overviewWeather} from '../lib/overviewTraining';
  import {dateText,duration,fmt,forecast,shift,changeDate} from './day';
  import Mark from './Mark.svelte';

  let {t,today}:{t:OverviewTraining; today:string}=$props();
  let selected = $state(0);
  const runs=$derived(t.date>today?t.upcoming.filter(item=>item.date===t.date):t.upcoming);
  const run=$derived(runs[selected]??runs[0]);
  const weather=$derived(run?overviewWeather($forecast,run.date,run):null);
  const range=(seconds:number)=>seconds%3600===0?fmt(seconds/3600,' h'):duration(seconds);
  const when=(date:string)=>date===today?'Danas':date===shift(today,1)?'Sutra':dateText(date);
</script>
<article class="ov-card ov-plan" id="day-runna" data-nav-group="day-runna">
  <div class="ov-between">
    <span class="ov-kicker"><Mark name="run" size={21}/>Runna · {t.date>today?'odabrani dan':selected?'raspored':'sljedeće trčanje'}</span>
    {#if run}<small>{when(run.date)}{run.time?' · '+run.time:''}</small>{/if}
  </div>
  {#if run}
    <h2>{run.title || 'Trčanje'}</h2>
    <div class="ov-plan-values">
      {#if run.km!=null}<b>{fmt(run.km,' km',2)}</b>
      {:else if run.intervalKm!=null}<b>{fmt(run.intervalKm,' km',2)} po intervalu</b>{/if}
      {#if run.minSeconds!=null}
        <span><Mark name="watch"/>{range(run.minSeconds)}{run.maxSeconds&&run.minSeconds!==run.maxSeconds?' – '+range(run.maxSeconds):''}</span>
      {/if}
    </div>
    {#if run.steps.length}
      <ol aria-label="Izvorne upute Runna">
        {#each run.steps as step,i}<li><span>{String(i+1).padStart(2,'0')}</span>{step}</li>{/each}
      </ol>
    {:else}<p>Runna za ovaj trening nema dodatnih uputa.</p>{/if}
    {#if weather}
      <div class="ov-conditions">
        <Mark name="sun" size={22}/>
        <div><b>Bjelovar · {weather.atRun?weather.atRun.time:when(weather.date)}{weather.stale?' · spremljena prognoza':''}</b>
          {#if weather.atRun}
            <p>{fmt(weather.atRun.temp,' °C')} · Vjetar {fmt(weather.atRun.wind,' km/h')} · Oborine {fmt(weather.atRun.rain,' %')}</p>
          {:else}
            <p>{fmt(weather.low,'°')} do {fmt(weather.high,' °C')} · Oborine {fmt(weather.rainChance,' %')}</p>
          {/if}
        </div>
      </div>
    {/if}
    <div class="ov-links">
      {#if run.url}<a href={run.url} target="_blank" rel="noopener noreferrer">Otvori u Runni ↗</a>{/if}
      {#if run.date!==t.date}<button type="button" class="ov-text" onclick={()=>changeDate(run.date)}>Pregled za {when(run.date).toLocaleLowerCase('hr-HR')} →</button>{/if}
    </div>
    {#if runs.length>1}
      <details>
        <summary>Raspored {#if t.date<=today && t.plan7d} · 7 dana · {t.plan7d.runCount} treninga{t.plan7d.knownDistanceKm!=null?' · '+fmt(t.plan7d.knownDistanceKm,' km',1):''}{t.plan7d.distanceCoverage<t.plan7d.runCount?' (dio plana)':''}{/if}</summary>
        {#each runs as item,i}
          <button type="button" class="ov-choice" aria-pressed={i===selected} onclick={e=>{selected=i;const panel=e.currentTarget.closest('details')!;panel.open=false;panel.closest('article')?.scrollIntoView({block:'nearest'});panel.querySelector('summary')?.focus({preventScroll:true})}}>
            <span>{when(item.date)}</span>{item.title}<strong>{fmt(item.km,' km',1)}</strong>
          </button>
        {/each}
        {#if t.date<=today && t.plan14d}<p>14 dana · {t.plan14d.runCount} treninga · {fmt(t.plan14d.knownDistanceKm,' km',1)} · udaljenost za {t.plan14d.distanceCoverage}/{t.plan14d.runCount}</p>{/if}
      </details>
    {/if}
  {:else}
    <h2>{t.scheduleAvailable?'Nema trčanja u dostupnom rasporedu':'Raspored nije dostupan'}</h2>
    {#if t.date>today && t.selectedPlans.length}
      {#each t.selectedPlans as plan}<p>Arhiva · {plan.title} · {fmt(plan.km,' km',1)}</p>{/each}
    {/if}
    <div class="ov-links"><a href="#data-sources">Izvori podataka ↗</a><a href="#performance-plan">Plan i izvedba ↗</a></div>
  {/if}
</article>
<style>
  .ov-plan-values,.ov-plan-values span,.ov-conditions{display:flex;align-items:center;gap:var(--studio-ui-space-3,12px);flex-wrap:wrap}
  .ov-plan-values b{font-size:clamp(1.5rem,2.25vw,2.3rem);color:var(--ov-accent);letter-spacing:-.035em}
  .ov-plan-values span{gap:5px;font-weight:600;font-size:15px}
  ol{padding:0;margin:13px 0;list-style:none;border-top:1px solid var(--ov-line)}
  li{padding:10px 0;display:grid;grid-template-columns:30px 1fr;border-bottom:1px solid var(--ov-line);font-size:15px;line-height:1.45}
  li span{color:var(--ov-accent);font:600 13px/1.7 var(--studio-font)}
  .ov-conditions{flex-wrap:nowrap;color:var(--ui-yellow);font-size:14px}
  .ov-conditions p{font-size:14px;margin:2px 0 0}
  .ov-choice{width:100%;display:grid;grid-template-columns:76px 1fr auto;gap:9px;align-items:center;border-bottom:1px solid var(--ov-line);text-align:left}
  .ov-choice[aria-pressed=true]{color:var(--ov-accent)}
  details{border-top:1px solid var(--ov-line);margin-top:4px}
</style>
