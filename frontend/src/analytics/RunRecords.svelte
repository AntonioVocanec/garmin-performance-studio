<script lang="ts">
  import { tick } from 'svelte';
  import { analytics, numberText, selectedDate } from '../lib/analyticsApi';
  import { raceDuration } from '../lib/raceHistory';
  import { dateText } from '../lib/runPerformance';
  import RunComparisonLink from './RunComparisonLink.svelte';

  type RecordCard = {typeId:number; label:string; timeSeconds?:number; distanceKm?:number; date?:string; activityName?:string};
  type Result = {id:string; date:string; type:string|null; name:string; value:number;
    source:'garmin'|'fit'|'km'|'distance'; current:boolean};
  type History = {typeId:number; end:string; representationScope?:string; meters:number|null; rows:Result[]};
  const disciplines = [
    {id:1, title:'1 km', km:1}, {id:2, title:'1 milja', km:1.609344},
    {id:3, title:'5 km', km:5}, {id:4, title:'10 km', km:10},
    {id:5, title:'Polumaraton', km:21.0975}, {id:6, title:'Maraton', km:42.195},
    {id:7, title:'Najdulje trčanje', km:0}
  ];
  const sources = {garmin:'Garmin', fit:'Procjena iz FIT zapisa', km:'Procjena iz prolaza', distance:'Udaljenost aktivnosti'};
  let cards = $state<RecordCard[]|null>(null), unavailable = $state(false);
  let through = $state(''), scope = $state<string>();
  let active = $state(0), retry = $state(0), newest = $state(false), limit = $state(10);
  let history = $state.raw<History|null>(null), error = $state(false);
  let panel = $state<HTMLElement>(), chart = $state<HTMLElement>(), chartError = $state(false);
  const discipline = $derived(disciplines.find(d => d.id===active));
  const others = $derived(disciplines.filter(d => !cards?.some(card => card.typeId===d.id)));
  const ranked = $derived((history?.rows ?? []).map((r,i) => ({...r, rank:i+1})));
  const ordered = $derived(newest ? [...ranked].sort((a,b) => b.date.localeCompare(a.date)) : ranked);
  const daily = $derived.by(() => {
    const days = new Map<string,number>();
    for(const row of ranked) if(!days.has(row.date)) days.set(row.date,row.value);
    return [...days].sort(([a],[b]) => a.localeCompare(b)).map(([date,value]) => ({date,value}));
  });
  const result = (value:number, longest:boolean) => longest ? numberText(value/1000,2)+' km' : raceDuration(value);
  function difference(value:number, best:number, longest:boolean) {
    const delta = Math.abs(Math.round(value)-Math.round(best));
    if(!delta) return 'Jednako najboljem';
    if(longest) return '−'+numberText(delta,0)+' m';
    return '+'+(delta<60 ? delta+' s' : raceDuration(delta));
  }

  export function update(end:string, items:RecordCard[]|null, missing=false, owner?:string) {
    if(!items || end!==through || owner!==scope) active=0;
    else refresh();
    through=end;
    scope=owner;
    cards=items;
    unavailable=missing;
  }
  export function refresh() {
    if(active && panel?.getClientRects().length) retry++;
  }
  async function select(id:number) {
    const previous=active;
    active=id===active ? 0 : id;
    newest=false;
    limit=10;
    await tick();
    if(!active) {
      document.querySelector<HTMLElement>('#run-records-root [data-record="'+previous+'"]')?.focus();
    } else {
      panel?.focus({preventScroll:true});
      panel?.scrollIntoView({block:'start',behavior:'instant'});
    }
  }

  $effect(() => {
    const id=active, end=through, owner=scope;
    void retry;
    history=null;
    error=false;
    if(!id) return;
    const controller=new AbortController();
    const query=new URLSearchParams({typeId:String(id),end});
    analytics<History>('/run-records?'+query,controller.signal).then(data => {
      if(controller.signal.aborted || selectedDate()!==end) return;
      if(data.typeId!==id || data.end!==end || !Array.isArray(data.rows) ||
         (owner && data.representationScope!==owner)) throw Error();
      history=data;
    }).catch(() => { if(!controller.signal.aborted) error=true; });
    return () => controller.abort();
  });

  $effect(() => {
    const host=chart, points=daily, longest=active===7;
    chartError=false;
    if(!host || points.length<2) return;
    let disposed=false, cleanup: (()=>void)|undefined;
    import('../lib/charts').then(charts => {
      if(disposed) return;
      cleanup=()=>charts.disposeChartsInside(host);
      charts.renderLineChart('record-trend',points,'value',{
        ariaLabel:'Najbolji rezultat po danu', height:152, color:'var(--ui-blue)', localRange:true, annotations:false,
        formatValue:v=>result(v,longest), sourceLabel:'Dani s rezultatom',
        onMeasuredPointSelected:point=>{
          if(!point) return;
          const index=ordered.findIndex(row=>row.date===point.date);
          if(index<0) return;
          limit=Math.max(limit,index+1);
          void tick().then(()=>document.getElementById('record-row-'+index)?.focus());
        }
      });
      // WebKit can restore the original fragment when the chart first changes the layout.
      // Only follow the still-focused heading if the new content is entirely below the fold.
      requestAnimationFrame(()=>requestAnimationFrame(()=>{
        if(!disposed && panel && document.activeElement===panel && panel.getBoundingClientRect().top>=innerHeight)
          panel.scrollIntoView({block:'start',behavior:'instant'});
      }));
    }).catch(()=>{if(!disposed) chartError=true});
    return () => { disposed=true; cleanup?.(); };
  });
