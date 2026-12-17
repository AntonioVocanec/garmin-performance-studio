<script lang="ts">
  import ComparisonContext from './ComparisonContext.svelte';
  import {analytics,numberText as fmt} from '../lib/analyticsApi';
  import {pace,dateText} from '../lib/runPerformance';
  import {difference,measures,splitReasons,type SplitReason} from '../lib/runEconomy';

  type Run={id:string;date:string;name:string;type:string};
  const extra=['power','cadence','strideLength','groundContactTime','ascent'] as const;
  type Point={pace:number|null;pulse:number|null} & Partial<Record<typeof extra[number],number|null>>;
  type Lap=Point & {kind:string;startMeters:number;endMeters:number;seconds:number};
  type Key={activityId:string;day:string};
  type Review=Key & {actual:Lap[];sourceStatus:string};
  type Km={km:number;first:Point|null;second:Point|null;comparable:boolean;reason?:SplitReason};
  type Duel={first:Key;second:Key;km:Km[]};
  let {runs}:{runs:Run[]}=$props();
  let dynamics=$state(false);
  let index=$state(1), mode=$state<'laps'|'km'>('laps'), lapRetry=$state(0), duelRetry=$state(0);
  const a=$derived(runs[0]), b=$derived(runs[index]);
  let laps=$state.raw<(Lap[]|null)[]>([]);
  let duel=$state.raw<Duel|null>(null);
  const km=$derived(duel?.km??[]);
  let loadingLaps=$state(true),loadingDuel=$state(true);
  const loading=$derived(mode==='laps'?loadingLaps:loadingDuel);
  const outdoor=$derived([a,b].every(r=>['running','trail_running','track_running'].includes(r.type)));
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
    if(!outdoor && mode!=='km'){duel=null;loadingDuel=false;return}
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
  const aligned=$derived(!!laps[0]?.length && laps[0].length===laps[1]?.length &&
    laps[0].every((l,i)=>l.kind===laps[1]?.[i]?.kind));
  function work(rows:Lap[]|null){
    const parts=rows?.filter(l=>['active','fast','steady','progression'].includes(l.kind));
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
{#snippet delta(x:Point,y:Point)}
  <small>A − B · {difference('pace',x.pace==null||y.pace==null?null:x.pace-y.pace)} · {difference('pulse',x.pulse==null||y.pulse==null?null:x.pulse-y.pulse)}</small>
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
  <div class="pair names">
    {#each [a,b] as r,i}
      <div><b>{i?'B':'A'} · {dateText(r.date)}</b><span>{r.name}</span></div>
    {/each}
  </div>
  <div class="pair tabs">
    <button class="btn" aria-pressed={mode==='laps'} onclick={()=>mode='laps'}>Dionice</button>
    <button class="btn" aria-pressed={mode==='km'} onclick={()=>mode='km'}>Kilometri</button>
  </div>
  {#if loading}<p role="status">Učitavam dionice…</p>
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
      <p class="quiet">Garminove dionice po redoslijedu. Razlika tempa ispod nule znači da je A brži. Duljine se mogu razlikovati.</p>
      {#each laps[0] as x,i}
        {@const y=laps[1][i]}
        <div class="split">
          <b>{i+1} · {roles[x.kind]??x.kind}</b>
          <div class="pair"><div>{@render lap(x)}</div><div>{@render lap(y)}</div></div>
          {@render delta(x,y)}
        </div>
      {/each}
    {:else}
      {#if laps[0]&&laps[1]}<p>Strukture se razlikuju. Dionice su prikazane zasebno.</p>{/if}
      {#each laps as rows,i}
        {#if rows}
          <h4>{i?'B':'A'} · {dateText(runs[i?index:0].date)}</h4>
          {#each rows as l,j}<div class="split"><b>{j+1} · {roles[l.kind]??l.kind}</b>{@render lap(l)}</div>{/each}
        {/if}
      {/each}
    {/if}
  {:else}
    <p class="quiet">Puni kilometri od starta. Negativna razlika tempa znači da je A brži. Isti kilometar može obuhvaćati različite faze treninga.</p>
    {#if km.length}
      <label><input type="checkbox" bind:checked={dynamics}/> Dinamika, snaga i uspon</label>
    {/if}
    {#if differentTasks}
      <p class="quiet">{splitReasons.task} Prikazane su vrijednosti bez izračuna razlike po kilometru.</p>
    {/if}
    {#each km as row}
      <div class="split">
        <b>{row.km}. km</b>
        <div class="pair"><div>{@render values(row.first)}</div><div>{@render values(row.second)}</div></div>
        {#if dynamics}
          {#each extra as metric}
            {#if row.first?.[metric]!=null || row.second?.[metric]!=null}
              <small>{measures[metric][0]} · {measures[metric][1]}</small>
              <div class="pair"><span>{fmt(row.first?.[metric],2)}</span><span>{fmt(row.second?.[metric],2)}</span></div>
            {/if}
          {/each}
        {/if}
        {#if row.first&&row.second&&row.comparable}
          {@render delta(row.first,row.second)}
        {:else if !row.first||!row.second}<small>Nema obaju punih zapisa.</small>
        {:else if row.reason && !differentTasks}<small>{splitReasons[row.reason]}</small>{/if}
      </div>
    {:else}<p>Nema potvrđenih kilometarskih zapisa za ovaj par.</p>{/each}
  {/if}
  {#if !loading && (mode==='km'?!km.length:laps.some(r=>!r))}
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
  .pair>div:first-child b,.pair>div:first-child strong{color:var(--cyan)}
  .pair>div:last-child b,.pair>div:last-child strong{color:#c3abff}
  .tabs,.names,.totals{margin:.8rem 0}
  .tabs button{min-width:0;padding:8px 4px;min-height:44px}
  button[aria-pressed=true]{color:var(--mint);border-color:var(--mint);background:#123335}
  select{display:block;width:100%;margin-top:6px;min-height:44px}
  .split{padding:.75rem 0;border-top:1px solid var(--line);gap:.45rem}
  span,small{font-size:.875rem;color:var(--muted)}
  small{line-height:1.45}
</style>
