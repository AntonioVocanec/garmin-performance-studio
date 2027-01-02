<script lang="ts">
  import {guardPress} from '../lib/runEvidence';
  function protectPress(button: HTMLButtonElement) {
    return {destroy: guardPress(button)};
  }
  import {tick} from 'svelte';
  import {overviewHealth} from '../lib/overviewHealth';
  import {healthHistory} from '../lib/analyticsApi';
  import {overviewRunHref,openOverviewAnalysis,openOverviewActivity} from '../lib/overviewTraining';
  import {type Snapshot,forecast,skin,fmt,dateText,duration,changeDate,shift} from './day';
  import type {WeekDay} from './weekApi';
  import {calendar,pickedPlan,refreshCalendar,setCalendarRange,weekChoice,needsReview,
    jumpTraining,rangeStart,planDeltaMeters,formatPlanDelta,formatPlanRemainingKm,exactDuration,durationRange,type CalendarRange} from './trainingV1';
  import {describeDay,weekday,caption,linkedRun} from './trainingV1Week';
  import {forecastDay,hourAt,forecastText,minutesToRun} from './trainingV1Weather';
  import Sheet from './trainingV1Sheet.svelte';
  import Mark from './Mark.svelte';

  let {s,nowStamp}:{s:Snapshot;nowStamp:number}=$props();
  const date=$derived(s.payload.date);
  const ranges=$derived([date===s.today?'Ovaj tjedan':'Odabrani tjedan','Prethodni tjedan','Sljedeći tjedan']);
  const order: CalendarRange[]=[1,0,2];
  const range=$derived($calendar.date===date?$calendar.range:0);
  const start=$derived(rangeStart(date,range));
  const end=$derived(shift(start,6));
  const span=$derived(caption(start,start.slice(0,4)!==end.slice(0,4))+' – '+caption(end,true));
  const week=$derived($calendar.date===date?$calendar.weeks[start]:null);
  const failed=$derived($calendar.date===date && $calendar.failed.includes(start));
  const loading=$derived($calendar.date!==date || $calendar.loading.includes(start));
  const days=$derived(week?.days ?? Array.from({length:7},(_,i):WeekDay=>({
    date:shift(start,i),plans:[],activities:[],planCoverage:'missing',activityCoverage:'missing'
  })));
  const cards=$derived(days.map(describeDay));
  const totals=$derived(week?.totals);
  const split=$derived.by(()=>{
    const ids=new Set(days.flatMap(d=>d.plans.filter(p=>['confirmed','matched'].includes(p.link.state)).map(p=>p.link.activityId)));
    const runs=days.flatMap(d=>d.activities.filter(a=>a.isRun&&!a.isSauna));
    // A fully future week has no observed actual distance; zero is meaningful only after observation.
    const known=totals?.actualKm!=null&&days.every(d=>['complete','future'].includes(d.activityCoverage)&&d.planCoverage==='complete')&&runs.every(a=>a.distanceMeters!=null);
    const sum=(matched:boolean)=>known?runs.filter(a=>(a.linkedToAdjacentPlan===true || ids.has(a.id))===matched).reduce((n,a)=>n+a.distanceMeters!,0)/1000:null;
    const upcoming=days.filter(d=>d.date>=s.today);
    // A wall-clock comparison reverses future/past between the two autumn 02:00 hours.
    // Unknown unscheduled times remain included; an ambiguous scheduled time is not evidence of zero.
    const pending=upcoming.flatMap(d=>d.plans.flatMap(p=>{
      if(['confirmed','matched'].includes(p.link.state))return [];
      const slot=weekChoice(p,d);
      if(d.date>s.today||!slot.time)return [{plan:p,uncertain:false}];
      const left=minutesToRun(d.date,slot.time,nowStamp,slot.startStamp);
      return left===null?[{plan:p,uncertain:true}]:left>=0?[{plan:p,uncertain:false}]:[];
    }));
    const future=upcoming.every(d=>d.planCoverage==='complete')&&pending.every(({plan,uncertain})=>!uncertain&&!needsReview(plan)&&plan.distanceKm!=null)
      ?pending.reduce((n,{plan})=>n+plan.distanceKm!,0):null;
    return {linked:sum(true),extra:sum(false),future};
  });
  const stats=$derived([
    ['Planirano',fmt(totals?.plannedKm,' km',2)],
    ['Otrčano',fmt(totals?.actualKm,' km',2)],
    ['Do cilja',formatPlanRemainingKm(totals?.remainingKm)],
    ['Trčanja po planu',totals?.completed!=null && totals?.planned?totals.completed+' / '+totals.planned:'—'],
    ['Sve aktivnosti',exactDuration(totals?.seconds??null)]
  ]);
  const partial=$derived(totals?.partial && [
    days.some(d=>d.plans.some(needsReview))?'Provjeri povezivanje trčanja s planom.':'',
    days.some(d=>d.planCoverage==='stale')?'Runna raspored nije osvježen.':
      days.some(d=>d.planCoverage!=='complete'||d.plans.some(p=>p.distanceKm==null))?'Dio rasporeda ili udaljenosti nije dostupan.':'',
    days.some(d=>d.activityCoverage==='stale')?'Garminovi podaci nisu osvježeni.':
      days.some(d=>!['complete','future'].includes(d.activityCoverage))?'Nedostaje dio Garminovih zapisa.':''
  ].filter(Boolean).join(' '));
  let info=$state(false);
  let index=$state<number|null>(null);
  export function leaveView(){info=false;index=null}
  const day=$derived(index==null?null:days[index]);
  let pager=$state<HTMLElement>();
  let history=$state<Record<string,unknown>|null>(null);
  let reading=$state(false);
  let stale=$state(false);
  const local=$derived.by(()=>{
    if(!day || day.date>s.today)return null;
    if(day.date===date){
      const h=overviewHealth(date,s.payload,$skin,s.today);
      return {date,sleepSeconds:h.totalSeconds,hrv:h.hrvLastNight,bodyBattery:h.bodyBattery,restingHeartRate:h.restingHeartRate};
    }
    const rows=s.payload.normalized.recoveryTrends;
    return Array.isArray(rows)?rows.find(r=>r?.date===day?.date)??null:null;
  });
  const fields=['sleepSeconds','bodyBattery','hrv','restingHeartRate'] as const;
  type Field=typeof fields[number];
  const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
  // A trend row is not a complete daily snapshot. Retrieve only missing fields
  // for the open historical day, from Studio's local archive (no Garmin fetch).
  const missing=$derived(fields.filter(k=>!finite(local?.[k])).join(','));
  const historical=$derived(day&&day.date<s.today?day.date:null);
  const read=(key:Field):number|null=>{
    const v:unknown=local?.[key];
    if(finite(v))return v;
    const archived=history?.date===day?.date?history?.[key]:null;
    return finite(archived)?archived:null;
  };
  const hasMetrics=$derived(fields.some(k=>read(k)!==null));
  $effect(()=>{
    const target=historical, requested=missing;
    history=null;
    stale=false;
    reading=false;
    if(!target||!requested)return;
    const controller=new AbortController();
    reading=true;
    healthHistory({start:target,end:target},requested,controller.signal)
      .then(data=>{
        if(controller.signal.aborted||data.start!==target||data.end!==target)return;
        const row=data.rows.find(r=>r.date===target);
        if(!row)return;
        history=Object.fromEntries([['date',target],...requested.split(',').map(k=>[k,row[k]])]);
        stale=requested.split(',').some(k=>finite(row[k])&&data.coverage?.[k]?.stale===true);
      })
      .catch(()=>{if(!controller.signal.aborted)history=null})
      .finally(()=>{if(!controller.signal.aborted)reading=false});
    return ()=>controller.abort();
  });
  async function step(by:number){
    if(index==null || index+by<0 || index+by>6)return;
    index+=by;
    await tick();
    const button=pager?.querySelector<HTMLButtonElement>('[data-wk-shift="'+by+'"]:enabled')??pager?.querySelector<HTMLButtonElement>('button:enabled');
    button?.focus({preventScroll:true});
  }
  async function openPlan(key:string){
    index=null;
    pickedPlan.set(key);
    await tick();
    jumpTraining('trening');
  }
  async function seeDay(target:string){
    index=null;
    await tick();
    if(target===date)jumpTraining('tijek');
    else changeDate(target);
  }
