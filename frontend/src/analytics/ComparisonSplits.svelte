<script lang="ts">
  import {zagrebToday} from '../lib/api';
  import ComparisonContext from './ComparisonContext.svelte';
  import RunPhaseComparison from './RunPhaseComparison.svelte';
  import type {PhaseComparison} from '../lib/runPerformance';
  import {analytics,numberText as fmt} from '../lib/analyticsApi';
  import {pace,dateText} from '../lib/runPerformance';
  import {splitReasons,type SplitReason} from '../lib/runEconomy';
  import {differentRunDistance,isWorkingLap,pairedWork,splitDeltaSummary,splitMetricReadings,type SplitMeasurement,type WorkingLap} from '../lib/splitDelta';

  type WatchLap=SplitMeasurement & {meters:number;seconds:number};
  type Run={id:string;date:string;name:string;type:string;distanceMeters?:number|null;watch?:{rows:WatchLap[];aligned:boolean}};
  type Mode='laps'|'km'|'watch';
  type Point=SplitMeasurement;
  type Lap=Point & WorkingLap;
  type Key={activityId:string;day:string};
  type Review=Key & {actual:Lap[];sourceStatus:string};
  type Km={km:number;first:Point|null;second:Point|null;comparable:boolean;reason?:SplitReason;firstSource?:'watch'|'fit';secondSource?:'watch'|'fit'};
  type Duel={first:Key;second:Key;km:Km[];phaseComparison?:PhaseComparison};
  let {runs,phasePeer=null}:{runs:Run[];phasePeer?:string|null}=$props();
  let index=$state(1), selectedMode=$state<{pair:string;mode:Mode}>(), lapRetry=$state(0), duelRetry=$state(0);
  const a=$derived(runs[0]), b=$derived(runs[index]);
  let laps=$state.raw<(Lap[]|null)[]>([]);
  let duel=$state.raw<Duel|null>(null);
  const km=$derived(duel?.km??[]);
  let loadingLaps=$state(true),loadingDuel=$state(true);
  function dateLabel(run:Run,other:Run) {
    if(run.date===zagrebToday())return 'Danas';
    if(run.date===other.date)return 'Isti dan';
    return run.date>other.date?'Noviji trening':'Raniji trening';
  }
  function columnLabel(run:Run) {
    return run.date===zagrebToday()?'Danas':dateText(run.date);
  }
  const outdoor=$derived([a,b].every(r=>['running','trail_running','track_running'].includes(r.type)));
  const pair=$derived(a.date+'/'+a.id+'|'+b.date+'/'+b.id);
  const preferredPhases=$derived(outdoor&&b.id===phasePeer);
  const localPhases=$derived(duel?.phaseComparison??null);
  const watchCount=$derived(Math.max(a.watch?.rows.length??0,b.watch?.rows.length??0));
  const mode=$derived(selectedMode?.pair===pair&&(selectedMode.mode!=='watch'||watchCount)?selectedMode.mode:preferredPhases?'laps':outdoor?'km':watchCount?'watch':'summary');
  const phaseOnly=$derived(preferredPhases||!!localPhases);
  const loading=$derived(mode==='laps'?(phaseOnly?loadingDuel:loadingLaps):mode==='km'&&loadingDuel);
  const setMode=(mode:Mode)=>{selectedMode={pair,mode};};
  function sourceNote(row:Km){
    return [row.firstSource,row.secondSource].map((s,i)=>s?(i?'B':'A')+' · '+(s==='watch'?'dionica sata':'FIT'):'').filter(Boolean).join('   /   ');
  }
  const missing=$derived(duel ? [
    {label:'A',run:a,available:km.some(row=>row.first!=null&&Object.values(splitMetricReadings(row.first)).some(v=>v!==null))},
    {label:'B',run:b,available:km.some(row=>row.second!=null&&Object.values(splitMetricReadings(row.second)).some(v=>v!==null))},
  ].filter(side=>!side.available && (side.run.distanceMeters??0)>=1000) : []);
  const roles:Record<string,string>={warmup:'Zagrijavanje',cooldown:'Rastrčavanje',recovery:'Oporavak',active:'Rad',fast:'Brzo',easy:'Lagano',steady:'Stalni tempo',progression:'Progresija'};
  const key=(r:Run)=>({day:r.date,activityId:r.id});
  const matches=(r:Run,k:Key)=>k?.activityId===r.id&&k.day===r.date;
  const length=(l:Lap)=>l.endMeters-l.startMeters;
  function clock(t:number){
    const n=Math.round(t);
    return Math.floor(n/60)+':'+String(n%60).padStart(2,'0');
  }
  async function load(r:Run,signal:AbortSignal){
    try{
      const data=await analytics<Review>('/run-review?'+new URLSearchParams(key(r)),signal);
      if(matches(r,data)&&data.sourceStatus==='ready'&&data.actual?.length)return data.actual;
    }catch{ /* Keep the other run available. */ }
    return null;
  }
  $effect(()=>{
    if(mode!=='laps'||phaseOnly||(outdoor&&loadingDuel)){laps=[];loadingLaps=false;return;}
    const first=a, second=b, ctrl=new AbortController();
    lapRetry;
    loadingLaps=true;
    Promise.all([load(first,ctrl.signal),load(second,ctrl.signal)]).then(rows=>{
      if(!ctrl.signal.aborted){laps=rows;loadingLaps=false}
    });
    return ()=>ctrl.abort();
  });
  $effect(()=>{
    const first=a, second=b;
    if(!outdoor){duel=null;loadingDuel=false;return}
    const ctrl=new AbortController();
    duelRetry;
    duel=null;
    loadingDuel=true;
    const params=new URLSearchParams({...key(first),otherDay:second.date,otherId:second.id});
    analytics<Duel>('/run-duel?'+params,ctrl.signal).then(data=>{
      if(!ctrl.signal.aborted && matches(first,data.first) && matches(second,data.second) && Array.isArray(data.km))duel=data;
    }).catch(()=>{ /* The lap view remains usable offline. */ })
      .finally(()=>{if(!ctrl.signal.aborted)loadingDuel=false});
    return ()=>ctrl.abort();
  });
  const differentTasks=$derived(km.length>0 && km.every(row=>row.reason==='task'));
  const differentDistance=$derived(differentRunDistance(a.distanceMeters,b.distanceMeters));
  const workMatch=$derived(laps[0]&&laps[1]?pairedWork(laps[0],laps[1],a.type===b.type):'structure');
  const aligned=$derived(!!laps[0]?.length && laps[0].length===laps[1]?.length &&
    laps[0].every((l,i)=>l.kind===laps[1]?.[i]?.kind));
  function work(rows:Lap[]|null){
    const parts=rows?.filter(isWorkingLap);
    if(!parts?.length)return null;
    const meters=parts.reduce((s,l)=>s+length(l),0);
    const seconds=parts.reduce((s,l)=>s+l.seconds,0);
    return {meters,seconds,count:parts.length,pace:meters>0?1000*seconds/meters:null};
  }
