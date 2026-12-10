<script lang="ts">
 import {onMount,onDestroy} from 'svelte';
 import {analytics,selectedDate,numberText,type PersonalReference} from '../lib/analyticsApi';
 import {onVisibleDate,viewIsActive} from '../lib/dashboardViews';
 import {decisionAnchor} from '../lib/decisionAnchor';

 type Metric={reference:PersonalReference;source:string;attemptStatus:string;fetchedAt:string|null;retained:boolean};
 type Load={days:number;start:string;end:string;covered:number;loadDays:number;load:number|null;restDays:number;distance:number|null;duration:number|null;recordedActivities:number;rated:number};
 type Plan={title:string;distanceKm:number|null;durationMinSeconds:number|null;durationMaxSeconds:number|null;lastSeen:string};
 type Report={date:string;mode:string;status:string;rules:string[];alternatives:string[];missing:{source:string;reason:string}[];
   calculatedAt:string;eligibleMetrics:string[];metrics:Record<string,Metric>;patterns:Record<string,{consecutive:number}>;
   plans:Plan[];loads:Load[];journal:{fatigue:number;updatedAt:string}|null;
   nutrition:{date:string;entries:number;complete:boolean;metrics:Record<string,{value:string|null;unit:string}>}|null;
   longitudinal:{status:string;date?:string;findings:{metric:string;delta:number;unit:string}[]}|null};
 const intents:Record<string,string>={undecided:'Još nije odlučeno',easy:'Lagano trčanje',recovery:'Recovery run',tempo:'Tempo trening',intervals:'Intervali',long:'Dužina',rest:'Odmor',other:'Druga aktivnost'};
 const feelings:Record<string,string>={unknown:'Nije evidentirano',well:'Osjećam se dobro',usual:'Uobičajen umor',fatigued:'Izražen umor',pain:'Nova bol',ill:'Simptomi bolesti'};
 const outcomes:Record<string,string>={retrospective:'Retrospektivni kontekst prema sada spremljenim zapisima.',future:'Budući datum · zdravstvena mjerenja tek slijede.',assessment:'Potrebna je dodatna procjena.',rest:'Planirani odmor.',conservative:'Razmotri konzervativniju alternativu.',insufficient:'Nedovoljno aktualnih podataka.',missing_subjective:'Nedostaje subjektivni kontekst.',missing_intent:'Odaberi namjeru treninga.',context_available:'Dostupan je kontekst za tvoj plan.'};
 const reasons:Record<string,string>={reported_pain:'Prijavio/la si novu bol.',reported_ill:'Prijavio/la si simptome bolesti.',reported_fatigue:'Evidentiran je izražen umor.',joint_iqr:'Današnji HRV je ispod osobnog Q1, a puls u mirovanju iznad Q3.',rest_intent:'Odabrao/la si odmor.',documented_context:'Dostupna su tri osobna usporediva mjerenja i prethodno opterećenje.',date:'Vrijeme odluke i vrijeme kasnijeg osvježavanja mogu se razlikovati.',missing_current:'nedostaje mjerenje',missing_reference:'nedovoljno datuma za referencu',source_unconfirmed:'svježina ili uspjeh sinkronizacije nisu potvrđeni',incomplete_archive:'nepotpun dnevni zbroj',not_reported:'bez aktualnog unosa',unconfirmed_plan:'namjera još nije potvrđena'};
 const options:Record<string,string>={assess_symptoms:'Procijeni simptome prije razmatranja treninga. Za novu bol ili simptome bolesti potraži stručni savjet. Kod ozbiljnih simptoma, primjerice iznenadne jake boli u prsima ili naglih teškoća s disanjem, u Hrvatskoj nazovi 194 ili 112.',keep_rest:'Zadrži planirani odmor.',lighter:'Razmotri lakši intenzitet.',shorter:'Razmotri kraće trajanje.',rest:'Razmotri odmor.',check_feeling:'Provjeri kako se trenutačno osjećaš.',review_records:'Provjeri dostupne zapise i njihovu svježinu.',choose_intent:'Odaberi što planiraš.',user_choice:'Trajanje i intenzitet odaberi prema planu i stvarnom osjećaju.'};
 const labels:Record<string,string>={hrv:'Noćni HRV',restingHeartRate:'Puls u mirovanju',sleepSeconds:'Trajanje sna',feeling:'Osjećaj',intent:'Namjera',previous_training:'Prethodno opterećenje',paceSecondsPerKm:'Tempo',avgHeartRate:'Puls',averageCadence:'Kadenca',groundContactTime:'Kontakt s podlogom',verticalOscillation:'Vertikalna oscilacija',verticalRatio:'Vertikalni omjer',strideLength:'Duljina koraka',averagePower:'Snaga'};
 const positions:Record<string,string>={below:'ispod IQR-a',above:'iznad IQR-a',within:'unutar IQR-a'};
 const drafts=new Map<string,{intent:string;feeling:string;reportedAt:string|null}>();
 let opened=$state(false),day=$state(''),intent=$state('undecided'),feeling=$state('unknown'),report=$state<Report|null>(null),error=$state('');
 let reportedAt:string|null=null;
 let ctrl:AbortController|undefined;
 function metricValue(v:number|null,u:string){return v===null?'—':u==='s'?numberText(v/60)+' min':numberText(v)+' '+u}
 function sync(){
   const d=selectedDate();
   if(day!==d){day=d;intent=drafts.get(d)?.intent??'undecided';feeling=drafts.get(d)?.feeling??'unknown';reportedAt=drafts.get(d)?.reportedAt??null}
   void load();
 }
 function edited(){drafts.set(day,{intent,feeling,reportedAt});void load()}
 async function load(){
   ctrl?.abort();report=null;error='';
   if(!opened||!viewIsActive('overview')||!day)return;
   const c=new AbortController();ctrl=c;
   const d=day,a=$decisionAnchor;
   try{const r=await analytics<Report>('/training-decision',c.signal,{day:d,feeling,reportedAt,intent,anchor:a?.id??null,treadmill:a?.treadmill??false});
     if(!c.signal.aborted&&selectedDate()===d&&r.date===d)report=r;
   }catch{if(!c.signal.aborted)error='Lokalni pregled nije dostupan.'}
 }
 let interactive=$state(false);
 onMount(()=>{
   const dates=onVisibleDate('overview',()=>{interactive=false;sync()});
   const anchors=decisionAnchor.subscribe(()=>{if(opened&&viewIsActive('overview'))sync()});
   const resume=()=>{if(opened&&document.visibilityState==='visible'&&viewIsActive('overview'))sync()};
   document.addEventListener('visibilitychange',resume);
   return ()=>{dates();anchors();document.removeEventListener('visibilitychange',resume)};
 });
 $effect(()=>{if(report)interactive=report.mode==='current'});
 onDestroy(()=>ctrl?.abort());