</script>

<div class="v1-week">
  <div class="wk-head">
    <div class="wk-label">
      <Mark name="calendar" size={20}/><h2>Kalendar treninga</h2>
      <button type="button" class="wk-info" aria-label="Kako se računaju tjedni zbrojevi?" aria-haspopup="dialog" data-wk-info use:protectPress onclick={()=>info=true}><Mark name="info" size={16}/></button>
      <span>{span}</span>
    </div>
    <div class="wk-options" role="group" aria-label="Razdoblje kalendara">
      {#each order as i}
        <button type="button" data-wk-range={i} aria-pressed={i===range} onclick={()=>setCalendarRange(i)}>{ranges[i]}</button>
      {/each}
    </div>
  </div>
  <div class="wk-days" aria-busy={loading}>
    {#each days as d,i}
      {@const card=cards[i]}
      {@const aria=week?card.aria:dateText(d.date,true)+(failed?' · Bez zapisa':' · Učitavanje')}
      <button type="button" class="wk-day wk-{card.tone}" class:chosen={d.date===date} data-wk-day={i} use:protectPress data-date={d.date}
        aria-current={d.date===s.today?'date':undefined} aria-describedby={'wk-info-'+i} title={aria} aria-haspopup="dialog" onclick={()=>index=i}>
        <span class="wk-date">
          <span>{weekday(d.date)}</span><b>{Number(d.date.slice(8))}.</b>
          {#if d.date===s.today || d.date===date}<i>{d.date===s.today?'Danas':'Odabir'}</i>{/if}
        </span>
        <span class="wk-what">
          <Mark name={week?card.symbol:'info'} size={18}/><strong class:distance={week&&card.detail.endsWith(' km')}>{!week&&!failed?'…':card.detail}</strong>
          {#if card.extra}<small>{card.extra}</small>{/if}
        </span>
      </button>
      <span hidden id={'wk-info-'+i}>{aria}</span>
    {/each}
  </div>
  <dl class="wk-stats" aria-live="polite">
    {#each stats as [key,value]}<div><dt>{key}</dt><dd>{value}</dd></div>{/each}
  </dl>
  {#if week}
    <p class="wk-note" data-v13-totals>Povezano · {fmt(split.linked,' km',2)}　Izvan veze · {fmt(split.extra,' km',2)}　Preostali termini · {fmt(split.future,' km',2)}</p>
  {/if}
  {#if failed}
    <p class="wk-note" role="status"><Mark name="info" size={16}/>{week?'Prikazan je prethodni raspored. Osvježavanje nije uspjelo.':'Kalendar nije dostupan.'}
      <button type="button" onclick={()=>refreshCalendar()}>Pokušaj ponovno</button></p>
  {:else if !week}
    <p class="wk-note" role="status">Učitavam kalendar…</p>
  {:else if totals?.partial}
    <p class="wk-note"><Mark name="info" size={16}/><span>{partial} Zbroj uključuje samo dostupne zapise.</span></p>
  {/if}
</div>

{#if info}
  <Sheet title="Tjedni zbrojevi" close={()=>info=false}>
    <div class="wk-help">
      <p>{ranges[range]} · {span}</p>
      <h3>Planirano i otrčano</h3>
      <p>Plan zbraja kilometre iz rasporeda. Otrčano uključuje sve zabilježene kilometre trčanja u ovom razdoblju, čak i kad povezivanje s planom čeka potvrdu.</p>
      <h3>Preostalo · do cilja i budući termini</h3>
      <p>Preostali termini prikazuju planirane kilometre od sada, uključujući današnje nepovezane treninge bez zadane satnice. Izvan veze uključuje i trčanja koja čekaju potvrdu. Do cilja uključuje i nedovršene kilometre prošlih treninga.</p>
      <p>Za svako trčanje zbraja se samo ono što nedostaje do njegove planirane udaljenosti. Ako otrčiš 5,12 km umjesto 5 km, idući trening i dalje ostaje pune duljine.</p>
      <h3>Trčanja po planu</h3>
      <p>Prvi broj pokazuje koliko je povezanih trčanja dosegnulo planiranu udaljenost. Drugi je ukupan broj trčanja u rasporedu.</p>
      <h3>Sve aktivnosti</h3>
      <p>Trajanje uključuje i bicikl i šetnju. Sauna je izuzeta. Crtica označava da nema dovoljno podataka ili da je odabrano buduće razdoblje.</p>
    </div>
  </Sheet>
{/if}

{#if day && index!==null}
  {@const card=cards[index]}
  {@const weather=day.date>s.today?forecastDay($forecast,day.date):null}
  <Sheet title="Pregled dana" close={()=>index=null}>
    <div class="wk-modal wk-{card.tone}">
      <div class="wk-paging" bind:this={pager}>
        <button type="button" data-wk-shift="-1" aria-label="Prethodni dan" disabled={index===0} onclick={()=>step(-1)}><Mark name="left"/></button>
        <h3 aria-live="polite">{dateText(day.date,true)} {day.date.slice(0,4)}.</h3>
        <button type="button" data-wk-shift="1" aria-label="Sljedeći dan" disabled={index===6} onclick={()=>step(1)}><Mark name="right"/></button>
      </div>
      <div class="wk-status"><Mark name={card.symbol} size={20}/>{!week&&!failed?'Učitavam kalendar…':card.status}</div>
      {#if failed}<p class="wk-note">Osvježavanje nije uspjelo. <button type="button" onclick={()=>refreshCalendar()}>Pokušaj ponovno</button></p>{/if}
      {#if week && (day.planCoverage!=='complete'||!['complete','future'].includes(day.activityCoverage))}
        <p class="wk-note">{day.planCoverage!=='complete'?'Runna raspored nije potpun.':''} {!['complete','future'].includes(day.activityCoverage)?'Dio aktivnosti može nedostajati.':''}</p>
      {/if}
      {#each day.plans as raw,i}
        {@const plan=weekChoice(raw,day)}
        {@const actual=linkedRun(day,raw)}
        {@const delta=planDeltaMeters(actual?.km,plan.km)}
        <section>
          <h3>{plan.title||'Runna trening'}</h3>
          {#if raw.planSource==='completedInstructions'}<p class="wk-note">Plan iz uputa završenog treninga.</p>{/if}
          <p>{['Runna',plan.archived?'Arhiva':'',plan.time||'Bez satnice',fmt(plan.km,' km',2),durationRange(plan)].filter(Boolean).join(' · ')}</p>
          {#if actual}
            <p>{raw.link.state==='confirmed'?'Ručno povezano':raw.link.basis==='report'?'Povezano prema početku, trajanju i udaljenosti':'Povezano'} · {caption(actual.date)} {actual.time} · {actual.name}</p>
            {#if delta!==null}<p>Razlika prema planu <b>{formatPlanDelta(delta)}</b></p>{/if}
          {:else if needsReview(raw)}
            <p class="wk-note">{raw.changed?'Plan je promijenjen. ':''}Potrebna je potvrda povezivanja.</p>
          {/if}
          {#if weather && plan.time}
            <p>{weather.stale?'Starija prognoza':'Prognoza'} · {plan.time} · {forecastText(hourAt(weather,plan.time))}</p>
          {/if}
          <div class="wk-actions">
            <button type="button" data-wk-plan={i} class="wk-primary" onclick={()=>openPlan(plan.key)}><Mark name="run"/>{needsReview(raw)?'Provjeri plan':'Otvori trening'}</button>
          </div>
        </section>
      {/each}
      {#each card.activities as activity}
        <section>
          <h3>{activity.time?activity.time+' · ':''}{activity.name}</h3>
          <p>{[activity.km!=null?fmt(activity.km,' km',2):'',exactDuration(activity.seconds),activity.heartRate?fmt(activity.heartRate,' bpm'):''].filter(Boolean).join(' · ')}</p>
          <div class="wk-actions">
            {#if activity.canAnalyse}
              <a href={overviewRunHref(activity)} data-wk-analysis onclick={()=>openOverviewAnalysis(activity)}><Mark name="graph"/>Analiza trčanja</a>
            {:else if activity.id}
              <a href="#activity-details" onclick={()=>openOverviewActivity(activity)}>Detalji aktivnosti <Mark name="arrow" size={16}/></a>
            {/if}
          </div>
        </section>
      {/each}
      {#if day.date<=s.today}
        <section>
          <h3>Mjerenja dana</h3>
          {#if reading&&!hasMetrics}<p role="status">Učitavam mjerenja…</p>
          {:else if !hasMetrics}<p>Mjerenja za ovaj datum nisu dostupna.</p>
          {:else}
            <dl class="wk-values">
              <div><dt>San</dt><dd>{duration(read('sleepSeconds'))}</dd></div>
              <div><dt>Body Battery</dt><dd>{fmt(read('bodyBattery'),' / 100')}</dd></div>
              <div><dt>Noćni HRV</dt><dd>{fmt(read('hrv'),' ms')}</dd></div>
              <div><dt>Puls u mirovanju</dt><dd>{fmt(read('restingHeartRate'),' bpm')}</dd></div>
            </dl>
            {#if stale}<p class="wk-note">Dio mjerenja nije osvježen.</p>{/if}
          {/if}
        </section>
      {:else if !weather || !day.plans.some(p=>!!weekChoice(p,day!).time)}
        <section>
          <h3>{weather?.stale?'Starija prognoza':'Prognoza'} · 12:00</h3>
          <p>{forecastText(hourAt(weather,'12:00'))}</p>
        </section>
      {/if}
      <div class="wk-actions">
        {#if day.date===date && date<=s.today}
          <button type="button" data-wk-flow onclick={()=>seeDay(date)}>Tijek dana <Mark name="arrow" size={15}/></button>
        {:else if day.date!==date}
          <button type="button" data-wk-open onclick={()=>seeDay(day!.date)}>Otvori cijeli dan <Mark name="arrow" size={15}/></button>
        {/if}
      </div>
    </div>
  </Sheet>
{/if}

<style>
.v1-week{container-type:inline-size}
:where(.v1-week, .wk-modal) button{border:0;background:none;color:inherit;padding:0;cursor:pointer}
.v1-week h2,.v1-week dl,.v1-week dd,.wk-values dd,.wk-modal h3,.wk-help p{margin:0}
.v1-week button,.wk-modal button,.wk-modal a{line-height:1.28}
.v1-week :global(svg),.wk-modal :global(svg){flex:none}
.wk-label .wk-info{width:32px;height:36px;margin-inline:-6px;display:grid;place-items:center}
.wk-info:hover,.wk-actions a:hover,.wk-actions button:hover{filter:brightness(1.2)}
.wk-what small{font-size:var(--studio-axis);color:var(--muted);margin-left:auto}
.wk-stats dd{font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.wk-stats dt{line-height:1.28}
.wk-note button{min-height:40px;color:var(--mint);text-decoration:underline}
.wk-actions a,.wk-actions button{display:inline-flex;align-items:center;justify-content:center;min-height:42px;border-radius:var(--studio-ui-radius-control,10px);gap:6px;padding:8px 14px;background:var(--ui-raised);font-weight:600;font-size:14px;color:var(--mint);text-decoration:none}
.wk-actions .wk-primary{background:var(--lime);color:var(--ui-bg)}
.wk-help h3,.wk-modal section h3{font-size:var(--studio-lead);margin-bottom:6px}
.wk-help p,.wk-modal section p:not(.wk-note){color:var(--ui-soft);line-height:1.55}
.wk-modal section{border-top:1px solid var(--line);padding-block:14px}
.wk-modal section p{margin:5px 0}
.wk-modal section .wk-actions:not(:empty){margin-top:10px}
.wk-values{margin:8px 0 0}
.wk-values div{display:flex;justify-content:space-between;align-items:center;gap:6px;padding:6px 0}
.wk-values dt{color:var(--muted)}
.wk-values dd{font-weight:620;text-align:right}
.wk-head,.wk-label,.wk-options,.wk-date,.wk-what,.wk-note,.wk-paging,.wk-status,.wk-actions{display:flex;align-items:center;gap:var(--studio-ui-space-2,8px)}
.wk-head{padding-right:40px;justify-content:space-between;gap:8px 18px;flex-wrap:wrap}
.wk-label{gap:var(--studio-ui-space-tight,10px);flex-wrap:wrap}
.wk-label :global(svg){color:var(--mint)}
.wk-label h2{font-size:var(--studio-section)}
.wk-label>span{font-size:14px;color:var(--muted);margin-left:5px}
.wk-options{padding:3px;gap:2px;background:var(--ui-panel);border:1px solid var(--ui-edge);border-radius:var(--studio-ui-radius-card,14px)}
.wk-options button{padding:8px 15px;color:var(--muted);font-size:13px;font-weight:600;min-height:36px;border-radius:var(--studio-ui-radius-control,10px)}
.wk-options button[aria-pressed=true]{color:var(--mint);background:var(--ui-raised);box-shadow:inset 0 0 0 1px var(--ui-stroke)}
.wk-options button:hover{background:var(--ui-wash)}
.wk-days{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:9px;margin:14px 0 15px}
.wk-off{--wk-color:var(--ui-soft)}
.wk-done{--wk-color:var(--mint)}
.wk-plan{--wk-color:var(--lime)}
.wk-uncertain{--wk-color:var(--ui-yellow)}
.wk-other{--wk-color:var(--purple)}
.wk-day{min-width:0;overflow-wrap:anywhere;padding:11px 14px;min-height:77px;display:grid;gap:9px;text-align:left;color:var(--ui-ink);border:1px solid var(--ui-edge);background:var(--ui-wash);border-radius:var(--studio-ui-radius-card,14px)}
.wk-day[aria-current=date],.wk-day.chosen{background:color-mix(in srgb,var(--wk-color) 9%,var(--ui-panel));border-color:color-mix(in srgb,var(--wk-color) 48%,var(--ui-edge))}
.wk-day:hover{background:color-mix(in srgb,var(--wk-color) 13%,var(--ui-panel));border-color:var(--wk-color)}
.wk-date{min-width:0;gap:5px;color:var(--muted);font-size:13px;font-weight:550}
.wk-date b{font-weight:650;color:var(--ui-ink)}
.wk-date i{font-style:normal;color:var(--wk-color);font-size:var(--studio-axis);margin-left:auto}
.wk-what{min-width:0;color:var(--wk-color);font-size:15px;letter-spacing:-.02em}
.wk-what strong{font-weight:630}
.wk-off strong{font-size:14px;font-weight:530}
.wk-stats{display:grid;grid-template-columns:repeat(5,minmax(0,1fr))}
.wk-stats>div{border-left:1px solid var(--line);padding-left:clamp(10px,2.1cqw,38px)}
.wk-stats>div:first-child{padding-left:1px;border:none}
.wk-stats dt{color:var(--muted);font-size:13px;margin-bottom:2px}
.wk-stats dd{font-size:clamp(var(--studio-lead),1.56cqw,var(--studio-number));font-weight:650;letter-spacing:-.03em;line-height:1.23}
.wk-stats>div:last-child dd{font-size:clamp(15px,1.47cqw,20px)}
.wk-stats>div:nth-child(2) dd{color:var(--mint)}
.wk-stats>div:nth-child(3) dd{color:var(--lime)}
.wk-note{font-size:13px;flex-wrap:wrap;color:var(--ui-yellow);margin-top:12px}
.wk-paging{justify-content:space-between;text-align:center}
.wk-paging button{display:grid;place-items:center;min-height:var(--studio-ui-touch,44px);width:44px;flex:none;border:1px solid var(--line);border-radius:var(--studio-ui-radius-control,10px);color:var(--mint)}
.wk-paging button:disabled{opacity:.32;cursor:default}
.wk-paging h3{font-size:var(--studio-section)}
.wk-paging h3:first-letter{text-transform:uppercase}
.wk-status{background:color-mix(in srgb,var(--wk-color) 8%,transparent);color:var(--wk-color);font-weight:640;margin:16px 0;padding:13px;border-radius:var(--studio-ui-radius-control,10px)}

.wk-actions{gap:8px 14px;flex-wrap:wrap}

:global([data-density="compact"]) .wk-days{margin:9px 0}
:global([data-density="compact"]) .wk-day{gap:5px;min-height:59px;padding-block:6px}
:global([data-density="compact"]) .wk-stats dd{font-size:var(--studio-control)}
@container(max-width:1060px){
  .wk-day{padding:9px 10px;gap:7px;min-height:67px}
  .wk-what{font-size:14px;gap:5px}
  .wk-date i{font-size:var(--studio-axis)}
}
@container(max-width:890px){
  .wk-date i{display:none}
  .wk-days{gap:6px}
  .wk-day{padding-inline:7px}
  .wk-what{font-size:13px}
  .wk-what small{display:none}
  .wk-options{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));flex-basis:100%}
  .wk-options button{padding-inline:5px}
  .wk-head{padding-right:0}
  .wk-label{width:100%;padding-right:40px}
  .wk-label>span{margin-left:auto}
}
@container(max-width:700px){
  .wk-day{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:var(--studio-ui-space-2,8px);padding:8px 1px;text-align:center}
  .wk-what,.wk-date{flex-direction:column;gap:3px;font-size:var(--studio-axis)}
  .wk-off strong{font-size:var(--studio-axis)}
  .wk-date b{font-size:15px}
  .wk-date span{font-size:var(--studio-axis)}
  .wk-stats{grid-template-columns:repeat(3,minmax(0,1fr));gap:11px 0}
  .wk-stats>div:nth-child(4){padding-left:0;border:none}
  .wk-stats>div:nth-child(5){grid-column:span 2}
  .wk-stats dt{font-size:var(--studio-axis)}
  .wk-stats dd{font-size:var(--studio-control)}
}
@container(max-width:490px){
  .wk-label{gap:5px 8px}
  .wk-label h2{font-size:var(--studio-section)}
  .wk-label>span{flex:1 0 100%;font-size:13px}
  .wk-options button{font-size:var(--studio-axis);line-height:1.24;min-height:41px;padding:4px 2px}
  .wk-days{gap:4px;margin:11px 0}
  .wk-day{border-radius:var(--studio-ui-radius-control,10px)}
  .wk-what strong{display:none}
  .wk-what strong.distance{display:block;max-width:100%;font-size:var(--studio-axis);white-space:normal;line-height:1.15}
  .wk-day{padding-inline:1px;justify-content:start}
  .wk-what :global(svg){width:17px;height:17px}
}
@container(max-width:320px){
  .wk-options button{font-size:var(--studio-axis)}
  .wk-stats dt{font-size:var(--studio-axis)}
  .wk-stats dd{font-size:14px}
  .wk-days{gap:2px}
  .wk-date span{font-size:var(--studio-axis)}
  .wk-stats>div{padding-left:6px}
}
@container(max-width:895px){.wk-what strong{font-size:var(--studio-label)}}
@container(max-width:730px){.wk-what strong{font-size:var(--studio-label)}}
</style>
