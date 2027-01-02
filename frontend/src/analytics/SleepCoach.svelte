<script lang="ts">
  import {adjustment,dayTime,minutes,qualified,time,type SleepReport} from './sleep';

  let {data}:{data:SleepReport}=$props();
  const next=$derived(data.details.nextNeed);
  const alignment=$derived(data.details.alignment);
  const span=$derived(data.summary.interval);
  const delta=$derived(next?.baseline ? next.actual-next.baseline : null);
  const influences=$derived([
    ['Zahtjevnost treninga',next?.trainingFeedback],['Prethodne noći',next?.sleepHistoryAdjustment],
    ['Status HRV-a',next?.hrvAdjustment],['Drijemanje',next?.napAdjustment]
  ] as const);
  const normal=$derived(influences.every(([_,v])=>v==='NO_CHANGE'));
  const timeMinute=(stamp:number)=>{const [hour,minute]=time(stamp).split(':').map(Number);return hour*60+minute};
  const axis=$derived.by(()=>{
    const a=alignment;
    if(!a||a.optimalSleepWindowStartMins==null||a.optimalSleepWindowEndMins==null)return;
    const target=[a.optimalSleepWindowStartMins,a.optimalSleepWindowEndMins];
    const actual=span?[timeMinute(span.startAt),timeMinute(span.endAt)]:undefined;
    // Local wall times share one midnight-crossing axis. Tick labels wrap at 24:00.
    const wrap=(v:number)=>(v%1440+1440)%1440;
    const start=wrap(Math.floor((target[0]-180)/60)*60);
    function segment(bounds:number[],midpoint?:number){
      const offset=wrap(bounds[0]-start), length=wrap(bounds[1]-bounds[0]);
      const first=Math.min(1440-offset,length);
      return {offset:offset/14.4,width:first/14.4,rest:(length-first)/14.4,
        middle:midpoint==null?null:wrap(midpoint-start)/14.4,
        label:dayTime(bounds[0])+' – '+dayTime(bounds[1])};
    }
    const rows=[{name:'Unutarnji ritam',tone:'var(--ui-violet)',...segment(target,a.optimalSleepWindowMidpointMins)}];
    if(actual)rows.unshift({name:'Zadnja noć',tone:'var(--ui-teal)',...segment(actual,a.lastSleepMidpointMins)});
    return {rows,marks:Array.from({length:7},(_,i)=>dayTime(start+i*240))};
  });
</script>

