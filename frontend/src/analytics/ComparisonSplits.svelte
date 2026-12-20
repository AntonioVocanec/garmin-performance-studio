<script lang="ts">
  import ComparisonContext from './ComparisonContext.svelte';
  import {analytics,numberText as fmt} from '../lib/analyticsApi';
  import {pace,dateText} from '../lib/runPerformance';
  import {measures,splitReasons,type SplitReason} from '../lib/runEconomy';
  import {differentRunDistance,isWorkingLap,pairedWork,type WorkingLap} from '../lib/splitDelta';
  import PairDelta from './PairDelta.svelte';

  type Run={id:string;date:string;name:string;type:string;distanceMeters?:number|null};
  const extra=['power','cadence','strideLength','groundContactTime','ascent'] as const;
  type Point={pace:number|null;pulse:number|null} & Partial<Record<typeof extra[number],number|null>>;
  type Lap=Point & WorkingLap;
  type Key={activityId:string;day:string};
  type Review=Key & {actual:Lap[];sourceStatus:string};
  type Km={km:number;first:Point|null;second:Point|null;comparable:boolean;reason?:SplitReason};
  type Duel={first:Key;second:Key;km:Km[]};
  let {runs}:{runs:Run[]}=$props();
  let dynamics=$state(false);
  let index=$state(1), selectedMode=$state<{pair:string;mode:'laps'|'km'}>(), lapRetry=$state(0), duelRetry=$state(0);
  const a=$derived(runs[0]), b=$derived(runs[index]);
  let laps=$state.raw<(Lap[]|null)[]>([]);
  let duel=$state.raw<Duel|null>(null);
  const km=$derived(duel?.km??[]);
  let loadingLaps=$state(true),loadingDuel=$state(true);
  const outdoor=$derived([a,b].every(r=>['running','trail_running','track_running'].includes(r.type)));
  const pair=$derived(a.date+'/'+a.id+'|'+b.date+'/'+b.id);
  const mode=$derived(selectedMode?.pair===pair?selectedMode.mode:outdoor?'km':'summary');
  const loading=$derived(mode==='laps'?loadingLaps:mode==='km'&&loadingDuel);
  const setMode=(mode:'laps'|'km')=>{selectedMode={pair,mode};};
  const missing=$derived(duel ? [
    {label:'A',run:a,available:km.some(row=>row.first!=null&&Object.values(row.first).some(v=>typeof v==='number'&&Number.isFinite(v)))},
    {label:'B',run:b,available:km.some(row=>row.second!=null&&Object.values(row.second).some(v=>typeof v==='number'&&Number.isFinite(v)))},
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
    if(mode!=='laps'){laps=[];loadingLaps=false;return;}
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

{#snippet values(p:Point|null)}
  {#if p}
    <strong>{p.pace==null?'—':pace(p.pace)+'/km'}</strong>
    <span>{p.pulse==null?'—':fmt(p.pulse,0)+' bpm'}</span>
  {:else}—{/if}
{/snippet}
{#snippet lap(l:Lap)}
  <span>{fmt(length(l),0)} m · {clock(l.seconds)}</span>
  {@render values(l)}
{/snippet}
{#snippet legend()}
  <div class="pair names" role="group" aria-label="Trčanja u usporedbi">
    {#each [a,b] as run,i}
      <div class="legend-side">
        <b class="series-id" data-series={i?'B':'A'}>{i?'B':'A'}</b>
        <div class="legend-title"><time datetime={run.date}>{dateText(run.date)}</time><span>{run.name}</span></div>
      </div>
    {/each}
  </div>
{/snippet}
{#snippet reading(p:Point|null,side:'A'|'B')}
  <div class="split-reading"><b class="series-id" data-series={side}>{side}</b><div>{@render values(p)}</div></div>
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
  <div class="pair tabs">
    <button class="btn" aria-pressed={mode==='laps'} onclick={()=>setMode('laps')}>Dionice</button>
    <button class="btn" aria-pressed={mode==='km'} disabled={!outdoor} onclick={()=>setMode('km')}>Kilometri</button>
  </div>
  {#if mode!=='km'}{@render legend()}{/if}
  {#if mode==='summary'}
    <p class="quiet">Prikazan je lokalni sažetak. Dionice se učitavaju samo ako ih odabereš.</p>
  {:else if loading}<p role="status">{mode==='km'?'Učitavam spremljene kilometre…':'Učitavam dionice…'}</p>
  {:else if mode==='laps'}
    <div class="pair totals">
      {#each laps as rows,i}
        {@const total=work(rows)}
        <div>
          {#if total}
            <b>Radne dionice · {total.count}</b>
            <span>{fmt(total.meters/1000,2)} km · {clock(total.seconds)}</span>
            <strong>{total.pace==null?'—':pace(total.pace)+'/km'}</strong>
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
        <div class="split">
          <b>{i+1} · {roles[x.kind]??x.kind}</b>
          <div class="pair"><div>{@render lap(x)}</div><div>{@render lap(y)}</div></div>
          {#if workMatch==='paired'&&isWorkingLap(x)}<PairDelta first={x} second={y}/>{/if}
        </div>
      {/each}
    {:else}
      {#if laps[0]&&laps[1]}<p>Strukture se razlikuju. Dionice su prikazane zasebno.</p>{/if}
      {#each laps as rows,i}
        {#if rows}
          <h4><b class="series-id" data-series={i?'B':'A'}>{i?'B':'A'}</b> {runs[i?index:0].name}</h4>
          {#each rows as l,j}<div class="split"><b>{j+1} · {roles[l.kind]??l.kind}</b>{@render lap(l)}</div>{/each}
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
    {#if km.length}
      <label><input type="checkbox" bind:checked={dynamics}/> Dinamika, snaga i uspon</label>
    {/if}
    {#if differentTasks}
      <p class="quiet task-note">Različiti treninzi: iz ovih očitanja ne zaključuj o pulsu pri sličnom tempu.</p>
    {/if}
    {@render legend()}
    {#each km as row}
      <div class="split">
        <b>{row.km}. km</b>
        <div class="pair readings">{@render reading(row.first,'A')}{@render reading(row.second,'B')}</div>
        {#if dynamics}
          {#each extra as metric}
            {#if row.first?.[metric]!=null || row.second?.[metric]!=null}
              <small>{measures[metric][0]} · {measures[metric][1]}</small>
              <div class="pair"><span>{fmt(row.first?.[metric],2)}</span><span>{fmt(row.second?.[metric],2)}</span></div>
            {/if}
          {/each}
        {/if}
        {#if row.first&&row.second}
          <PairDelta first={row.first} second={row.second} pulseFlag={row.reason==='sensor'}/>
          {#if row.reason==='tempo'}
            <small class="confidence-note">Razlika tempa prelazi prag od 6 s/km za usporedbu pulsa pri sličnom tempu.</small>
          {:else if row.reason && !differentTasks && !['pace','pulse'].includes(row.reason)}
            <small class="confidence-note">{splitReasons[row.reason]}</small>
          {/if}
        {:else}<small>Nema obaju punih zapisa.</small>{/if}
      </div>
    {:else}<p>Nema potvrđenih kilometarskih zapisa za ovaj par.</p>{/each}
  {/if}
  {#if !loading && (mode==='km'?!duel:mode==='laps'&&laps.some(r=>!r))}
    <button class="btn" onclick={()=>mode==='km'?duelRetry++:lapRetry++}>Pokušaj ponovno</button>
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
  .pair>div,.split{display:grid;gap:.22rem;align-content:start}
  .series-id{display:inline-grid;place-items:center;min-width:1.55em;height:1.55em;border-radius:.42em;font-size:.82rem;font-weight:750;line-height:1;font-variant-numeric:normal}
  .series-id[data-series="A"]{color:var(--cyan);background:rgba(105,215,239,.1)}
  .series-id[data-series="B"]{color:#c3abff;background:rgba(195,171,255,.1)}
  .pair.names{margin:.5rem 0 0;padding:.6rem 0;border-top:1px solid var(--line);align-items:start}
  .names .legend-side,.readings .split-reading{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:baseline;gap:.45rem}
  .legend-title,.split-reading>div{display:grid;gap:.15rem;min-width:0}
  .legend-title time{font-weight:650;font-size:.92rem;color:var(--text);line-height:1.25}
  .legend-title span{font-size:.77rem;line-height:1.25}
  .split-reading strong{color:var(--text)}
  .task-note{margin:.6rem 0 .25rem;padding-left:.6rem;border-left:2px solid var(--line)}
  @media(max-width:370px){.pair{column-gap:.45rem}.names .legend-side,.readings .split-reading{gap:.3rem}}
  .tabs,.totals{margin:.8rem 0}
  .tabs button{min-width:0;padding:8px 4px;min-height:44px}
  button[aria-pressed=true]{color:var(--mint);border-color:var(--mint);background:#123335}
  select{display:block;width:100%;margin-top:6px;min-height:44px}
  .split-help{margin:.35rem 0 .5rem;font-size:.84rem;color:var(--muted)}
  .split-help summary{cursor:pointer;min-height:44px;align-content:center}
  .split-help p{margin:.15rem 0 .5rem}
  .splits .split{grid-template-columns:minmax(0,1fr);padding:.75rem 0;border-top:1px solid var(--line);gap:.45rem}
  span,small{font-size:.875rem;color:var(--muted)}
  small{line-height:1.45}
</style>
