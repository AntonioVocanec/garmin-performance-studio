<script lang="ts">
 import {tick,untrack} from 'svelte';
 import {analytics,numberText as fmt} from '../lib/analyticsApi';
 import {shortDay} from '../lib/trainingFuel';
 import {recordAttempt,recordJourney,type JourneySample} from '../lib/runProgression';
 import {distance,roles,reasons,names,extent,value,delta,type Journey,type Step,type Key,type IntervalOptions} from '../lib/runProgression';
 import {band,labels} from '../lib/runBaseline';
 import RunJourneyChart from './RunJourneyChart.svelte';
 let {reviewNames,id,day,total,intent,refresh,inspect}:{
   reviewNames:(ids:string[])=>void;id:string;day:string;total:number;intent:string;refresh:number;
   inspect:(offset:number,length:number,options:IntervalOptions)=>void
 }=$props();
 const steps:Step[]=[1000,2000,5000,'plan'];
 const keys:Key[]=['pulse','pace','ascent','head'];
 let open=$state(false),summary=$state<HTMLElement>();
 let step=$state<Step>(untrack(()=>total>=10000?5000:1000));
 let days=$state<28|90>(90),batch=$state(0),repeat=$state(0),wind=$state(false);
 let matchRoles=$state(false),sameRoute=$state(false),profile=$state(false),unknown=$state(false);
 let metric=$state<Key>('pulse'),slot=$state(0);
 let early=$state.raw<Journey|null>(null);
 let loading=$state(false),failure=$state(false),report=$state.raw<Journey|null>(null);
 const current=$derived(report?(slot<0?report.finalQuarter:report.windows[slot]):undefined);
 const count=$derived(report?.cohort.length??0);
 const portion=$derived(current?Math.floor(current.endMeters)-Math.ceil(current.startMeters):0);
 const departure=$derived(metric==='pace'||metric==='pulse'?report?.firstDeparture[metric]:null);
 let options=$state(false);
 let continuing=$state(false);
 let stats=$state.raw<ReturnType<typeof recordJourney>|null>(null);
 let measurement=$state.raw<JourneySample|null>(null);
 let attempts=$state.raw<ReturnType<typeof recordAttempt>|null>(null);
 let accumulated=0;
 function elapsed(ms?:number|null){return ms==null?'—':ms+' ms'}
 function reload(n=0,keep=false){continuing=keep;batch=n;repeat++}
 function chooseStep(s:Step){step=s;slot=0;reload()}
 export function kilometers(){
   return report?.activityId===id&&report.day===day&&report.step===1000&&!failure&&!loading?report:null;
 }
 export async function showRange(key:'pace'|'pulse'){
   metric=key;
   if(!open||step!==1000||unknown||failure){open=true;unknown=false;chooseStep(1000)}
   await tick();
   summary?.focus({preventScroll:true});summary?.scrollIntoView({block:'start'});
 }
 export async function openPlan(){
   open=true;chooseStep('plan');await tick();
   summary?.focus({preventScroll:true});summary?.scrollIntoView({block:'start'});
 }
 $effect(()=>{
   if(!open)return;
   refresh;repeat;
   const ctrl=new AbortController();
   const requested={day,activityId:id,step:String(step),days:String(days),batch:String(batch),
    wind:String(wind),matchRoles:String(matchRoles),sameRoute:String(sameRoute),profile:String(profile),unknown:String(unknown)};
   const keep=continuing&&untrack(()=>!!report&&report.day===day&&report.activityId===id);
   const prior=keep?untrack(()=>measurement):null;
   const start=performance.now();
   const long=total>=10000;
   let settled=false;
   function finish(outcome:'error'|'cancel'|'missing'|'ok',limited=false,cached?:boolean){
     if(settled)return;
     settled=true;
     attempts=recordAttempt({ms:Math.round(performance.now()-start),outcome,long,limited,cached,initial:!keep});
   }
   let first=prior?.first;
   if(!keep){report=null;measurement=null;accumulated=0}
   loading=true;failure=false;early=null;
   const quick=new AbortController();
   // Only ask for a provisional view when the full trace batch is slow.
   const timer=setTimeout(async()=>{
     if(keep)return;
     try{
       const params=new URLSearchParams({...requested,wind:'false',preview:'true'});
       const part=await analytics<Journey>('/run-progression?'+params,quick.signal);
       if(quick.signal.aborted||!part.preview||part.day!==requested.day||part.activityId!==requested.activityId||
          String(part.step)!==requested.step||!part.windows?.length)return;
       early=part;
       await tick();
       if(!quick.signal.aborted)first=Math.round(performance.now()-start);
     }catch{/* The full request owns the error state. */}
   },650);
   function cancelPreview(){clearTimeout(timer);quick.abort()}
   void analytics<Journey>('/run-progression?'+new URLSearchParams({...requested,...(!keep&&total<10000&&!wind?{quick:'true'}:{})}),ctrl.signal).then(async result=>{
     if(ctrl.signal.aborted)return;
     if(!result.ok||result.day!==requested.day||result.activityId!==requested.activityId||
       String(result.step)!==requested.step||String(result.days)!==requested.days||
       String(result.section.batch)!==requested.batch||String(result.matchRoles)!==requested.matchRoles||
       String(result.wind)!==requested.wind||!result.windows?.length||
       result.cohort.some(r=>r.id===requested.activityId||r.date>=requested.day)||
       new Set(result.cohort.map(r=>r.date)).size!==result.cohort.length)throw Error();
     if(slot>=result.windows.length)slot=0;
     report=result;
     await tick();
     if(ctrl.signal.aborted)return;
     const duration=Math.round(performance.now()-start);
     accumulated+=duration;
     const info=result.section;
     const absent=result.windows.every(w=>w.current?.pulse==null&&w.current?.pace==null);
     finish(absent?'missing':'ok',!!info.limitedRuns,info.requestedRuns?false:info.reusedRuns?true:undefined);
     if(absent)return;
     const loaded=info.loadedRuns??info.measuredRuns;
     const sample:JourneySample={first:first??duration,graph:prior?.graph??accumulated,
       five:prior?.five??(loaded>=5?accumulated:undefined),
       all:prior?.all??(info.eligibleRuns>0&&loaded===info.eligibleRuns?accumulated:undefined),
       reused:info.reusedRuns??0,limited:!!prior?.limited||!!info.limitedRuns,loaded,eligible:info.eligibleRuns};
     measurement=sample;
     stats=recordJourney(sample,!!prior);
   }).catch(err=>{if(!ctrl.signal.aborted){failure=true;finish('error',err?.status===429)}})
    .finally(()=>{cancelPreview();if(!ctrl.signal.aborted)loading=false});
   return ()=>{finish('cancel');ctrl.abort();cancelPreview()};
 });