</script>

{#snippet legend()}
  <div class="pair names" role="group" aria-label="Trčanja u usporedbi">
    {#each [a,b] as run,i}
      <div class="legend-side" data-series={i?'B':'A'}>
        <div class="identity"><b class="series-id" data-series={i?'B':'A'}>{i?'B':'A'}</b>
          <strong>{dateLabel(run,i?a:b)}</strong>
        </div>
        <time datetime={run.date}>{dateText(run.date)}</time>
        <span>{run.name}</span>
      </div>
    {/each}
  </div>
{/snippet}
{#snippet noValue()}<span class="dash" aria-hidden="true">—</span><span class="split-sr">Nema zapisa</span>{/snippet}
{#snippet card(title:string,columns:{side:'A'|'B';point:Point|null;watch?:WatchLap}[],compare=false,pulseFlag=false,note?:string,unverified?:'pace'|'pulse')}
  <div class="split">
    <table class="split-readings" class:single={columns.length===1} aria-label={title}>
      <thead><tr>
        <th scope="col" class="split-title">{title}</th>
        {#each columns as {side}}
          <th scope="col" data-series={side}>
            <span class="column-id"><b class="series-id" data-series={side}>{side}</b>{columnLabel(side==='A'?a:b)}</span>
          </th>
        {/each}
      </tr></thead>
      <tbody>
        {#if columns.some(c=>c.watch)}
          <tr><th scope="row">Duljina</th>
            {#each columns as {side,watch}}
              <td data-series={side}>{#if watch}{fmt(watch.meters,1)} m{:else}{@render noValue()}{/if}</td>
            {/each}
          </tr>
          <tr><th scope="row">Vrijeme</th>
            {#each columns as {side,watch}}
              <td data-series={side}>{#if watch}{clock(watch.seconds)}{:else}{@render noValue()}{/if}</td>
            {/each}
          </tr>
        {/if}
        <tr data-split-metric="pace"><th scope="row">Tempo</th>
          {#each columns as {side,point}}
            {@const value=splitMetricReadings(point).pace}
            <td data-series={side}>{#if value===null}{@render noValue()}{:else}<strong>{pace(value)}<small>/km</small></strong>{/if}</td>
          {/each}
        </tr>
        <tr data-split-metric="pulse"><th scope="row">Puls</th>
          {#each columns as {side,point}}
            {@const value=splitMetricReadings(point).pulse}
            <td data-series={side}>{#if value===null}{@render noValue()}{:else}<strong>{fmt(value,0)}<small>{'\u00a0bpm'}</small></strong>{/if}</td>
          {/each}
        </tr>
      </tbody>
    </table>
    {#if note}<small class="confidence-note">{note}</small>{/if}
    {#if compare}
      {@const delta=splitDeltaSummary(columns[0].point,columns[1].point,pulseFlag)}
      <div class="split-card-summary">
        <b>A u odnosu na B</b>
        <dl><div><dt>Tempo:</dt><dd>{#if delta.pace===null||unverified==='pace'}{@render noValue()}{:else}{delta.pace}{/if}</dd></div>
          <div><dt>Puls:</dt><dd>{#if delta.pulse===null||unverified==='pulse'}{@render noValue()}{:else}{delta.pulse}{/if}</dd></div></dl>
      </div>
    {/if}
  </div>
{/snippet}
<section class="splits" aria-label="Splitovi i struktura">
  <h3>Splitovi &amp; struktura</h3>
  {#if runs.length>2}
    <label>Trčanje B
      <select bind:value={index}>
        {#each runs.slice(1) as r,i}<option value={i+1}>{dateText(r.date)} · {r.name}</option>{/each}
      </select>
    </label>
  {/if}
  <div class="pair tabs" class:with-watch={watchCount>0}>
    {#if watchCount}<button type="button" class="btn" aria-pressed={mode==='watch'} onclick={()=>setMode('watch')}>Dionice sata</button>{/if}
    <button class="btn" aria-pressed={mode==='laps'} onclick={()=>setMode('laps')}>{watchCount?'Radni intervali':'Dionice'}</button>
    <button class="btn" aria-pressed={mode==='km'} disabled={!outdoor} onclick={()=>setMode('km')}>Kilometri</button>
  </div>
  {#if mode!=='km'}{@render legend()}{/if}
  {#if mode==='watch'}
    <p class="quiet">Dionice su prikazane redom kojim ih je sat zabilježio. Isti redni broj ne jamči istu udaljenost ni vrstu intervala.</p>
    {#each [a,b] as run,i}
      {#if !run.watch}<p class="quiet">{i?'B':'A'} · Nema spremljenih dionica sata.</p>
      {:else if !run.watch.aligned}<p class="quiet">{i?'B':'A'} · Zbroj dionica razlikuje se od sažetka. Prikazane su izvorne vrijednosti sata.</p>{/if}
    {/each}
    {#each Array(watchCount) as _,i}
      {@const x=a.watch?.rows[i]}
      {@const y=b.watch?.rows[i]}
      {@render card((i+1)+'. dionica',[{side:'A',point:x??null,watch:x},{side:'B',point:y??null,watch:y}])}
    {/each}
  {:else if mode==='summary'}
    <p class="quiet">Za detalje odaberi dionice.</p>
  {:else if loading}<p role="status">{mode==='km'?'Učitavam spremljene kilometre…':'Učitavam dionice…'}</p>
  {:else if mode==='laps' && phaseOnly}
    {#if localPhases}<RunPhaseComparison report={localPhases}/>
    {:else}<p>Nema dovoljno potvrđenih spremljenih dionica za ovaj par. Prosjeci cijelih treninga su u nastavku.</p>{/if}
  {:else if mode==='laps'}
    <div class="pair totals">
      {#each laps as rows,i}
        {@const total=work(rows)}
        <div>
          {#if total}
            <b>Radne dionice · {total.count}</b>
            <span>{fmt(total.meters/1000,2)} km · {clock(total.seconds)}</span>
            <strong>{total.pace==null?'—':pace(total.pace)+'/km'}</strong>
          {:else if !rows && watchCount}Nema potvrđenih radnih intervala za {i?'B':'A'}.
          {:else if !rows}Nema potvrđenih dionica za {i?'B':'A'}.
          {:else}Nema izdvojenog rada.{/if}
        </div>
      {/each}
    </div>
    {#if aligned && laps[0] && laps[1]}
      <p class="quiet">Garminove dionice po redoslijedu. Razlike prikazujemo samo za podudarne radne dionice.</p>
      {#if workMatch==='distance'}
        <p class="quiet distance-note">Duljine radnih dionica razlikuju se. Prikazujemo očitanja bez razlika.</p>
      {:else if workMatch==='structure'}
        <p class="quiet">Nema dovoljno potvrđenih podudarnosti za usporedbu radnih dionica.</p>
      {/if}
      {#each laps[0] as x,i}
        {@const y=laps[1][i]}
        {@render card((i+1)+' · '+(roles[x.kind]??x.kind),[{side:'A',point:x},{side:'B',point:y}],workMatch==='paired'&&isWorkingLap(x))}
      {/each}
    {:else}
      {#if laps[0]&&laps[1]}<p>Strukture se razlikuju. Dionice su prikazane zasebno.</p>{/if}
      {#each laps as rows,i}
        {#if rows}
          <h4><b class="series-id" data-series={i?'B':'A'}>{i?'B':'A'}</b> {runs[i?index:0].name}</h4>
          {#each rows as l,j}{@render card((j+1)+' · '+(roles[l.kind]??l.kind),[{side:i?'B':'A',point:l}])}{/each}
        {/if}
      {/each}
    {/if}
  {:else}
    <details class="split-help">
      <summary>O usporedbi kilometara</summary>
      <p>Uspoređuju se puni kilometri od starta, ne nužno ista ruta ili faza treninga. Prikaz koristi spremljena mjerenja, bez novog dohvata s Garmina.</p>
    </details>
    {#if differentDistance}
      <p class="quiet distance-note">Trčanja nisu iste duljine. Razlike prikazujemo samo između zajedničkih punih kilometara.</p>
    {/if}
    {#if missing.length}
      <p class="km-archive">Za {missing.length===2?'oba trčanja':'trčanje '+missing[0].label} spremljen je sažetak, ali nema potvrđenih kilometarskih zapisa.</p>
    {/if}
    {#if phaseOnly}
      <p class="quiet task-note">Kilometri mogu obuhvaćati različite faze. Za uparena ponavljanja odaberi {watchCount?'Radni intervali':'Dionice'}.</p>
    {:else if differentTasks&&watchCount}
      <p class="quiet task-note">Sličnost zadatka nije potvrđena. Razlike prikazuju očitanja bez zaključka o naporu.</p>
    {:else if differentTasks}
      <p class="quiet task-note">Različiti treninzi: iz ovih očitanja ne zaključuj o pulsu pri sličnom tempu.</p>
    {/if}
    {@render legend()}
    {#each km as row}
      {@const note=!row.first||!row.second?'Nema obaju punih zapisa.':row.reason==='tempo'
        ?'Razlika tempa prelazi prag od 6 s/km za usporedbu pulsa pri sličnom tempu.'
        :row.reason&&!differentTasks&&!['pace','pulse'].includes(row.reason)?splitReasons[row.reason]
        :!row.comparable&&!row.reason?'Očitanja nisu dovoljna za zaključak o izvedbi.':undefined}
      {@render card(row.km+'. km',[{side:'A',point:row.first},{side:'B',point:row.second}],!phaseOnly&&!!row.first&&!!row.second,row.reason==='sensor',[sourceNote(row),note].filter(Boolean).join(' · '),row.reason==='pace'||row.reason==='pulse'?row.reason:undefined)}
    {:else}<p>Nema potvrđenih kilometarskih zapisa za ovaj par.</p>{/each}
  {/if}
  {#if !loading && (mode==='km'&&km.length>0 || mode==='laps'&&laps.some(rows=>!!rows?.length))}
    <p class="split-key">— znači da nema podatka. Razlike se računaju prije zaokruživanja.</p>
  {/if}
  {#if !loading && (mode==='km'?!duel:mode==='laps'&&(phaseOnly?!duel:laps.some(r=>!r)))}
    <button class="btn" onclick={()=>mode==='km'||phaseOnly?duelRetry++:lapRetry++}>Pokušaj ponovno</button>
  {/if}
</section>
{#if outdoor}
  {#if loadingDuel}<p role="status">Učitavam kontekst para…</p>
  {:else if duel}
    {#key a.id+':'+b.id}<ComparisonContext {a} {b} {duel}/>{/key}
  {:else if mode==='laps'}
    <p>Kontekst para nije dostupan. <button class="btn" onclick={()=>duelRetry++}>Ponovi dohvat konteksta</button></p>
  {/if}
{/if}
<style>
  .splits{border-block:1px solid var(--line);margin:1rem 0;padding:1rem 0;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
  h3{margin:0 0 .8rem}
  .pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.75rem}
  .pair>div{display:grid;gap:.22rem;align-content:start}
  [data-series=A]{--series:var(--ui-blue)}
  [data-series=B]{--series:var(--ui-violet)}
  .series-id{display:inline-grid;place-items:center;min-width:1.55em;height:1.55em;border-radius:var(--studio-ui-radius-inner);
    font-size:.82rem;font-weight:700;line-height:1;color:var(--series);background:color-mix(in srgb,var(--series) 12%,transparent)}
  .pair.names{margin:.85rem 0 .65rem;gap:clamp(.45rem,1.3vw,.9rem)}
  .names .legend-side{gap:.35rem;min-width:0;padding:clamp(.62rem,1.65vw,1.05rem);
    border:1px solid color-mix(in srgb,var(--series) 25%,var(--ui-edge));border-radius:var(--studio-ui-radius-control,10px);
    background:color-mix(in srgb,var(--series) 7%,var(--ui-panel))}
  .identity,.column-id{display:flex;align-items:center;gap:.45rem;color:var(--series)}
  .identity strong{font-size:.875rem;line-height:1.25;color:inherit;font-weight:650}
  .identity .series-id{background:var(--series);color:var(--ui-panel);font-size:.95rem}
  .legend-side time{font-weight:700;font-size:clamp(var(--studio-lead),2.2vw,var(--studio-number));letter-spacing:-.03em;line-height:1.2;color:var(--ui-ink)}
  .legend-side span{font-size:.84rem;line-height:1.35;color:var(--ui-soft)}
  .column-id{justify-content:center;text-transform:none;font-weight:650;letter-spacing:normal;line-height:1.15;font-size:.81rem}
  .task-note{margin:.6rem 0 .25rem;padding-left:.6rem;border-left:2px solid var(--ui-edge)}
  @media(max-width:370px){.pair{column-gap:.45rem}.names .legend-side{gap:.3rem;padding:.5rem}.identity strong{font-size:.8rem}}
  .tabs,.totals{margin:.8rem 0}
  .tabs button{min-width:0;padding:8px 4px;min-height:var(--studio-ui-touch,44px)}
  .tabs.with-watch{grid-template-columns:repeat(3,minmax(0,1fr));gap:.3rem}
  .with-watch button{white-space:normal;line-height:1.2}
  button[aria-pressed=true]{color:var(--mint);border-color:var(--mint);background:var(--ui-raised)}
  select{display:block;width:100%;margin-top:6px;min-height:var(--studio-ui-touch,44px)}
  .split-help{margin:.35rem 0 .5rem;font-size:.84rem;color:var(--muted)}
  .split-help summary{cursor:pointer;min-height:var(--studio-ui-touch,44px);align-content:center}
  .split-help p{margin:.15rem 0 .5rem}
  .splits .split{display:block;min-width:0;margin:0;padding:.58rem 0;border-top:1px solid var(--ui-edge)}
  .names+.split{border:0;padding-top:.12rem}
  .split-readings{width:100%;min-width:0;max-width:100%;border:0;border-collapse:separate;border-spacing:.35rem 0;table-layout:fixed;margin:0}
  .split-readings th,.split-readings td{border:0;padding:.22rem .2rem;text-align:center;line-height:1.24}
  .split-readings thead th{padding-top:.35rem;padding-bottom:.25rem}
  .split-readings th:first-child{width:24%;text-align:left}
  .split-readings.single th:first-child{width:50%}
  .split-readings .split-title{color:var(--ui-ink);font-size:var(--studio-lead);font-weight:700;text-transform:none;letter-spacing:-.015em;overflow-wrap:anywhere}
  .split-readings tbody th{color:var(--ui-soft);font-size:.85rem;font-weight:550;text-transform:none;letter-spacing:0}
  .split-readings [data-series]:is(td,th){background:color-mix(in srgb,var(--series) 7%,var(--ui-panel))}
  .split-readings thead th[data-series]{border-radius:var(--studio-ui-radius-control) var(--studio-ui-radius-control) 0 0}
  .split-readings tbody tr:last-child td{border-radius:0 0 var(--studio-ui-radius-control) var(--studio-ui-radius-control);padding-bottom:.45rem}
  .split-readings td strong{color:var(--ui-ink);font-size:clamp(var(--studio-control),1.45vw,var(--studio-lead));font-weight:680;white-space:nowrap;letter-spacing:-.015em}
  .split-readings td small{color:var(--ui-soft);font-size:var(--studio-label);font-weight:500;letter-spacing:0;margin-inline-start:.12rem;line-height:1.12}
  .dash{color:var(--ui-soft)}
  .split-sr{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
  .split-key{margin:.5rem .3rem;color:var(--ui-soft);font-size:var(--studio-label);line-height:1.35}
  .confidence-note{display:block;margin:.23rem .28rem 0;color:var(--ui-soft);font-size:var(--studio-label);line-height:1.37}
  .split-card-summary{display:flex;align-items:baseline;gap:.21rem 1rem;flex-wrap:wrap;margin:.44rem .5rem 0;
    color:var(--ui-soft);font-size:.81rem;line-height:1.35}
  .split-card-summary>b{font-weight:550;color:var(--ui-soft);font-size:inherit}
  .split-card-summary dl,.split-card-summary dl>div{display:flex;flex-wrap:wrap;column-gap:.22rem;margin:0}
  .split-card-summary dl{column-gap:1.05rem;row-gap:.1rem}
  .split-card-summary dt{font-weight:500}.split-card-summary dd{margin:0;color:var(--ui-ink);font-weight:650}
  @media(max-width:560px){
    .split-readings{border-spacing:.22rem 0}
    .column-id{flex-direction:column;gap:.24rem;font-size:var(--studio-label)}
    .split-card-summary{font-size:var(--studio-label);margin:.4rem .23rem 0}
    .split-card-summary dl{column-gap:.72rem}
    .split-readings td small{font-size:var(--studio-label)}
  }
  @media(max-width:350px){.split .split-readings td{padding-inline:.07rem}.split-readings .split-title{font-size:.86rem}}
  span,small{font-size:.875rem;color:var(--muted)}
  small{line-height:1.45}
</style>
