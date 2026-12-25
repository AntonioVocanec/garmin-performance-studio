<script lang="ts">
 import {onMount,tick} from 'svelte';
 import {requestJson,zagrebToday} from '../lib/api';
 import {analytics,shift} from '../lib/analyticsApi';
 import {analyseRun} from '../lib/selectedRun';
 import {mealLabels} from '../lib/nutritionApi';
 import type {EvidenceReport,EvidenceRun} from '../lib/runEvidence';
 import type {SharedConditions} from './RunConditions.svelte';
 import {check,tracking,pairConditions,watchTracking,questionKey,questionText,removeQuestion,refreshSync,
   intervalLabel,measurementIssue,type Saved} from '../lib/runTracking';

 let {date,revision,sourceRefresh}:{date:string;revision:number;sourceRefresh:number}=$props();
 let reports=$state.raw<Record<string,EvidenceReport|null>>({});
 let checked=$state.raw<Record<string,string>>({});
 let batchState=$state.raw<Record<string,'busy'|'error'|undefined>>({});
 let archiveController:AbortController|undefined;
 let retry=$state(0),busy=$state(false),failed=$state(false);
 let weatherController:AbortController|undefined;
 let throughToday=$state(''),notice=$state<HTMLElement>();
 const end=$derived(date>zagrebToday()||throughToday===date?zagrebToday():date);
 const tracked=$derived($tracking.questions.filter(s=>s.day<end));
 function query(s:Saved){
   return String(new URLSearchParams({day:s.day,activityId:s.id,end,...(s.treadmill?{treadmill:'true'}:{}),
     ...(s.section?.weatherConsent?{sectionWeather:'true'}:{}),
     ...(s.section?{offsetMeters:String(s.section.offsetMeters),lengthMeters:String(s.section.lengthMeters)}:{})}));
 }
 // One archive read per baseline, including when several questions share the same run.
 const queries=$derived([...new Set(tracked.map(query))].sort().join('\n'));
 onMount(()=>{
   const stop=watchTracking();
   async function throughCurrent(){
     throughToday=date;
     await tick();
     notice?.focus({preventScroll:true});
     notice?.scrollIntoView({block:'start'});
   }
   window.addEventListener('run:check-through-today',throughCurrent);
   return ()=>{stop();window.removeEventListener('run:check-through-today',throughCurrent)};
 });
 $effect(()=>{if(throughToday&&throughToday!==date)throughToday=''});
 async function read(search:string,batch:number,signal:AbortSignal){
   const params=new URLSearchParams(search);
   const section=params.has('offsetMeters');
   if(section)params.set('batch',String(batch));
   const report=await analytics<EvidenceReport>('/run-followups?'+params,signal);
   if(signal.aborted)return;
   const meta=report.section;
   if(!report.ok||report.day!==params.get('day')||report.anchor.date!==report.day||
     report.anchor.id!==params.get('activityId')||!Array.isArray(report.candidates)||
     report.candidates.some(run=>run.date<=report.day||run.date>params.get('end')!||run.date>shift(report.day,90)||
       !!run.section!==section)||!!report.anchor.section!==section)throw Error();
   if(section){
     if(!meta||meta.batch!==batch||meta.allowUnknown!==false||meta.offsetMeters!==Number(params.get('offsetMeters'))||
       meta.lengthMeters!==Number(params.get('lengthMeters'))||meta.endMeters!==meta.offsetMeters+meta.lengthMeters)throw Error();
   }else if(meta)throw Error();
   checked={...checked,[search]:new Date().toLocaleTimeString('hr-HR')};
   reports={...reports,[search]:report};
 }
 async function more(search:string,batch:number){
   const signal=archiveController?.signal;
   if(!signal||signal.aborted||batchState[search]==='busy')return;
   batchState={...batchState,[search]:'busy'};
   try{
     await read(search,batch,signal);
     if(!signal.aborted)batchState={...batchState,[search]:undefined};
   }catch{if(!signal.aborted)batchState={...batchState,[search]:'error'}}
 }
 $effect(()=>{
   revision;sourceRefresh;retry;
   const pending=queries?queries.split('\n'):[];
   reports={};batchState={};checked={};
   if(!pending.length)return;
   const controller=archiveController=new AbortController();
   const worker=async()=>{
     while(pending.length&&!controller.signal.aborted){
       const search=pending.shift()!;
       try{await read(search,0,controller.signal)}
       catch{if(!controller.signal.aborted)reports={...reports,[search]:null}}
     }
   };
   void Promise.all([worker(),worker()]);
   return ()=>controller.abort();
 });
 $effect(()=>{
   sourceRefresh;date;
   $pairConditions={};busy=false;failed=false;
   return ()=>{weatherController?.abort();pairConditions.set({})};
 });
 const entries=$derived(tracked.map(saved=>{
   const search=query(saved);
   const report=reports[search];
   const anchorIssue=saved.section&&report&&(report.section?.eligibleRuns||report.anchor.reason!=='sectionPending')
     ?measurementIssue(report.anchor,saved.section):null;
   const usedDates=new Set<string>();
   const runs=report?[...report.candidates].sort((a,b)=>a.date.localeCompare(b.date))
     .map(run=>{
       const outcome=check(saved,report.anchor,run,$pairConditions);
       // Only the first eligible pair per date counts, after this question's own filters.
       if(outcome.state!=='blocked'&&outcome.state!=='conditions'){
         if(usedDates.has(run.date))return {run,state:'blocked' as const,message:'Datum već uključen.'};
         usedDates.add(run.date);
       }
       return {run,...outcome};
     }):[];
   const accepted=runs.filter(r=>r.state!=='blocked'&&r.state!=='conditions');
   const pending=runs.filter(r=>r.state==='conditions');
   const blocked=runs.filter(r=>r.state==='blocked'&&r.run.reason!=='sectionPending');
   const supports=accepted.filter(r=>r.state==='supports').length;
   const contrary=accepted.filter(r=>r.state==='contrary').length;
   const neutral=accepted.length-supports-contrary;
   const until=shift(saved.day,90);
   return {saved,report,accepted,pending,blocked,until,search,anchorIssue,supports,contrary,neutral};
 }));
 const ready=$derived(entries.filter(e=>e.accepted.length>0)
   .sort((a,b)=>b.accepted.at(-1)!.run.date.localeCompare(a.accepted.at(-1)!.run.date)));
 function openRun(run:EvidenceRun){
   analyseRun({activityId:run.id,activityType:run.type,date:run.date});
 }
 async function load(a:EvidenceRun,b:EvidenceRun,refresh=false){
   if(busy)return;
   const controller=weatherController=new AbortController();
   busy=true;failed=false;
   try{
     for(const run of [a,b]){
       if($pairConditions[run.id]&&!refresh)continue;
       if(!/^[1-9]\d{0,19}$/.test(run.id)||run.type==='treadmill_running')throw Error();
       const data=await requestJson<{activityId:string;insight?:SharedConditions}>(
         '/api/activities/'+run.id+'/conditions',{signal:controller.signal});
       if(controller.signal.aborted)return;
       if(data.activityId!==run.id||data.insight?.activityId!==run.id)throw Error();
       $pairConditions={...$pairConditions,[run.id]:data.insight};
     }
   }catch{if(!controller.signal.aborted)failed=true}
   finally{if(!controller.signal.aborted)busy=false}
 }
