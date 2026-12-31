<script lang="ts">
 import {analyseRun} from '../lib/selectedRun';
 import {dateText} from '../lib/runPerformance';
 import {stamp} from './insights/studio/data';
 import {onVisibleDate} from '../lib/dashboardViews';
 import {onMount,onDestroy,tick,untrack} from 'svelte';
 import {analytics,selectedDate,shift,strideMeters,numberText as fmt} from '../lib/analyticsApi';
 import RunReferencePanel,{type RunReference} from './RunReference.svelte';
 import RunHistory from './RunHistory.svelte';
 import ComparisonSplits from './ComparisonSplits.svelte';
 import CompareExtras from './insights/CompareExtras.svelte';
 interface Run {id:string;date:string;name:string;type:string;distanceMeters:number|null;durationSeconds:number|null;paceSecondsPerKm:number|null;avgHeartRate:number|null;elevationGain:number|null;averageCadence?:number;strideLength?:number;groundContactTime?:number;averagePower?:number;verticalOscillation?:number;verticalRatio?:number;reason?:string;trace?:Record<string,unknown>[];differences?:Record<string,number|null>}
 let open=$state(false),end=$state(''),query=$state(''),submittedQuery='',offset=$state(0),shownOffset=$state(0),shownQuery='',shownEnd='',total=$state(0),runs=$state<Run[]>([]),suggested=$state<Run[]>([]),selected=$state<string[]>([]),same=$state(false),result=$state<{runs:Run[];routeStatus:string;warnings:string[]}|null>(null),error=$state(''),busy=$state(false);
 let report=$state<RunReference|null>(null);
 type Source=Pick<Run,'id'|'date'|'type'>;
 let phasePair=$state<{a:string;b:string}|null>(null);
 const phasePeer=$derived(phasePair&&result?.runs[0]?.id===phasePair.a ? phasePair.b : null);
 let back=$state<(Source & {fromRecords:boolean})|null>(null);
 let peer=$state<Source|null>(null);
 function returnToRecords(){
   // Let dashboard navigation open the profile and position it first.
   requestAnimationFrame(()=>requestAnimationFrame(()=>{
     if(location.hash!=='#garmin-performance-profile')return;
     const history=document.getElementById('record-history');
     history?.focus({preventScroll:true});
     history?.scrollIntoView({block:'start',behavior:'instant'});
   }));
 }
 function valid(run:Source){
   return run && typeof run.id==='string' && /^\d{1,20}$/.test(run.id) &&
     /^\d{4}-\d\d-\d\d$/.test(run.date) && Number.isFinite(Date.parse(run.date)) && shift(run.date,0)===run.date &&
     ['running','track_running','trail_running','treadmill_running'].includes(run.type);
 }
 const fromA=(value?:number|null)=>value==null?'—':fmt(value===0?0:-value);
 let windowDays=$state(7);
 let treadmillAnchor=$state('');
 const treadmill=$derived(Boolean(selected[0]) && selected[0]===treadmillAnchor);
 function enableTreadmill(){treadmillAnchor=selected[0];report=null;void search()}
 let controller:AbortController|undefined;
 const pace=(v:number|null)=>{if(v==null)return '—';const n=Math.round(v);return `${Math.floor(n/60)}:${String(n%60).padStart(2,'0')}/km`};
 async function search(){controller?.abort();const c=new AbortController();controller=c;busy=true;error='';
   const requested={offset,query:submittedQuery,end};
   if(shownQuery!==requested.query||shownEnd!==requested.end){runs=[];suggested=[];total=0;report=null;shownOffset=0;}
   try{const r=await analytics<{items:Run[];total:number;suggestions:Run[];comparison?:RunReference}>(`/activities?${new URLSearchParams({start:shift(end,-364),end,q:requested.query,offset:String(requested.offset),reference:selected[0]??'',windowDays:String(windowDays),...(treadmill?{treadmill:"true"}:{})})}`,c.signal);if(!c.signal.aborted){
     // The catalogue can shrink between two local reads (e.g. renamed or re-dated runs).
     const lastOffset=r.total>0?Math.floor((r.total-1)/50)*50:0;
     if(r.total>0 && !r.items.length && requested.offset>lastOffset){offset=lastOffset;void search();return}
     shownOffset=r.total>0?requested.offset:0;offset=shownOffset;shownQuery=requested.query;shownEnd=requested.end;runs=r.items;total=r.total;suggested=r.suggestions;report=r.comparison && r.comparison.activityId===selected[0] && r.comparison.criteria.days===windowDays?r.comparison:null}}catch(e){if(!c.signal.aborted){offset=shownOffset;error=e instanceof Error?e.message:'Pretraga nije dostupna.'}}finally{if(controller===c)busy=false}}
 let output=$state<HTMLElement>();
 async function compare(passive=false){controller?.abort();const c=new AbortController();controller=c;busy=true;error='';if(!passive)result=null;try{const r=await analytics<{runs:Run[];routeStatus:string;warnings:string[]}>('/running-comparison',c.signal,{activityIds:selected,sameRouteConfirmed:same});if(!c.signal.aborted){
     if(r.runs.length!==selected.length || r.runs.some((row,i)=>String(row.id)!==selected[i]))throw Error('Odabir se promijenio. Ponovi usporedbu.');
     if(r.runs.some(row=>[back,peer].some(source=>source?.id===row.id && source.date!==row.date)))throw Error('Datumi trčanja ne odgovaraju odabranom paru.');
     result=r;
     await tick();
     if(!passive && !c.signal.aborted && output){
       output.focus({preventScroll:true});
       output.scrollIntoView({block:'start'});
     }
   }}catch(e){if(!c.signal.aborted)error=e instanceof Error?e.message:'Usporedba nije dostupna.'}finally{if(controller===c)busy=false}}
 function choose(id:string,checked:boolean){report=null;selected=checked?[...selected,id]:selected.filter(v=>v!==id);result=null;same=false;void search()}
 let published=$state(false),revision=$state(0);
 async function refreshArchive(){
   revision++;
   // The existing comparison endpoint only reads the local archive. Retain the
   // current pair, unpublished search text, measurement window and keyboard focus.
   const previous=result;
   if(runs.length||!previous)await search();
   if(previous&&result===previous&&open&&!busy&&!error)await compare(true);
 }
 $effect(()=>{
   if(published&&open&&!busy){
     published=false;
     untrack(()=>void refreshArchive());
   }
 });
 onMount(()=>{
   const disclosure=document.querySelector<HTMLDetailsElement>('#running-comparison')!;
   // The details link can arrive before this lazy component is mounted.
   function enter(){
     const raw=disclosure.dataset.analysisPair;
     delete disclosure.dataset.analysisPair;
     if(raw){
       controller?.abort();
       selected=[];same=false;query='';submittedQuery='';offset=0;result=null;report=null;runs=[];suggested=[];total=0;treadmillAnchor='';back=null;peer=null;
       delete disclosure.dataset.referenceRun;
       delete disclosure.dataset.referenceOffset;
       try{
         const {a,b,flexiblePhases,origin}=JSON.parse(raw);
         if(!valid(a) || (b!=null && (!valid(b)||b.id===a.id)))throw Error();
         back={...a,fromRecords:origin==='records'};peer=b??null;phasePair=b&&flexiblePhases===true?{a:a.id,b:b.id}:null;
         end=b && b.date>a.date?b.date:a.date;
         selected=b?[a.id,b.id]:[a.id];
         if(b){void compare();return}
         void search();
       }catch{error='Odabir nije valjan. Ponovno odaberi trčanje.';busy=false}
       return;
     }
     takeReference();void search();
   }
   const takeReference=()=>{
     const {referenceRun:id,referenceOffset}=disclosure.dataset;
     phasePair=null;
     delete disclosure.dataset.referenceRun;
     delete disclosure.dataset.referenceOffset;
     if(!id||!/^\d{1,20}$/.test(id))return;
     back=null;peer=null;end=selectedDate();selected=[id];same=false;query='';submittedQuery='';result=null;report=null;runs=[];suggested=[];total=0;treadmillAnchor='';
     const page=Number(referenceOffset);
     offset=Number.isSafeInteger(page)&&page>=0&&page%50===0?page:0;
   };
   end=selectedDate();open=disclosure.open;
   const toggle=()=>{
     if(open===disclosure.open)return;
     open=disclosure.open;
     if(open){
       // A trip to the linked activity leaves the reference window intact.
       if(disclosure.dataset.analysisPair || disclosure.dataset.referenceRun || (!runs.length && !result) || busy || error) {
         enter()
       }
     }else controller?.abort()
   };
   const change=()=>{controller?.abort();phasePair=null;report=null;back=null;peer=null;end=selectedDate();selected=[];same=false;result=null;offset=0;runs=[];suggested=[];if(open)enter()};
   const stop=onVisibleDate('performance',change,()=>{
     if(disclosure.open&&!disclosure.closest('[hidden]'))published=true;
   });
   disclosure.addEventListener('toggle',toggle);
   if(open)enter()
   return ()=>{stop();disclosure.removeEventListener('toggle',toggle)};
 });onDestroy(()=>controller?.abort());
 const metrics=[['distanceMeters','Udaljenost','m'],['durationSeconds','Trajanje','s'],['avgHeartRate','Puls','bpm'],['elevationGain','Uspon','m'],['averageCadence','Kadenca','spm'],['strideLength','Duljina koraka','m'],['groundContactTime','Dodir tla','ms'],['averagePower','Snaga','W'],['verticalOscillation','Vertikalna oscilacija','cm'],['verticalRatio','Vertikalni omjer','%']];
