<script module lang="ts">let lastSpan=28;</script>
<script lang="ts">
 import {analytics,numberText as fmt,type PersonalReference} from '../lib/analyticsApi';
 let {date,revision,sourceRefresh}:{date:string;revision:number;sourceRefresh:number}=$props();
 type M={value:string|null;knownSum:string|null;unit:string;covered:number;total:number;estimated:boolean};
 type Food={date:string;complete:boolean;entryCount:number;realized:number;pending:Record<string,{entries:number;portions:number}>;metrics:Record<string,M>;targets:Record<string,unknown>;sources:string[]};
 type Run={id:string;name:string;type:string;distanceMeters:number|null;durationSeconds:number|null;paceSecondsPerKm:number|null;avgHeartRate:number|null;trainingLoad:number|null;rpe:number|null;paceReference:number|null;pulseReference:number|null};
 type Day={date:string;food:Food;health:Record<string,{reference:PersonalReference;source:string;fetchedAt:string|null}>;previousTraining:{date:string;load:number|null;activityCoverage:boolean;activityCount:number};workouts:Run[]};
 type Dist={count:number;median:number|null;q1:number|null;q3:number|null};
 type Group={days:number;start:string;end:string;outcome:Dist;load:Dist;restDays:number;energy:Dist;carbs:Dist;duration:Dist;distance:Dist;priorSleep:Dist;calorieTarget:Dist;types:Record<string,number>};
 type Pattern={nutrient:string;outcome:string;eligible:number;counts:number[];spans:number[];ties:number;threshold:number|null;groups:Group[]};
 type Report={start:string;end:string;expected:number;coverage:Record<string,number>;pairs:Record<string,Record<string,number>>;rows:Day[];patterns:Pattern[]};
 const names:Record<string,string>={kcal:'Energija',carbs:'Usporedivi ugljikohidrati',protein:'Proteini',fat:'Masti',fiber:'Vlakna',hrv:'Noćni HRV',restingHeartRate:'Puls u mirovanju',sleepSeconds:'Trajanje sna'};
 let open=$state(false),span=$state(lastSpan),report=$state<Report|null>(null),focus=$state(''),error=$state(''),retry=$state(0);
 let row=$derived(report?.rows.find(r=>r.date===focus));
 $effect(()=>{
   revision;sourceRefresh;retry;
   const end=date;lastSpan=span;
   report=null;error='';
   if(!open)return;
   const c=new AbortController();
   void analytics<Report>('/nutrition-patterns?end='+end+'&days='+span,c.signal).then(result=>{
     if(!c.signal.aborted&&result.end===end){report=result;focus=end}
   }).catch(()=>{if(!c.signal.aborted)error='Razdoblje nije dostupno. Odaberi današnji ili raniji datum i pokušaj ponovno.'});
   return ()=>c.abort();
 });
 function diary(day:string){const input=document.querySelector<HTMLInputElement>('#date');if(input&&input.value!==day){input.value=day;input.dispatchEvent(new Event('change',{bubbles:true}))}}
 function pace(n:number|null){if(n==null)return '—';const s=Math.round(n);return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')+' min/km'}
 function dist(d:Dist){return d.count?fmt(d.median)+' (Q1–Q3 '+fmt(d.q1)+' – '+fmt(d.q3)+', n='+d.count+')':'—'}
</script>
<details class="panel nutrition-details" ontoggle={(e)=>open=e.currentTarget.open}>
 <summary><strong>Prehrana, oporavak i izvedba</strong></summary>
 {#if open}
 <label>Razdoblje evidencije <select bind:value={span}><option value={28}>28 dana</option><option value={90}>90 dana</option></select></label>
 {#if error}<p role="alert">{error} <button onclick={()=>retry++}>Pokušaj ponovno</button></p>{:else if !report||!row}<p role="status">Učitavanje lokalne evidencije…</p>{:else}
 <p>{report.start} – {report.end} · {report.coverage.confirmed}/{report.expected} potvrđenih prethodnih dnevnika.
 Potvrđen dnevnik, tri zdravstvene usporedbe i poznato prethodno opterećenje · {report.coverage.confirmedAllHealthLoad} dana.</p>
 <details><summary>Pokrivenost pojedinih mjerenja</summary>
 <p>Potvrđen dnevnik s potpunom vrijednošću nutrijenta · broj zajedničkih dana s mjerenjem i osobnom referencom.</p>
 {#each Object.entries(report.pairs) as [k,p]}<p><b>{names[k]} · {report.coverage[k]} dana</b><br/>{Object.entries(p).map(([m,n])=>names[m]+' '+n).join(' · ')}</p>{/each}
 <p>Svi praćeni makronutrijenti i vlakna, tri zdravstvene usporedbe i opterećenje · {report.coverage.allRequired}/{report.expected}.</p></details>
 <label>Datum oporavka i izvedbe <select bind:value={focus}>{#each [...report.rows].reverse() as d}<option value={d.date}>{d.date}</option>{/each}</select></label>
 <h4>Prehrana · {row.food.date}</h4>
 <p>{row.food.complete?'Potvrđen dnevnik':'Nepotvrđen dnevnik'} · {row.food.entryCount} evidentiranih unosa, uključujući {row.food.realized} realiziranih planova.
 {#if !row.food.entryCount}{row.food.complete?'Potvrđen dnevnik s nultim evidentiranim unosom.':'Nema evidentiranih unosa.'}{/if}</p>
 {#each Object.entries(row.food.metrics) as [k,m]}<div>{names[k]} · {fmt(m.value??m.knownSum)} {m.unit}
 {m.value==null?(m.knownSum==null?' · nepoznato':' · djelomični zbroj') : ''}{m.estimated?' · s procjenom':''} · {m.covered}/{m.total} zapisa</div>{/each}
 <p>Datirani ciljevi · {fmt(row.food.targets.calories)} kcal · ugljikohidrati {fmt(row.food.targets.carbs)} g · proteini {fmt(row.food.targets.protein)} g · masti {fmt(row.food.targets.fat)} g.
 Ugljikohidrati su usklađeni s EU definicijom raspoloživih ugljikohidrata. Preostale planirane porcije · {fmt(row.food.pending.planned?.portions??0)}; pripremljene · {fmt(row.food.pending.prepared?.portions??0)}.</p>
 <a href="#nutrition-overview" onclick={()=>diary(row!.food.date)}>Otvori dnevnik za {row.food.date}</a>
 <h4>Prethodno opterećenje · {row.previousTraining.date}</h4>
 <p>{fmt(row.previousTraining.load)} · evidentirane aktivnosti {row.previousTraining.activityCount} · {row.previousTraining.activityCoverage?'potpun popis':'nepotpun popis'}.</p>
 <h4>Oporavak i trčanja · {row.date}</h4>
 {#each Object.entries(row.health) as [k,m]}<div>{names[k]} · {fmt(m.reference.current)} {m.reference.unit} · osobni medijan {fmt(m.reference.median28d)} · odstupanje {fmt(m.reference.delta)}</div>{/each}
 {#each row.workouts as a}<p><a href="#activity-details" onclick={()=>document.dispatchEvent(new CustomEvent('analytics:activity-select',{detail:a}))}>{a.name}</a> · {a.type} · {fmt(a.distanceMeters)} m · {fmt(a.durationSeconds)} s · opterećenje {fmt(a.trainingLoad)} · {pace(a.paceSecondsPerKm)} · {fmt(a.avgHeartRate)} bpm · RPE {fmt(a.rpe)}.
 Referentni tempo {pace(a.paceReference)} · puls {fmt(a.pulseReference)} bpm.</p>{:else}<p>Nema evidentiranog trčanja tog datuma.</p>{/each}
 <details><summary>Opisne usporedbe unosa</summary>
 {#each report.patterns as p}<p><b>{names[p.nutrient]} i {names[p.outcome]}</b> · {p.eligible} dokumentiranih dana. Ispod / iznad medijana unosa · {p.counts.join(' / ')}; na medijanu {p.ties}.
 {#if !p.groups.length}Za prikaz treba po 10 datuma uz raspon od 14 dana u obje skupine. Dostupni rasponi · {p.spans.join(' / ')} dana.{/if}</p>
 {#each p.groups as g,i}<p>{i?'Viši':'Niži'} evidentirani unos · {g.start} – {g.end} · {g.days} dana.
 Odstupanje od osobnog medijana {dist(g.outcome)} {row.health[p.outcome].reference.unit}.
 Opterećenje {dist(g.load)} · dana bez treninga {g.restDays}. Energija {dist(g.energy)} kcal · ugljikohidrati {dist(g.carbs)} g.
 Trčanje {dist(g.distance)} m · aktivnosti {dist(g.duration)} s · prethodni san {dist(g.priorSleep)} s · cilj {dist(g.calorieTarget)} kcal · vrste {Object.keys(g.types).join(', ')||'—'}.</p>{/each}{/each}
 <p>Dnevni datumi ne potvrđuju vrijeme obroka u odnosu na san. Razlike među skupinama mogu pratiti i razlike opterećenja ili drugih unosa.</p></details>
 {/if}{/if}
</details>
<style>label{display:inline-block;margin:.5rem 0}details details{margin:.7rem 0}p{overflow-wrap:anywhere}select{max-width:100%}</style>
