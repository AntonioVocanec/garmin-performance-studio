<script lang="ts">
  import {onMount} from 'svelte';
  import {overviewTraining, overviewRunHref,openOverviewAnalysis, type OverviewWorkout} from '../lib/overviewTraining';
  import {type Snapshot, archived, forecast, fmt, dateText, changeDate, pace} from './day';
  import {calendar, pickedPlan, linkMessage, linking, planChoices, dayLabel, durationRange, needsReview,
    activityList, headerDay, planDeltaMeters, formatPlanDelta, exactDuration, refreshCalendar, writeDecision, type PlanChoice} from './trainingV1';
  import {distancePhases,section} from './trainingV1Phases';
  import {minutesToRun,forecastDay,forecastStages,forecastText,hourAt,trialTimes,zagrebClock} from './trainingV1Weather';
  import {forecastRequest} from './trainingV1Forecast';
  import Mark from './Mark.svelte';
  import Sheet from './trainingV1Sheet.svelte';
  import WorkSummary from './WorkSummary.svelte';
  import RunActions from './trainingV1Actions.svelte';

  let {s}:{s:Snapshot}=$props();
  const date=$derived(s.payload.date);
  const t=$derived(overviewTraining(s.payload,s.today,$archived));
  const options=$derived(planChoices(t,$calendar));
  const onDate=$derived(options.filter(p=>p.date===date));
  const upcoming=$derived(options.filter(p=>p.date>date));
  const first=$derived(onDate.find(p=>p.source && needsReview(p.source))??onDate[0]??(date===s.today?upcoming[0]:undefined));
  const selected=$derived(options.find(p=>p.key===$pickedPlan)??first);
  const next=$derived(selected && selected===first?upcoming.find(p=>p.key!==selected.key):null);
  const source=$derived(selected?.source);
  const day=$derived(selected?.day);
  const selectedDay=$derived($calendar.date===date?headerDay($calendar):null);
  const dayRuns=$derived(t.activities.filter(a=>a.isRun));
  const cover=$derived(selectedDay?.planCoverage==='complete');
  const schedule=$derived(s.payload.normalized.runnaSchedule as {configured?:boolean;ok?:boolean}|undefined);
  const calendarSource=$derived(s.payload.sources?.runnaCalendar);
  const unavailable=$derived(schedule?.configured===false || calendarSource?.configured===false
    ? 'Runna kalendar nije povezan. Poveži kalendar za prikaz aktualnih treninga.'
    : schedule?.ok===false || calendarSource?.ok===false
      ? 'Runna kalendar trenutačno nije dostupan. Pokušaj ponovno kasnije.' : '');
  const records=$derived(day&&source?activityList(day,source):[]);
  const linked=$derived(source && ['confirmed','matched'].includes(source.link.state)?
    records.find(a=>a.id===source.link.activityId):undefined);
  const candidates=$derived(source?records.filter(a=>a.canAnalyse && source.link.candidates.includes(a.id)):[]);
  const present=$derived(candidates.filter(a=>a.date===selected?.date));
  let choice=$state<{plan:string;id:string}|null>(null);
  const candidate=$derived(choice && choice.plan===selected?.key?candidates.find(a=>a.id===choice?.id):present.length===1?present[0]:undefined);
  const result=$derived(linked??candidate);
  const phases=$derived(selected?distancePhases(selected):[]);
  const delta=$derived(planDeltaMeters(linked?.km,selected?.km));
  const uncertain=$derived(source && needsReview(source));
  const matchLabel=$derived(linked?delta!=null&&delta<0?'Djelomično odrađeno':delta==null?'Povezano':'Odrađeno':
    uncertain?source?.changed?'Promijenjen plan':'Potrebna potvrda':
      selected?.archived?'Arhiva':selected?.date===date?'Planirano':'Raspored');
  const otherRuns=$derived(dayRuns.filter(a=>a.id!==result?.id && !onDate.some(p=>p.source?.link.activityId===a.id)));
  const message=$derived(source && $linkMessage?.key===source.id?$linkMessage:null);
  let mode=$state<'details'|'schedule'|'weather'|null>(null);
  let phase=$state<{key:string;index:number}|null>(null);
  let trials=$state<Record<string,string>>({});
  let trial=$state('');
  let nowStamp=$state(Date.now());
  const now=$derived(zagrebClock(nowStamp));
  const weather=$derived(selected?forecastDay($forecast,selected.date):null);
  const time=$derived(selected?trials[selected.key]??selected.time:'');
  const atRun=$derived(hourAt(weather,time));
  const starts=$derived(selected?trialTimes(selected.time,selected.maxSeconds,selected.date===s.today?now:''):[]);
  const stages=$derived(selected && mode==='weather'?forecastStages($forecast,selected.date,trial,selected.maxSeconds,selected.startStamp):[]);
  const countdown=$derived(selected?.time && selected.date===s.today ? minutesToRun(selected.date,selected.time,nowStamp,selected.startStamp) : null);
  const label=(run:OverviewWorkout)=>[dayLabel(run.date,s.today),run.time,run.name,fmt(run.km,' km',2)].filter(Boolean).join(' · ');
  function when(p:PlanChoice) {
    return dayLabel(p.date,s.today)+' · '+(p.time||'Bez satnice');
  }
  function choose(key:string){
    mode=null;
    phase=null;
    choice=null;
    pickedPlan.set(key);
  }
  function toggle(p:PlanChoice,index:number){
    phase=phase?.key===p.key && phase.index===index?null:{key:p.key,index};
  }
  function openWeather(){
    trial=time || starts.find(t=>t>='12:00') || starts[0] || '';
    mode='weather';
  }
  function change(day:string){
    mode=null;
    changeDate(day);
  }
  onMount(()=>{
    const timer=window.setInterval(()=>{nowStamp=Date.now()},30000);
    return ()=>window.clearInterval(timer);
  });