</script>

<div id="personal-records-grid">
  {#if !cards}
    <div class="loading">Učitavam Garminove rekorde…</div>
  {:else if !cards.length}
    <p class="quiet">{unavailable?'Osobni rekordi trenutačno nisu dostupni.':'Nema prihvaćenih Garminovih rekorda u trčanju.'}</p>
  {:else}
    {#each cards as card}
      {@const km=disciplines.find(d=>d.id===card.typeId)?.km}
      <button class="record-card" data-record={card.typeId} aria-expanded={active===card.typeId}
        aria-controls="record-history" onclick={()=>select(card.typeId)}>
        <span class="card-title">{card.label}
          <svg aria-hidden="true" width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m5 7 5 5 5-5"/></svg>
        </span>
        <span class="figures">
          <strong>{card.distanceKm!=null?numberText(card.distanceKm,2)+' km':raceDuration(card.timeSeconds)}</strong>
          {#if km && card.timeSeconds}<span>{raceDuration(card.timeSeconds/km)}/km</span>{/if}
        </span>
        <small title={card.activityName}>{card.activityName||'Garmin aktivnost'}</small>
        {#if card.date}<time datetime={card.date}>{dateText(card.date)}</time>{/if}
      </button>
    {/each}
  {/if}
</div>
{#if cards && others.length}
  <div class="other">
    {cards.length ? 'Ostale dionice' : 'Povijest iz lokalne arhive'}
    {#each others as d}
      <button data-record={d.id} aria-expanded={active===d.id} aria-controls="record-history" onclick={()=>select(d.id)}>{d.title}</button>
    {/each}
  </div>
{/if}

{#if discipline}
  {@const longest=active===7}
  <section id="record-history" aria-labelledby="history-heading" tabindex="-1" bind:this={panel}>
    <header>
      <h4 id="history-heading">Povijest · {discipline.title}</h4>
      <button class="close" aria-label="Zatvori povijest" onclick={()=>select(0)}>×</button>
    </header>
    {#if error}
      <p role="status">Povijest trenutačno nije dostupna.</p>
      <button class="btn" onclick={()=>retry++}>Pokušaj ponovno</button>
    {:else if !history}
      <p role="status">Učitavam rezultate…</p>
    {:else if !ranked.length}
      <p role="status">Do {dateText(through)} nema dovoljno podataka za ovu dionicu.</p>
    {:else}
      {#if daily.length>1}
        <div class="trend" bind:this={chart}><div id="record-trend"></div></div>
        {#if chartError}<p class="quiet">Graf trenutačno nije dostupan.</p>{/if}
      {/if}
      <div class="order">
        <b>Trčanja · {numberText(ranked.length,0)}</b>
        <div role="group" aria-label="Poredak trčanja">
          <button aria-pressed={!newest} onclick={()=>newest=false}>Najbolji</button>
          <button aria-pressed={newest} onclick={()=>newest=true}>Najnoviji</button>
        </div>
      </div>
      <ol>
        {#each ordered.slice(0,limit) as row,i (row.id)}
          <li id={'record-row-'+i} tabindex="-1">
            <span class="place" class:podium={row.rank<=3}>{row.rank}.</span>
            <div class="result">
              <strong>{result(row.value,longest)}</strong>
              {#if !longest && history.meters}<small>{raceDuration(row.value*1000/history.meters)}/km</small>{/if}
            </div>
            <div class="activity">
              <b>{row.name}</b>
              <small><time datetime={row.date}>{dateText(row.date)}</time> · {row.current?'Garminov rekord':sources[row.source]}</small>
            </div>
            <span class="delta" class:winner={row.rank===1}>{row.rank===1?'Najbolji rezultat':difference(row.value,ranked[0].value,longest)}</span>
            <div class="action">
              {#if row.type}
                <RunComparisonLink run={{id:row.id,date:row.date,type:row.type}} origin="records"/>
              {:else}
                <small>Usporedba nije dostupna</small>
              {/if}
            </div>
          </li>
        {/each}
      </ol>
      {#if ordered.length>limit}
        <button class="btn more" onclick={()=>limit+=10}>Prikaži još · {limit} od {ordered.length}</button>
      {/if}
      <p class="note">{longest?'Udaljenosti cijelih trčanja iz dostupne arhive.':'Jedan rezultat po trčanju. OTKOR procjenjuje dionice iz mjerenja vremena i udaljenosti ili iz kilometarskih prolaza. Garminovi prihvaćeni rekordi imaju prednost za isto trčanje.'}</p>
    {/if}
  </section>
{/if}

<style>
  :global(.personal-records-panel) {container-type:inline-size}
  :global(.personal-records-panel .panel-title) {flex-wrap:wrap}
  #personal-records-grid {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:14px}
  #personal-records-grid>:is(p,div) {grid-column:1/-1}
  button {color:var(--text);background:none;border:0}
  .record-card {display:grid;gap:4px;min-width:0;text-align:left;align-content:start;
    background:var(--ui-panel);
    padding:14px;border:1px solid var(--line);border-radius:var(--studio-ui-radius-card,14px)}
  .record-card:hover,button[aria-expanded=true] {border-color:var(--cyan);background:color-mix(in srgb,var(--ui-blue) 9%,transparent)}
  .card-title,.figures,header,.order,.other {display:flex;align-items:center;gap:6px;flex-wrap:wrap}
  .card-title,header,.order {justify-content:space-between}
  .card-title {flex-wrap:nowrap;font-size:var(--text-detail);line-height:1.28;font-weight:650;letter-spacing:-.01em}
  .card-title svg {flex:none;color:var(--cyan)}
  [aria-expanded=true] svg {transform:rotate(180deg)}
  .figures {align-items:baseline;color:var(--cyan);margin:3px 0;gap:4px 10px;font-size:var(--text-caption)}
  .figures strong {color:var(--text);font-size:clamp(20px,3cqw,28px);line-height:1.2;letter-spacing:-.04em}
  small,time,.other,.delta {color:var(--muted);font-size:var(--text-caption);line-height:1.45}
  .record-card small {white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .other {margin-top:8px}
  .other button {color:var(--cyan);text-decoration:underline;text-underline-offset:3px;min-height:44px}
  .other button[aria-expanded=true] {border-radius:var(--studio-ui-radius-control)}
  #record-history {border-top:1px solid var(--line);margin-top:12px;padding-top:10px;scroll-margin-top:12px}
  #record-history:focus {outline:none}
  h4 {font-size:1.1rem;letter-spacing:-.025em;margin:0}
  .close {font-size:var(--studio-number);color:var(--muted);width:44px;height:44px}
  .trend {min-width:0;margin:6px 0 16px}
  .order {margin:10px 0;font-size:var(--text-detail)}
  [role=group] {display:flex;border-radius:var(--studio-ui-radius-card);background:color-mix(in srgb,var(--ui-inset) 20%,transparent);padding:3px}
  [aria-pressed] {min-height:42px;padding:0 12px;color:var(--muted);border-radius:9px}
  [aria-pressed=true] {background:color-mix(in srgb,var(--ui-blue) 14%,transparent);color:var(--cyan);font-weight:650}
  ol {list-style:none;padding:0;margin:0}
  li {display:grid;grid-template-columns:34px minmax(100px,.6fr) minmax(0,2fr) minmax(105px,.7fr) 120px;
    grid-template-areas:'place result activity delta action';align-items:center;gap:12px;
    padding:12px 0;border-top:1px solid var(--line);font-size:var(--text-detail);scroll-margin-top:48px}
  li:focus,button:focus-visible {outline:2px solid var(--cyan);outline-offset:2px}
  .place {grid-area:place;text-align:center;color:var(--muted);font-weight:650}
  .podium {background:color-mix(in srgb,var(--ui-yellow) 9%,transparent);color:var(--amber);line-height:30px;border-radius:9px}
  .result {grid-area:result;display:grid;line-height:1.35}
  .figures,.result,.delta,.place {font-variant-numeric:tabular-nums}
  .result strong {font-size:1.12rem}
  .activity {grid-area:activity;display:grid;overflow-wrap:anywhere;gap:2px}
  .delta {grid-area:delta}
  .winner {color:var(--mint)}
  .action {grid-area:action;text-align:right}
  .action :global(.record-compare) {color:var(--cyan);text-decoration:none;font-weight:600;white-space:nowrap}
  .more {display:block;margin:10px auto}
  @container (max-width:710px) {
    :global(.personal-records-panel .panel-title) {align-items:center}
    #personal-records-grid {grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
    .record-card {padding:10px}
    li {grid-template-columns:30px minmax(0,1fr) auto;grid-template-areas:'place result action' '. activity activity' '. delta delta';gap:5px 9px}
    .activity b {line-height:1.4}
    .action {max-width:112px}
    .action :global(.record-compare) {padding:7px 9px}
  }
  @container (max-width:380px) {
    :global(.personal-records-panel #personal-records-count) {border:0;padding:0;white-space:nowrap;max-width:none;flex:none}
    .card-title {font-size:var(--text-caption);gap:2px}
    .record-card {padding:9px}
    .figures {column-gap:6px}
  }
  @container (max-width:300px) {
    li {grid-template-columns:27px minmax(0,1fr);grid-template-areas:'place result' '. activity' '. delta' '. action'}
    .action {text-align:left}
  }
</style>