</script>

{#if tracked.length}
 <section aria-label="Praćenje pretpostavki" class="notice" bind:this={notice} tabindex="-1">
  {#if end>date}
   <small>Provjera do danas · {end}</small>
   <button class="btn" onclick={()=>throughToday=''}>Vrati na odabrani datum</button>
  {:else if end<zagrebToday()}
   <button class="btn" onclick={()=>throughToday=date}>Provjeri do danas</button>
  {/if}
  <div role="status" aria-live="polite">
   {#if ready.length}
    {@const current=ready[0]}
    {@const latest=current.accepted.at(-1)!}
    <strong>Rezultat provjere · {latest.run.date}</strong>
    <p>{questionText(current.saved.question,current.saved.filters.metric)}?</p>
    <p>{latest.message}</p>
    <small>{intervalLabel(current.saved.section)} · polazište {current.saved.day} · {current.report?.section?.partial?'djelomičan pregled':'najnoviji usporedivi trening'}</small>
    {#if current.saved.section&&current.saved.question==='effort'}<small>Osjećaj napora odnosi se na cijelo trčanje.</small>{/if}
   {:else if entries.some(e=>e.report===undefined)}
    <strong>Provjeravam sljedeća trčanja…</strong>
   {:else if entries.some(e=>e.pending.length)}
    <strong>Za provjeru su potrebni uvjeti na ruti.</strong>
   {:else if entries.some(e=>e.report===null)}
    <strong>Provjera ranijih pitanja trenutačno nije dostupna.</strong>
   {:else if entries.some(e=>e.anchorIssue)}
    <strong>Polazna dionica nije potvrđena. Provjeri razlog u povijesti.</strong>
   {:else if entries.some(e=>e.report?.section?.partial)}
    <strong>Provjera dionica još nije potpuna. Otvori povijest za pojedinosti.</strong>
   {:else}
    <strong>{entries.every(e=>end>=e.until)?'Praćenje je završilo bez usporedivog para.':'Još nema usporedivog para.'}</strong>
   {/if}
  </div>
  {#if $tracking.sync&&$tracking.error}
    <p role="alert">{$tracking.error}</p>
    <button class="btn" disabled={$tracking.busy} onclick={refreshSync}>Osvježi provjere</button>
  {/if}
  <details>
   <summary>Povijest provjera · s rezultatom {ready.length} od {tracked.length}</summary>
   <small>Usporediva trčanja do {end}, počevši od prvog nakon polaznog trčanja. Svi parovi istog pitanja dijele polazište. Rezultati se preračunavaju iz arhive.</small>
   {#each entries as entry (questionKey(entry.saved))}
    {@const s=entry.saved}
    {@const report=entry.report}
    <article>
     <b>{questionText(s.question,s.filters.metric)}?</b>
     <small>{intervalLabel(s.section)}{s.section?.sameRoute?' · podudarna trasa':''}{s.filters.profile?' · sličan profil':''}</small>
     {#if s.section?.weatherConsent}
      <small>Open-Meteo · procjena za dionicu. Uklanjanjem pitanja prestaje automatski dohvat.</small>
      {#if report?.section}
       <button class="btn" disabled={batchState[entry.search]==='busy'} onclick={()=>more(entry.search,report!.section!.batch)}>Osvježi uvjete dionice</button>
      {/if}
     {/if}
     {#if s.section&&s.question==='effort'}<small>Osjećaj napora opisuje cijelo trčanje. Tempo i puls odnose se na dionicu.</small>{/if}
     <small>Polazište {s.day} · {end>=entry.until?'završeno':'prati se'} do {entry.until}</small>
     {#if report}
      <small>Zadnja provjera · {checked[entry.search]} · pregledano {report.candidates.length} · prihvaćeno {entry.accepted.length} · odbijeno {entry.blocked.length}</small>
      {#if entry.accepted.length}<small>Zadnji usporediv trening · {entry.accepted.at(-1)!.run.date}</small>{/if}
      <button class="btn" disabled={batchState[entry.search]==='busy'} onclick={()=>more(entry.search,report?.section?.batch??0)}>Ponovi provjeru pitanja</button>
      {#if !report.section&&batchState[entry.search]}<small>{batchState[entry.search]==='busy'?'Provjeravam…':'Neuspjelo osvježavanje. Prikazan je prethodni rezultat.'}</small>{/if}
     {:else if report===undefined}<small>Provjeravam ranije pitanje…</small>{/if}
     {#if s.question==='carbs'}
      <small>{s.filters.exposure===1?'Dan prije':'Dva prethodna dana'} · {mealLabels[s.filters.meal]??'Svi obroci'}</small>
     {/if}
     {#if report===null}
      <p>Trčanje nije pronađeno ili provjera nije dostupna.</p>
      <button class="btn" onclick={()=>retry++}>Ponovi dohvat provjera</button>
     {:else if report}
      {#if report.section}
       {@const meta=report.section}
       {@const progress=batchState[entry.search]}
       {#if entry.anchorIssue}
        <p>Polazna dionica · {entry.anchorIssue}.</p>
       {:else if meta.eligibleRuns}
        <small>{meta.partial?'Djelomičan pregled · ':''}Izmjerene dionice {meta.measuredRuns} od {meta.eligibleRuns} · čeka {meta.pendingRuns} · neuspjelo {meta.failedRuns}</small>
       {/if}
       {#if meta.nextBatch!=null}
        <button class="btn" disabled={progress==='busy'} onclick={()=>more(entry.search,meta.nextBatch!)}>Provjeri još dionica</button>
       {/if}
       {#if meta.retryBatch!=null}
        <button class="btn" disabled={progress==='busy'} onclick={()=>more(entry.search,meta.retryBatch!)}>Ponovi dohvat dionica</button>
       {/if}
       {#if progress==='busy'}<small role="status">Učitavanje dionica…</small>
       {:else if progress==='error'}<p role="alert">Dohvat nije uspio. Prikazane su prethodno učitane dionice.</p>{/if}
      {/if}
      {#if entry.accepted.length}
       <p>Podupire {entry.supports} · Protiv {entry.contrary} · Neodređeno {entry.neutral}</p>
       <small>Uključeno je prvo usporedivo trčanje svakog dana. Parovi imaju isto polazište i nisu neovisni dokazi.</small>
      {/if}
      {#each entry.accepted as row}
       <div class="result">
        <button class="date" onclick={()=>openRun(row.run)}>Otvori trčanje {row.run.date}</button>
        <p>{row.message}</p>
       </div>
      {/each}
      {#if entry.pending.length}
       <small>Po tvojem odabiru za pojedini par Open-Meteo prima datume i područja zaokružena na 0,1°.</small>
       {#each entry.pending as row}
        <button class="btn" disabled={busy} onclick={()=>load(report.anchor,row.run)}>Učitaj uvjete za par · {row.run.date}</button>
       {/each}
      {/if}
      {#if entry.blocked.length}
       <details>
        <summary>Zašto su trčanja izostavljena? · {entry.blocked.length}</summary>
        {#each entry.blocked as row}
         <p>{row.run.date} · {row.message}</p>
         {#if !s.section && $pairConditions[report.anchor.id] && $pairConditions[row.run.id] && (s.filters.weather || s.filters.profile || ['heat','wind','drift'].includes(s.question))}
          <button class="btn" disabled={busy} onclick={()=>load(report.anchor,row.run,true)}>Ponovi dohvat uvjeta · {row.run.date}</button>
         {/if}
        {/each}
       </details>
      {:else if !report.candidates.length}
       <p>U odabranom razdoblju nema kasnijih trčanja.</p>
      {/if}
      <button class="btn" onclick={()=>openRun(report.anchor)}>Otvori polazno trčanje</button>
     {:else}<p>Tražim usporedive treninge…</p>{/if}
     <button class="btn" disabled={$tracking.busy} onclick={()=>removeQuestion(s)}>Ukloni pitanje</button>
    </article>
   {/each}
   {#if failed}<p role="alert">Uvjeti nisu učitani. Pokušaj ponovno.</p>{/if}
  </details>
 </section>
{/if}
<style>
 .notice{border:1px solid var(--line);border-left:3px solid var(--mint);border-radius:.8rem;padding:.7rem 1rem;margin:.5rem 0 1rem}
 strong{color:var(--mint)}
 small{display:block;color:var(--muted);font-size:var(--studio-ui-text-detail,var(--text-detail))}
 p{margin:.35rem 0}
 button{white-space:normal;min-height:var(--studio-ui-touch,44px);max-width:100%;margin:.35rem .4rem 0 0}
 summary{min-height:var(--studio-ui-touch,44px);align-content:center;cursor:pointer;font-weight:600}
 .date{color:var(--cyan);border:0;background:transparent;text-decoration:underline;padding:0;cursor:pointer}
 article{padding:.75rem 0;border-top:1px solid var(--line);margin-top:.5rem}
 .result{border-left:1px solid var(--line);padding-left:.6rem}
</style>