</script>
{#snippet attemptsSummary()}
 {#if attempts}
  <small>Posljednjih 40 zahtjeva · {attempts.long?'od 10 km':'ispod 10 km'} · ukupno {attempts.n} · bez rezultata {attempts.failed} · prekinuto {attempts.cancelled} · ograničeno {attempts.limited}</small>
  <small>Do zadnjeg neuspjeha {elapsed(attempts.last)} · prvi graf uz nove tragove {elapsed(attempts.fresh)} · samo iz memorije {elapsed(attempts.cached)} (medijani).</small>
 {/if}
{/snippet}
<details class="journey" bind:open>
 <summary bind:this={summary}>Tijek trčanja <span>Usporedi dionice kroz cijeli trening</span></summary>
 {#if open}
  <section aria-label="Tijek trčanja po dionicama" aria-busy={loading}>
   <div class="top">
    <div class="seg" role="group" aria-label="Podjela trčanja">
     {#each steps as s}
      <button aria-pressed={step===s} onclick={()=>chooseStep(s)}>{s==='plan'?'Po planu':s/1000+' km'}</button>
     {/each}
    </div>
    <select aria-label="Razdoblje za tijek trčanja" value={String(days)} onchange={e=>{days=Number(e.currentTarget.value) as 28|90;reload()}}>
     <option value="28">28 dana</option><option value="90">90 dana</option>
    </select>
   </div>
   <details class="filters" bind:open={options}>
    <summary>Uvjeti za odabir trčanja <span>{matchRoles?'Bez različitih blokova':'Po udaljenosti'}</span></summary>
    <div class="checks">
     <label><input type="checkbox" checked={matchRoles} onchange={e=>{matchRoles=e.currentTarget.checked;reload()}}/>Isključi različite blokove plana</label>
     <label><input type="checkbox" checked={sameRoute} onchange={e=>{sameRoute=e.currentTarget.checked;reload()}}/>Ista trasa svih dionica</label>
     <label><input type="checkbox" checked={profile} onchange={e=>{profile=e.currentTarget.checked;reload()}}/>Sličan profil svih dionica</label>
     <label><input type="checkbox" checked={unknown} onchange={e=>{unknown=e.currentTarget.checked;reload()}}/>Uključi nepotvrđenu namjenu</label>
    </div>
    <small>Svaku punu dionicu moraju pokrivati ista ranija trčanja. Ako blokovi nisu poznati, njihova podudarnost ostaje neprovjerena. Prikaz je opisni.</small>
   </details>
   {#if intent==='undecided'&&!unknown}
    <p class="notice">Namjena treninga nije potvrđena. Otvori „Namjena i plan treninga” ili uključi nepotvrđenu namjenu za orijentacijski pregled.</p>
   {/if}
   {#if loading}
    <p role="status">Učitavam zapise s Garmina i uspoređujem dionice…</p>
    {#if early}
     <div class="detail">
      <b>Prvi rezultati · odabrano trčanje</b>
      <small>Usporedba još traje. Dostupni raniji zapisi · {early.section.loadedRuns}/{early.section.eligibleRuns}</small>
      {#each early.windows.slice(0,4) as w}
       <div class="top"><span>{extent(w)}</span><b>{value('pace',w.current.pace)}</b><span>{value('pulse',w.current.pulse)}</span></div>
      {/each}
     </div>
    {/if}
   {/if}
   {#if failure}
    <p role="alert">{step==='plan'?'Ne mogu pouzdano odrediti granice plana. Provjeri upute ili odaberi podjelu po kilometrima.':'Dionice se nisu mogle učitati. Provjeri dostupnost zapisa.'}</p>
    {#if !report}{@render attemptsSummary()}{/if}
    <button class="btn" onclick={()=>reload(batch,!!report)}>Ponovi dohvat dionica</button>
   {/if}
   {#if report&&current}
    {@const info=report.section}
    <div class="statusline">
     <b>Zajednički datumi · {count}</b>
     <small>{#if info.eligibleRuns}Izmjereno {info.measuredRuns} od {info.eligibleRuns} treninga{:else}Nema odgovarajućih ranijih trčanja{/if}</small>
    </div>
    {#if info.limitedRuns}<small role="status">Garmin je privremeno ograničio dohvat · broj pogođenih tragova {info.limitedRuns}. Dostupni rezultati ostaju vidljivi.</small>{/if}
    <details class="speed">
     <summary>Učitavanje i dostupnost tragova</summary>
     {#if measurement&&stats}
      <small>Prvi prikaz {elapsed(measurement.first)} · prvi graf {elapsed(measurement.graph)} · pet tragova {elapsed(measurement.five)} · svi tragovi {elapsed(measurement.all)}</small>
      <small>Iz predmemorije tragova {measurement.reused} · zatraženo {info.requestedRuns??'—'} · dostupno {measurement.loaded}/{measurement.eligible}</small>
      <small>Medijani u ovoj kartici · broj mjerenja {stats.n} · ograničenja izvora {stats.limited}</small>
      <small>Prvi prikaz {elapsed(stats.first.ms)} · graf {elapsed(stats.graph.ms)} · pet tragova {elapsed(stats.five.ms)} ({stats.five.n}) · svi tragovi {elapsed(stats.all.ms)} ({stats.all.n})</small>
      <small>Vrijeme do prikaza uključuje dohvat i ažuriranje stranice. Za pet i sve tragove zbrajaju se uspješni zahtjevi bez čekanja na tvoj odabir. Crtica označava nedosegnutu fazu. Posljednjih 40 mjerenja čuva se samo do osvježavanja stranice.</small>
     {/if}
    {@render attemptsSummary()}
    {#if report.timing}<small>Priprema zapisa i uvjeta {report.timing.sourceMs} ms · izračun dionica {report.timing.calculationMs} ms</small>
     {#if report.timing.historyMs!=null}<small>Odabrani trag {report.timing.anchorMs} ms · raniji tragovi i planovi {report.timing.historyMs} ms · vrijeme na ruti {report.timing.weatherMs} ms</small>{/if}{/if}
    </details>
    {#if report.relevant?.length}<button class="btn" onclick={()=>reviewNames(report!.relevant!)}>Provjeri namjene za ovaj graf · {report.relevant.length}</button>{/if}
    {#if info.eligibleRuns>0}<progress aria-label="Obrađeni treninzi" value={info.loadedRuns} max={info.eligibleRuns}></progress>{/if}
    {#if info.pendingRuns||info.failedRuns}
     <small>Pregledano {(info.loadedRuns??info.measuredRuns)+info.failedRuns} od {info.eligibleRuns} · zajednički datumi {count}</small>
     <small>Privremena usporedba · preostalo {info.pendingRuns} · nedostupno {info.failedRuns}</small>
     <div class="actions">
      {#if info.nextBatch!=null}<button class="btn" disabled={loading} onclick={()=>reload(info.nextBatch!,true)}>Učitaj još trčanja</button>{/if}
      {#if info.retryBatch!=null}<button class="btn" disabled={loading} onclick={()=>reload(info.retryBatch!,true)}>Ponovi neuspjele dohvate</button>{/if}
     </div>
    {/if}
    {#if !count&&matchRoles&&report.excluded.some(r=>r.reason==='sectionRole')}
     <p>Trčanja se razlikuju po namjeni barem jednog bloka.</p>
     <button class="btn" onclick={()=>{matchRoles=false;reload()}}>Prikaži različite blokove uz upozorenje</button>
    {/if}
    {#if report.drift?.event}
     {@const d=report.drift}
     {@const e=report.drift.event}
     <div class="note">
      <b>{e.kind==='pulse'?'Porast pulsa':'Usporavanje'} · {e.start}. – {e.end}. km</b>
      <small>U odnosu na početak istog dijela. Slična promjena unutar jednog kilometra · {d.matches?.length??0}/{d.checked??0} ranijih datuma s potpunim zapisom.{info.partial?' Pregled još traje.':''}</small>
      {#if d.matches?.length}<small>{d.matches.map(x=>shortDay(x)).join(' · ')}</small>{/if}
      <small>U odnosu na početna dva kilometra bloka · uspon {fmt(e.ascent)} m/km{d.wind!=null?' · '+(Math.abs(d.wind)<.05?'vjetar je bio sličan':'vjetar je bio '+(d.wind>0?'nepovoljniji':'povoljniji')+' za '+fmt(Math.abs(d.wind))+' km/h'):'. Za vjetar odaberi pokazatelj i pokreni dohvat.'}</small>
      <button class="btn" onclick={()=>{metric=e.kind==='pulse'?'pulse':'pace';slot=e.start-1}}>Označi {e.start}. km</button>
     </div>
    {/if}
    <div class="seg" role="group" aria-label="Pokazatelj tijeka trčanja">
     {#each keys as key}
      <button aria-pressed={metric===key} onclick={()=>metric=key}>{names[key]}</button>
     {/each}
    </div>
    {#if metric==='head'&&!wind}
     <small>Za procjenu vjetra na dionicama Open-Meteo prima datume i područja zaokružena na 0,1°. GPS trag ostaje u Studiju.</small>
     <button class="btn" onclick={()=>{wind=true;reload()}}>Učitaj vjetar po dionicama</button>
    {:else}
     {#if metric==='head'}
      <small>Pozitivne vrijednosti znače vjetar u prsa, negativne u leđa. Procjena na temelju vremenskog modela.</small>
      {#if info.windNextBatch!=null}<button class="btn" disabled={loading} onclick={()=>reload(info.windNextBatch!,true)}>Učitaj još podataka o vjetru</button>{/if}
      {#if info.windRetryBatch!=null}<button class="btn" disabled={loading} onclick={()=>reload(info.windRetryBatch!,true)}>Ponovi dohvat vjetra</button>{/if}
     {/if}
     <RunJourneyChart windows={report.windows} {metric} selected={slot} choose={i=>slot=i}/>
     {#if metric==='pulse'||metric==='pace'}
      <div class="note">
       {#if departure!=null}
        <b>{metric==='pulse'?'Viši puls pri sličnom tempu':'Sporiji tempo pri sličnom pulsu'} od {distance(departure)} km</b>
        <small>Prve dvije uzastopne pune dionice koje prelaze prag odstupanja.</small>
        {#if report.windows.slice(report.windows.findIndex(w=>w.startMeters===departure)).slice(0,2).some(w=>w.roleConfirmed!==true)}
         <small>Namjena blokova nije svugdje potvrđena. Odstupanje može biti dio plana.</small>
        {/if}
       {:else if count<3||info.partial||unknown}
        Za izdvajanje prvog odstupanja potrebna su barem tri datuma, potvrđena namjena i dovršena usporedba.
       {:else}
        Nisu potvrđene dvije uzastopne pune dionice s {metric==='pulse'?'višim pulsom pri sličnom tempu':'usporavanjem pri sličnom pulsu'}.
       {/if}
      </div>
     {/if}
    {/if}
    <div class="detail">
     <div class="top">
      <strong>{slot<0?'Zadnja četvrtina':current.tail?'Završnica':roles[current.kind]??'Dionica'} · {extent(current)}</strong>
      <select aria-label="Odaberi dio tijeka trčanja" value={String(slot)} onchange={e=>slot=Number(e.currentTarget.value)}>
       {#each report.windows as window,i}<option value={String(i)}>{extent(window)}</option>{/each}
       <option value="-1">Zadnja četvrtina</option>
      </select>
     </div>
     {#if report.validation&&slot>=0&&!current.tail&&(metric==='pulse'||metric==='pace')}
      {@const b=band(current,metric)}
      {@const stats=report.validation[metric]}
      <div class="baseline">
       <b>Osobni raspon · {metric==='pulse'?'puls pri sličnom tempu':'tempo pri sličnom pulsu'}</b>
       {#if b}
        <p>{value(metric,b.low)} – {value(metric,b.high)} · {b.check.n} datuma</p>
        <small>{labels[b.check.state]} · prema medijanu odabranih dionica {delta(metric,b.check.delta)}. Bez po jednog datuma isti ishod ostaje u {b.check.consistent}/{b.check.n} provjera.</small>
       {:else}<p>Za ovaj kilometar nema tri dovoljno slična ranija datuma s mjerenjima.</p>{/if}
       <details>
        <summary>Povijesna provjera raspona</summary>
        {#if b}
         <small>Datumi · {b.dates.map(shortDay).join(' · ')}. Potvrđena namjena i uloga · {b.check.confirmed}. {b.check.changed.length?'Ishod se mijenja bez datuma '+b.check.changed.map(shortDay).join(' · ')+'.':''}</small>
         {#each b.check.windows??[] as w}
          {#if w.days<=report.days}<small>{w.days} dana · {delta(metric,w.delta)} ({w.n} datuma)</small>{/if}
         {/each}
        {/if}
        {#if stats.tests}
         <p>Medijan apsolutne pogreške · {fmt(stats.error,1)} {metric==='pulse'?'bpm':'s/km'}. U rasponu · {stats.inside}/{stats.tests} ranijih kilometara iz {stats.dates} datuma.</p>
        {:else}<small>Za povijesnu provjeru svakom ranijem kilometru trebaju barem tri još starija usporediva datuma.</small>{/if}
        <small>Samo obrađeni datumi iz odabranog uzorka. Za svaki kilometar provjeravamo ranije zapise iste namjene, do 8 m razlike u usponu i do 5 s stajanja, bez poznatog neslaganja blokova. {metric==='pulse'?'Tempo i tempo u kretanju unutar 10 s/km.':'Puls unutar 5 bpm.'} Zeleni pojas prikazuje 10. do 90. percentil. Prag za provjeru smjera · {metric==='pulse'?'3 bpm':'5 s/km'}. Medijan na liniji grafa uključuje cijelu skupinu.</small>
       </details>
      </div>
     {/if}
     <div class="data" aria-live="polite">
      <small>Mjera</small><small>Trčanje</small><small>Medijan</small><small>Razlika</small>
      {#each keys as key}
       {#if key!=='head'||wind}
        <b class:active={key===metric}>{names[key]}</b>
        <span>{value(key,current.current[key])}</span>
        <span>{value(key,current.reference[key])}</span>
        <span class:active={key===metric}>{delta(key,current.delta[key])}</span>
       {/if}
      {/each}
     </div>
     {#if current.reason}<p>{reasons[current.reason]??'Nema usporedbe za taj odsječak'}. {#if current.tail||slot<0}Skup datuma ostaje isti.{/if}</p>
     {:else}
      {#if current.roleConfirmed===false}
       <p class="notice">Različiti blokovi plana. U ovoj dionici uspoređuješ različite zadatke. Promjena tempa može biti planirana.</p>
      {:else if current.roleConfirmed===null}
       <small>Namjena bloka nije potvrđena na svim datumima.</small>
      {:else}
       <small>Namjena bloka podudara se na svim datumima.</small>
      {/if}
      <small>Podudarna trasa {current.sameRouteRuns} od {count} · sličan profil {current.similarProfileRuns} od {count}{wind?' · vjetar '+current.windDays+' od '+count:''}</small>
     {/if}
     {#if current.current.stoppedSeconds!=null&&current.current.stoppedSeconds>0}
      <small>Zaustavljanje {fmt(current.current.stoppedSeconds)} s · tempo u kretanju {value('pace',current.current.movingPace)}</small>
     {/if}
     <div class="actions">
      {#if slot>=0}
       <button class="btn" onclick={()=>slot=-1}>Zadnja četvrtina</button>
      {:else}<button class="btn" onclick={()=>slot=0}>Vrati na početak</button>{/if}
      {#if portion>=1000&&current.current.pulse!==null}
       <button class="btn accent" onclick={()=>inspect(Math.ceil(current!.startMeters),portion,{days,unknown,sameRoute,profile,metric})}>Istraži i prati dionicu</button>
      {/if}
     </div>
     {#if portion>=1000&&current.current.pulse!==null}
      <small>Istraživanje zadržava filtre trase i profila za ovu dionicu u cijelim metrima. Isključuje različite blokove plana i primjenjuje filtre sna, opterećenja i UH. Broj datuma može se promijeniti.</small>
     {/if}
    </div>
    <details class="method">
     <summary>Datumi, isključenja i način izračuna</summary>
     <p>Uspoređujemo medijan svake mjere s istih ranijih datuma. Napredovanje po dionicama ne zahtijeva dnevnik. Za tempo i puls koristi se vrijeme aktivnog sata.</p>
     {#if count}<p>{report.cohort.map(r=>shortDay(r.date)+' · '+fmt(r.totalMeters/1000,2)+' km').join(' / ')}</p>{/if}
     {#each report.excluded as r}<div class="statusline"><span>{reasons[r.reason]??'Nedostaju usporedivi podaci'}</span><b>{r.count}</b></div>{/each}
     <p>Za viši puls prag je +3 bpm uz tempo unutar 10 s/km i pri aktivnom satu i u kretanju. Za usporavanje prag je +5 s/km uz puls unutar 5 bpm. Tražimo dvije uzastopne pune dionice bez poznatog sukoba uloga. Odstupanje ne utvrđuje uzrok.</p>
    </details>
   {/if}
  </section>
 {/if}
</details>
<style>
 .baseline{padding:.75rem;border-left:3px solid var(--mint);background:rgba(70,210,165,.055);overflow-wrap:anywhere}
 .baseline summary{cursor:pointer;min-height:44px;color:var(--cyan);align-content:center}
 .journey{container-type:inline-size;border:1px solid var(--line);border-radius:.95rem;background:var(--surface);padding:.35rem .85rem;margin:.75rem 0;font-size:var(--text-detail)}
 section{display:grid;grid-template-columns:minmax(0,1fr);gap:.55rem;padding:.5rem 0}
 summary{align-content:center;cursor:pointer;min-height:44px;font-weight:650;color:var(--text)}
 summary span{display:inline-block;font-size:var(--text-caption);margin-left:.5rem;font-weight:500;color:var(--muted)}
 .journey>summary{font-size:1.04rem}
 .top,.actions,.statusline{display:flex;align-items:center;justify-content:space-between;gap:.45rem;flex-wrap:wrap}
 .actions{justify-content:start}
 .seg{flex:1;min-width:0;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));border-radius:.7rem;border:1px solid var(--line);background:var(--bg);padding:.18rem}
 button{background:transparent;cursor:pointer;min-height:44px;color:var(--muted);max-width:100%;border:1px solid transparent;border-radius:.55rem;font:inherit;font-weight:600;white-space:normal}
 .seg button{padding:.25rem .1rem;line-height:1.25}
 button[aria-pressed=true],button.accent{color:var(--cyan);border-color:color-mix(in srgb,var(--cyan) 34%,var(--line));background:color-mix(in srgb,var(--cyan) 10%,var(--surface))}
 button.btn{width:fit-content;color:var(--cyan);border-color:var(--line);padding:.4rem .8rem}
 .checks{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr));gap:.25rem}
 label{display:flex;align-items:center;gap:.45rem;min-height:44px}
 label input{width:1.18rem;min-height:1.18rem;accent-color:var(--mint)}
 .filters,.method{border-top:1px solid var(--line)}
 small,p{font-size:var(--text-caption);margin:0;color:var(--muted);line-height:1.55}
 .detail{display:grid;gap:.6rem;grid-template-columns:minmax(0,1fr);border-radius:.75rem;background:var(--bg);padding:.75rem}
 .statusline b,.active{color:var(--mint)}
 .method,.method p{padding:.25rem 0}
 .data{display:grid;grid-template-columns:.75fr 1fr 1fr 1fr;align-items:start;gap:.25rem .45rem;font-size:var(--text-detail)}
 .data :not(:nth-child(4n+1)){text-align:right}
 .notice,.note{border-left:2px solid var(--cyan);padding:.35rem .7rem;font-size:var(--text-detail);line-height:1.5}
 .notice{border-color:#e4b570;color:var(--text)}.note small{display:block}
 :is(button,input,summary,select):focus-visible{outline:2px solid var(--cyan);outline-offset:2px}
 @container(max-width:30rem){
  .top{display:grid;grid-template-columns:minmax(0,1fr);gap:.35rem}
  summary span{display:block;margin-left:1rem}
  .data{font-size:.8rem;gap:.35rem .25rem}
  .data span{white-space:normal}
  .data small{font-size:.75rem}
  .detail{padding:.6rem}
  .actions button{flex-grow:1}
 }
 @container(max-width:16.5rem){
  .seg{font-size:.78rem}
  .data{grid-template-columns:repeat(3,minmax(0,1fr))}
  .data small:first-child{display:none}
  .data b{grid-column:span 3;border-top:1px solid var(--line)}
  .data :not(:nth-child(4n+1)){text-align:left}
 }
</style>
