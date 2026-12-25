<script lang="ts">
 import {numberText as fmt} from '../lib/analyticsApi';
 import {shortDay} from '../lib/trainingFuel';
 import {structuralReason,matchingReason,middle,intake,type EvidenceResult,type EvidenceFilters,type EvidenceReport,type EvidenceRow} from '../lib/runEvidence';

 let {result,filters,report,openDiary}:{
   result:EvidenceResult;filters:EvidenceFilters;report:EvidenceReport;openDiary:(d:string)=>void
 }=$props();
 const pace=$derived(filters.metric==='paceSecondsPerKm');
 const section=$derived(report.section);
 const performanceOnly=$derived({...filters,sleep:false,load:false,energy:false,weather:false,profile:section?filters.profile:false});
 const comparable=$derived(result.rows.filter(row=>
   !structuralReason(row.run,filters.allowUnknown)&&(!filters.sectionRoute||row.run.section?.sameRoute===true) &&
   !matchingReason(result.anchor,row,performanceOnly)));
 const unique=$derived(comparable.filter((row,i)=>comparable.findIndex(x=>x.run.date===row.run.date)===i));
 const raw=$derived(section?unique:result.rows.filter(row=>!structuralReason(row.run,filters.allowUnknown)));
 const known=$derived(raw.filter(r=>intake(r.run,filters).carbs!=null));
 const diaryLinks=$derived.by(()=>{
   const dates=new Set<string>();
   for(const row of raw){
     for(const d of row.run.food.slice(0,filters.exposure)){
       const m=filters.meal==='all'?d:d.meals[filters.meal];
       if(!d.complete||!m?.entries||m.carbs==null||m.estimated)dates.add(d.date);
     }
   }
   return Array.from(dates).sort().reverse().slice(0,2);
 });
 function formatPace(n:number|null){
   if(n==null)return '—';
   const sec=Math.round(n);
   return Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0')+' min/km';
 }
 const metric=(row:EvidenceRow)=>pace?row.run.paceSecondsPerKm:row.run.avgHeartRate;
 const delta=$derived.by(()=>{
   const day=metric(result.anchor);
   const ref=middle(unique.map(row=>metric(row)!));
   return day==null||ref==null?null:day-ref;
 });
 const obstacles=$derived.by(()=>{
   const counts=new Map<string,number>();
   for(const row of known){
     if(row.reason)counts.set(row.reason,1+(counts.get(row.reason)??0));
   }
   return Array.from(counts).sort((a,b)=>b[1]-a[1]);
 });
</script>
<div class="answer">
 {#if section && report.anchor.reason}
  <p>Za odabrani raspon ne možemo potvrditi mjerenja. Prosjek cijelog treninga nije uključen.</p>
 {:else}
  {#if section}
   <p><b>Izvedba na jednakoj udaljenosti</b></p>
   <p>Usporedivi datumi · {unique.length}. {#if delta!=null}
     {pace?'Tempo pri sličnom pulsu':'Puls pri sličnom tempu'} {Math.abs(delta)<.05?'jednak je medijanu':(pace?'je '+fmt(Math.abs(delta))+' s/km '+(delta>0?'sporiji':'brži'):'je '+fmt(Math.abs(delta))+' bpm '+(delta>0?'viši':'niži'))}.
    {/if}</p>
   <small>Prije filtara dnevnika, sna i opterećenja. Razlika sama ne objašnjava utjecaj UH.</small>
  {:else}
   <p>{report.days} dana: {result.rows.length} trčanja, {raw.length} za usporedbu.</p>
  {/if}
  {#if raw.length}
   <p>Potpuni zapisi UH: {known.length}/{raw.length}. Usporedivih: {result.included.length}.</p>
   {#if !known.length}
    <p>Nedostaju usporedivi zapisi o prehrani. Provjeri dnevnik samo ako znaš što je pojedeno.</p>
   {:else if obstacles.length && !result.anchor.reason && result.included.length<3}
    <p>Razlozi isključenja uz poznat unos · {obstacles.slice(0,3).map(([reason,n])=>reason+' ('+n+')').join(' · ')}.</p>
   {/if}
   {#if !result.included.length && !result.anchor.reason}
    {#each diaryLinks as date}
     <a href="#nutrition-diary" onclick={()=>openDiary(date)}>Otvori unos · {shortDay(date)}</a>
    {/each}
   {/if}
  {:else if section?.pendingRuns}
   <p>Preostaju neobrađene dionice. Učitaj još jednu skupinu iznad rezultata.</p>
  {:else if result.rejected.length}
   <p>Najčešća prepreka · {result.rejected[0].reason.toLocaleLowerCase('hr')} ({result.rejected[0].count}).</p>
  {/if}
  {#if section && comparable.length}
   <details>
    <summary>Izmjerene vrijednosti za usporedbu izvedbe</summary>
    {#each [result.anchor,...unique] as row}
      {@const r=row.run}
      <div class="record">
       <b>{r===result.anchor.run?'Odabrano · ':''}{shortDay(r.date)}</b>
       <span>{fmt(r.avgHeartRate)} bpm · {formatPace(r.paceSecondsPerKm)} · uspon {fmt(r.elevationGain)} m</span>
       <small>Cijelo trčanje {fmt(r.section?.totalMeters)} m · trag {fmt((r.section?.coverage??0)*100)} % · puls {fmt((r.section?.pulseCoverage??0)*100)} %</small>
       {#if r.section?.stoppedSeconds}<small>Zaustavljanje {fmt(r.section.stoppedSeconds)} s · u kretanju {formatPace(r.section.movingPace)}</small>{/if}
      </div>
    {/each}
   </details>
  {/if}
 {/if}
</div>
<style>
 .answer{border-bottom:1px solid var(--line);margin:0 0 .55rem;padding:0 0 .45rem}
 p,.record,summary,a{font-size:var(--studio-ui-text-detail,var(--text-detail));line-height:1.55}
 p{margin:.22rem 0}b{color:var(--mint)}
 small{display:block;color:var(--muted);font-size:var(--text-caption)}
 .record{display:grid;gap:.12rem;padding:.45rem 0;border-top:1px solid var(--line)}
 summary{min-height:var(--studio-ui-touch,44px);align-content:center;color:var(--cyan);cursor:pointer}
 a{display:inline-flex;align-items:center;min-height:var(--studio-ui-touch,44px);margin-right:.65rem}
</style>
