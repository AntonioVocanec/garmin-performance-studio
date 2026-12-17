<script lang="ts">
 import {onVisibleDate} from '../lib/dashboardViews';
 import {onMount,onDestroy,tick} from 'svelte';
 import {analytics,selectedDate,shift,strideMeters,numberText as fmt} from '../lib/analyticsApi';
 import RunReferencePanel,{type RunReference} from './RunReference.svelte';
 import RunHistory from './RunHistory.svelte';
 import ComparisonSplits from './ComparisonSplits.svelte';
 import RunOverlay from './RunOverlay.svelte';
 interface Run {id:string;date:string;name:string;type:string;distanceMeters:number|null;durationSeconds:number|null;paceSecondsPerKm:number|null;avgHeartRate:number|null;elevationGain:number|null;averageCadence?:number;strideLength?:number;groundContactTime?:number;averagePower?:number;verticalOscillation?:number;verticalRatio?:number;reason?:string;trace?:Record<string,unknown>[];differences?:Record<string,number|null>}
 let open=$state(false),end=$state(''),query=$state(''),offset=$state(0),total=$state(0),runs=$state<Run[]>([]),suggested=$state<Run[]>([]),selected=$state<string[]>([]),same=$state(false),result=$state<{runs:Run[];routeStatus:string;warnings:string[]}|null>(null),error=$state(''),busy=$state(false);
 let report=$state<RunReference|null>(null);
 let windowDays=$state(7);
 let treadmillAnchor=$state('');
 const treadmill=$derived(Boolean(selected[0]) && selected[0]===treadmillAnchor);
 function enableTreadmill(){treadmillAnchor=selected[0];report=null;void search()}
 let controller:AbortController|undefined;
 const pace=(v:number|null)=>{if(v==null)return '—';const n=Math.round(v);return `${Math.floor(n/60)}:${String(n%60).padStart(2,'0')}/km`};
 async function search(){controller?.abort();const c=new AbortController();controller=c;busy=true;error='';try{const r=await analytics<{items:Run[];total:number;suggestions:Run[];comparison?:RunReference}>(`/activities?${new URLSearchParams({start:shift(end,-364),end,q:query,offset:String(offset),reference:selected[0]??'',windowDays:String(windowDays),...(treadmill?{treadmill:"true"}:{})})}`,c.signal);if(!c.signal.aborted){runs=r.items;total=r.total;suggested=r.suggestions;report=r.comparison && r.comparison.activityId===selected[0] && r.comparison.criteria.days===windowDays?r.comparison:null}}catch(e){if(!c.signal.aborted)error=e instanceof Error?e.message:'Pretraga nije dostupna.'}finally{if(controller===c)busy=false}}
 let output=$state<HTMLElement>();
 async function compare(){controller?.abort();const c=new AbortController();controller=c;busy=true;error='';result=null;try{const r=await analytics<{runs:Run[];routeStatus:string;warnings:string[]}>('/running-comparison',c.signal,{activityIds:selected,sameRouteConfirmed:same});if(!c.signal.aborted){
     if(r.runs.length!==selected.length || r.runs.some((row,i)=>String(row.id)!==selected[i]))throw Error('Odabir se promijenio. Ponovi usporedbu.');
     result=r;
     await tick();
     if(!c.signal.aborted && output){
       output.focus({preventScroll:true});
       output.scrollIntoView({block:'start'});
     }
   }}catch(e){if(!c.signal.aborted)error=e instanceof Error?e.message:'Usporedba nije dostupna.'}finally{if(controller===c)busy=false}}
 function choose(id:string,checked:boolean){report=null;selected=checked?[...selected,id]:selected.filter(v=>v!==id);result=null;same=false;void search()}
 onMount(()=>{
   const disclosure=document.querySelector<HTMLDetailsElement>('#running-comparison')!;
   // The details link can arrive before this lazy component is mounted.
   const takeReference=()=>{
     const {referenceRun:id,referenceOffset}=disclosure.dataset;
     delete disclosure.dataset.referenceRun;
     delete disclosure.dataset.referenceOffset;
     if(!id||!/^\d{1,20}$/.test(id))return;
     selected=[id];same=false;query='';result=null;report=null;runs=[];suggested=[];total=0;treadmillAnchor='';
     const page=Number(referenceOffset);
     offset=Number.isSafeInteger(page)&&page>=0&&page%50===0?page:0;
   };
   end=selectedDate();open=disclosure.open;
   const toggle=()=>{
     if(open===disclosure.open)return;
     open=disclosure.open;
     if(open){
       // A trip to the linked activity leaves the reference window intact.
       if(disclosure.dataset.referenceRun || !runs.length || busy || error) {
         takeReference();
         void search()
       }
     }else controller?.abort()
   };
   const change=()=>{controller?.abort();report=null;end=selectedDate();selected=[];same=false;result=null;offset=0;runs=[];suggested=[];if(open){takeReference();void search()}};
   const stop=onVisibleDate('performance',change);
   disclosure.addEventListener('toggle',toggle);
   if(open){takeReference();void search()}
   return ()=>{stop();disclosure.removeEventListener('toggle',toggle)};
 });onDestroy(()=>controller?.abort());
 const metrics=[['distanceMeters','Udaljenost','m'],['durationSeconds','Trajanje','s'],['avgHeartRate','Puls','bpm'],['elevationGain','Uspon','m'],['averageCadence','Kadenca','spm'],['strideLength','Duljina koraka','m'],['groundContactTime','Dodir tla','ms'],['averagePower','Snaga','W'],['verticalOscillation','Vertikalna oscilacija','cm'],['verticalRatio','Vertikalni omjer','%']];
