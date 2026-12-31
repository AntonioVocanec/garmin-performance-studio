<script module lang="ts">let lastSpan=28;</script>
<script lang="ts">
 import {distinctCarbs} from '../lib/runEvidence';
 import {tick} from 'svelte';
 import {fiberText} from '../lib/fiber';
 import RunContext,{type RunDetails} from './RunContext.svelte';
 import DiaryCoverage from "./DiaryCoverage.svelte";
 import {analytics,hoursMinutes,numberText as fmt,type PersonalReference} from '../lib/analyticsApi';
 let {date,revision,sourceRefresh,subtype,treadmill,metric}:{date:string;revision:number;sourceRefresh:number;subtype?:string;treadmill:boolean;metric?:string}=$props();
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
 const names:Record<string,string>={kcal:'Energija',carbs:'Ugljikohidrati',protein:'Proteini',fat:'Masti',fiber:'Vlakna',hrv:'Noćni HRV',restingHeartRate:'Puls u mirovanju',sleepSeconds:'Trajanje sna'};
 const measures=[['avgHeartRate','Puls pri sličnom tempu'],['paceSecondsPerKm','Tempo pri sličnom pulsu']] as const;
 let open=$state(false),span=$state(lastSpan),report=$state<Report|null>(null),focus=$state(''),error=$state(''),retry=$state(0);
 let historyHeading:HTMLElement;
 let pairsOpen=$state(false);
 let chosenMetric=$state(''),exposure=$state('carbs');
 const available=$derived(measures.filter(([key])=>report?.performancePatterns?.some(p=>p.metric===key)));
 const measure=$derived(available.find(([key])=>key===(chosenMetric||metric))??available[0]);
 const patterns=$derived((report?.performancePatterns??[]).filter(p=>p.metric===measure?.[0]));
 const diaryPattern=$derived(patterns.find(p=>p.nutrient==='recordedCarbs'));
 const euPattern=$derived(patterns.find(p=>p.nutrient==='carbs'));
 // Select one complete series before considering the direction of any result.
 const carbs=$derived(diaryPattern && (!euPattern || diaryPattern.pairs>=euPattern.pairs)?diaryPattern:euPattern);
 const energy=$derived(patterns.find(p=>p.nutrient==='kcal'));
 const pattern=$derived(exposure==='kcal' && energy?energy:carbs??energy);
 const paceMetric=$derived(pattern?.metric==='paceSecondsPerKm');
 const comparisons=$derived((pattern?.evidence??[]).map(pair=>{
   const tied=fmt(pair.priorIntake)===fmt(pair.intake) ||
     (pattern?.nutrient!=='kcal' && !distinctCarbs(pair.priorIntake,pair.intake));
   const priorLower=tied || pair.priorIntake<pair.intake;
   return {lower:Math.min(pair.priorIntake,pair.intake),higher:Math.max(pair.priorIntake,pair.intake),
     first:priorLower?pair.prior:pair.day,second:priorLower?pair.day:pair.prior,
     roundedTie:tied && pair.priorIntake!==pair.intake,
     // API delta is chronological. Here a positive difference means worse after less intake.
     delta:tied?null:priorLower?-pair.delta:pair.delta};
 }));
 const roundedTie=$derived(comparisons.some(p=>p.roundedTie));
 const counts=$derived.by(()=>{
   if(!roundedTie)return pattern?.counts;
   const threshold=paceMetric?5:3;
   const lowerAfterHigher=comparisons.filter(p=>p.delta!=null&&p.delta>=threshold).length;
   const higherAfterHigher=comparisons.filter(p=>p.delta!=null&&p.delta<=-threshold).length;
   return {lowerAfterHigher,higherAfterHigher,neutral:comparisons.length-lowerAfterHigher-higherAfterHigher};
 });
 const direction=$derived(pattern?.direction && counts && pattern.pairs>=5 && pattern.spanDays>=14 &&
   counts[pattern.direction]*5>=pattern.pairs*4?pattern.direction:null);
 const differences=$derived(comparisons.flatMap(p=>p.delta===null?[]:[p.delta]).sort((a,b)=>a-b));
 const median=$derived(differences.length && comparisons.length===pattern?.pairs?
   (differences[Math.floor((differences.length-1)/2)]+differences[Math.floor(differences.length/2)])/2:null);
 function change(delta:number){
   if(Math.abs(delta)<.05)return paceMetric?'0 s/km · jednak tempo':'0 bpm · jednak puls';
   return (delta>0?'+':'−')+fmt(Math.abs(delta))+(paceMetric?' s/km '+(delta>0?'sporije':'brže'):' bpm '+(delta>0?'viši puls':'niži puls'));
 }
 function carbSeries(m:M){
   const recorded=m.recorded;
   if(!recorded)return {amount:m,diary:false};
   const full=(x:Pick<M,'value'|'covered'>)=>x.covered===m.total && x.value!=null;
   const diary=full(recorded)||(!full(m)&&recorded.covered>=m.covered);
   return {amount:diary?recorded:m,diary};
 }
 $effect(()=>{date;subtype;chosenMetric='';exposure='carbs'});
 export async function showComparisons(){
   chosenMetric='';
   exposure='carbs';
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
 const diaryCoverage=$derived(recordedDays.length>0&&recordedDays.length>=(report?.coverage.carbs??0));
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
 <small>Razdoblje vrijedi za ovu povijest prehrane i oporavka.</small>
 <label>Razdoblje evidencije <select bind:value={span}><option value={28}>28 dana</option><option value={90}>90 dana</option></select></label>
 {#if error}<p role="alert">{error} <button onclick={()=>retry++}>Pokušaj ponovno</button></p>{:else if !report||!row}<p role="status">Učitavanje lokalne evidencije…</p>{:else}
 {#if subtype==='treadmill_running' && !treadmill}
  <p>Za usporedbu na traci prvo uključi opciju „Usporedi zabilježene treninge na traci“ uz odabrano trčanje.</p>
 {:else if pattern && counts}
  {@const p=pattern}
  {@const kcal=p.nutrient==='kcal'}
  {@const unit=kcal?'kcal':'g'}
  <details class="patterns" bind:open={pairsOpen}>
   <summary>Obrasci prehrane i usporedivih trčanja</summary>
   <small>Razdoblje, pokazatelj izvedbe i odabir UH ili energije vrijede za ove obrasce.</small>
   <div class="controls">
    {#if available.length>1}
     <label>Pokazatelj izvedbe
      <select aria-label="Pokazatelj izvedbe" value={measure[0]} onchange={e=>chosenMetric=e.currentTarget.value}>
       {#each available as [key,title]}<option value={key}>{title}</option>{/each}
      </select>
     </label>
    {:else}<b>{measure?.[1]}</b>{/if}
    {#if carbs && energy}
     <label>Dan prije trčanja
      <select aria-label="Dan prije trčanja" bind:value={exposure}><option value="carbs">Ugljikohidrati</option><option value="kcal">Energija</option></select>
     </label>
    {/if}
   </div>
   <section class="pattern" aria-label="Osobni obrazac">
    <h4>{kcal?'Energija':'UH'} i {paceMetric?'tempo':'puls'} · {runName(subtype??'running')}</h4>
    {#if direction}
     <strong>Nakon većeg unosa {paceMetric?(direction==='lowerAfterHigher'?'brži tempo':'sporiji tempo'):(direction==='lowerAfterHigher'?'niži puls':'viši puls')} u {counts[direction]} od {p.pairs} parova.</strong>
    {:else if p.pairs===0}
     <strong>Još nema para za usporedbu.</strong>
    {:else}
     <strong>{p.pairs<5?'Premalo parova za zaključak':p.spanDays<14?'Prekratko razdoblje':'Smjer nije dosljedan'} · {p.pairs} {p.pairs===1?'par':p.pairs<5?'para':'parova'}.</strong>
    {/if}
    {#if median!==null}
     <small>{paceMetric?'Tempo':'Puls'} uz manji unos − {paceMetric?'tempo':'puls'} uz veći unos.</small>
     <p>Uz manji unos · <b>{change(median)}</b> <small>(medijan razlika za parove s različitim unosom, n = {differences.length})</small></p>
    {:else if comparisons.length>0 && !differences.length}
     <p>U svim prikazanim parovima unos je jednak na prikazanoj preciznosti.</p>
    {/if}
    {#if roundedTie}<small>Unosi koji se razlikuju premalo za usporedbu ne ulaze u medijan razlika.</small>{/if}
    {#if p.runDays!=null && p.nutritionDays!=null && p.contextDays!=null}
     <dl aria-label="Od trčanja do parova">
      <div><dt>Dani s trčanjem</dt><dd>{p.runDays}</dd></div>
      <div><dt>Potpun unos</dt><dd>{p.nutritionDays}</dd></div>
      <div><dt>Poznat san i opterećenje</dt><dd>{p.contextDays}</dd></div>
      <div><dt>Parovi</dt><dd>{p.pairs}</dd></div>
     </dl>
    {/if}
    {#if p.pairs<5}
     {#if report.performancePatterns?.every(other=>other.pairs<5)}
      <p>U {span} dana nijedna usporedba nema potrebnih pet parova.</p>
     {:else}<p>Za ovu usporedbu treba barem pet parova.</p>{/if}
     {#if !p.pairs && p.nutritionDays!=null && p.contextDays!=null}
      <p>{p.nutritionDays<2?'Potvrdi potpune dnevnike prije još sličnih trčanja.':p.contextDays<2?'Za uparivanje trebaju i podaci o snu i opterećenju za barem dva datuma.':kcal?'Nema parova s različitim unosom energije koji zadovoljavaju sve uvjete usporedbe.':'Nema parova koji zadovoljavaju sve uvjete. Uz sličan trening, san i opterećenje unutar sedam dana, za UH je potrebna razlika od barem 5 g i 10 % prosjeka obaju unosa.'}</p>
     {/if}
     {#if span===28}<button class="btn" onclick={()=>span=90}>Provjeri zadnjih 90 dana</button>{/if}
    {/if}
    <small>Opća povijest po vrsti trčanja. Parovi su iz prethodnih {span} dana bez odabranog datuma. Mogu imati drukčiju namjenu i udaljenost od odabranog treninga. Za provjeru tog treninga otvori „Istraži prehranu i izvedbu”. Povezanost ne dokazuje uzrok.</small>
    {#if comparisons.length}
     <details>
      <summary>Upareni treninzi</summary>
      <p>Datumi označuju trčanja. Dan prije svakog trčanja · manji → veći unos. Razlika prikazuje {paceMetric?'tempo':'puls'} nakon manjeg unosa u odnosu na veći.</p>
      <ul>
       {#each comparisons as pair}
        <li>
         <small>{pair.first} → {pair.second}</small>
         <b>{fmt(pair.lower)} → {fmt(pair.higher)} {unit}</b>
         <span>{pair.delta===null?'Jednak unos ili premala razlika · izostavljeno iz medijana':change(pair.delta)}</span>
        </li>
       {/each}
      </ul>
     </details>
    {/if}
    <details>
     <summary>Kako se uparuju trčanja?</summary>
     <p>Za isticanje obrasca treba najmanje pet parova u rasponu od 14 dana i isti smjer u 80 % parova. Trenutačni raspon iznosi {p.spanDays} dana. Svaki datum ulazi najviše jednom u ovu usporedbu.</p>
     <p>Uparuju se slična trčanja u razmaku do sedam dana uz razliku {paceMetric?'pulsa do 5 bpm':'tempa do 10 s/km'}, sna do jednog sata i prethodnog opterećenja do 20 % prosjeka. Tražimo potvrđene, potpune zbrojeve bez procjena.</p>
     {#if !kcal}
      <p>Za sve parove koristimo {p.nutrient==='recordedCarbs'?'UH iz dnevnika. Izvori mogu različito računati vlakna.':'raspoložive UH prema EU definiciji.'} Prednost ima izvor s više parova, a pri jednakom broju dnevnik.</p>
     {/if}
     <p>Za UH tražimo razliku od najmanje 5 g i 10 % prosjeka oba unosa. Razlike izvedbe ispod {paceMetric?'5 s/km':'3 bpm'} i jednaki unosi ne podupiru nijedan smjer. Nakon većeg unosa · {paceMetric?'brže':'niži puls'} {counts.lowerAfterHigher} · {paceMetric?'sporije':'viši puls'} {counts.higherAfterHigher} · neutralno {counts.neutral}.</p>
    </details>
   </section>
  </details>
 {/if}
 <DiaryCoverage start={report.start} end={report.end} expected={report.expected}
   coverage={diaryCoverage?{...report.coverage,carbs:recordedDays.length}:report.coverage}
   pairs={diaryCoverage?{...report.pairs,carbs:recordedPairs}:report.pairs} {diaryCoverage} {names}/>
 <label>Datum oporavka i izvedbe <select bind:value={focus}>{#each [...report.rows].reverse() as d}<option value={d.date}>{d.date}</option>{/each}</select></label>
 <h4>Prehrana · {row.food.date}</h4>
 <p>{row.food.complete?'Potvrđen dnevnik':'Nepotvrđen dnevnik'} · {row.food.entryCount} evidentiranih unosa, uključujući {row.food.realized} realiziranih planova.
 {#if !row.food.entryCount}{row.food.complete?'Potvrđen dnevnik s nultim evidentiranim unosom.':'Nema evidentiranih unosa.'}{/if}</p>
 {#each Object.entries(row.food.metrics) as [k,m]}
 {#if k==='carbs'}
  {@const series=carbSeries(m)}
  {@const amount=series.amount}
  {@const complete=amount.value!=null && amount.covered===m.total && amount.covered>0}
  {@const partial=amount.covered>0 && amount.knownSum!=null}
  <div class="daily-carbs">Ugljikohidrati · <b>{complete?fmt(amount.value)+' g':partial?'najmanje '+fmt(amount.knownSum)+' g':'nepoznato'}</b> · {amount.covered}/{m.total} zapisa{!complete&&partial?' · djelomični zbroj':''}{amount.estimated?' · s procjenom':''}{!series.diary && (complete||partial)?' · EU':''}</div>
 {:else}
  <div>{names[k]} · {#if k==='fiber'}{fiberText(m.value??m.knownSum,m.value==null)}{:else}{fmt(m.value??m.knownSum)} {m.unit}{/if}
  {m.value==null?(m.knownSum==null?' · nepoznato':' · djelomični zbroj') : ''}{m.estimated?' · s procjenom':''} · {m.covered}/{m.total} zapisa</div>
 {/if}
 {/each}
 <details>
  <summary>Ciljevi, planirane porcije i izvor unosa</summary>
  <p>Ciljevi za taj dan · {fmt(row.food.targets.calories)} kcal · raspoloživi UH {fmt(row.food.targets.carbs)} g · proteini {fmt(row.food.targets.protein)} g · masti {fmt(row.food.targets.fat)} g.</p>
  {#if row.food.metrics.carbs}
   {@const m=row.food.metrics.carbs}
   <p>{carbSeries(m).diary?'Prikazan je unos iz dnevnika. Zbog različitog računanja vlakana ne uspoređujemo ga izravno s ciljem za raspoložive UH.':'Prikazani su raspoloživi UH prema EU definiciji.'} Pokrivenost EU podacima · {m.covered}/{m.total} zapisa.</p>
  {/if}
  <p>Preostale planirane porcije · {fmt(row.food.pending?.planned?.portions??0)} · pripremljene · {fmt(row.food.pending?.prepared?.portions??0)}.</p>
 </details>
 <a href="#nutrition-diary" onclick={()=>diary(row!.food.date)}>Otvori dnevnik za {row.food.date}</a>
 <h4>Prethodno opterećenje · {row.previousTraining.date}</h4>
 <p>{fmt(row.previousTraining.load)} · evidentirane aktivnosti {row.previousTraining.activityCount} · {row.previousTraining.activityCoverage?'potpun popis':'nepotpun popis'}.</p>
 <h4>Oporavak i trčanja · {row.date}</h4>
 {#each Object.entries(row.health) as [k,m]}
   {@const display=k==='sleepSeconds'?hoursMinutes:fmt}
   <div>{names[k]} · {display(m.reference.current)}{k==='sleepSeconds'?'':' '+m.reference.unit} · osobni medijan {display(m.reference.median28d)} · odstupanje {display(m.reference.delta)}</div>
 {/each}
 {#each row.workouts as a}<p><a href="#activity-details" onclick={()=>document.dispatchEvent(new CustomEvent('analytics:activity-select',{detail:a}))}>{a.name}</a> · {runName(a.type)} · {fmt(a.distanceMeters)} m · {fmt(a.durationSeconds)} s · opterećenje {fmt(a.trainingLoad)} · {pace(a.paceSecondsPerKm)} · {fmt(a.avgHeartRate)} bpm{#if !a.review} · RPE {fmt(a.rpe)}{/if}.
 {#if a.type!=='treadmill_running' || treadmill}Prethodnih 7 dana · referentni tempo {pace(a.paceReference)} · puls {fmt(a.pulseReference)} bpm.{/if}</p><RunContext run={a} compact/>{:else}<p>Nema evidentiranog trčanja tog datuma.</p>{/each}
 <details><summary>Opisne usporedbe unosa</summary>
 {#each report.patterns as p}<p><b>{names[p.nutrient]}{p.nutrient==='carbs'?' (EU)':''} i {names[p.outcome]}</b> · {p.eligible} dokumentiranih dana. Ispod / iznad medijana unosa · {p.counts.join(' / ')} · na medijanu {p.ties}.
 {#if !p.groups.length}Za prikaz treba po 10 datuma uz raspon od 14 dana u obje skupine. Dostupni rasponi · {p.spans.join(' / ')} dana.{/if}</p>
 {#each p.groups as g,i}<p>{i?'Viši':'Niži'} evidentirani unos · {g.start} – {g.end} · {g.days} dana.
 Odstupanje od osobnog medijana {p.outcome==='sleepSeconds'?dist(g.outcome,hoursMinutes):dist(g.outcome)+' '+row.health[p.outcome].reference.unit}.
 Opterećenje {dist(g.load)} · dana bez treninga {g.restDays}. Energija {dist(g.energy)} kcal · ugljikohidrati {dist(g.carbs)} g.
 Trčanje {dist(g.distance)} m · aktivnosti {dist(g.duration)} s · prethodni san {dist(g.priorSleep,hoursMinutes)} · cilj {dist(g.calorieTarget)} kcal · vrste {Object.keys(g.types).join(', ')||'—'}.</p>{/each}{/each}
 <p>Dnevni datumi ne potvrđuju vrijeme obroka u odnosu na san. Razlike među skupinama mogu pratiti i razlike opterećenja ili drugih unosa.</p></details>
 {/if}{/if}
</details>
<style>
 .nutrition-details{min-width:0;max-width:100%;overflow-wrap:anywhere;scroll-margin-block-start:5rem}
 .nutrition-details summary{cursor:pointer;min-height:var(--studio-ui-touch,44px);align-content:center}
 .controls{display:flex;align-items:center;gap:.4rem 1rem;flex-wrap:wrap}
 .controls label{display:grid;min-width:0;gap:.25rem}
 .pattern{display:flex;flex-direction:column;gap:.55rem;min-width:0;background:var(--surface-hi);border-radius:.7rem;padding:.85rem;overflow-wrap:anywhere;container-type:inline-size}
 .pattern small,dt,.controls label{color:var(--muted);font-size:var(--studio-ui-text-detail,var(--text-detail))}
 .pattern h4,.pattern p,.pattern details,dl,dd,ul{margin:0}
 .pattern h4,.daily-carbs b{color:var(--mint)}
 .pattern .btn{align-self:flex-start;white-space:normal;min-height:var(--studio-ui-touch,44px)}
 dl{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:.5rem}
 dl div{display:flex;flex-direction:column-reverse;justify-content:flex-end;border-left:2px solid var(--line);padding-left:.6rem}
 dl div:last-child{border-color:var(--cyan)}
 dd{font-weight:650;font-size:1.15rem}
 ul{list-style:none;padding:0}
 li{display:flex;justify-content:space-between;align-items:baseline;gap:.2rem .8rem;flex-wrap:wrap;border-top:1px solid var(--line);padding:.55rem 0}
 @container(max-width:31rem){dl{grid-template-columns:repeat(2,minmax(0,1fr))}li small{width:100%}}
 .pattern details p{margin-bottom:.55rem}
 .pattern summary{min-height:var(--studio-ui-touch,44px);align-content:center}
 label{display:inline-block;margin:.5rem 0}details details{margin:.7rem 0}p{overflow-wrap:anywhere}select{max-width:100%}</style>
