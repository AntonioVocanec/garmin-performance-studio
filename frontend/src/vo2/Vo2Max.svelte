<script lang="ts">
  import Terrain from './Terrain.svelte';
  import { tick, untrack } from 'svelte';
  import {dashboardSnapshot} from '../lib/analyticsApi';
  import {peekChartArchive} from '../training/chartDayArchive.js';
  import Ratings from './Ratings.svelte';
  import {actualRating, classify, neutral, profileBand, type ReferenceKind} from './ratings';
  import {loadDeviceReference} from './deviceReference';
  import {getReference,updateReference,type SharedState,type ReferenceInput} from './sharedReference';
  import {createChartDayActivities} from '../training/chartDayActivities.js';
  import { zagrebToday } from '../lib/api';
  import { cachedEconomyRest, rememberEconomyRest, type RestEvidence } from '../economy/restTrend';
  import { confirmedRestBridge } from './restBridges';
  import { summarize, clipRangeEntry, number, label, headline, ageLabel, type Snapshot } from './series';

  let {snapshot,status='ready',retry}: {
    snapshot: Snapshot, status?: 'ready'|'loading'|'error', retry?: ()=>void
  } = $props();
  let length = $state(7);
  $effect(()=>{if(status==='ready' && length===365 && !snapshot.yearArchiveAvailable)length=7;});
  // Same scoped dashboard publication the parent tool already consumes. No identity fetch or local storage.
  let profile=$state.raw<unknown>(null);
  $effect(()=>{
    const anchor=snapshot.windowEnd;
    function consume(payload:unknown){
      const p=payload as {ok?:boolean,date?:string,normalized?:{vo2RatingProfile?:unknown}}|null;
      profile=p?.ok===true&&p.date===anchor?p.normalized?.vo2RatingProfile??null:null;
    }
    consume(dashboardSnapshot);
    const update=(e:Event)=>consume((e as CustomEvent).detail);
    window.addEventListener('analytics:dashboard',update);
    return ()=>window.removeEventListener('analytics:dashboard',update);
  });
  let proof = $state.raw<RestEvidence|null>(null);
  $effect(()=>{
    const day=snapshot.windowEnd;
    proof=cachedEconomyRest(day)??rememberEconomyRest(peekChartArchive(day),day)??null;
    // The existing archive request can finish after the user has entered VO2.
    // These bridges never start a request or cache activity rows themselves.
    const published=(event:Event)=>{
      const detail=(event as CustomEvent<{day?:string; log?:unknown}>).detail;
      if(detail?.day===day)proof=detail.log ? cachedEconomyRest(day)??null : null;
    };
    window.addEventListener('training:timeline-archive',published);
    return ()=>window.removeEventListener('training:timeline-archive',published);
  });
  let picked = $state<string | null>(null);
  let table = $state(false);
  let slider = $state<HTMLInputElement>();
  let all = $derived(summarize(snapshot,90));
  let week = $derived(summarize(snapshot,7));
  let s = $derived(length===90 ? all : length===7 ? week : summarize(snapshot,length));
  let head = $derived(length===365?s:all);
  let current = $derived(s.chartDays.find(d=>d.date===picked) ?? s.last ?? s.days[length-1]);
  async function showDay(date:string) {
    table=false;
    choose(date);
    await tick();
    slider?.focus();
  }
  let host=$state<HTMLElement>();
  let explicit=$state<{anchor:string,day:string}|null>(null);
  function choose(date:string){ picked=date; explicit={anchor:snapshot.windowEnd,day:date}; }
  $effect(()=>{
    const el=host;
    if(!el)return;
    const picker=createChartDayActivities(el,{mode:'running'});
    return $effect.root(()=>{
      $effect(()=>{
        const sel=explicit, anchor=snapshot.windowEnd;
        if(!table && status==='ready' && sel?.anchor===anchor && current.date===sel.day && current.value!==null){
          const day=current.date;
          untrack(()=>{void picker.select({anchor,day,measured:true}).then(()=>{
            if(snapshot.windowEnd===anchor&&explicit?.day===day){
              const evidence=rememberEconomyRest(peekChartArchive(anchor),anchor);
              if(evidence)proof=evidence;
            }
          })});
        }else untrack(()=>picker.reset());
      });
      return ()=>picker.destroy();
    });
  });
  let oldDeviceReference=$state.raw<ReferenceKind|null>(null);
  let shared=$state.raw<SharedState|null>(null);
  let unified=$state.raw<unknown>(null),unifiedConfigured=$state(false);
  $effect(()=>{
    const day=snapshot.windowEnd;
    const controller=new AbortController();let generation=0;
    const read=async()=>{
      const token=++generation;
      try{const response=await fetch('/api/analytics/user-profile/reference?date='+encodeURIComponent(day),{cache:'no-store',signal:controller.signal});
        if(!response.ok)throw Error('Profil');const data=await response.json();
        if(!controller.signal.aborted&&token===generation){unified=data.profile??null;unifiedConfigured=data.configured===true;}
      }catch{if(!controller.signal.aborted&&token===generation){unified=null;unifiedConfigured=false;}}
    };
    unified=null;unifiedConfigured=false;void read();
    const revalidate=()=>{if(document.querySelector('main.shell')?.getAttribute('data-active-view')==='performance')void read();};
    window.addEventListener('dashboard:navigation',revalidate);window.addEventListener('studio:profile-changed',revalidate);
    window.addEventListener('focus',revalidate);
    return()=>{controller.abort();window.removeEventListener('dashboard:navigation',revalidate);window.removeEventListener('studio:profile-changed',revalidate);window.removeEventListener('focus',revalidate);};
  });

  let sharedStatus=$state<'loading'|'ready'|'error'>('loading');
  let sharedSaving=$state(false);
  let refreshStarted=0;
  let readGeneration=0;
  let readAbort:AbortController|undefined;
  async function refreshReference(force=false){
    if(sharedSaving || !force && (readAbort || Date.now()-refreshStarted<1500))return;
    if(force)readAbort?.abort();
    const g=++readGeneration, controller=new AbortController();
    readAbort=controller;
    refreshStarted=Date.now();
    try {
      const loaded=await getReference(controller.signal);
      if(g===readGeneration){shared=loaded;sharedStatus='ready';}
    } catch {if(g===readGeneration&&!controller.signal.aborted)sharedStatus='error';}
    finally {if(g===readGeneration)readAbort=undefined;}
  }
  $effect(()=>{
    oldDeviceReference=loadDeviceReference();
    untrack(()=>{void refreshReference(true);});
    const onVisible=()=>{if(document.visibilityState==='visible')void refreshReference();};
    const panel=document.querySelector('#vo2-max-panel');
    window.addEventListener('focus',onVisible);
    document.addEventListener('visibilitychange',onVisible);
    panel?.addEventListener('toggle',onVisible);
    return ()=>{
      readGeneration++;readAbort?.abort();readAbort=undefined;
      window.removeEventListener('focus',onVisible);
      document.removeEventListener('visibilitychange',onVisible);
      panel?.removeEventListener('toggle',onVisible);
    };
  });
  const currentDashboard=$derived(snapshot.windowEnd===zagrebToday());
  const referenceDay=$derived(head.last?.date??snapshot.windowEnd);
  const garminReference=$derived(profileBand(profile,referenceDay));
  const manualReference=$derived(profileBand(unified,referenceDay));
  const resultReference=$derived(unifiedConfigured?manualReference:garminReference??(currentDashboard&&referenceDay===snapshot.windowEnd?shared?.reference??null:null));
  const ratingSource=$derived(manualReference?'shared':!unifiedConfigured&&garminReference?'garmin':resultReference?'shared':null);
  const chartRating=$derived(classify(head.last?.value,resultReference?.sex,resultReference?.band));
  async function saveSharedReference(choice:ReferenceInput|null):Promise<'saved'|'conflict'|'error'>{
    const revision=shared?.revision;
    if(!revision || sharedStatus!=='ready' || sharedSaving || choice&&snapshot.windowEnd!==zagrebToday())return 'error';
    ++readGeneration;readAbort?.abort();readAbort=undefined;
    sharedSaving=true;
    try {
      const result=await updateReference(revision,choice);
      shared=result.state;sharedStatus='ready';refreshStarted=Date.now();
      return result.conflict?'conflict':'saved';
    } catch {sharedStatus='error';return 'error';}
    finally {sharedSaving=false;}
  }
  const chartTone=$derived(chartRating?.tone??neutral);
  const entry=$derived(clipRangeEntry(snapshot,s.first,length));
  const selectedRating=$derived(unifiedConfigured?actualRating(unified,current.date,current.value):actualRating(profile,current.date,current.value));
  const stroke=$derived(selectedRating?.tone??neutral);
  let prev = $derived(s.days[current.index-1]);
  let next = $derived(s.chartDays[current.index+1]);
  const lower=$derived(s.low ? Math.min(s.low.value,entry?.value??s.low.value) : 0);
  const upper=$derived(s.peak ? Math.max(s.peak.value,entry?.value??s.peak.value) : 0);
  let bottom = $derived(Math.floor(lower * 2 - 0.1) / 2);
  let span = $derived(Math.max(1, Math.ceil((upper - bottom + 0.05) * 2) / 2));
  let graphEnd=$derived(s.chartDays.length-1);
  function x(i:number) { return graphEnd>0?100*i/graphEnd:50; }
  function y(v:number) { return 100 - 100 * (v-bottom) / span; }
  let width = $state(600);
  let ticks = $derived(width < 450 ? 2 : 4);
  function range(n:number) { length = n; picked = null; explicit=null; }
  let edges=$derived.by(()=>{
    const out=[];
    const today=zagrebToday();
    for(let i=1;i<s.points.length;i++){
      const before=s.points[i-1],p=s.points[i], adjacent=p.index===before.index+1;
      const join=adjacent?'adjacent':confirmedRestBridge(s.days,before.index,p.index,snapshot.windowEnd,today,proof)?'confirmed-rest':'visual-gap';
      out.push({before,p,join});
    }
    return out;
  });