</script>

<div class="v1-runna" aria-label="Runna plan i izvedba">
  <div class="top row">
    <span><Mark name={linked?'check':uncertain?'refresh':'run'} size={19}/> Runna · {selected?matchLabel:'Trening'}</span>
    {#if selected}<span>{when(selected)}</span>{/if}
  </div>

  {#if selected}
    {@const p=selected}
    {#if !onDate.length && p.date>date && date===s.today}
      <p class="note">{cover?'Danas nema zakazanog trčanja.':'Za danas nema potvrđenog plana.'} Slijedi idući trening.</p>
    {/if}
    <h2>{p.title}</h2>
    {#if p.source?.planSource==='completedInstructions'}
      <p class="note">Plan iz uputa završenog treninga. Izvorna satnica i trajanje plana nisu dostupni.</p>
    {/if}
    {#if day?.planCoverage==='stale'}<p class="alert">Runna raspored nije osvježen.</p>{/if}
    {#if day && p.date<=s.today && day.activityCoverage!=='complete'}
      <p class="alert">{day.activityCoverage==='stale'?'Garminovi podaci nisu osvježeni.':'Garminovi podaci za taj dan nisu potpuni.'}</p>
    {/if}
    {#if uncertain || source?.changed}
      <p class="alert">
        {source?.changed?'Plan je promijenjen.':''}
        {source?.changed && source.previousKm!=null?'Prethodna udaljenost · '+fmt(source.previousKm,' km',2)+'.':''}
        {uncertain?'Provjeri vezu s trčanjem.':''}
      </p>
    {/if}
    {#if result}
      <div class="comparison">
        <div><small>Plan</small><b>{fmt(p.km,' km',2)}</b><span>{durationRange(p)}</span></div>
        <Mark name="arrow" size={18}/>
        <div><small>{linked?'Otrčano':'Nepovezano'}</small><b>{fmt(result.km,' km',2)}</b><span>{exactDuration(result.seconds)}</span></div>
      </div>
      {#if linked && linked.km!=null && p.km}
        <div class="track" aria-hidden="true"><i style:width={Math.min(100,linked.km/p.km*100)+'%'}></i></div>
      {/if}
      <div class="row result">
        <strong>{linked?delta==null?'Bez usporedive udaljenosti':formatPlanDelta(delta):'Usporedba nakon potvrde'}</strong>
        <span>{[pace(result.pace),result.heartRate?fmt(result.heartRate,' bpm'):'',result.calories!=null?fmt(result.calories,' kcal'):''].filter(Boolean).join(' · ')}</span>
      </div>
      {#if linked&&(phases.some(x=>x.repeats.length)||p.intervalKm||/\b(?:intervals?|reps?|repeats?|fartlek|\d+[sm])\b|\d+\s*[x×]/i.test([p.title,...p.steps].join(' ')))}
        <p class="note">Prosječni tempo prikazan je za cijelo trčanje. Radne dionice i oporavke provjeri u Analizi trčanja.</p>
        {#if linked.canAnalyse&&linked.id&&linked.date&&!uncertain&&day?.activityCoverage==='complete'&&day.planCoverage!=='stale'}
          {#key [p.key,linked.id,linked.date,linked.seconds,linked.km].join(':')}
            <WorkSummary id={linked.id} day={linked.date}/>
          {/key}
        {/if}
        {#each phases.filter(x=>x.repeats.length) as phase}<p class="note">Plan · {phase.explanation}</p>{/each}
      {/if}
      {#if linked}<p class="note">{source?.link.state==='confirmed'?'Ručno povezano':source?.link.basis==='report'?'Runna i Garmin bilježe isti početak, trajanje i udaljenost':'Povezano prema planu'} · {label(linked)}</p>{/if}
    {:else}
      <div class="values">
        {#if p.km!=null}<b>{fmt(p.km,' km',2)}</b>
        {:else if p.intervalKm!=null}<b>{fmt(p.intervalKm,' km',2)} po intervalu</b>{/if}
        {#if durationRange(p)}<span><Mark name="watch" size={17}/>{durationRange(p)}</span>{/if}
      </div>
      {#if countdown!==null && countdown>=0 && countdown<=90}
        <p class="note">{countdown===0?'Početak sada.':'Početak za '+fmt(countdown,' min')+'.'}</p>
      {/if}
    {/if}

    {#if source && !linked && candidates.length}
      {#if candidates.length>1 || !present.length}
        <label class="picker">Aktivnost za usporedbu
          <select aria-label="Aktivnost za povezivanje" data-rp-candidate disabled={$linking}
            value={candidate?.id??''} onchange={e=>choice={plan:p.key,id:e.currentTarget.value}}>
            <option value="">Odaberi trčanje</option>
            {#each candidates as item}<option value={item.id}>{label(item)}</option>{/each}
          </select>
        </label>
      {:else if candidate}
        <p class="note">{label(candidate)}</p>
      {/if}
    {/if}
    {#if source && (source.link.activityId || candidates.length)}
      {@const raw=source}
      {#if source.link.activityId}
        {@const linkId=source.link.activityId}
        <button type="button" class="confirm" data-rp="match" disabled={$linking} onclick={()=>writeDecision(raw,linkId,'revoke')}>
          <Mark name="refresh" size={16}/> {$linking?'Spremam…':'Poništi povezivanje'}
        </button>
      {:else if candidate}
        {@const id=candidate.id}
        <button type="button" class="confirm" data-rp="match" disabled={$linking} onclick={()=>writeDecision(raw,id,'confirm')}>
          <Mark name="check" size={17}/> {$linking?'Spremam…':'Poveži trčanje s planom'}
        </button>
      {/if}
    {:else if uncertain}
      <p class="note">Nema slobodnog trčanja za povezivanje. Provjeri aktivnosti i izvore podataka.</p>
    {/if}
    {#if message}
      <p role="status" class:alert={message.failed} class="note">{message.text}</p>
      {#if message.failed}<button type="button" class="plain" onclick={()=>{linkMessage.set(null);refreshCalendar(p.date)}}>Osvježi raspored</button>{/if}
    {/if}
    {#if result}
      <RunActions run={result} {date}/>
    {:else}
      {#if phases.length}
        <div class="phases" role="group" aria-label="Dionice treninga">
          {#each phases as part,i}
            <button type="button" data-rp-step={i} style:flex-grow={part.meters} class="bar" class:paced={part.paced}
              class:repeating={part.repeats.length>0} aria-pressed={phase?.key===p.key && phase.index===i}
              aria-label={'Dionica '+(i+1)+' · '+part.instruction} onclick={()=>toggle(p,i)}>
              <i></i><span>{fmt(part.meters/1000,' km',2)}</span>
            </button>
          {/each}
        </div>
        <ol aria-label="Upute Runna">
          {#each phases as part,i}
            {@const expanded=phase?.key===p.key && phase.index===i}
            <li><button type="button" data-rp-step={i} class="step" aria-expanded={expanded} onclick={()=>toggle(p,i)}>
              <b>{String(i+1).padStart(2,'0')}</b>
              <span>{part.instruction}
                {#if expanded}
                  <small>{section(part.start,part.end)} · {fmt(part.fraction*100,' %')} treninga</small>
                  {#if part.explanation}<small>{part.explanation}</small>{/if}
                {/if}
              </span><Mark name={expanded?'down':'right'} size={16}/>
            </button></li>
          {/each}
        </ol>
      {:else if p.steps.length}
        <ol aria-label="Upute Runna">
          {#each p.steps.slice(0,4) as step,i}
            <li class="step"><b>{String(i+1).padStart(2,'0')}</b><span>{step}</span></li>
          {/each}
        </ol>
        {#if p.steps.length>4}<p class="note">Sve dionice potraži u izvornim uputama.</p>{/if}
      {:else}
        <p class="note">Za ovaj trening nema dodatnih uputa.</p>
      {/if}
      {#if p.date>=s.today&&/\b(treadmill|indoor|dvorana|traka)\b/i.test(p.title)}
        <p class="note">Trening u zatvorenom · vanjske uvjete provjeri u odjeljku Vremenska prognoza.</p>
      {:else if p.date>=s.today}
        <button type="button" class="weather" data-rp="weather" onclick={openWeather}>
          <Mark name="sun" size={22}/>
          <span>
            <b>Bjelovar{time?' · '+time:''}{time!==p.time?' · probni termin':''}</b>
            <small>
              {#if atRun}
                {time!==atRun.time?'U '+atRun.time+' · ':''}{forecastText(atRun)}
              {:else if weather && !time}
                {fmt(weather.low,'°')} do {fmt(weather.high,' °C')} · Oborine {fmt(weather.rainChance,' %')}
              {:else if !weather && $forecastRequest.status==='pending'}Učitavam prognozu…
              {:else}Prognoza za ovaj termin nije dostupna{/if}
              {weather?.stale?' · Spremljena prognoza':''}
            </small>
          </span>
          <i><Mark name="watch" size={15}/> Termin</i>
        </button>
      {/if}
    {/if}
    <div class="row">
      <button type="button" class="plain" data-rp="details" onclick={()=>mode='details'}>Izvorne upute · {when(selected)} <Mark name="right" size={15}/></button>
    </div>
    {#if next && linked}
      {@const nextPlan=next}
      <button type="button" class="pick" data-rp="next" onclick={()=>choose(nextPlan.key)}>
        <span><small>Sljedeće trčanje · {when(nextPlan)}</small><b>{nextPlan.title}</b></span><Mark name="right"/>
      </button>
    {/if}
  {:else}
    <h2>{cover?'Nema zakazanog trčanja':$calendar.loading.length?'Provjeravam raspored…':'Raspored nije dostupan'}</h2>
    {#if !cover && !$calendar.loading.length}<p class="note">Za odabrani dan nema pouzdanog zapisa plana.</p>{/if}
    <div class="row"><a href="#performance-plan">Plan i izvedba ↗</a></div>
  {/if}

  {#if otherRuns.length && (!selected || selected.date===date || !onDate.length)}
    <details open={!selected}>
      <summary>Trčanja za odabrani dan · {otherRuns.length}</summary>
      {#each otherRuns as item}
        <p class="note">{label(item)} · {exactDuration(item.seconds)}</p>
        <RunActions run={item} {date}/>
      {/each}
    </details>
  {/if}

  {#if !dayRuns.length && t.latestRun && t.latestRun.date<date && t.latestRun.id!==result?.id}
    {@const previous=t.latestRun}
    <div class="row"><a href={overviewRunHref(previous)} onclick={()=>openOverviewAnalysis(previous)}>Analiza zadnjeg trčanja · {dateText(previous.date)} ↗</a></div>
  {/if}

  <div class="foot row">
    {#if selected && selected!==first}
      <button type="button" class="plain" data-rp="back" onclick={()=>choose('')}><Mark name="left" size={16}/> Natrag</button>
    {/if}
    <button type="button" class="plain outline" data-rp="schedule" onclick={()=>mode='schedule'}><Mark name="calendar" size={17}/> Raspored</button>
  </div>

  {#if mode==='schedule'}
    <Sheet title="Raspored treninga" close={()=>mode=null}>
      <p class="lead">Runna · {dateText(date,true)}</p>
      {#if unavailable}<p class="note">{unavailable}</p>{/if}
      {#if t.plan7d && date===s.today}
        <p class="note">Od danas kroz 7 dana · {t.plan7d.runCount} treninga · {fmt(t.plan7d.knownDistanceKm,' km',2)} za {t.plan7d.distanceCoverage} od {t.plan7d.runCount}</p>
      {/if}
      {#each options.filter(r=>r.date>=date) as entry,i}
        <button type="button" class="pick" data-rp-index={i} aria-pressed={entry===selected} onclick={()=>choose(entry.key)}>
          <span>
            <small>{when(entry)}{entry.archived?' · Arhiva':''}{entry.source?.planSource==='completedInstructions'?' · Iz uputa završenog treninga':''}
              {entry.source && needsReview(entry.source)?' · Provjeri vezu':entry.source?.link.activityId?' · Povezano':''}</small>
            <b>{entry.title}</b>
            <small>{[entry.km?fmt(entry.km,' km',2):'',durationRange(entry)].filter(Boolean).join(' · ')}</small>
          </span>
          <Mark name="right"/>
        </button>
      {:else}
        {#if !unavailable}
          <p class="note">{cover?'Nema zakazanog trčanja za odabrani dan.':$calendar.loading.length?
            'Provjeravam raspored…':'Raspored nije dostupan. Pokušaj ponovno kasnije.'}</p>
        {/if}
      {/each}
      <a href="#performance-plan" onclick={()=>mode=null}>Cijeli plan i izvedba <Mark name="arrow" size={16}/></a>
    </Sheet>
  {:else if mode==='details' && selected}
    <Sheet title="Izvorne upute Runna" close={()=>mode=null}>
      <p class="lead">{selected.title} · {when(selected)}</p>
      {#if selected.source?.planSource==='completedInstructions'}<p class="note">Upute su preuzete iz opisa završenog treninga. Izmjerene dionice nisu korištene za određivanje cilja.</p>{/if}
      {#each phases as part}
        <div class="line"><b>{section(part.start,part.end)} · {part.instruction}</b>
          {#if part.explanation}<p class="note">{part.explanation}</p>{/if}
          {#each part.repeats as repeat}
            <p class="repeat">{repeat.index}. · {repeat.active} · oporavak {repeat.rest}</p>
          {/each}
        </div>
      {:else}
        {#each selected.steps as step}<p class="line">{step}</p>
        {:else}<p class="note">Dodatne upute nisu dostupne u zapisu.</p>{/each}
      {/each}
      <div class="row">
        {#if selected.url}<a href={selected.url} target="_blank" rel="noopener noreferrer">Otvori u Runni ↗</a>{/if}
        {#if selected.date!==date}
          {@const activeDate=selected.date}
          <button type="button" class="plain" onclick={()=>change(activeDate)}>Otvori cijeli dan <Mark name="arrow" size={15}/></button>
        {/if}
      </div>
    </Sheet>
  {:else if mode==='weather' && selected}
    {@const item=selected}
    <Sheet title="Vrijeme za trčanje" close={()=>mode=null}>
      <p class="lead">Bjelovar · {dateText(item.date,true)} · {item.title}</p>
      <p class="note">Odaberi početak za pregled uvjeta. {item.time?'Runna plan ostaje u '+item.time+'.':'U rasporedu nije zadano vrijeme.'}</p>
      <label class="picker">Probni termin
        <select bind:value={trial} data-rp-time aria-label="Probni termin treninga">
          {#if !item.time}<option value="">Bez satnice</option>{/if}
          {#each starts as start}<option value={start}>{start}{start===item.time?' · Runna':''}</option>{/each}
        </select>
      </label>
      <div data-rp-forecast aria-live="polite">
        {#each stages as point}
          <div class="line">
            <b>{point.time}{point.date!==item.date?' · '+dateText(point.date):''} · {point.label}</b>
            {#if point.hour}
              <p class="note">Prognoza u {point.hour.time} · {fmt(point.hour.temp,' °C',1)} · Osjet {fmt(point.hour.feels,' °C',1)}</p>
              <p class="note">Vjetar {fmt(point.hour.wind,' km/h')} · Udari {fmt(point.hour.gust,' km/h')}</p>
              <p class="note">Vlaga {fmt(point.hour.humidity,' %')} · Oborine {fmt(point.hour.rain,' %')}{point.stale?' · Spremljena prognoza':''}</p>
            {:else}<p class="note">Prognoza za ovaj sat nije dostupna.</p>{/if}
          </div>
        {:else}<p class="note">Nema raspoloživih termina za danas.</p>{/each}
        <p class="note">{item.maxSeconds?'Trajanje za prognozu · '+exactDuration(item.maxSeconds):'Bez trajanja se prikazuju samo uvjeti na početku.'}</p>
      </div>
      <div class="row foot">
        <button class="plain" type="button" data-rp="reset-time" onclick={()=>trial=item.time}>{item.time?'Izvorni termin':'Bez satnice'}</button>
        <button class="plain outline" type="button" data-rp="apply-time"
          disabled={!!trial && !starts.includes(trial)}
          onclick={()=>{trials[item.key]=trial;mode=null}}>Primijeni</button>
      </div>
    </Sheet>
  {/if}
</div>

<style>
  .v1-runna{--divider:color-mix(in srgb,var(--ui-ink) 22%,transparent);--pale:var(--ui-soft);display:flex;flex-direction:column;container-type:inline-size;min-width:0;height:100%;overflow-wrap:anywhere}
  .v1-runna .row,.top span,.values,.values span,.picker,.v1-runna .plain,.v1-runna a,.confirm,.weather,.weather i,.v1-runna .pick{display:flex;align-items:center;gap:7px}
  .v1-runna .row,.picker,.values{flex-wrap:wrap}
  .v1-runna .row,.v1-runna .pick,.picker{justify-content:space-between}
  .top{padding-right:40px}
  .top span:first-child{color:var(--lime);font-weight:650;letter-spacing:.085em;text-transform:uppercase;font-size:var(--studio-label)}
  .top span+span{font-size:13px;font-weight:620;color:var(--ui-ink)}
  .v1-runna>h2{font-size:clamp(var(--studio-number),6cqi,var(--studio-figure));letter-spacing:-.035em;line-height:1.13;margin:13px 0 7px;text-wrap:pretty}
  .values{gap:7px 15px;margin-bottom:9px}
  .values b{font-size:var(--studio-value);color:var(--lime);letter-spacing:-.035em;line-height:1.2}
  .values span{font-size:14px;font-weight:600;color:var(--ui-ink)}
  .v1-runna .note,.v1-runna .alert{font-size:14px;color:var(--pale);margin:7px 0;line-height:1.45}
  .v1-runna .alert{color:var(--ui-yellow)}
  .v1-runna .plain,.v1-runna .pick,.v1-runna .confirm,.v1-runna a,.v1-runna .weather,.v1-runna .step,.v1-runna .bar{background:none;border:none;padding:4px 0;min-height:40px;color:var(--lime);font-size:14px;cursor:pointer;text-decoration:none;line-height:1.35;font-weight:630;box-shadow:none}
  .v1-runna .plain:hover,.v1-runna a:hover{text-decoration:underline;text-underline-offset:4px}
  .v1-runna .plain.outline{border:1px solid color-mix(in srgb,var(--ui-green) 31.4%,transparent);background:color-mix(in srgb,var(--ui-green) 3.9%,transparent);padding:6px 12px;border-radius:var(--studio-ui-radius-control,10px)}
  .v1-runna .weather,.v1-runna .pick{text-align:left;justify-content:flex-start;padding:12px 0;width:100%;gap:var(--studio-ui-space-tight,10px);color:var(--ui-yellow)}
  .weather i{margin-left:auto;font-style:normal;color:var(--lime);font-size:13px}
  .v1-runna .pick{border-top:1px solid var(--divider);justify-content:space-between;color:var(--ui-ink)}
  .v1-runna .pick b,.v1-runna .lead,.line b{display:block;color:var(--lime);font-size:15px;font-weight:650;margin-top:3px}
  .v1-runna .pick[aria-pressed=true]{background:color-mix(in srgb,var(--ui-green) 12.5%,transparent);border-radius:var(--studio-ui-radius-control,10px);padding-inline:9px}
  .v1-runna .line{padding:10px 0;margin-top:10px;border-top:1px solid var(--line);font-size:15px}
  .line .repeat{background:color-mix(in srgb,var(--ui-green) 5.1%,transparent);font-size:13px;border-radius:var(--studio-ui-radius-control,10px);margin:6px 0;padding:9px}
  .picker{font-size:14px;margin:8px 0}
  .picker select{background:var(--ui-panel);color:var(--ui-ink);padding:8px;border:1px solid var(--ui-edge);border-radius:var(--studio-ui-radius-control,10px);min-height:42px;width:auto;max-width:100%;font-size:14px}
  .phases{display:flex;gap:5px;margin:3px 0 6px}
  .phases .bar{min-width:0;flex-basis:0;display:grid;align-content:center;justify-content:stretch;gap:6px;min-height:42px;color:var(--ui-ink);font-size:var(--studio-label);font-weight:550}
  .bar i,.track,.track i{display:block;height:8px;border-radius:var(--studio-ui-radius-mark);background:var(--ui-teal)}
  .bar.paced i,.track i{background:var(--lime)}
  .bar.repeating i{background:repeating-linear-gradient(90deg,var(--lime) 0% 12px,var(--ui-soft) 12px 16px,transparent 16px 18px)}
  .bar[aria-pressed=true] i,.bar:hover i{box-shadow:0 0 0 1.5px var(--ui-ink)}
  .v1-runna ol{list-style:none;padding:0;margin:0 0 5px;border-top:1px solid var(--divider)}
  .v1-runna li{margin:0;padding:0;border-bottom:1px solid var(--divider)}
  .v1-runna .step{display:grid;grid-template-columns:24px minmax(0,1fr) 16px;align-items:center;text-align:left;gap:5px;padding:8px 0;font-weight:450;width:100%;color:var(--ui-ink)}
  .v1-runna li.step{cursor:default;border-bottom:1px solid var(--divider)}
  .step b{color:var(--lime);font:600 12px/1.5 var(--studio-font)}
  .step small,.pick small,.weather small{display:block;margin-top:3px;color:var(--pale);font-size:13px;line-height:1.4;font-weight:470}
  .step[aria-expanded=true] small{color:var(--lime)}
  .v1-runna .step[aria-expanded=true],.v1-runna button.step:hover,.v1-runna .pick:hover,.v1-runna .weather:hover{background:color-mix(in srgb,var(--ui-green) 4.7%,transparent)}
  .foot{border-top:1px solid var(--divider);padding-top:10px;margin-top:auto}
  .comparison{display:grid;grid-template-columns:minmax(0,1fr) 18px minmax(0,1fr);align-items:center;gap:6px;margin:10px 0}
  .comparison div:last-child{text-align:right}
  .comparison b{display:block;font-size:clamp(var(--studio-section),6cqi,var(--studio-figure));letter-spacing:-.04em;margin-block:3px}
  .comparison div:last-child b,.result strong{color:var(--lime)}
  .comparison small,.comparison span,.result span{font-size:14px;color:var(--pale)}
  .track{background:color-mix(in srgb,var(--ui-ink) 10.2%,transparent)}
  .result{font-size:14px;padding-block:9px}
  .v1-runna .confirm{justify-content:center;min-height:42px;border-radius:var(--studio-ui-radius-control,10px);background:color-mix(in srgb,var(--ui-green) 12.5%,transparent);margin:5px 0;width:100%}
  .v1-runna details{border-top:1px solid var(--divider);padding-block:8px}
  .v1-runna summary{min-height:36px;font-size:14px;color:var(--ui-ink);padding:8px 0;cursor:pointer}
  @container(max-width:410px){
    .top span:first-child{font-size:var(--studio-label);gap:5px}
    .v1-runna .step{grid-template-columns:20px minmax(0,1fr) 15px}
    .weather small,.step small,.weather i{font-size:var(--studio-label)}
    .v1-runna .plain,.v1-runna .weather,.result span{font-size:13px}
  }
  @container(max-width:315px){
    .v1-runna .plain.outline{padding-inline:7px}
    .v1-runna .weather{display:grid;grid-template-columns:1fr auto}
    .weather>:global(svg){display:none}
    .v1-runna .step{font-size:13px}
  }
</style>