</script>

{#snippet actions()}
 <div class="compare-actions">
 <p>Odabrano {selected.length}/5 <button class="btn" onclick={()=>{controller?.abort();report=null;selected=[];result=null;same=false;suggested=[]}}>Očisti odabir</button></p><label><input type="checkbox" bind:checked={same} onchange={()=>{controller?.abort();result=null}}/> Potvrđujem da su odabrana trčanja na istoj poznatoj ruti</label><p><button class="btn" disabled={selected.length<2||busy} onclick={()=>void compare()}>{busy?'Učitavam…':'Usporedi trčanja'}</button></p>
 </div>
{/snippet}
 <p class="quiet">Odaberi 2–5 trčanja iz zadnjih 365 dana. Prvo je A. Usporedi dionice, kilometre, tempo i puls s drugim trčanjem B.</p>
 <form class="analytics-controls" onsubmit={e=>{e.preventDefault();offset=0;void search()}}><label>Naziv trčanja<input bind:value={query} maxlength="100"/></label><button class="btn">Pretraži</button></form>
 {#if suggested.length}<details><summary>Prijedlozi sličnih aktivnosti</summary>{#each suggested as run}<p>{run.date} · {run.name} · {run.reason} <button class="btn" disabled={selected.includes(run.id)||selected.length>=5} onclick={()=>choose(run.id,true)}>Dodaj u usporedbu</button></p>{/each}</details>{/if}
 {#each runs as run}<div class="analytics-row"><input type="checkbox" id={`compare-run-${run.id}`} checked={selected.includes(run.id)} disabled={!/^\d{1,20}$/.test(run.id)||(!selected.includes(run.id)&&selected.length>=5)} onchange={e=>choose(run.id,e.currentTarget.checked)}/><label for={`compare-run-${run.id}`}>{run.date} · {run.name}<br/><span class="quiet">{fmt(run.distanceMeters==null?null:run.distanceMeters/1000)} km · {pace(run.paceSecondsPerKm)} · {fmt(run.avgHeartRate,0)} bpm</span></label><a href="#activity-details" onclick={()=>document.dispatchEvent(new CustomEvent('analytics:activity-select',{detail:run}))}>Detalji</a></div>
 {#if selected.length>=2 && run.id===selected.at(-1)}{@render actions()}{/if}
 {:else}<p>{busy?'Učitavam aktivnosti…':'Nema dostupnih trčanja u odabranom rasponu ili pretrazi.'}</p>{/each}
 <div class="analytics-controls"><button class="btn" disabled={offset===0} onclick={()=>{offset=Math.max(0,offset-50);void search()}}>Prethodno</button><span>{offset+Math.min(1,total)}–{Math.min(offset+50,total)} od {total}</span><button class="btn" disabled={offset+50>=total} onclick={()=>{offset+=50;void search()}}>Sljedeće</button></div>
 {#if selected.length>=2 && !runs.some(r=>r.id===selected.at(-1))}{@render actions()}{/if}
 {#if error}<p class="analytics-error" role="status">{error}</p>{/if}
 {#if result}
 <div class="comparison-output" bind:this={output} tabindex="-1">
   <ComparisonSplits runs={result.runs}/>
 </div>
 <h3>Cijela trčanja</h3><p><b>{result.routeStatus}</b></p>{#each result.warnings as note}<p class="quiet">{note}</p>{/each}<div class="analytics-table summary-table"><table><thead><tr><th>Pokazatelj</th>{#each result.runs as r}<th>{r.date}<br/>{r.name}</th>{/each}</tr></thead><tbody><tr><th>Tempo</th>{#each result.runs as r}<td>{pace(r.paceSecondsPerKm)}<br/>Razlika {fmt(r.differences?.paceSecondsPerKm)} s/km</td>{/each}</tr>{#each metrics as [key,label,unit]}<tr><th>{label}</th>{#each result.runs as r}<td>{key==='strideLength'?strideMeters(r.strideLength):fmt((r as unknown as Record<string,unknown>)[key])} {unit}{#if key==='elevationGain'||key==='avgHeartRate'}<br/>Razlika {fmt(r.differences?.[key])} {unit}{/if}</td>{/each}</tr>{/each}</tbody></table></div>
 <RunOverlay runs={result.runs}/>{/if}
 {#if selected.length}<label>Referentno razdoblje <select value={String(windowDays)} onchange={e=>{windowDays=Number(e.currentTarget.value);report=null;void search()}}><option value="7">7 dana</option><option value="28">28 dana</option></select></label>{/if}
 {#if report?.subtype==='treadmill_running' && !treadmill}
 <p>Nagib, kalibracija i identitet trake nisu potvrđeni za sve aktivnosti. Usporedba koristi zabilježeni tempo, puls i udaljenost.</p>
 <button class="btn" onclick={enableTreadmill}>Usporedi zabilježene treninge na traci</button>
 {/if}
 {#if report && report.activityId===selected[0]}<RunReferencePanel {report}/>{/if}
 {#if selected[0]}<RunHistory id={selected[0]} {treadmill}/>{/if}


{#if selected.length<2}{@render actions()}{/if}

<style>
 .comparison-output{scroll-margin-top:1rem}
 .compare-actions{padding:.35rem 0;border-bottom:1px solid var(--line)}
 .compare-actions p{margin:.5rem 0}
 .compare-actions p:last-child button{width:100%;min-height:44px}

 .summary-table table{min-width:0;border-collapse:separate;border-spacing:0}
 .summary-table th:first-child{position:sticky;left:0;z-index:1;background:var(--panel,#101b22);min-width:6rem;width:6rem;overflow-wrap:anywhere;box-shadow:1px 0 var(--line)}
 .summary-table th:not(:first-child),.summary-table td{min-width:8rem;white-space:normal;overflow-wrap:anywhere}
 .summary-table th,.summary-table td{padding:.6rem .4rem}
 .analytics-row label{overflow-wrap:anywhere}
</style>
