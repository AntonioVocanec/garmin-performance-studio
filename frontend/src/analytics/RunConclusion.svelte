<script lang="ts">
 import {windText} from '../lib/runWind';
 import RunComparisonLink from './RunComparisonLink.svelte';
 import RunInsights from './RunInsights.svelte';
 import RunIntakePairs,{type Drift,type MatchedIntake} from './RunIntakePairs.svelte';
 import RunDiagnostics from './RunDiagnostics.svelte';
 import {total,type Local} from '../lib/runPerformance';
 import RunFactors from './RunFactors.svelte';
 import {untrack,tick} from 'svelte';
 import {useNotes} from '../lib/runNotes.svelte';
 const notes=useNotes();
 import RunRepeats,{type Series,type Fuel} from './RunRepeats.svelte';
 import {analytics,numberText as fmt} from '../lib/analyticsApi';
 import {roles,extent,formatPace,type Block} from '../lib/runProgression';
 import {shortDay,type Group,type Run} from '../lib/trainingFuel';
 import type {SharedConditions} from './RunConditions.svelte';

 import {evidence} from '../lib/runBaseline';
 import {issue} from '../lib/runVerdict';
 type Actual=Block&{seconds:number;pulse:number|null;pace:number|null;plannedEnd?:number;target?:number|null};
 type Pair={day:string;pulse:number;pace:number;ascent:number;sleep:number|null;load:number|null;diary:string|null;carbs:number|null};
 type Review={metricsUpdated?:string|null;demand?:import('../lib/runBaseline').Demand|null;drift?:Drift|null;watchSuggestion?:string;intakePairs?:MatchedIntake[];diaries?:import('./RunRepeats.svelte').DiaryCandidate[];retryAfter?:number|null;ok:boolean;activityId:string;day:string;actual:Actual[];plan:Block[];sourceStatus?:string;finishReason?:string;series?:Series;food?:Fuel;relevant?:string[];finish:null|{
   start:number;end:number;partial:boolean;pairs?:{day:string;pulse:number;pace:number}[];wide?:{days:string[];pulse:number;pace:number;roles:number}|null;pair:Pair|null}};
 let {days,kilometers,showRange,recovery,loads,food,usual,reviewNames,run,group,insight,refresh,carbGap,matchedDays,eligible,inspect,openDiary}:{
   days:number;kilometers:import('../lib/runProgression').Journey|null;showRange:(key:'pulse'|'pace')=>void;
   recovery:import('../lib/trainingFuel').Context;loads?:import('../lib/runStability').LoadWindow[];
   food:import('../lib/trainingFuel').Food;usual?:import('../lib/trainingFuel').Usual;
   reviewNames:(ids:string[])=>void;run:Run;group?:Group;insight:SharedConditions|null;refresh:number;
   carbGap:number|null;matchedDays:boolean;eligible:boolean;inspect:(start:number,len:number)=>void;openDiary:(day:string)=>void
 }=$props();
 const id=$derived(String(run.id)),day=$derived(run.date);
 const displayKey='gps.runConclusion.v1';
 function readDisplay(){
   try{return localStorage.getItem(displayKey)==='full'}catch{return false}
 }
 let detailed=$state(readDisplay()),saveFailed=$state(false);
 function jump(selector:string){
   const el=document.querySelector<HTMLElement>('#run-analysis-panel '+selector);
   if(!el)return;
   if(el instanceof HTMLDetailsElement)el.open=true;
   const control=el.querySelector<HTMLElement>('summary,button,select')??el;
   control.focus({preventScroll:true});
   el.scrollIntoView({block:'start'});
 }
 function chooseDisplay(full:boolean){
   detailed=full;
   try{
     localStorage.setItem(displayKey,full?'full':'brief');
     saveFailed=false;
   }catch{saveFailed=true}
 }
 let review=$state.raw<Review|null>(null),loading=$state(false),failed=$state(false),retry=$state(0);
 let sent=0;
 let blocked=$state(0),reason=$state('');
 function retain(result:Review){
   stale=true;
   const s=result.series;
   const status=!s?result.sourceStatus:!s.protocol?s.planState:s.chartState;
   reason=sourceMessages[status??'']??'';
   blocked=Math.max(result.retryAfter??0,s?.retryAfter?.plan??0,s?.retryAfter?.pulse??0);
 }
 let version=$state(0),replaced=$state(false),stale=$state(false);
 function shape(s:Series){
   return JSON.stringify([s.protocol,s.work.map(r=>[r.number,r.meters,r.seconds,r.target,r.planned,r.unit])]);
 }
 const sourceMessages:Record<string,string>={...issue,
  unavailable:'Garmin trenutačno nije dostupan.',stale:'Zapis intervala je zastario.',
  partial:'Zapis intervala nije potpun ili prijelazi nisu neprekinuti.',
  totals:'Zbroj udaljenosti ili trajanja intervala odstupa od ukupnog treninga.',
  identity:'Zapis ne pripada odabranom treningu.',none:'Sat nema više pouzdano odvojenih blokova.'
 };
 const outdoor=$derived(['running','track_running','trail_running'].includes(run.type));
 $effect(()=>{
   refresh;retry;
   const force=retry>0&&retry!==sent;
   sent=retry;
   const previous=untrack(()=>review);
   loading=false;failed=false;stale=false;blocked=0;reason='';
   if(!previous?.series||previous.day!==day||previous.activityId!==id||!outdoor)review=null;
   if(!outdoor||!/^\d+$/.test(id))return;
   const ctrl=new AbortController(),key=id,end=day;
   loading=true;
   void analytics<Review>('/run-review?'+new URLSearchParams({day:end,activityId:key,...(force?{retry:'true'}:{})}),ctrl.signal).then(result=>{
     if(ctrl.signal.aborted)return;
     if(!result.ok||result.activityId!==key||result.day!==end||!Array.isArray(result.actual)||
        !Array.isArray(result.plan)||result.finish?.pair&&result.finish.pair.day>=end)throw Error();
     const current=review?.series;
     // A late response must not undo a successful manual repair.
     if(current&&current!==previous?.series)return;
     if(current&&result.series&&result.food){
       const lostPlan=current.protocol&&!result.series.protocol&&result.series.planState!=='mismatch';
       const lostPulse=current.chartState==='ready'&&['limited','timeout','busy','unavailable','stale'].includes(result.series.chartState??'')&&shape(current)===shape(result.series);
       if(lostPlan||lostPulse){retain(result);return}
       if(shape(current)!==shape(result.series)){version++;replaced=true}
       else replaced=false;
     }else if(current&&!result.actual.length&&result.sourceStatus!=='none'){
       retain(result);return;
     }
     review=result;
   }).catch(()=>{if(!ctrl.signal.aborted)failed=true}).finally(()=>{if(!ctrl.signal.aborted)loading=false});
   return ()=>ctrl.abort();
 });
 let wait=$state(0);
 $effect(()=>{
   const seconds=stale?blocked:review?.retryAfter??0;
   wait=seconds;
   if(!seconds)return;
   const until=Date.now()+seconds*1000;
   const timer=setInterval(()=>{
     wait=Math.max(0,Math.ceil((until-Date.now())/1000));
     if(!wait)clearInterval(timer);
   },1000);
   return ()=>clearInterval(timer);
 });
 let local=$state.raw<Local|null>(null),localFailed=$state(false),localRevision=$state(0);
 function saved(updated:Local){
   if(updated.activityId!==id||updated.day!==day.slice(0,10))return;
   // The write response includes the new revision and events, but not the comparison report.
   // Historical pairs exclude this run. Only its intake changes pending the new report.
   const previous=current?.diagnostics;
   const diagnostics=previous?{...previous,current:{...previous.current,
     during:updated.events.length?total(updated.events,'carbs'):null}}:undefined;
   local={...current,diagnostics,...updated};
   localRevision++;
 }
 let expanded=$state(false),findingsOpen=$state(false);
 $effect(()=>{id;expanded=false;findingsOpen=false});
 async function intake(){
  expanded=true;
  await tick();
  const control=document.getElementById('run-intake-control');
  if(!control||!control.getClientRects().length)return;
  window.dispatchEvent(new Event('dashboard:restore-scroll'));
  control.focus({preventScroll:true});
  const align=()=>control.scrollIntoView({block:'center',behavior:'instant'});
  align();
  // WebKit can restore the heading position after the lazy panel opens.
  // Follow the control only during initial layout, never after user input.
  const stop=new AbortController();
  const observer=new IntersectionObserver(([entry])=>{
    if(!control.isConnected||document.activeElement!==control)return stop.abort();
    if(!entry.isIntersecting)align();
  });
  const timer=setTimeout(()=>stop.abort(),1200);
  stop.signal.addEventListener('abort',()=>{clearTimeout(timer);observer.disconnect()});
  for(const event of ['pointerdown','keydown','wheel','touchstart','dashboard:navigation']){
    window.addEventListener(event,()=>stop.abort(),{capture:true,signal:stop.signal,passive:true});
  }
  observer.observe(control);
 }
 $effect(()=>{
   if(!current||notes.intake?.id!==id||notes.intake.day!==day)return;
   notes.intake=null;
   void intake();
 });
 let repeats=$state<RunRepeats>();
 let localSlow=$state(false);
 $effect(()=>{
   const activityId=id,stamp=day.slice(0,10),controller=new AbortController();
   refresh;localRevision;
   if(!outdoor)return;
   localFailed=false;localSlow=false;
   const pending=setTimeout(()=>localSlow=true,1800);
   void notes.local(stamp,activityId,refresh,controller.signal)
     .then(d=>{
       if(controller.signal.aborted)return;
       if(d?.activityId!==activityId||d.day!==stamp||current?.revision!=null&&(d.revision==null||d.revision<current.revision)){
         localFailed=true;
         return;
       }
       local=d;
     })
     .catch(()=>{if(!controller.signal.aborted)localFailed=true})
     .finally(()=>{clearTimeout(pending);if(!controller.signal.aborted)localSlow=false});
   return ()=>{clearTimeout(pending);controller.abort()};
 });
 let lastAsked='';
 let slow=$state(false);
 $effect(()=>{
   slow=false;
   if(!loading)return;
   const timer=setTimeout(()=>slow=true,1500);
   return ()=>clearTimeout(timer);
 });
 // An independent source may finish before or after the initial local response.
 // Re-read only when it actually persisted newer measurements.
 $effect(()=>{
   const latest=[review?.metricsUpdated,insight?.metricsUpdated].sort().reverse().find(Boolean);
   if(!current||!latest||latest<=(current.updated??'')||lastAsked===id+latest)return;
   // Weather and the interval review can finish within the same render.
   const timer=setTimeout(()=>{lastAsked=id+latest;localRevision++},120);
   return ()=>clearTimeout(timer);
 });
 const current=$derived(outdoor&&local?.activityId===id&&local.day===day.slice(0,10)?local:null);
 const peer=$derived.by(()=>{
   const d=current?.diagnostics;
   if(d?.similarSession)return d.similarSession;
   const previous=d?.overview?.previous;
   if(!previous)return;
   const rows=d.history.filter(r=>r.day===previous.day);
   if(rows.length===1&&rows[0].activityId)return {id:rows[0].activityId,day:previous.day};
 });
 const actual=$derived(review?.actual??[]);
 const targets=$derived(actual.filter(r=>r.target!=null&&r.pace!=null));
 const hit=$derived(targets.filter(r=>Math.abs(r.pace!-r.target!)<=5));
 const last=$derived(actual.at(-1)),before=$derived(actual.at(-2));
 const easing=$derived(last?.plannedEnd!=null&&['easy','cooldown','recovery'].includes(last.kind)&&before?.kind==='fast'&&last.pace!=null&&before.pace!=null&&last.pace>before.pace+5);
 const finish=$derived(review?.finish),pair=$derived(finish?.pair);
 const title=$derived.by(()=>{
   if(targets.length&&hit.length===targets.length)return targets.length===1?'Ciljani tempo bloka je ostvaren':'Svi ciljani blokovi unutar 5 s/km';
   if(targets.length)return 'Ciljani tempo ostvaren u '+hit.length+' od '+targets.length+' blokova';
   if(run.plan?.intent==='undecided')return 'Za pouzdaniju usporedbu potvrdi namjenu';
   if(group?.notable&&group.delta!=null&&group.samePurpose===group.count){
     if(evidence(group,run)?.state==='sensitive')return 'Razlika ovisi o izboru treninga';
     if(group.metric==='avgHeartRate')return group.delta>0?'Viši puls pri sličnom tempu':'Niži puls pri sličnom tempu';
     return group.delta>0?'Sporiji tempo pri sličnom pulsu':'Brži tempo pri sličnom pulsu';
   }
   if(actual.length)return 'Sat je zabilježio '+actual.length+' blokova';
   return group?.delta==null?'Još nema usporedivih trčanja':'Što pokazuje usporedba';
 });
 function signed(n:number){return (Math.abs(n)<.05?'':n>0?'+':'−')+fmt(Math.abs(n))}
 function role(k:string){return roles[k]??'Aktivni dio'}
