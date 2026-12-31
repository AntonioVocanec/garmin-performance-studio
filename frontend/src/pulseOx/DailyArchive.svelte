<script lang="ts">
  import { healthHistory } from '../lib/analyticsApi';
  import { onMount, untrack } from 'svelte';
  import { onRemoteNutritionChange } from '../lib/dailyNutritionCache';
  import Plot from './Plot.svelte';
  import { archivedDailyPoints, shift, summarize, type DailySpan, type Point } from './model';

  let {end, active, onready}:{end:string;active:boolean;onready:(day:string,scopeAvailable?:boolean)=>void}=$props();
  let expanded=$state(true);
  let span=$state<DailySpan>(7);
  let selected=$state(6);
  let snapshot=$state.raw<{end:string;span:DailySpan;points:Point[];tags:Map<string,string>;scopeAvailable:boolean}|null>(null);
  let problem=$state(false);
  let retry=$state(0);
  const current=$derived(snapshot?.end===end && snapshot.span===span ? snapshot : null);
  const stats=$derived(summarize(current?.points??[]));
  const start=$derived(shift(end,1-span));
  const focus=$derived(current?.points[selected]);
  const date = (d:string) => new Date(d+'T12:00Z').toLocaleDateString('hr-HR',{dateStyle:'long',timeZone:'UTC'});
  const percent=(n:number)=>n.toLocaleString('hr-HR',{maximumFractionDigits:1})+' %';
  $effect(()=>{
    const request={end,span,active,expanded,retry};
    if(!request.active||!request.expanded||!request.end)return;
    problem=false;
    const lower=shift(request.end,1-request.span);
    if(!lower)return;
    const controller=new AbortController();
    if(untrack(()=>snapshot?.end!==request.end||snapshot.span!==request.span))selected=request.span-1;
    const signal=controller.signal;
    let scopeAvailable:boolean|undefined;
    void healthHistory({start:lower,end:request.end},'daySpO2',signal).then(response=>{
      if(signal.aborted)return;
      const points=archivedDailyPoints(response,request.end,request.span);
      if(!points)throw new Error('Dnevni sažeci ne odgovaraju odabranom razdoblju.');
      // Do not extend the plot to an unobserved day; the request/coverage
      // still describes the full window. An interior empty slot stays inspectable.
      const last=points.map(point=>point.spo2!==null).lastIndexOf(true);
      // A publication for this unchanged range must not move an already
      // selected date or reset the user's range. Only a new range starts at latest.
      const prior=untrack(()=>snapshot?.end===request.end&&snapshot.span===request.span?snapshot.points[selected]?.date:undefined);
      const selectedIndex=prior?points.slice(0,last+1).findIndex(point=>point.date===prior):-1;
      selected=selectedIndex<0?Math.max(0,last):selectedIndex;
      const tags=new Map<string,string>();
      const measuredDates=new Set(points.filter(p=>p.spo2!==null).map(p=>p.date));
      for(const row of response.rows){
        const meta=(row.observations as Record<string,{source?:string;profileBound?:boolean}>|undefined)?.daySpO2;
        if(typeof row.date==='string' && measuredDates.has(row.date)){
          tags.set(row.date,meta?.profileBound===true?(meta.source==='mcp:dailySummaries'?'MCP':'Personal API'):'ranija lokalna arhiva');
        }
      }
      scopeAvailable=(response.coverage.daySpO2 as {scopeAvailable?:boolean}).scopeAvailable!==false;
      snapshot={end:request.end,span:request.span,points:points.slice(0,last+1),tags,scopeAvailable};
    }).catch(()=>{if(!signal.aborted)problem=true;}).finally(()=>{if(!signal.aborted)onready(request.end,scopeAvailable);});
    return ()=>controller.abort();
  });
  onMount(()=>onRemoteNutritionChange(key=>{
    if(active && expanded && key==='source:'+end)retry++;
  }));
</script>

<details class="ox-daily-archive" open={expanded} ontoggle={e=>{expanded=e.currentTarget.open;if(!expanded)onready(end);}}>
  <summary><strong>Dnevni SpO₂ trend</strong><span>Iz spremljenih Garminovih dnevnih sažetaka</span></summary>
  {#if expanded}
    <div class="daily-body">
      <p>Dnevni prosjeci, bez noćnih parova SpO₂ i nadmorske visine.</p>
      <div class="daily-windows" role="group" aria-label="Razdoblje dnevnog SpO2 grafa">
        {#each [7,28,90,365] as n}
          <button type="button" aria-pressed={span===n} onclick={()=>span=n as DailySpan}>{n} dana</button>
        {/each}
      </div>
      {#if start}<p>{date(start)} – {date(end)}</p>{/if}
      {#if problem}<p role="alert">Spremljena povijest nije dostupna. <button type="button" onclick={()=>retry++}>Pokušaj ponovno</button></p>
      {:else if !current}<p aria-live="polite">Učitavam spremljene dnevne sažetke…</p>
      {:else}
        {#if !current.scopeAvailable}<p role="status">Lokalni profil nije potvrđen.</p>{/if}
        <p data-daily-coverage aria-live="polite"><b>{stats.count} / {span} dana s mjerenjem</b>{#if stats.count<span}. Dani bez podataka ostaju prazni.{/if}</p>
        {#if stats.count}
          <Plot points={current.points} {selected} showElevation={false} joinDatedReadings onselect={i=>selected=i}/>
          {#if [...current.tags.values()].includes('ranija lokalna arhiva')}<p>Ranija lokalna arhiva – izvorni profil starijih zapisa nije ponovno potvrđen.</p>{/if}
          {#if focus}<p class="daily-value" aria-live="polite"><b>{date(focus.date)}</b> · {focus.spo2===null?'Nema mjerenja':percent(focus.spo2)}{#if current.tags.get(focus.date)} <small>({current.tags.get(focus.date)})</small>{/if}</p>{/if}
        {/if}
      {/if}
    </div>
  {/if}
</details>

<style>
  .ox-daily-archive{margin:0 0 16px;padding:0 16px;background:var(--ui-panel);border:1px solid var(--ui-edge);border-radius:var(--studio-ui-radius-card,14px);min-width:0;color:var(--ui-ink)}
  summary{min-height:var(--studio-ui-touch,44px);padding:10px 0;cursor:pointer}
  summary span{margin-inline-start:.6em;color:var(--ui-soft);font-size:13px}
  .daily-body{padding-bottom:13px}
  .daily-body p{margin:6px 0;color:var(--ui-soft)}
  .daily-windows{display:flex;flex-wrap:wrap;gap:4px;padding-block:4px}
  button{font:inherit;font-weight:600;min-height:var(--studio-ui-touch,44px);padding:4px 11px;background:var(--ui-raised);color:var(--ui-ink);border:1px solid var(--ui-edge);border-radius:var(--studio-ui-radius-control,10px);white-space:nowrap;cursor:pointer}
  button[aria-pressed=true]{color:var(--ui-bg);background:var(--ui-teal);border-color:var(--ui-teal)}
  :is(button,summary):focus-visible{outline:2px solid var(--ui-blue);outline-offset:2px}
  .daily-value{min-height:20px;text-align:center}
  b{color:var(--ui-ink)}
  @media(max-width:450px){.ox-daily-archive{padding-inline:10px} summary span{display:block;margin-inline-start:1rem} button{padding-inline:8px}}
</style>