<div class="sleep-coach">
  <section class="advice">
    <h3>Preporuka za iduću noć</h3>
    {#if next}
      <strong class="recommendation">{minutes(next.actual)}</strong>
      {#if delta!=null}
        <p>{delta===0?'Uobičajena potreba za snom.':minutes(Math.abs(delta))+(delta>0?' više':' manje')+' od uobičajenog.'}</p>
        {@const full=Math.max(next.actual,next.baseline!)*1.12}
        <div class="need-chart" aria-hidden="true">
          <div class="need-line"><span style:width={next.actual/full*100+'%'}></span><i style:left={next.baseline!/full*100+'%'}></i></div>
        </div>
        <small>Uobičajeno · {minutes(next.baseline)}</small>
      {/if}
    {:else}
      <p>Za iduću noć još nema Garminove preporuke.</p>
    {/if}
    {#if data.details.need && data.summary.totalSeconds}
      <p class="past">Za završenu noć Garmin je preporučio {minutes(data.details.need.actual)}.</p>
    {/if}
  </section>
  <section class="factors">
    <h3>Što utječe na preporuku</h3>
    {#if next}
      {#if normal}<p>Garmin nije zabilježio čimbenike koji bi promijenili uobičajenu potrebu za snom.</p>{/if}
      <dl>
        {#each influences as [label,key]}
          <div><dt>{label}</dt><dd class:influence={key && key!=='NO_CHANGE' && key!=='NO_DATA'}>{adjustment(key)}</dd></div>
        {/each}
      </dl>
    {:else}<p>Čimbenici će se prikazati uz preporuku.</p>{/if}
  </section>
</div>
<section class="rhythm night-block">
  <div class="rhythm-head"><h3>Usklađenost sna</h3>
    {#if alignment?.status}<strong>{qualified(alignment.status)}</strong>{/if}
  </div>
  {#if axis}
    <div class="timings">
      {#each axis.rows as r}
        <div class="timing">
          <div>{r.name} <strong>{r.label}</strong></div>
          <div class="rail" style:--tone={r.tone} aria-hidden="true">
            <span style:left={r.offset+'%'} style:width={r.width+'%'}></span>
            {#if r.rest}<span style:left="0" style:width={r.rest+'%'}></span>{/if}
            {#if r.middle!=null}<i style:left={r.middle+'%'}></i>{/if}
          </div>
        </div>
      {/each}
      <div class="marks" aria-hidden="true">{#each axis.marks as m}<span>{m}</span>{/each}</div>
    </div>
    {#if alignment?.lastSleepMidpointMins!=null||alignment?.optimalSleepWindowMidpointMins!=null}
      <div class="midpoint"><small>Oznake pokazuju sredinu razdoblja</small>
        {#if alignment.lastSleepMidpointMins!=null && span}<span>Zadnja noć · {dayTime(alignment.lastSleepMidpointMins)}</span>{/if}
        {#if alignment.optimalSleepWindowMidpointMins!=null}<span>Unutarnji ritam · {dayTime(alignment.optimalSleepWindowMidpointMins)}</span>{/if}
      </div>
    {/if}
  {:else}
    <p>Za ovaj datum nema Garminova podatka o unutarnjem ritmu.</p>
  {/if}
</section>

<style>
  .sleep-coach{display:grid;grid-template-columns: minmax(0,.86fr) minmax(350px,1.14fr);gap:var(--sleep-gap);padding-top:var(--sleep-gap)}
  .sleep-coach .recommendation{display:block;font-weight:625;font-size:clamp(var(--studio-figure),4.7cqi,var(--studio-score-max));line-height:1.12;letter-spacing:-.036em;margin-top:18px}
  .sleep-coach p,.rhythm p{max-width:60ch;margin-top:10px;color:var(--ui-soft)}
  .sleep-coach .past{font-size:.875rem;margin-top:18px}
  .need-chart{padding-block:26px 12px}
  .need-line,.rail{height:12px;border-radius:var(--studio-ui-radius-control,9px);position:relative;background:var(--ui-inset)}
  .need-line span,.rail span{height:100%;position:absolute;background:var(--tone,var(--ui-teal));border-radius:inherit}
  .need-line i,.rail i{position:absolute;background:var(--ui-ink);top:-5px;bottom:-5px;width:2px;box-shadow:0 0 0 1px var(--ui-panel)}
  .factors dl{margin-top:14px}
  .factors dl div,.rhythm-head,.timing>div:first-child,.marks,.midpoint{display:flex;align-items:center;justify-content:space-between;gap:8px 18px}
  .factors dl div{padding:10px 0}
  .factors dl div+div{border-top:1px solid var(--ui-edge)}
  .factors dt{font-size:.9rem;color:var(--ui-ink)}
  .factors dd{font-size:.9rem;font-weight:580;text-align:right;color:var(--ui-soft)}
  .factors dd.influence{color:var(--ui-ink)}
  .rhythm-head,.midpoint{flex-wrap:wrap}
  .rhythm strong{font-weight:620}
  .timings{margin-top:26px}
  .timing+.timing{margin-top:22px}
  .timing>div:first-child{margin-bottom:11px}
  .rail{height:18px}
  .marks,.midpoint{font-size:var(--studio-label);color:var(--ui-soft);margin-top:12px;gap:4px}
  .midpoint{justify-content:flex-start;column-gap:18px;row-gap:5px;margin-top:20px}
  .midpoint span{color:var(--ui-ink)}
  @container(max-width:750px){
    .sleep-coach{grid-template-columns:minmax(0,1fr);gap:26px}
    .factors{border-top:1px solid var(--ui-edge);padding-top:24px}
    .marks span:nth-child(even){display:none}
  }
</style>