</script>
{#snippet factors()}
 <RunFactors {saved} bind:expanded bind:findingsOpen local={current} failed={localFailed} reload={()=>localRevision++} {days} {openDiary} {kilometers} {showRange} demand={review?.demand} {carbGap} {matchedDays} drift={review?.drift} pairs={review?.intakePairs} {recovery} {loads} {run} {food} {usual} {group} {insight} {actual} series={review?.series} fuel={review?.food} {finish}/>
{/snippet}
<section tabindex="-1" aria-label="Zaključak o trčanju" aria-busy={loading}>
 <div class="label">Zaključak
  {#if current?.diagnostics||!loading}
   <div class="display" role="group" aria-label="Prikaz zaključka">
    <button type="button" aria-pressed={!detailed} onclick={()=>chooseDisplay(false)}>Sažeto</button>
    <button type="button" aria-pressed={detailed} onclick={()=>chooseDisplay(true)}>Detaljno</button>
   </div>
  {:else if loading}<span>Provjeravam dionice…</span>{/if}
 </div>
   {#if detailed}
    <nav class="ra-index" aria-label="Skoči na temu">
     <button onclick={()=>jump('.ra-reference')}>Tempo i puls</button>
     {#if outdoor}
      <button onclick={()=>jump('#run-retrospective')}>Očekivana izvedba</button>
      {#if (run.distanceMeters??0)>=1000}<button onclick={()=>jump('.journey')}>Dionice</button>{/if}
      <button onclick={()=>jump('.ra-weather details')}>Uvjeti</button>
      <button onclick={()=>jump('.personal-questions')}>Osobna pitanja</button>
     {/if}
     <button onclick={()=>jump('.inquiry')}>Prehrana</button>
     {#if review?.intakePairs?.length}<button onclick={()=>jump('.intake-pairs')}>Parovi UH</button>{/if}
     <button onclick={()=>jump('#run-followup')}>Praćenje</button>
    </nav>
   {/if}
 {#if saveFailed}<small role="status">Preglednik nije mogao zapamtiti odabrani prikaz.</small>{/if}
 {#if !review?.series&&(!current?.diagnostics||targets.length||run.plan?.intent==='undecided')}<h3>{title}</h3>{/if}
 {#if slow}<small role="status">Još čekam dionice sa sata. Ostale podatke možeš pregledati odmah.</small>{/if}
 {#if outdoor&&localSlow}
  <small role="status">{current?'Osvježavam podatke. Prethodna usporedba ostaje dostupna.':'Još učitavam usporedbe iz arhive.'}</small>
 {/if}
 {#if current?.diagnostics}
  {#key id}<RunDiagnostics {detailed} reload={()=>localRevision++} archiveOnly={loading||failed||stale||!review?.series||review.series.planState!=='ready'||review.series.chartState!=='ready'} context={recovery} {loads} {insight} {intake} local={current} {openDiary} {inspect} intent={run.plan?.intent??'undecided'} showLap={review?.series?(n)=>repeats?.showLap(n):undefined}/>{/key}
 {/if}
 {#if outdoor}<RunComparisonLink {run} {peer}/>{/if}
 {#if outdoor&&!current?.diagnostics?.overview}<RunInsights/>{/if}
 {#if targets.length===1&&!review?.series&&!current?.diagnostics?.parts.some(b=>b.eased)}
  {@const t=targets[0]}
  <p>{extent(t)} · <b>{formatPace(t.pace!)} min/km</b> uz cilj {formatPace(t.target!)} min/km.{easing?' Usporavanje nakon tog bloka odgovara planu.':''}</p>
 {/if}
 {#if review?.series&&review.food}
  {#if replaced}<small role="status">Promijenio se raspored dionica. Odabir je vraćen na početak.</small>{/if}
  {#if failed||stale}
   <small role="status">Obnova nije uspjela. {reason} Zadržan je prethodni prikaz.</small>
   {#if wait}<small>Ponovni pokušaj za {wait} s.</small>{/if}
   <button class="btn" disabled={wait>0||loading} onclick={()=>retry++}>Ponovi obnovu</button>
  {/if}
  {#key version}
  <RunRepeats summarized={!!current?.diagnostics?.work.length} bind:this={repeats} blocked={stale?wait:0} {factors} diaries={review.diaries} series={review.series} food={review.food} {id} {day} known={run.plan?.intent==='intervals'} {openDiary}
    reload={()=>retry++} apply={(series,actual)=>{if(review){localRevision++;review={...review,series,actual};stale=false;failed=false}}}/>
  {/key}
 {/if}
 {#if !review?.series}{@render factors()}{/if}
 {#if review?.watchSuggestion==='intervals'}<small>Koraci sata i izmjereni prijelazi upućuju na intervale. Potvrdi ih u odjeljku „Namjena i plan treninga”.</small>{/if}
 {#if review?.drift}
  {@const d=review.drift}
  <details class="drift">
   <summary>Promjena tijekom trčanja · {d.valid}/{d.total} punih km nakon prvog kilometra</summary>
   {#if d.event}
    {@const e=d.event}
    <p>{e.start}. – {e.end}. km prema {e.base}. i {e.base+1}. km · puls {signed(e.pulse)} bpm, tempo {signed(e.pace)} s/km, uspon {signed(e.ascent)} m/km.</p>
    {#if e.targetGap!=null}<small>Tempo prema cilju · {signed(e.targetGap)} s/km.</small>{/if}
    <button class="btn" onclick={()=>inspect((e.start-1)*1000,(e.end-e.start+1)*1000)}>Istraži promjenu od {e.start}. km</button>
    <small>Za ponavljanje na drugim treninzima otvori „Dionice u odnosu na ranija trčanja” i odaberi 1 km.</small>
   {:else}<p>{d.tested<2?'Nema dovoljno usporedivih kilometara.':'Nema potvrđenog odstupanja na dva uzastopna kilometra.'}</p>{/if}
   <small>Od drugog kilometra uspoređujemo s prva dva puna kilometra u istom dijelu. Tražimo barem dva uzastopna kilometra s pulsom višim za 5 bpm uz tempo unutar 8 s/km ili s usporavanjem od 10 s/km uz pad pulsa do 3 bpm. Provjeravamo i tempo u kretanju. Stanke dulje od 5 s i rupe prekidaju niz. {d.structured?'Granice blokova razdvajaju usporedbe.':'Bez potvrđenih granica promjena može biti planirana.'}</small>
  </details>
 {/if}
 {#if review?.intakePairs?.length}<RunIntakePairs rows={review.intakePairs}/>{/if}
 {#snippet comparisonDetails()}
 {#if finish}
  <p><b>{fmt(finish.start/1000,3)}–{fmt(finish.end/1000,3)} km</b>
   {#if pair}
    prema {shortDay(pair.day)} · tempo {signed(pair.pace)} s/km, puls {signed(pair.pulse)} bpm.
    {#if pair.sleep!=null&&Math.abs(pair.sleep)>=30}San je bio {Math.round(Math.abs(pair.sleep)/60)} min {pair.sleep<0?'kraći':'dulji'}.{/if}
    {#if pair.carbs!=null}Razlika UH prije tih trčanja iznosi {signed(pair.carbs)} g.{:else}Za ovaj par nema dva potpuna potvrđena dnevnika UH bez procjena.{/if}
   {:else}· nema potvrđenog para pri sličnom tempu u obrađenim zapisima.{/if}
  </p>
  <small>{finish.partial?'Djelomičan pregled. ':''}Završni puni kilometri · do 90 dana · {pair?'jedan par blokova iste namjene':'isti zadatak nije potvrđen ili se tempo razlikuje'}.</small>
  {#if finish.wide&&pair&&finish.wide.days.length>1}
   {@const wide=finish.wide}
   {@const flip=wide.pulse*pair.pulse<0||wide.pace*pair.pace<0}
   <div class="contrast">
    <b>{flip?'Zašto se smjer razlike mijenja?':'Kako izbor trčanja mijenja rezultat'}</b>
    <p>Širi uzorak iste dionice · puls {signed(wide.pulse)} bpm, tempo {signed(wide.pace)} s/km prema medijanu.</p>
    <small>{wide.days.map(d=>shortDay(d)).join(' · ')} · {wide.roles} bez potvrđene iste uloge. Uži izbor traži i isti zadatak i sličan tempo u kretanju i na satu. Gore je najnoviji takav par.</small>
   </div>
  {/if}
  {#if group?.metric==='avgHeartRate'&&group.delta!=null&&pair&&Math.abs(group.delta-pair.pulse)>=1}
   <small>Cijela trčanja · {signed(group.delta)} bpm ({group.count}). Završnica · {signed(pair.pulse)} bpm (jedan par). Prosjek cijelog treninga uključuje i ranije blokove.</small>
  {/if}
  {#if finish.pairs?.length}
   <details class="pairs">
    <summary>Usporedivi parovi · {finish.pairs.length}</summary>
    {#each finish.pairs as p}<small>{shortDay(p.day)} · {signed(p.pace)} s/km · {signed(p.pulse)} bpm</small>{/each}
    {#if finish.pairs.length>1}
     <small>Raspon pulsa {signed(Math.min(...finish.pairs.map(p=>p.pulse)))} do {signed(Math.max(...finish.pairs.map(p=>p.pulse)))} bpm</small>
    {/if}
   </details>
  {/if}
 {:else if review?.finishReason}
  <small>Završnica nema potpuna mjerenja za usporedbu.</small>
 {:else if !review?.series&&insight?.pulseDelta!=null&&insight.paceDelta!=null}
  <p>Druga polovica · puls {signed(insight.pulseDelta)} bpm uz promjenu tempa {signed(insight.paceDelta)} s/km.{!insight.similarPace?' Tempo polovica se razlikuje.':''}</p>
 {/if}
 {#if review?.intakePairs?.length}
  {#if pair?.diary}<a href="#nutrition-diary" onclick={()=>openDiary(pair!.diary!)}>Provjeri unos za {shortDay(pair.diary)}</a>{/if}
 {:else if !review?.series}<p class="take">
 {#if carbGap!=null}
  Dan prije unio si <b>{fmt(Math.abs(carbGap))} g {carbGap<0?'manje':'više'} UH</b> od medijana {matchedDays?'prije sličnih trčanja':'svih potvrđenih dana u usporedbi'}.
 {/if}
 {#if carbGap!=null&&carbGap<0&&targets.length&&hit.length===targets.length}
  Unatoč nižem unosu održao si zadani tempo.
 {/if}
 {#if !eligible}Za procjenu veze UH i izvedbe nedostaju usporedivi zapisi.{:else}Usporedi i okolnosti na istim datumima. Povezanost ne utvrđuje uzrok.{/if}
 {#if pair?.diary}<a href="#nutrition-diary" onclick={()=>openDiary(pair!.diary!)}>Provjeri unos za {shortDay(pair.diary)}</a>{/if}</p>{/if}
 {#if review?.relevant?.length}
  <button class="btn" onclick={()=>reviewNames(review!.relevant!)}>Provjeri namjene za završnicu · {review.relevant.length}</button>
 {/if}
 {#if insight?.temp!=null || insight?.head!=null || insight?.ascent!=null}
 <div class="facts">
  {#if insight?.temp!=null}<span>Temperatura <b>{fmt(insight.temp)} °C</b></span>{/if}
  {#if insight?.head!=null}<span>Vjetar <b>{windText(insight.head)}</b></span>{/if}
  {#if insight?.ascent!=null}<span>Uspon <b>{fmt(insight.ascent)} m</b></span>{/if}
 </div>
 {/if}
 {#if finish}<button class="btn" onclick={()=>inspect(finish!.start,finish!.end-finish!.start)}>Istraži završnicu</button>{/if}
 {/snippet}
 {#if current?.diagnostics}
  <details>
   <summary>Usporedbe završnice, prehrana i uvjeti</summary>
   {@render comparisonDetails()}
  </details>
 {:else}
  {@render comparisonDetails()}
 {/if}
 {#if actual.length}
  <details>
   <summary>Izvedeni blokovi · {actual.length}</summary>
   <small>Granice iz Garminovih intervala. Cilj prikazujemo samo uz podudaran redoslijed i duljine. Za usporedbu tempa koristimo odstupanje do 5 s/km.</small>
   {#each actual as r}
    {@const start=Math.ceil(r.startMeters)}
    {@const length=Math.floor(Math.min(run.distanceMeters??0,r.endMeters))-start}
    <div class="row">
     <div><b>{role(r.kind)} · {extent(r)}</b>
      <small>{r.pace==null?'Tempo —':formatPace(r.pace)+' min/km'} · {r.pulse==null?'puls nedostaje':fmt(r.pulse)+' bpm'} · {fmt(r.seconds,0)} s</small>
      {#if r.plannedEnd!=null}<small>Prijelaz prema planu {fmt(r.plannedEnd/1000,3)} km · razlika {signed(r.endMeters-r.plannedEnd)} m</small>{/if}
      {#if r.target&&r.pace!=null}<small>Cilj {formatPace(r.target)} min/km · {signed(r.pace-r.target)} s/km</small>{/if}
     </div>
     {#if length>=1000}<button class="btn" aria-label={'Istraži izvedeni blok '+extent(r)} onclick={()=>inspect(start,length)}>Istraži</button>{/if}
    </div>
   {/each}
  </details>
 {:else if failed&&!review?.series}
  <small>Detalji izvedbe nisu dostupni. <button class="btn" onclick={()=>retry++}>Ponovi dohvat blokova</button></small>
 {:else if review&&!review.series}
  <small>{sourceMessages[review.sourceStatus??'none']??'Prijelazi nisu potvrđeni.'} Planirane granice nisu potvrda prijelaza.</small>
  {#if wait}<small>Ponovni pokušaj za {wait} s.</small>{/if}
  {#if review.sourceStatus&&review.sourceStatus!=='none'&&review.sourceStatus!=='missing'}<button class="btn" disabled={wait>0} onclick={()=>retry++}>Ponovi dohvat blokova</button>{/if}
 {/if}
</section>
<style>
 section{min-width:0;overflow-wrap:anywhere;border-bottom:1px solid var(--line);margin-bottom:.65rem;padding-bottom:.6rem}
 .label,.facts,.row{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:.3rem .8rem}
 .display{display:flex;flex-wrap:wrap;gap:.12rem;padding:3px;border:1px solid var(--line);border-radius:.85rem}
 .display button{flex:1 1 auto;padding:.45rem .8rem;font:inherit;background:transparent;color:var(--muted);border:1px solid transparent;border-radius:.65rem}
 .display button[aria-pressed=true]{background:rgba(60,163,190,.16);border-color:rgba(105,215,239,.28);color:var(--cyan);box-shadow:inset 0 -2px currentColor}
 .display button:focus-visible{outline:2px solid var(--cyan);outline-offset:-1px}
 .label{color:var(--mint);font-size:var(--studio-ui-text-detail,var(--text-detail));font-weight:650}
 .label span,small,.facts{display:block;color:var(--muted);font-size:var(--studio-ui-text-detail,var(--text-detail));font-weight:400}
 .facts{display:flex;justify-content:flex-start;margin:.45rem 0}.facts b{color:var(--text)}
 h3{margin:.35rem 0;font-size:1.08rem;line-height:1.3}p{margin:.32rem 0}.take,b{color:var(--text)}
 a,summary,button{color:var(--cyan);cursor:pointer}button,summary{min-height:var(--studio-ui-touch,44px);align-content:center;max-width:100%;white-space:normal}
 .contrast{margin:.5rem 0;padding:.6rem .75rem;border-left:3px solid var(--cyan);background:rgba(60,163,190,.07);font-size:.92rem}
 .row{padding:.5rem 0;border-top:1px solid var(--line)}
</style>
