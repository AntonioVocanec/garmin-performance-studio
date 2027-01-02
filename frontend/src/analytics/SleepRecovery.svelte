<script lang="ts">
  import {onMount} from 'svelte';
  import {viewIsActive} from '../lib/dashboardViews';
  import {requestJson,zagrebToday} from '../lib/api';
  import {onRemoteNutritionChange} from '../lib/dailyNutritionCache';
  import {guardPress} from '../lib/runEvidence';
  import {dateText,fmt,changeDate} from '../overview/day';
  import Mark from '../overview/Mark.svelte';
  import SleepChart from './SleepChart.svelte';
  import SleepInterpretation from './SleepInterpretation.svelte';
  import SleepCoach from './SleepCoach.svelte';
  import SleepHistory from './SleepHistory.svelte';
  import {elapsed,factors,insight,measurements,qualified,recordedAt,time,type Period,type SleepReport,type SavedNight} from './sleep';

  const periods = [[1,'1 dan'],[7,'7 dana'],[28,'4 tjedna'],[365,'1 godina']] as const;
  let period=$state<Period>(1);
  let coaching=$state(false);
  let explain=$state(false);
  let aiButton=$state<HTMLButtonElement>();
  function dismiss(){
    explain=false;
    aiButton?.focus({preventScroll:true});
  }
  let day=$state('');
  let data=$state.raw<SleepReport>();
  let failure=$state(false);
  let loading=$state(false);
  let active:AbortController|undefined;
  let key='', resume=false;
  const future=$derived(day>zagrebToday());
  const current=$derived(data?.date===day?data:undefined);
  const saved=$derived(current?.savedInterpretation?.date===day?current.savedInterpretation:undefined);
  function keepAnswer(value:SavedNight){
    if(data?.date===value.date && value.date===day && period===1){
      data={...data,savedInterpretation:value,interpretationUnavailable:false};
    }
  }
  const isOpen=()=>viewIsActive('performance')&&!document.hidden&&
    document.querySelector<HTMLDetailsElement>('#sleep-analysis-panel')?.open;
  async function load(force=false){
    const value=document.querySelector<HTMLInputElement>('#date')?.value || zagrebToday();
    const away=!viewIsActive('performance')||!document.querySelector<HTMLDetailsElement>('#sleep-analysis-panel')?.open;
    if(value!==day||period!==1||away)explain=false;
    if(away)period=1;
    if (!isOpen()){
      if(active){active.abort();active=undefined;loading=false;}
      resume=true;
      return;
    }
    const next=value+'/'+period;
    if(!force&&!resume&&key===next)return;
    if(active && key===next && !force)return;
    resume=false;
    active?.abort();
    key=next;
    day=value;
    failure=false;
    if(data?.date!==value||data.period!==period)data=undefined;
    if(future){loading=false;return;}
    const task=active=new AbortController();
    loading=true;
    try{
      const answer=await requestJson<SleepReport>('/api/analytics/sleep?date='+day+'&period='+period,
        {signal:task.signal,cache:'no-store'});
      if(task.signal.aborted||key!==next)return;
      if(answer.contract!=='sleep-v1'||answer.date!==day||answer.period!==period||!answer.summary||
          !answer.details||!Array.isArray(answer.history)||answer.history.at(-1)?.date!==day)throw new Error();
      data=answer;
    }catch{
      if(!task.signal.aborted)failure=true;
    }finally{
      if(task===active){loading=false;active=undefined;}
    }
  }
  onMount(()=>{
    const input=document.querySelector<HTMLInputElement>('#date')!;
    const panel=document.querySelector<HTMLDetailsElement>('#sleep-analysis-panel')!;
    const events=new AbortController(), {signal}=events;
    const sync=()=>void load();
    const refresh=()=>void load(true);
    input.addEventListener('change',sync,{signal});
    panel.addEventListener('toggle',sync,{signal});
    document.addEventListener('visibilitychange',sync,{signal});
    window.addEventListener('dashboard:navigation',sync,{signal});
    window.addEventListener('analytics:dashboard',sync,{signal});
    window.addEventListener('online',refresh,{signal});
    const stop=onRemoteNutritionChange(k=>{if(k==='source:'+day||k==='dashboard:'+day)refresh()});
    const unguard=guardPress(panel,5);
    sync();
    return ()=>{events.abort();stop();unguard();active?.abort()};
  });
