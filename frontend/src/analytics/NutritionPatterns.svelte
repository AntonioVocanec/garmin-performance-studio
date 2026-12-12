<script module lang="ts">let lastSpan=28;</script>
<script lang="ts">
 import {tick} from 'svelte';
 import {fiberText} from '../lib/fiber';
 import RunContext,{type RunDetails} from './RunContext.svelte';
 import DiaryCoverage from "./DiaryCoverage.svelte";
 import {analytics,hoursMinutes,numberText as fmt,type PersonalReference} from '../lib/analyticsApi';
 let {date,revision,sourceRefresh,subtype,treadmill}:{date:string;revision:number;sourceRefresh:number;subtype?:string;treadmill:boolean}=$props();
 type M={recorded?:{value:string|null;knownSum:string|null;covered:number;estimated:boolean};value:string|null;knownSum:string|null;unit:string;covered:number;total:number;estimated:boolean};
 type Food={date:string;complete:boolean;entryCount:number;realized:number;pending:Record<string,{entries:number;portions:number}>;metrics:Record<string,M>;targets:Record<string,unknown>;sources:string[]};
 type Run=RunDetails & {id:string;name:string;type:string;distanceMeters:number|null;durationSeconds:number|null;paceSecondsPerKm:number|null;avgHeartRate:number|null;trainingLoad:number|null;rpe:number|null;paceReference:number|null;pulseReference:number|null};
 type Day={date:string;food:Food;health:Record<string,{reference:PersonalReference;source:string;fetchedAt:string|null}>;previousTraining:{date:string;load:number|null;activityCoverage:boolean;activityCount:number};workouts:Run[]};
 type Dist={count:number;median:number|null;q1:number|null;q3:number|null};
 type Group={days:number;start:string;end:string;outcome:Dist;load:Dist;restDays:number;energy:Dist;carbs:Dist;duration:Dist;distance:Dist;priorSleep:Dist;calorieTarget:Dist;types:Record<string,number>};
 type Pattern={nutrient:string;outcome:string;eligible:number;counts:number[];spans:number[];ties:number;threshold:number|null;groups:Group[]};
 type PerformancePattern={
   runDays?:number;nutritionDays?:number;contextDays?:number;
   evidence?:{prior:string;day:string;priorIntake:number;intake:number;delta:number;direction:string}[];
   metric:string;nutrient:string;pairs:number;spanDays:number;direction:'lowerAfterHigher'|'higherAfterHigher'|null;counts:Record<string,number>};
 type Report={performancePatterns?:PerformancePattern[];start:string;end:string;expected:number;coverage:Record<string,number>;pairs:Record<string,Record<string,number>>;rows:Day[];patterns:Pattern[]};
 const runName=(key:string)=>({running:'Trčanje',treadmill_running:'Trčanje na traci',trail_running:'Trail trčanje'} as Record<string,string>)[key]??key.replaceAll('_',' ');
 const names:Record<string,string>={kcal:'Energija',recordedCarbs:'Ugljikohidrati prema dnevniku',carbs:'Ugljikohidrati po EU definiciji',protein:'Proteini',fat:'Masti',fiber:'Vlakna',hrv:'Noćni HRV',restingHeartRate:'Puls u mirovanju',sleepSeconds:'Trajanje sna'};
 let open=$state(false),span=$state(lastSpan),report=$state<Report|null>(null),focus=$state(''),error=$state(''),retry=$state(0);
 let historyHeading:HTMLElement;
 let pairsOpen=$state(false);
 export async function showComparisons(){
   open=true;
   pairsOpen=true;
   await tick();
   historyHeading.focus({preventScroll:true});
   historyHeading.scrollIntoView({block:'start'});
 }
 const recordedDays=$derived((report?.rows??[]).filter(({food})=>
   food.complete && food.entryCount>0 && food.metrics.carbs.recorded?.value!=null
   && food.metrics.carbs.recorded.covered===food.entryCount));
 const recordedPairs=$derived(Object.fromEntries(['hrv','restingHeartRate','sleepSeconds'].map(key=>
   [key,recordedDays.filter(day=>day.health[key]?.reference.delta!=null).length])));
 let row=$derived(report?.rows.find(r=>r.date===focus));
 $effect(()=>{
   revision;sourceRefresh;retry;
   const end=date;lastSpan=span;
   report=null;error='';
   if(!open)return;
   const c=new AbortController();
   const query=new URLSearchParams({end,days:String(span)});
   query.set('subtype',subtype??'running');
   query.set('context','true');
   if(treadmill)query.set('treadmill','true');
   void analytics<Report>('/nutrition-patterns?'+query,c.signal).then(result=>{
     if(!c.signal.aborted&&result.end===end){report=result;focus=end}
   }).catch(()=>{if(!c.signal.aborted)error='Razdoblje nije dostupno. Odaberi današnji ili raniji datum i pokušaj ponovno.'});
   return ()=>c.abort();
 });
 function diary(day:string){const input=document.querySelector<HTMLInputElement>('#date');if(input&&input.value!==day){input.value=day;input.dispatchEvent(new Event('change',{bubbles:true}))}}
 function pace(n:number|null){if(n==null)return '—';const s=Math.round(n);return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')+' min/km'}
 function dist(d:Dist, display:(value:number|null)=>string=fmt){return d.count?display(d.median)+' (Q1–Q3 '+display(d.q1)+' – '+display(d.q3)+', n='+d.count+')':'—'}
</script>
<details class="panel nutrition-details" bind:open>
 <summary bind:this={historyHeading}><strong>Povijest prehrane i oporavka</strong></summary>
 {#if open}
 <label>Razdoblje evidencije <select bind:value={span}><option value={28}>28 dana</option><option value={90}>90 dana</option></select></label>
 {#if error}<p role="alert">{error} <button onclick={()=>retry++}>Pokušaj ponovno</button></p>{:else if !report||!row}<p role="status">Učitavanje lokalne evidencije…</p>{:else}
 {#if report.performancePatterns?.length}
  {@const patterns=report.performancePatterns}
  {@const found=patterns.filter(p=>p.direction)}
  <details class="patterns" bind:open={pairsOpen}>
   <summary>Obrasci prehrane i usporedivih trčanja · {found.length ? 'uočeno '+found.length : 'bez potvrđenog smjera'}</summary>
   <p>{report.start} – {report.end} · {runName(subtype??'running')}{!subtype?' · zadana vrsta kad nema odabranog trčanja':''}</p>
   {#if patterns.every(p=>p.pairs<5)}
    <p>U {span} dana nijedna usporedba nema potrebnih pet parova. Najviše dostupnih parova po usporedbi · <b>{Math.max(...patterns.map(p=>p.pairs))}</b>.</p>
    {#if span===28}<button class="btn" onclick={()=>span=90}>Provjeri zadnjih 90 dana</button>{/if}
   {/if}
   <details>
    <summary>Kako se uparuju trčanja?</summary>
   <p>Za prikaz treba najmanje pet parova različitih datuma, raspon od 14 dana i isti smjer u 80 % parova. Svaki datum koristi se jednom po usporedbi.</p>
   <p>Uparuju se slična trčanja do sedam dana razmaka, uz razliku sna do jednog sata i prethodnog opterećenja do 20 % njihova prosjeka. Tražimo potvrđene, potpune zbrojeve bez procjena.</p>
   <p>Ugljikohidrati prema dnevniku mogu različito uključivati vlakna. To je zasebna opisna usporedba. Isti se treninzi mogu pojaviti u obje definicije. Povezanost ne dokazuje uzrok.</p>
   </details>
   <div class="pattern-grid">
    {#each patterns as p}
     {@const paceMetric=p.metric==='paceSecondsPerKm'}
     {@const unit=p.nutrient==='kcal'?'kcal':'g'}
     <div class="pattern">
      <b>{names[p.nutrient]}</b>
      <span>{paceMetric?'Tempo pri sličnom pulsu':'Puls pri sličnom tempu'}</span>
      {#if p.direction}
       <strong>Nakon većeg unosa {paceMetric?(p.direction==='lowerAfterHigher'?'brži tempo':'sporiji tempo'):(p.direction==='lowerAfterHigher'?'niži puls':'viši puls')} u {p.counts[p.direction]} od {p.pairs} parova.</strong>
      {:else}
       <strong>{p.pairs<5?'Premalo parova':p.spanDays<14?'Prekratko razdoblje':'Smjer nije dosljedan'}</strong>
      {/if}
      <small>Parovi {p.pairs} · raspon {p.spanDays} dana</small>
      {#if p.runDays!=null}<small>Datumi s trčanjem {p.runDays} · s unosom koji zadovoljava uvjete {p.nutritionDays} · uz poznat san i opterećenje {p.contextDays}</small>{/if}
      {#if p.evidence?.length}
       <details>
        <summary>Upareni treninzi</summary>
        <p>Nakon većeg unosa · {paceMetric?'brže':'niži puls'} {p.counts.lowerAfterHigher} · {paceMetric?'sporije':'viši puls'} {p.counts.higherAfterHigher} · jednaki unosi ili mala razlika {p.counts.neutral}.</p>
        {#each p.evidence as pair}
         <p>{pair.prior} → {pair.day}<br/>Dan prije: {fmt(pair.priorIntake)} → {fmt(pair.intake)} {unit}<br/>
          {paceMetric?'Tempo':'Puls'} kasnijeg trčanja: {pair.delta>0?'+':''}{fmt(pair.delta)} {paceMetric?'s/km':'bpm'}.</p>
        {/each}
       </details>
      {/if}
     </div>
    {/each}
   </div>
  </details>
 {/if}
 <DiaryCoverage start={report.start} end={report.end} expected={report.expected}
   coverage={{...report.coverage,recordedCarbs:recordedDays.length}} pairs={{recordedCarbs:recordedPairs,...report.pairs}} {names}/>
 <label>Datum oporavka i izvedbe <select bind:value={focus}>{#each [...report.rows].reverse() as d}<option value={d.date}>{d.date}</option>{/each}</select></label>
 <h4>Prehrana · {row.food.date}</h4>
 <p>{row.food.complete?'Potvrđen dnevnik':'Nepotvrđen dnevnik'} · {row.food.entryCount} evidentiranih unosa, uključujući {row.food.realized} realiziranih planova.
 {#if !row.food.entryCount}{row.food.complete?'Potvrđen dnevnik s nultim evidentiranim unosom.':'Nema evidentiranih unosa.'}{/if}</p>
 {#each Object.entries(row.food.metrics) as [k,m]}
 {#if k==='carbs' && m.recorded}
 <div>Ugljikohidrati prema dnevniku · {m.recorded.value!=null?fmt(m.recorded.value)+' g':m.recorded.knownSum!=null?'najmanje '+fmt(m.recorded.knownSum)+' g':'—'} · {m.recorded.covered}/{m.total} zapisa{m.recorded.estimated?' · s procjenom':''}</div>
 {/if}
 {#if k!=='carbs' || !m.recorded || m.value!=null || m.covered>0}
 <div>{names[k]} · {#if k==='fiber'}{fiberText(m.value??m.knownSum,m.value==null)}{:else}{fmt(m.value??m.knownSum)} {m.unit}{/if}
 {m.value==null?(m.knownSum==null?' · nepoznato':' · djelomični zbroj') : ''}{m.estimated?' · s procjenom':''} · {m.covered}/{m.total} zapisa</div>{/if}{/each}
 <p>Datirani ciljevi · {fmt(row.food.targets.calories)} kcal · ugljikohidrati {fmt(row.food.targets.carbs)} g · proteini {fmt(row.food.targets.protein)} g · masti {fmt(row.food.targets.fat)} g.
 Cilj za ugljikohidrate koristi EU definiciju raspoloživih ugljikohidrata. Preostale planirane porcije · {fmt(row.food.pending.planned?.portions??0)}; pripremljene · {fmt(row.food.pending.prepared?.portions??0)}.</p>
 <a href="#nutrition-diary" onclick={()=>diary(row!.food.date)}>Otvori dnevnik za {row.food.date}</a>
 <h4>Prethodno opterećenje · {row.previousTraining.date}</h4>
 <p>{fmt(row.previousTraining.load)} · evidentirane aktivnosti {row.previousTraining.activityCount} · {row.previousTraining.activityCoverage?'potpun popis':'nepotpun popis'}.</p>
 <h4>Oporavak i trčanja · {row.date}</h4>
 {#each Object.entries(row.health) as [k,m]}
   {@const display=k==='sleepSeconds'?hoursMinutes:fmt}
   <div>{names[k]} · {display(m.reference.current)}{k==='sleepSeconds'?'':' '+m.reference.unit} · osobni medijan {display(m.reference.median28d)} · odstupanje {display(m.reference.delta)}</div>
 {/each}
 {#each row.workouts as a}<p><a href="#activity-details" onclick={()=>document.dispatchEvent(new CustomEvent('analytics:activity-select',{detail:a}))}>{a.name}</a> · {runName(a.type)} · {fmt(a.distanceMeters)} m · {fmt(a.durationSeconds)} s · opterećenje {fmt(a.trainingLoad)} · {pace(a.paceSecondsPerKm)} · {fmt(a.avgHeartRate)} bpm{#if !a.review} · RPE {fmt(a.rpe)}{/if}.
 Prethodnih 7 dana · referentni tempo {pace(a.paceReference)} · puls {fmt(a.pulseReference)} bpm.</p><RunContext run={a} compact/>{:else}<p>Nema evidentiranog trčanja tog datuma.</p>{/each}
 <details><summary>Opisne usporedbe unosa</summary>
 {#each report.patterns as p}<p><b>{names[p.nutrient]} i {names[p.outcome]}</b> · {p.eligible} dokumentiranih dana. Ispod / iznad medijana unosa · {p.counts.join(' / ')}; na medijanu {p.ties}.
 {#if !p.groups.length}Za prikaz treba po 10 datuma uz raspon od 14 dana u obje skupine. Dostupni rasponi · {p.spans.join(' / ')} dana.{/if}</p>
 {#each p.groups as g,i}<p>{i?'Viši':'Niži'} evidentirani unos · {g.start} – {g.end} · {g.days} dana.
 Odstupanje od osobnog medijana {p.outcome==='sleepSeconds'?dist(g.outcome,hoursMinutes):dist(g.outcome)+' '+row.health[p.outcome].reference.unit}.
 Opterećenje {dist(g.load)} · dana bez treninga {g.restDays}. Energija {dist(g.energy)} kcal · ugljikohidrati {dist(g.carbs)} g.
 Trčanje {dist(g.distance)} m · aktivnosti {dist(g.duration)} s · prethodni san {dist(g.priorSleep,hoursMinutes)} · cilj {dist(g.calorieTarget)} kcal · vrste {Object.keys(g.types).join(', ')||'—'}.</p>{/each}{/each}
 <p>Dnevni datumi ne potvrđuju vrijeme obroka u odnosu na san. Razlike među skupinama mogu pratiti i razlike opterećenja ili drugih unosa.</p></details>
 {/if}{/if}
</details>
<style>
 .pattern-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,17rem),1fr));gap:.75rem}
 .pattern{display:flex;flex-direction:column;gap:.3rem;min-width:0;background:var(--surface-hi);border-radius:.7rem;padding:.85rem;overflow-wrap:anywhere}
 .pattern span,.pattern small{color:var(--muted);font-size:var(--text-detail)}
 .pattern strong{margin-top:.25rem}
 .pattern summary{min-height:44px;align-content:center}
 label{display:inline-block;margin:.5rem 0}details details{margin:.7rem 0}p{overflow-wrap:anywhere}select{max-width:100%}</style>