</script>

{#snippet actions()}
 <div class="compare-actions">
 <p>Odabrano {selected.length}/5 <button class="btn" onclick={()=>{controller?.abort();report=null;selected=[];result=null;same=false;suggested=[]}}>Očisti odabir</button></p><label><input type="checkbox" bind:checked={same} onchange={()=>{controller?.abort();result=null}}/> Potvrđujem da su odabrana trčanja na istoj poznatoj ruti</label><p><button class="btn" disabled={selected.length<2||busy} onclick={()=>void compare()}>{busy?'Učitavam…':'Usporedi trčanja'}</button></p>
 </div>
{/snippet}
 {#if back}
   {@const source=back}
   {#if source.fromRecords}
     <p><a class="btn back-analysis" href="#garmin-performance-profile" onclick={returnToRecords}>← Povratak na osobne rekorde</a></p>
   {:else}
     <p><a class="btn back-analysis" href="#run-analysis" onclick={()=>analyseRun({activityId:source.id,activityType:source.type,date:source.date})}>← Povratak u Analizu trčanja · {dateText(source.date)}</a></p>
   {/if}
   {#if !runs.length && !busy}<button class="btn" onclick={()=>void search()}>Prikaži popis trčanja</button>{/if}
   {#if selected.length===1 && selected[0]===source.id}
     <p>Trčanje A · {dateText(source.date)} {source.fromRecords?'iz osobnih rekorda':'iz Analize'}. Odaberi drugo trčanje.</p>
   {/if}
 {/if}
 {#if back?.fromRecords}
   <p class="quiet">Popis obuhvaća 365 dana do {dateText(end)} Možeš usporediti 2–5 trčanja.</p>
 {:else}
   <p class="quiet">Odaberi 2–5 trčanja iz zadnjih 365 dana. Prvo je A. Usporedi dionice, kilometre, tempo i puls s drugim trčanjem B.</p>
 {/if}
 <form class="analytics-controls" onsubmit={e=>{e.preventDefault();submittedQuery=query;offset=0;void search()}}><label>Naziv trčanja<input bind:value={query} maxlength="100"/></label><button class="btn">Pretraži</button></form>
 {#if suggested.length}<details><summary>Prijedlozi sličnih aktivnosti</summary>{#each suggested as run}<p>{stamp(run)} · {run.name} · {run.reason} <button class="btn" disabled={selected.includes(run.id)||selected.length>=5} onclick={()=>choose(run.id,true)}>Dodaj u usporedbu</button></p>{/each}</details>{/if}
 {#each runs as run}<div class="analytics-row"><input type="checkbox" id={`compare-run-${run.id}`} checked={selected.includes(run.id)} disabled={!/^\d{1,20}$/.test(run.id)||(!selected.includes(run.id)&&selected.length>=5)} onchange={e=>choose(run.id,e.currentTarget.checked)}/><label for={`compare-run-${run.id}`}>{stamp(run)} · {run.name}<br/><span class="quiet">{fmt(run.distanceMeters==null?null:run.distanceMeters/1000)} km · {pace(run.paceSecondsPerKm)} · {fmt(run.avgHeartRate,0)} bpm</span></label><a href="#activity-details" onclick={()=>document.dispatchEvent(new CustomEvent('analytics:activity-select',{detail:run}))}>Detalji</a></div>
 {#if selected.length>=2 && run.id===selected.at(-1)}{@render actions()}{/if}
 {:else}{#if !error&&(!back||busy||query)}<p>{busy?'Učitavam aktivnosti…':'Nema dostupnih trčanja u odabranom rasponu ili pretrazi.'}</p>{/if}{/each}
 {#if total>0}<div class="analytics-controls"><button class="btn" disabled={busy||shownOffset===0} onclick={()=>{offset=Math.max(0,shownOffset-50);void search()}}>Prethodno</button><span>{shownOffset+Math.min(1,total)}–{Math.min(shownOffset+50,total)} od {total}</span><button class="btn" disabled={busy||shownOffset+50>=total} onclick={()=>{offset=shownOffset+50;void search()}}>Sljedeće</button></div>{/if}
 {#if selected.length>=2 && !runs.some(r=>r.id===selected.at(-1))}{@render actions()}{/if}
 {#if error}<p class="analytics-error" role="status">{error}</p>{/if}
 {#if result}
 <div class="comparison-output" bind:this={output} tabindex="-1">
   <ComparisonSplits runs={result.runs} {phasePeer}/>
 </div>
 <h3>Cijela trčanja</h3><p class="quiet">Razlika = A − trčanje u stupcu. Negativna razlika tempa znači da je A brži.</p><p><b>{result.routeStatus}</b></p>{#each result.warnings as note}<p class="quiet">{note}</p>{/each}<div class="analytics-table summary-table"><table><thead><tr><th>Pokazatelj</th>{#each result.runs as r,i}<th>{'ABCDE'[i]} · {stamp(r)}<br/>{r.name}</th>{/each}</tr></thead><tbody><tr><th>Tempo</th>{#each result.runs as r}<td>{pace(r.paceSecondsPerKm)}<br/>Razlika {fromA(r.differences?.paceSecondsPerKm)} s/km</td>{/each}</tr>{#each metrics as [key,label,unit]}<tr><th>{label}</th>{#each result.runs as r}<td>{key==='strideLength'?strideMeters(r.strideLength):fmt((r as unknown as Record<string,unknown>)[key])} {unit}{#if key==='elevationGain'||key==='avgHeartRate'}<br/>Razlika {fromA(r.differences?.[key])} {unit}{/if}</td>{/each}</tr>{/each}</tbody></table></div>
 {#key result}<CompareExtras runs={result.runs}/>{/key}{/if}
 {#if selected.length}<label>Referentno razdoblje <select value={String(windowDays)} onchange={e=>{windowDays=Number(e.currentTarget.value);report=null;void search()}}><option value="7">7 dana</option><option value="28">28 dana</option></select></label>{/if}
 {#if report?.subtype==='treadmill_running' && !treadmill}
 <p>Nagib, kalibracija i identitet trake nisu potvrđeni za sve aktivnosti. Usporedba koristi zabilježeni tempo, puls i udaljenost.</p>
 <button class="btn" onclick={enableTreadmill}>Usporedi zabilježene treninge na traci</button>
 {/if}
 {#if report && report.activityId===selected[0]}<RunReferencePanel {report}/>{/if}
 {#if selected[0]}<RunHistory id={selected[0]} {treadmill} {revision}/>{/if}


{#if selected.length<2}{@render actions()}{/if}

<style>
 .back-analysis{display:inline-flex;align-items:center;min-height:var(--studio-ui-touch,44px);white-space:normal;overflow-wrap:anywhere}
 .comparison-output{scroll-margin-top:1rem}
 .compare-actions{padding:.35rem 0;border-bottom:1px solid var(--line)}
 .compare-actions p{margin:.5rem 0}
 .compare-actions p:last-child button{width:100%;min-height:var(--studio-ui-touch,44px)}

 .summary-table table{min-width:0;border-collapse:separate;border-spacing:0}
 .summary-table th:first-child{position:sticky;left:0;z-index:1;background:var(--panel,var(--ui-panel));min-width:6rem;width:6rem;overflow-wrap:anywhere;box-shadow:1px 0 var(--line)}
 .summary-table th:not(:first-child),.summary-table td{min-width:8rem;white-space:normal;overflow-wrap:anywhere}
 .summary-table th,.summary-table td{padding:.6rem .4rem}
 .analytics-row label{overflow-wrap:anywhere}
</style>