</script>

<div class="sleep-tool" data-sleep>
  <div class="sleep-header">
    <div>
      <h2>San</h2>
      {#if day}
        <time datetime={day}>{dateText(day,true)} {day.slice(0,4)}.</time>
        {#if day!==zagrebToday()}
          <button type="button" class="sleep-link today" onclick={()=>{period=1;changeDate(zagrebToday())}}>Danas</button>
        {/if}
      {/if}
    </div>
    <div class="sleep-options" role="group" aria-label="Razdoblje sna">
      {#each periods as [value,label]}
        <button type="button" aria-pressed={period===value} onclick={()=>{period=value;void load()}}>{label}</button>
      {/each}
    </div>
  </div>
  <div class="sleep-tabs" role="group" aria-label="Analiza sna">
    <button type="button" aria-pressed={!coaching} onclick={()=>coaching=false}>Ocjena sna</button>
    <button type="button" aria-pressed={coaching} onclick={()=>coaching=true}>Sleep Coach</button>
    {#if period===1&&current&&(saved||current.summary.totalSeconds||current.summary.score!=null||current.summary.interval||current.details.timeline)}
      <button type="button" class="explain" bind:this={aiButton} aria-expanded={explain}
        aria-controls={explain?'sleep-interpretation':undefined} onclick={()=>explain=!explain}>AI tumačenje{#if saved} <span>{saved.changed?'Starije':'Spremljeno'}</span>{/if}</button>
    {/if}
  </div>
  <div class="sleep-status" role="status" aria-live="polite">
    {#if loading && !current}Učitavam noć i mjerenja…{:else if future}Za budući datum još nema zapisa o snu.
    {:else if failure}{current?'Osvježavanje nije uspjelo. Zadnji učitani prikaz ostaje dostupan.':'Nisam uspio učitati arhivu sna.'} <button class="sleep-link" type="button" onclick={()=>load(true)}>Pokušaj ponovno</button>
    {:else if current}<span class="night-sr">{coaching?'Sleep Coach':'Ocjena sna'} · {dateText(current.date)}</span>{/if}
  </div>
  {#if current}
    {@const s=current.summary}
    {@const d=current.details}
    {@const hasNight=!!s.totalSeconds || s.score!=null || !!d.timeline || !!s.interval}
    {#if period===1&&current.interpretationUnavailable}
      <p class="sleep-status" role="status">Spremljeno tumačenje nije moguće učitati. <button class="sleep-link" type="button" onclick={()=>load(true)}>Pokušaj ponovno</button></p>
    {/if}
    {#if explain&&period===1&&(saved||hasNight)}
      {#key current.date}<SleepInterpretation day={current.date} {saved} {hasNight} onSaved={keepAnswer} close={dismiss}/>{/key}
    {/if}
    {#if period!==1}
      <SleepHistory rows={current.history} {coaching} open={date=>{period=1;changeDate(date);void load()}}/>
    {/if}
    {#if coaching}
      <SleepCoach data={current}/>
    {:else}
      {#if hasNight}
        <div class="night-layout">
          <section aria-label="Sažetak noći" class="night-summary">
            <div class="night-grade">
              <strong>{fmt(s.score)}<span> / 100</span></strong>
              {#if d.factors?.overall}<b>{qualified(d.factors.overall)}</b>{/if}
            </div>
            <dl class="night-totals">
              <div><dt>Ukupno sna</dt><dd>{elapsed(s.totalSeconds)}</dd></div>
              <div><dt>U krevetu</dt><dd>{s.interval?elapsed((s.interval.endAt-s.interval.startAt)/1000):'—'}</dd></div>
              <div><dt>Odlazak na spavanje</dt><dd>{time(s.interval?.startAt)}</dd></div>
              <div><dt>Buđenje</dt><dd>{time(s.interval?.endAt)}</dd></div>
            </dl>
            {#if insight(current)}<p class="night-feedback">{insight(current)}</p>{/if}
          </section>
          <section class="night-factors">
            <h3>Što je utjecalo na ocjenu</h3>
            <dl>
              {#each factors(current) as [label,value,grade]}
                <div><dt>{label}</dt><dd>{value}</dd><dd class:good={grade==='GOOD'||grade==='EXCELLENT'}>{qualified(grade)}</dd></div>
              {/each}
            </dl>
          </section>
          {#if current.windowConflict}
            <p class="night-note" role="status">Garmin je za isti datum poslao dva različita razdoblja sna. Prikazan je izvorni sažetak. Mjerenja iz drugog razdoblja izostavljena su.</p>
          {/if}
          <SleepChart data={current}/>
        </div>
        {#if measurements(current).some(m=>m[1]!=='—')}
          <section class="night-block">
            <h3>Noćna mjerenja</h3>
            <dl class="night-readings">
              {#each measurements(current) as [label,value]}<div><dt>{label}</dt><dd>{value}</dd></div>{/each}
            </dl>
          </section>
        {/if}
      {:else}
        <div class="night-empty">
          <Mark name="moon" size={27}/>
          <div>
            {#if current.legacySeconds}<h3>{elapsed(current.legacySeconds)} sna</h3>
              <p>Stariji zapis iz dnevnika aplikacije OTKOR sadrži samo trajanje. Pojedine faze nisu potvrđene.</p>
            {:else}<h3>Nema zapisa o noćnom snu</h3>
              <p>{current.date===zagrebToday()?'Nakon sinkronizacije sata ovdje će se pojaviti dostupna mjerenja.':'Odaberi drugi dan ili pregledaj više noći.'}</p>
            {/if}
            {#if d.nextNeed}<button type="button" class="sleep-link" onclick={()=>coaching=true}>Pogledaj preporuku za iduću noć</button>{/if}
          </div>
        </div>
      {/if}
    {/if}
    {#if s.napSeconds || d.naps?.length || current.note}
      <section class="night-context night-block">
        {#if s.napSeconds || d.naps?.length}
          <div><h3>Drijemanje{#if s.napSeconds} · {elapsed(s.napSeconds)}{/if}</h3>
            {#each d.naps??[] as nap}
              <p>{nap.startAt?time(nap.startAt)+' · ':''}{elapsed(nap.seconds)}</p>
            {/each}
          </div>
        {/if}
        {#if current.note}<div><h3>Bilješka iz dnevnika</h3><p>{current.note}</p></div>{/if}
      </section>
    {/if}
    {#if current.fetchedAt}<p class="night-source">Garmin Connect · lokalni zapis od {recordedAt(current.fetchedAt)}</p>{/if}
  {/if}
</div>

<style>
  :global(#sleep-analysis-panel.panel[open] > summary){display:none}
  :global(#sleep-analysis-panel.panel[open]){background:var(--ui-panel);padding:0;box-shadow:none;border:1px solid var(--ui-edge);border-radius:var(--studio-ui-radius-card,14px)}
  :global(#sleep-analysis-root){container-type:inline-size}
  .sleep-tool{
    --night-awake:var(--ui-rose);--night-rem:var(--ui-violet);
    --night-deep:light-dark(#25549b,#759dfa);--night-light:var(--ui-teal);
    --sleep-gap:clamp(18px,3.2cqi,40px);
    color:var(--ui-ink);font:500 var(--studio-body)/1.45 var(--studio-font);font-variant-numeric:tabular-nums;
    min-width:0;padding:clamp(16px,2.4cqi,30px);overflow-wrap:anywhere;
  }
  .sleep-tool :global(:where(p,dl,dd,h2,h3)){margin:0}
  .sleep-tool :global(h3){font-size:var(--studio-lead);letter-spacing:-.02em;line-height:1.28;font-weight:650;color:var(--ui-ink);text-wrap:balance}
  .sleep-tool :global(:is(dt,small)){color:var(--ui-soft);font-size:var(--studio-label);font-weight:500;line-height:1.4}
  .sleep-tool :global(button){background:none;border:1px solid transparent;box-shadow:none;color:var(--ui-soft);font:600 .875rem/1.35 var(--studio-font);min-height:44px;padding:7px 12px;border-radius:9px;cursor:pointer;transition:background-color var(--studio-ease),color var(--studio-ease)}
  .sleep-tool :global(button:hover:not(:disabled)){color:var(--ui-ink);background-color:var(--ui-wash)}
  .sleep-tool :global(button:disabled){cursor:default}
  .sleep-tool :global(:is(button,input):focus-visible){outline:2px solid var(--ui-focus);outline-offset:2px}
  .sleep-tool :global(.sleep-options){display:flex;align-items:stretch;gap:2px;background:var(--ui-inset);padding:3px;border:1px solid var(--ui-edge);border-radius:11px;width:fit-content;max-width:100%}
  .sleep-tool :global(.sleep-options button){flex:1 0 auto;min-height:38px;white-space:nowrap;padding-inline:clamp(8px,1.4cqi,17px)}
  .sleep-tool :global(.sleep-options button[aria-pressed=true]){background:var(--ui-panel);color:var(--ui-ink);border-color:var(--ui-edge)}
  .sleep-tool :global(button.sleep-link){font-size:.875rem;color:var(--ui-action);padding-inline:2px;text-decoration:underline;text-underline-offset:.2em}
  .sleep-header,.sleep-header>div:first-child,.sleep-tabs,.night-grade,.night-empty{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
  .sleep-header{justify-content:space-between}
  .sleep-header .today{min-width:52px}
  .sleep-header h2{color:var(--ui-ink);font-size:var(--studio-title);font-weight:690;letter-spacing:-.03em}
  .sleep-header time{font-size:.9rem;color:var(--ui-soft)}
  .sleep-tabs{border-bottom:1px solid var(--ui-edge);gap:clamp(18px,3.2cqi,34px);margin-top:9px}
  .sleep-tabs button{font-size:var(--studio-body);padding:10px 0 12px;border-radius:0;border-bottom:2px solid transparent}
  .sleep-tabs button[aria-pressed=true]{color:var(--ui-ink);border-bottom-color:currentColor}
  .sleep-tool :global(.night-sr){position:absolute;height:1px;width:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
  .sleep-tabs button.explain{color:var(--ui-action);margin-inline-start:auto}
  .explain span{font-size:var(--studio-label);color:var(--ui-soft);font-weight:550;margin-inline-start:6px}
  @container(max-width:500px){
    .sleep-tabs{align-items:stretch}
    .sleep-tabs button.explain{display:grid;align-content:center;justify-items:center;gap:0}
    .explain span{margin-inline-start:0;line-height:1.3}
  }
  .sleep-tabs button.explain[aria-expanded=true]{border-bottom-color:currentColor}
  @container(max-width:390px){
    .sleep-tabs{gap:0 12px;justify-content:space-between}
    .sleep-tabs button{font-size:.8rem}
    .sleep-tabs button.explain{margin-inline-start:0}
  }
  .sleep-status{color:var(--ui-soft)}
  .sleep-status:not(:empty):not(:has(span)){padding-top:18px}
  .night-layout{display:grid;grid-template-columns: minmax(0, .86fr) minmax(370px,1.14fr);gap:var(--sleep-gap);padding-top:var(--sleep-gap)}
  .night-summary{display:flex;flex-direction:column;justify-content:center;align-items:start;gap:clamp(14px,2cqi,24px)}
  .night-grade{gap:16px;align-items:baseline}
  .night-grade strong{font-size:clamp(var(--studio-score),6.6cqi,var(--studio-score-max));font-weight:620;letter-spacing:-.038em;line-height:1.05}
  .night-grade span{margin-left:3px;font-size:1.15rem;font-weight:520;color:var(--ui-soft);letter-spacing:-.015em}
  .night-grade b{font-size:var(--studio-lead);font-weight:620}
  .night-totals,.night-readings{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;width:100%}
  .night-totals dd,.night-readings dd{font-size:clamp(var(--studio-body),2cqi,var(--studio-section));font-weight:620;letter-spacing:-.02em;line-height:1.3;margin-top:3px}
  .night-feedback,.night-empty p{max-width:56ch;color:var(--ui-soft)}
  .night-factors dl{margin-top:8px}
  .night-factors dl>div{display:grid;grid-template-columns:minmax(0,1fr) minmax(88px,auto) minmax(75px,auto);align-items:center;gap:12px;min-height:39px;padding:6px 0}
  .night-factors dl>div+div{border-top:1px solid var(--ui-edge)}
  .night-factors dt{font-size:.9rem;color:var(--ui-ink)}
  .night-factors dd{font-size:.9rem;font-weight:620;text-align:right}
  .night-factors dd:first-of-type{max-width:22ch}
  .night-factors dd+dd{font-size:var(--studio-label);font-weight:540;color:var(--ui-soft)}
  .night-factors dd.good{color:var(--ui-teal)}
  .sleep-tool :global(.night-block){min-width:0;padding-top:var(--sleep-gap);border-top:1px solid var(--ui-edge);margin-top:var(--sleep-gap)}
  .night-readings{grid-template-columns:repeat(4,minmax(0,1fr));gap:clamp(18px,2.6cqi,28px) 16px}
  .sleep-tool .night-readings{margin-top:20px}
  .night-context{display:flex;gap:20px 36px;flex-wrap:wrap}
  .night-context p{max-width:68ch;white-space:pre-wrap;margin-top:8px}
  .night-empty{margin-top:var(--sleep-gap);align-items:flex-start;gap:18px}
  .night-empty p{margin-top:6px}
  .sleep-tool .night-source{font-size:var(--studio-label);color:var(--ui-soft);margin-top:26px}
  @container(max-width:780px){
    .night-layout{grid-template-columns:minmax(0,1fr);gap:24px}
    .night-summary{display:grid;grid-template-columns:auto minmax(0,1fr);gap:14px 28px;align-items:center}
    .night-feedback{grid-column:1/-1}
    .night-grade{display:grid;gap:5px}
    .night-factors{grid-row:3}
    .night-readings{grid-template-columns:repeat(3,minmax(0,1fr))}
  }
  @container(max-width:590px){
    .sleep-header>div:first-child{width:100%;justify-content:space-between;gap:6px}
    .sleep-header time{font-size:var(--studio-label)}
    .sleep-header .sleep-options{width:100%}
    .sleep-tool :global(.sleep-options button){font-size:var(--studio-label);padding:5px 6px;min-height:42px}
    .night-summary{display:flex;align-items:stretch}
    .night-grade{display:flex;gap:12px}
    .night-totals{gap:12px}
    .night-factors dl>div{grid-template-columns:minmax(0,1fr) auto;gap:2px 6px;padding-block:9px}
    .night-factors dl>div:last-child dd:first-of-type{max-width:none}
    .night-factors dd:first-of-type{grid-column:1;grid-row:2;text-align:left;color:var(--ui-soft);font-weight:500;font-size:.84rem}
    .night-factors dd+dd{grid-column:2;grid-row:1/3}
    .night-readings{grid-template-columns:repeat(2,minmax(0,1fr))}
  }
  @container(max-width:350px){
    .sleep-tool{padding:12px}
    .sleep-tool :global(.sleep-options button){padding-inline:3px;font-size:var(--studio-label)}
  }
</style>
