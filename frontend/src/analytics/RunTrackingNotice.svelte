<script lang="ts">
 import {onMount,tick} from 'svelte';
 import {requestJson,zagrebToday} from '../lib/api';
 import {analytics,shift} from '../lib/analyticsApi';
 import {analyseRun} from '../lib/selectedRun';
 import {mealLabels} from '../lib/nutritionApi';
 import type {EvidenceReport,EvidenceRun} from '../lib/runEvidence';
 import type {SharedConditions} from './RunConditions.svelte';
 import {check,tracking,pairConditions,watchTracking,questionKey,questionText,removeQuestion,refreshSync,
   type Saved} from '../lib/runTracking';

 let {date,revision,sourceRefresh}:{date:string;revision:number;sourceRefresh:number}=$props();
 let reports=$state.raw<Record<string,EvidenceReport|null>>({});
 let retry=$state(0),busy=$state(false),failed=$state(false);
 let weatherController:AbortController|undefined;
 let throughToday=$state(''),notice=$state<HTMLElement>();
 const end=$derived(date>zagrebToday()||throughToday===date?zagrebToday():date);
 const tracked=$derived($tracking.questions.filter(s=>s.day<end));
 function query(s:Saved){
   return String(new URLSearchParams({day:s.day,activityId:s.id,end,...(s.treadmill?{treadmill:'true'}:{})}));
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
 $effect(()=>{
   revision;sourceRefresh;retry;
   const pending=queries?queries.split('\n'):[];
   reports={};
   if(!pending.length)return;
   const controller=new AbortController();
   const worker=async()=>{
     while(pending.length&&!controller.signal.aborted){
       const search=pending.shift()!;
       const expected=new URLSearchParams(search);
       try{
         const report=await analytics<EvidenceReport>('/run-followups?'+search,controller.signal);
         if(controller.signal.aborted)return;
         if(!report.ok||report.day!==expected.get('day')||report.anchor.date!==report.day||
           report.anchor.id!==expected.get('activityId')||!Array.isArray(report.candidates)||
           report.candidates.some(run=>run.date<=report.day||run.date>expected.get('end')!||run.date>shift(report.day,90)))
           throw Error();
         reports={...reports,[search]:report};
       }catch{if(!controller.signal.aborted)reports={...reports,[search]:null}}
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
   const report=reports[query(saved)];
   const runs=report?[...report.candidates].sort((a,b)=>a.date.localeCompare(b.date))
     .map(run=>({run,...check(saved,report.anchor,run,$pairConditions)})):[];
   const accepted=runs.filter(r=>r.state!=='blocked'&&r.state!=='conditions');
   const pending=runs.filter(r=>r.state==='conditions');
   const blocked=runs.filter(r=>r.state==='blocked');
   const until=shift(saved.day,90);
   return {saved,report,accepted,pending,blocked,until};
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
    <small>Polazište {current.saved.day} · najnoviji usporedivi trening</small>
   {:else if entries.some(e=>e.report===undefined)}
    <strong>Provjeravam sljedeća trčanja…</strong>
   {:else if entries.some(e=>e.pending.length)}
    <strong>Za provjeru su potrebni uvjeti na ruti.</strong>
   {:else if entries.some(e=>e.report===null)}
    <strong>Provjera ranijih pitanja trenutačno nije dostupna.</strong>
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
     <small>Polazište {s.day} · {end>=entry.until?'završeno':'prati se'} do {entry.until}</small>
     {#if s.question==='carbs'}
      <small>{s.filters.exposure===1?'Dan prije':'Dva prethodna dana'} · {mealLabels[s.filters.meal]??'Svi obroci'}</small>
     {/if}
     {#if report===null}
      <p>Trčanje nije pronađeno ili provjera nije dostupna.</p>
      <button class="btn" onclick={()=>retry++}>Ponovi dohvat provjera</button>
     {:else if report}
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
         {#if $pairConditions[report.anchor.id] && $pairConditions[row.run.id] && (s.filters.weather || s.filters.profile || ['heat','wind','drift'].includes(s.question))}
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
 small{display:block;color:var(--muted);font-size:var(--text-detail)}
 p{margin:.35rem 0}
 button{white-space:normal;min-height:44px;max-width:100%;margin:.35rem .4rem 0 0}
 summary{min-height:44px;align-content:center;cursor:pointer;font-weight:600}
 .date{color:var(--cyan);border:0;background:transparent;text-decoration:underline;padding:0;cursor:pointer}
 article{padding:.75rem 0;border-top:1px solid var(--line);margin-top:.5rem}
 .result{border-left:1px solid var(--line);padding-left:.6rem}
</style>