</script>

{#snippet ratingCard()}
  {#key snapshot.windowEnd}<Ratings value={head.last?.value??null} actualOwner={resultReference} rating={chartRating} source={ratingSource} sharedReference={manualReference??shared?.reference??null} {sharedStatus} {sharedSaving} {oldDeviceReference} allowSave={false} onSave={saveSharedReference} onRetry={()=>void refreshReference(true)}/>{/key}
{/snippet}

<section class="vo" aria-label="VO₂ Max za trčanje">
  {#if status==='loading'}
    <article role="status">Učitavam trkačke procjene…</article>
  {:else if status==='error'}
    <article role="alert">Garminove procjene trenutačno nisu dostupne.
      {#if retry}<button onclick={retry}>Pokušaj ponovno</button>{/if}
    </article>
  {:else}
  <div class="vo-head">
    <div class="vo-art"><Terrain/></div>
    <div class="vo-reading">
      <h2>VO₂ Max · Trčanje</h2>
      {#if head.last && head.age!==null}
        <div class="vo-value">{headline(head.last.value, snapshot.date===head.last.date ? snapshot.watchValue : null)} <small>ml/kg/min</small></div>
        Garmin · {label(head.last.date)} · {ageLabel(head.age)}
      {:else}Nema trkačke procjene u prikazanom razdoblju.{/if}
    </div>
    {#if s.delta!==null && s.first && s.last}
      <div class="vo-change">
        <small>Promjena · {length} dana</small>
        <div>{number(s.delta,true)} <small>ml/kg/min</small></div>
        <small>{label(s.first.date,true)} – {label(s.last.date,true)}</small>
      </div>
    {/if}
  </div>
  <div class="vo-tools">
    <div><h2>Povijest procjena</h2>{#if s.last}<small>{label(s.days[0].date)} – {label(s.last.date)}</small>{/if}</div>
    <div class="vo-switch" role="group" aria-label="Razdoblje">
      {#each [7,28,90,365] as n}
        <button disabled={n===365 && !snapshot.yearArchiveAvailable} aria-pressed={length===n} onclick={()=>range(n)}>{n} dana</button>
      {/each}
    </div>
  </div>
  {#if !snapshot.yearArchiveAvailable}<small class="vo-archive-note">Godisnja arhiva trkackih procjena nije dostupna.</small>{/if}
  {#if length===365 && snapshot.yearArchiveAvailable}<small class="vo-archive-note">{s.points.length}/365 dana s Garminovom procjenom za trcanje. Praznine ne znace nulu.</small>{/if}
  {#if s.first && s.last && s.peak && s.low}
    <section class="vo-layout" aria-label="Procjena i Garminovi razredi">
      <article aria-label="Procjena">
        <div class="vo-top">
          <div class="vo-legend"><i style:background={chartTone}></i> Procjena <span>ml/kg/min</span>
            {#if chartRating}<b class="vo-chart-grade" data-vo-chart-grade={chartRating.id} style:--vo-tone={chartTone}>{chartRating.label}</b>{/if}
          </div>
          <button onclick={()=>table=!table}>{table ? 'Prikaži graf' : 'Svi dani'}</button>
        </div>
        {#if table}
          <!-- svelte-ignore a11y_no_noninteractive_tabindex (Scrollable table needs keyboard access in Safari.) -->
          <div class="vo-scroll" tabindex="0" role="region" aria-label="Dnevni zapisi">
            <table><thead><tr><th>Datum</th><th>ml/kg/min</th></tr></thead>
              <tbody>{#each [...s.chartDays].reverse() as day}
                <tr><td><button onclick={()=>showDay(day.date)} aria-label={'Prikaži na grafu ' + label(day.date)}>{label(day.date)}</button></td>
                  <td>{day.value===null?'Bez zapisa':day.value.toLocaleString('hr-HR',{maximumFractionDigits:15})}</td></tr>
              {/each}</tbody>
            </table>
          </div>
        {:else}
          <div class="vo-plot" bind:clientWidth={width}>
            <div aria-hidden="true">
              {#each [0,1,2,3,4] as j}
                <div class="vo-line" style:top={j*25+'%'}><span>{number(bottom+span*(4-j)/4)}</span></div>
              {/each}
              {#each Array(Math.min(graphEnd,ticks)+1) as _,j}
                {@const day=s.chartDays[graphEnd>0?Math.round(j*graphEnd/Math.min(graphEnd,ticks)):0]}
                <span class="vo-tick" style:left={x(day.index)+'%'}>{label(day.date,true)}</span>
              {/each}
              <svg width="100%" height="100%" class="vo-data" style:--vo-tone={chartTone}>
                <svg viewBox="0 0 100 100" preserveAspectRatio="none" width="100%" height="100%" aria-hidden="true">
                  {#if entry}
                    <polygon data-vo-area="range-entry" fill={chartTone} fill-opacity={chartRating ? ".27" : ".15"}
                      points={'0,100 0,'+y(entry.value)+' '+x(s.first.index)+','+y(s.first.value)+' '+x(s.first.index)+',100'}/>
                  {/if}
                  {#each edges as edge}
                    <polygon data-vo-area={edge.join} fill={chartTone} fill-opacity={chartRating ? ".27" : ".15"}
                      points={x(edge.before.index)+',100 '+x(edge.before.index)+','+y(edge.before.value)+' '+x(edge.p.index)+','+y(edge.p.value)+' '+x(edge.p.index)+',100'}/>
                  {/each}
                </svg>
                {#if entry}
                  <line data-join="range-entry" x1="0%" y1={y(entry.value)+'%'} x2={x(s.first.index)+'%'} y2={y(s.first.value)+'%'}
                    stroke={chartTone} stroke-width="2.75" stroke-linecap="round"/>
                {/if}
                {#each edges as edge}
                  <line data-join={edge.join} x1={x(edge.before.index)+'%'} y1={y(edge.before.value)+'%'}
                    x2={x(edge.p.index)+'%'} y2={y(edge.p.value)+'%'} stroke={chartTone} stroke-width="2.75" stroke-linecap="round"/>
                {/each}
                {#each s.points as p}
                  <circle data-observed={p.date} cx={x(p.index)+'%'} cy={y(p.value)+'%'} r={length>=90?2.6:4}
                    fill={actualRating(profile,p.date,p.value)?.tone??neutral}/>
                {/each}
                <line x1={x(current.index)+'%'} x2={x(current.index)+'%'} y2="100%" stroke="#ffd19e"/>
                {#if current.value!==null}
                  <circle cx={x(current.index)+'%'} cy={y(current.value)+'%'} r="5.5" fill={stroke} stroke="#fff1d2" stroke-width="2"/>
                {/if}
              </svg>
            </div>
            <input type="range" min="0" max={graphEnd} bind:this={slider} value={current.index} aria-label="Odaberi dan na grafu"
              aria-valuetext={label(current.date)+' '+(current.value===null?'bez zapisa':number(current.value)+' ml/kg/min'+(selectedRating?', '+selectedRating.label:''))}
              oninput={e=>choose(s.days[e.currentTarget.valueAsNumber].date)} onclick={e=>choose(s.days[e.currentTarget.valueAsNumber].date)} onkeydown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();choose(current.date);}}}/>
          </div>
          <div class="vo-selector">
            <button aria-label="Prethodni dan na grafu" disabled={!prev} onclick={()=>choose(prev!.date)}>‹</button>
            <div aria-live="polite">{label(current.date)} <strong class="score-ink" style:--class-ink={selectedRating?.tone??undefined}>{current.value===null?'Bez zapisa':number(current.value)}</strong>{#if selectedRating}<small class="vo-point-rating">{selectedRating.label}</small>{/if}</div>
            <button aria-label="Sljedeći dan na grafu" disabled={!next} onclick={()=>choose(next!.date)}>›</button>
          </div>
          <div class="vo-day-activities" bind:this={host}></div>
          <div class="vo-hint">
            <small>Točka označava Garminov zapis. Crta spaja postojeće zapise, uključujući raniji zapis izvan razdoblja ako ga imamo. Dionica bez točke nije novo mjerenje.</small>
            <button onclick={()=>showDay(s.last!.date)}>Na zadnji zapis</button></div>
        {/if}
      </article>
      {@render ratingCard()}
    </section>
  {:else}
    <section class="vo-layout" aria-label="Procjena i Garminovi razredi"><article aria-label="Procjena">0/{length} dana s procjenom.
      {#if all.last}U ovom razdoblju nema zapisa. Zadnji dostupni zapis je izvan odabira.
        <button onclick={()=>range(90)}>Prikaži 90 dana</button>
      {:else}Nema dostupnih podataka za usporedbu.{/if}
    </article>{@render ratingCard()}</section>
  {/if}
  {/if}
  <details>
    <summary>Kako Garmin procjenjuje VO₂ Max?</summary>
    <p>VO₂ Max označava najveću količinu kisika koju tijelo može iskoristiti u minuti po kilogramu tjelesne mase. Sat procjenjuje tu vrijednost iz odnosa brzine i pulsa na pouzdanim dijelovima aktivnosti. Laboratorijski test izravno mjeri potrošnju kisika.</p>
    <p>Za trkačku procjenu važni su GPS na otvorenom, pouzdano očitanje pulsa, točna dob i maksimalni puls u profilu. Potrebno trajanje i intenzitet ovise o uređaju. Biciklističke procjene prate se odvojeno.</p>
    <p>Izvor u aplikaciji je dnevna povijest trkačkih procjena iz Garmin Connecta. Dnevni zapis ne potvrđuje novo mjerenje. Prosjek uključuje samo dane s podatkom. Promjena uspoređuje zadnji i prvi dostupni zapis prije zaokruživanja. Kod jednakih ekstrema prikazan je zadnji datum.</p>
    <p>Naslov prikazuje Garminovu cjelobrojnu procjenu kao na satu. Ako ona nedostaje, prikazuje se procjena na jednu decimalu. Graf, tablica i izračuni koriste precizniji zapis kad je dostupan. Starost se računa do odabranog datuma. Strelice pomiču odabir za jedan dan, čak i kad nema zapisa. Graf završava na zadnjem zapisu u odabranom razdoblju.</p>
    <p>Razlika krajnjih vrijednosti opisuje promjenu između zapisa. Rijetki zapisi i duge praznine ograničavaju zaključke o trendu. Running Economy opisuje potrošnju kisika po kilometru (ml/kg/km).</p>
    <small>Izvori · Garmin Support, Garmin VO2 Max Requirements · Firstbeat, Automated Fitness Level Estimation with Heart Rate and Speed Data (2017).</small>
  </details>
</section>
<style>
  .vo{min-width:0;container-type:inline-size;color:var(--text,var(--ui-ink));font:15px/1.5 var(--studio-font);font-variant-numeric:tabular-nums;color-scheme:var(--ui-scheme);overflow-wrap:anywhere}
  .vo *{box-sizing:border-box}
  .vo-tools,.vo-top,.vo-legend,.vo-selector,.vo-hint{display:flex;align-items:center;justify-content:space-between;gap:var(--studio-ui-space-tight,10px)}
  small,.vo-legend span{font-size:13px;color:var(--ps-muted,var(--ui-soft));font-weight:450;letter-spacing:0}
  .vo-head,.vo-layout,details{background:var(--ps-card,var(--ui-panel));border:1px solid var(--ps-line,var(--ui-edge));border-radius:var(--studio-ui-radius-card,14px);padding:18px;min-width:0}
  .vo-head{position:relative;overflow:hidden;background:var(--ui-panel);display:flex;gap:5%;align-items:center}
  .vo-art{position:absolute;inset:0 0 0 auto;width:46%;mask-image:linear-gradient(to right,transparent,#000 66%)}
  .vo-reading,.vo-change{position:relative;font-size:14px;color:var(--ui-ink)}
  .vo-change div{font-weight:660;font-size:var(--studio-number);color:var(--ps-mint,var(--ui-teal))}
  h2{margin:0;font:inherit;font-size:var(--studio-lead);font-weight:650;letter-spacing:-.3px}
  .vo-value{font-size:var(--studio-score);font-weight:650;letter-spacing:-1px;line-height:1.28;color:var(--ui-ink)}
  .vo-value small{font-size:15px;color:var(--ui-teal)}
  .vo-tools{margin:18px 0 12px}
  button,summary{cursor:pointer;font:inherit;font-weight:620}
  button{border:1px solid var(--ui-edge);color:var(--ui-teal);background:transparent;border-radius:var(--studio-ui-radius-card,14px);min-height:var(--studio-ui-touch,44px);padding:0 12px;font-size:14px}
  button:hover:enabled{background:var(--ui-edge)}button:disabled{opacity:.42;cursor:default}
  .vo-switch{display:flex;background:var(--ui-panel);border-radius:14px;padding:4px}
  .vo-switch button{border:0;flex:1;white-space:nowrap}
  .vo-switch button[aria-pressed=true]{background:var(--ps-mint,var(--ui-teal));color:var(--ui-bg)}
  .vo-layout>article{min-width:0}
  @container(min-width:880px){
    .vo-layout{display:grid;grid-template-columns:minmax(0,1fr) clamp(320px,35cqw,344px);align-items:start;gap:var(--studio-ui-space-5,20px)}
    .vo-layout > :global(.vo-ratings){border-top:0;border-inline-start:1px solid var(--ps-line,var(--ui-edge));
      margin-top:0;padding:0 0 0 16px}
    .vo-layout .vo-legend{align-self:flex-start}
    .vo-layout .vo-plot{height:clamp(210px,22cqw,250px)}
  }
  .vo-legend{font-weight:600;gap:var(--studio-ui-space-2,8px);flex-wrap:wrap;justify-content:flex-start}
  .vo-plot span{white-space:nowrap}
  i{background:var(--ui-teal);width:10px;height:10px;border-radius:50%}
  .vo-plot{position:relative;height:184px;margin:26px 20px 46px 52px;font-size:var(--studio-label);color:var(--ui-soft)}
  .vo-line{position:absolute;width:100%;border-top:1px solid var(--ui-edge)}
  .vo-line span{position:absolute;right:calc(100% + 10px);transform:translateY(-50%)}
  .vo-tick{position:absolute;top:calc(100% + 9px);transform:translateX(-50%)}
  .vo-chart-grade{font-size:.84rem;color:light-dark(color-mix(in srgb,var(--vo-tone) 43%,#060805),var(--vo-tone));border:1px solid color-mix(in srgb,var(--vo-tone) 50%,transparent);border-radius:var(--studio-ui-radius-round);padding:2px 8px}
  .vo-data{position:absolute;overflow:visible}
  .vo-data line[data-join]{stroke:var(--vo-tone)}
  .vo-data polygon[data-vo-area]{fill:var(--vo-tone)}
  input{position:absolute;inset:-8px;width:calc(100% + 16px);height:calc(100% + 16px);margin:0;opacity:0;cursor:crosshair}
  .vo :focus-visible,.vo-plot:focus-within{outline:3px solid var(--ui-yellow);outline-offset:4px}
  .vo-selector{background:var(--ui-raised);border-radius:var(--studio-ui-radius-card,14px);text-align:center;margin-bottom:10px}
  .vo-selector button{font-size:var(--studio-number);min-width:46px}
  .vo-point-rating{margin-inline-start:6px}
  strong{color:var(--ui-yellow);margin-left:10px}
  .vo-hint button{white-space:nowrap}
  .vo-scroll button{color:var(--ui-blue);padding:0 4px;border:0;text-decoration:underline}
  .vo-scroll table{min-width:0;display:table;white-space:normal}
  .vo-scroll td,.vo-scroll th{white-space:normal;padding:5px}
  .vo input{padding:0;border:0;max-width:none;min-width:0;touch-action:pan-y}
  .vo .vo-data{max-width:none}

  .vo-scroll{overflow:auto;height:330px;margin-top:12px}
  table{width:100%;text-align:left;border-collapse:collapse}
  td,th{padding:9px;border-bottom:1px solid var(--ui-edge)}
  th{position:sticky;top:0;background:var(--ui-raised)}
  td:last-child,th:last-child{text-align:right}
  details{margin-top:16px;padding:0 24px}summary{padding:19px 0}
  details[open]{padding-bottom:20px}p{margin:0 0 14px;color:var(--ui-soft);max-width:80ch}
  @container(max-width:790px){
    .vo-art{width:33%}
  }
  @container(max-width:650px){
    .vo-tools{align-items:stretch;flex-direction:column;margin:14px 0 10px}
    .vo-head,.vo-layout,details{padding:14px;border-radius:var(--studio-ui-radius-card,14px)}
    .vo-head{align-items:start;gap:var(--studio-ui-space-2,8px);flex-direction:column}
    .vo-art{width:48%;opacity:.4}
    .vo-change{display:flex;flex-wrap:wrap;gap:2px 8px;align-items:center}
    .vo-change div{font-size:var(--studio-control)}
    .vo-reading{font-size:13px}
    .vo-plot{height:160px;margin-left:44px}
    .vo-selector{font-size:13px;gap:3px}.vo-selector strong{display:block;margin:0}
    .vo-legend{gap:4px}.vo-legend span{width:100%}.vo-top button{white-space:nowrap}
    details{padding-block:0}.vo-switch button{padding:0 3px}
    .vo-hint{flex-wrap:wrap}
  }
  @container(max-width:360px){
    .vo-art{display:none}
    .vo-switch button,.vo-scroll button,.vo-scroll table{font-size:13px}
    .vo-switch{flex-wrap:wrap}
  }
</style>