</script>
<details class="panel analytics-panel" id="training-decision" ontoggle={(e)=>{opened=e.currentTarget.open;if(opened)sync();else ctrl?.abort()}}>
 <summary><strong>Današnji trening</strong></summary>
 {#if opened}
 <p>{day} · Europe/Zagreb</p>
 <div class="inputs">
 <label>Namjera treninga <select bind:value={intent} onchange={edited}>{#each Object.entries(intents) as [key,title]}<option value={key}>{title}</option>{/each}</select></label>
 {#if interactive}<label>Kako se danas osjećaš? <select bind:value={feeling} onchange={()=>{reportedAt=new Date().toISOString();edited()}}>{#each Object.entries(feelings) as [key,title]}<option value={key}>{title}</option>{/each}</select></label>{/if}
 </div>
 <small>Odabir vrijedi za ovaj datum u otvorenoj sesiji. Trajni zapis umora možeš voditi u dnevniku.</small>
 {#if error}<p role="alert">{error} <button onclick={sync}>Pokušaj ponovno</button></p>
 {:else if !report}<p role="status">Učitavanje lokalnih podataka…</p>
 {:else}
 {#each report.plans as p}<p><b>Runna · {p.title}</b>{#if p.distanceKm!==null} · {numberText(p.distanceKm)} km{/if}{#if p.durationMinSeconds!==null} · {numberText(p.durationMinSeconds/60)}{p.durationMaxSeconds!==null?'–'+numberText(p.durationMaxSeconds/60):''} min{/if}<br/><small>Posljednje viđen {p.lastSeen}. Provjeri vrijedi li plan i dalje.</small></p>{/each}
 <p aria-live="polite"><strong>{outcomes[report.status]}</strong> {report.rules.map(r=>reasons[r]??'').join(' ')}</p>
 {#each report.alternatives as a}<p>{options[a]}</p>{/each}
 {#if report.missing.length}<p>Ograničenja · {report.missing.map(m=>(labels[m.source]??m.source)+' – '+reasons[m.reason]).join(' · ')}</p>{/if}
 {#each Object.entries(report.metrics) as [k,m]}<p><b>{labels[k]}</b> {metricValue(m.reference.current,m.reference.unit)} · medijan {metricValue(m.reference.median28d,m.reference.unit)}{m.reference.position?' · '+positions[m.reference.position]:''}</p>{/each}
 {#if report.loads.length}<p>Prethodni dan · opterećenje {report.loads[0].load??'nedostupno'} · {report.loads[0].recordedActivities} evidentiranih aktivnosti.</p>{/if}
 <details><summary>Izvori i prethodni dani</summary>
 {#each Object.entries(report.metrics) as [k,m]}<p>{labels[k]} · {m.source} · dohvat {m.fetchedAt??'nepoznat'} · {m.reference.sampleDays}/28 referentnih dana{m.retained?' · sačuvano prethodno mjerenje':''} · {m.reference.freshness==='fresh'?'svježe':m.reference.freshness==='stale'?'zastarjeli dohvat':'nepoznata svježina'}</p>{/each}
 {#if report.patterns.lowHrvHighRhr}<p>HRV ispod Q1 i RHR iznad Q3 · {report.patterns.lowHrvHighRhr.consecutive} uzastopnih dokumentiranih dana do odabranog datuma. Uz san ispod Q1 · {report.patterns.withShortSleep.consecutive}.</p>{/if}
 {#each report.loads as w}<p><b>{w.start} – {w.end}</b> · ukupni load {w.load??'nedostupan'} · {w.loadDays}/{w.days} dana s potpunim opterećenjem · {w.restDays} potvrđenih dana bez aktivnosti · {w.distance===null?'—':numberText(w.distance/1000)} km trčanja · {w.duration===null?'—':numberText(w.duration/60)} min aktivnosti · RPE u {w.rated}/{w.recordedActivities} evidentiranih aktivnosti.</p>{/each}
 {#if report.journal}<p>Dnevnički umor {report.journal.fatigue}/10 · zapis uređen {report.journal.updatedAt}. Vrijeme nastanka osjećaja je nepoznato.</p>{/if}
 {#if report.nutrition}<p>Prehrana {report.nutrition.date} · {report.nutrition.entries} evidentiranih unosa · {report.nutrition.complete?'potvrđen dnevnik':'nepotvrđen dnevnik'} · {report.nutrition.metrics.kcal.value??'—'} kcal. Prehrana služi kao kontekst.</p>{/if}
 {#if $decisionAnchor}<p>Polazno trčanje · {$decisionAnchor.name} <button onclick={()=>decisionAnchor.set(null)}>Ukloni odabir</button></p>
 {#if report.longitudinal?.findings.length}{#each report.longitudinal.findings as f}<p>{labels[f.metric]??f.metric} · {numberText(f.delta)} {f.unit} · {report.longitudinal.date}</p>{/each}
 {:else}<p>Za odabrano polazište i datum nema dostupnog dosljednog smjera.</p>{/if}
 {:else}<p>Za dugoročan kontekst odaberi polazno trčanje u povijesti usporedivih trčanja.</p>{/if}
 <p><a href="#training-load">Trening i opterećenje</a> · <a href="#sleep-recovery">Oporavak</a> · <a href="#nutrition-trends">Prehrambeni obrasci</a></p>
 <p>Dnevni puls u mirovanju može se naknadno promijeniti. Opterećenje je lokalni zbroj evidentiranih aktivnosti. Konačna odluka o treningu pripada tebi.</p>
 </details>
 <button onclick={sync}>Ponovno pročitaj lokalne zapise</button>
 {/if}{/if}
</details>
<style>
 .inputs{display:flex;flex-wrap:wrap;gap:.65rem}.inputs label{display:grid;gap:.25rem;max-width:100%}select{max-width:100%}p{overflow-wrap:anywhere}
</style>
