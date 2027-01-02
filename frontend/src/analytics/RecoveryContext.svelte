<script lang="ts">
 import WatchRating from './WatchRating.svelte';
 import {zagrebToday} from '../lib/api';
 import {analytics,selectedDate,numberText,shift,type PersonalReference} from '../lib/analyticsApi';
 import {viewIsActive} from '../lib/dashboardViews';
 let {view}:{view:'overview'|'details'}=$props();
 type Key=PersonalReference['metric'];
 type Metric={reference:PersonalReference;source:string;fetchedAt:string|null;attemptStatus:string;attemptedAt:string|null;retained:boolean};
 type Training={date:string;activityCount:number;activityCoverage:boolean;load:number|null;durationSeconds:number|null;runningMeters:number|null;fatigue:number|null;activities:{id:string;type:string;duration:number|null;isRun:boolean;rpe:number|null}[]};
 type Day={date:string;withShortSleep:boolean|null;lowHrvHighRhr:boolean|null;metrics:Record<Key,Metric>;currentCount:number;referenceCount:number;comparable:number;outside:number;previousTraining:Training};
 type Stats={current:number;references:number;unavailable:number;below:number;within:number;above:number;consecutive:number;finalPosition:string|null};
 type Pattern={documented:number;days:number;consecutive:number};
 type Report={end:string;rows:Day[];summary:Record<Key,Stats>;completeDays:number;patterns:{lowHrvHighRhr:Pattern;withShortSleep:Pattern}};
 const names:Record<Key,string>={hrv:'Noćni HRV',restingHeartRate:'Puls u mirovanju',sleepSeconds:'Trajanje sna'};
 const keys=Object.keys(names) as Key[];
 const positions:Record<string,string>={below:'ispod',within:'unutar',above:'iznad'};
 const statuses:Record<string,string>={unknown:'nepoznato',available:'uspješno',failed:'neuspješno ili ranije djelomično',partial:'djelomično'};
 function value(v:number|null,u:string){return v===null?'—':u==='s'?numberText(v/60)+' min':numberText(v)+' '+u}
 const dateFormat=new Intl.DateTimeFormat('hr-HR',{day:'numeric',month:'short',year:'numeric'});
 function dateLabel(date:string){return dateFormat.format(new Date(date+'T12:00:00'))}
 function measurement(v:number|null,u:string){
   if(u!=='s'||v===null)return value(v,u);
   const minutes=Math.round(v/60);
   return Math.floor(minutes/60)+' h '+minutes%60+' min';
 }
 function rangeScale(r:PersonalReference){
   if(r.current===null||!r.typical||!r.position)return null;
   const [low,high]=r.typical;
   const start=Math.min(low,r.current), end=Math.max(high,r.current);
   const padding=(end-start)*0.18||1;
   const percent=(v:number)=>100*(v-start+padding)/(end-start+2*padding);
   return {left:percent(low),width:percent(high)-percent(low),point:percent(r.current)};
 }
 function positionLabel(r:PersonalReference){
   return r.position?({within:'U osobnom rasponu',below:'Ispod raspona',above:'Iznad raspona'})[r.position]:
     r.current===null?'Bez mjerenja':'Nedovoljno dana za usporedbu';
 }
 const activityNames:Record<string,string>={running:'Trčanje',road_biking:'Cestovni biciklizam',cycling:'Biciklizam',walking:'Hodanje'};
 function headline(d:Day){
   if(!d.comparable)return 'Nema dovoljno podataka za usporedbu';
   if(!d.outside)return d.comparable===3?'Sva tri mjerenja u osobnom rasponu':'Dostupna mjerenja u osobnom rasponu';
   return keys.filter(k=>['below','above'].includes(d.metrics[k].reference.position??''))
     .map(k=>names[k]+' '+positions[d.metrics[k].reference.position!]+' raspona').join(' · ');
 }
 let showWorkouts=$state(false);
 let opened=$state(false),span=$state(14),report=$state<Report|null>(null),focus=$state(''),error=$state(''),busy=$state(false);
 let day=$state(''),future=$state(false);
 let panel:HTMLDetailsElement,dirty=true;
 let controller:AbortController|undefined;
 let row=$derived(report?.rows.find(r=>r.date===focus));
 const signals:Record<Key,{label:string;direction:string}>={
   hrv:{label:'Niži HRV',direction:'below'},
   restingHeartRate:{label:'Viši puls u mirovanju',direction:'above'},
   sleepSeconds:{label:'Kraći san',direction:'below'}
 };
 let mornings=$derived(report?.rows.filter(d=>d.previousTraining.activityCount>0)??[]);
 let comparableMornings=$derived(mornings.filter(d=>typeof d.withShortSleep==='boolean'));
 let matches=$derived(comparableMornings.filter(d=>d.withShortSleep));
 function patternHeadline(count:number,total:number){
   if(!mornings.length)return 'Nema evidentiranih treninga za usporedbu';
   if(!total)return 'Nema jutra sa sva tri usporediva mjerenja';
   if(!count)return 'Sva tri odstupanja nisu se pojavila zajedno';
   if(count===1)return 'Sva tri odstupanja pojavila su se zajedno jednom';
   return 'Sva tri odstupanja zajedno su se ponovila';
 }
 function sync(refresh=false){
   const selected=selectedDate(),later=selected>zagrebToday();
   if(day!==selected||future!==later){
     day=selected;future=later;focus=day;refresh=true;
   }
   if(refresh){
     controller?.abort();report=null;error='';busy=false;dirty=true;
   }
   // The short and detailed versions each read only when their disclosure is visible.
   if(!dirty||!opened||future||document.hidden||!viewIsActive('overview')||panel.closest('[hidden],details:not([open])'))return;
   dirty=false;
   void load(day);
 }
 async function load(end:string){
   const c=new AbortController();controller=c;
   busy=true;
   try{
     const result=await analytics<Report>('/recovery-context?end='+end+'&days='+span,c.signal);
     if(c.signal.aborted||selectedDate()!==end)return;
     if(result.end!==end||result.rows.length!==span||result.rows.some((d,i)=>d.date!==shift(end,i+1-span)))
       throw Error('Mismatched recovery window');
     if(!result.rows.some(d=>d.date===focus))focus=end;
     report=result;
   }
   catch{if(!c.signal.aborted)error='Lokalni pregled oporavka nije dostupan.'}
   finally{if(controller===c)busy=false}
 }
 $effect(()=>{
   if(!opened)return;
   const events=new AbortController(),options={signal:events.signal};
   const resume=()=>sync();
   let lastSnapshot:unknown=null;
   const snapshot=(e:Event)=>{
     const payload=(e as CustomEvent).detail;
     if(!payload||payload.date!==selectedDate()||payload===lastSnapshot)return;
     lastSnapshot=payload;
     sync(true);
   };
   document.getElementById('date')?.addEventListener('change',resume,options);
   window.addEventListener('dashboard:navigation',resume,options);
   if(view==='details')window.addEventListener('dashboard:lab-panel',resume,options);
   document.addEventListener('toggle',resume,{...options,capture:true});
   document.addEventListener('visibilitychange',resume,options);
   window.addEventListener('analytics:dashboard',snapshot,options);
   window.addEventListener('analytics:archive-updated',snapshot,options);
   return ()=>{events.abort();controller?.abort()};
 });
</script>
<details class="panel recovery" bind:this={panel} ontoggle={(e)=>{opened=e.currentTarget.open;sync(true)}}>
 <summary class="cover">
   <span><strong>Zajednički pregled oporavka</strong><small>Usporedi HRV, puls i san sa svojim uobičajenim vrijednostima.</small></span>
   <span class="chevron" aria-hidden="true">⌄</span>
 </summary>
 {#if opened}
 <div class="content" class:brief={view==='overview'}>
 {#if future}
 <p role="status">Za {dateLabel(day)} još nema mjerenja. Za pregled oporavka odaberi današnji ili raniji datum.</p>
 {:else}
 <div class="controls">
   <label>Prikaz povijesti <select bind:value={span} onchange={()=>sync(true)}><option value={14}>14 dana</option><option value={28}>28 dana</option></select></label>
   {#if report&&row}<label>Datum mjerenja · usporedive metrike <select bind:value={focus}>{#each [...report.rows].reverse() as d}<option value={d.date}>{dateLabel(d.date)} · {d.comparable}/3</option>{/each}</select></label>{/if}
 </div>
 {#if busy}<p role="status">Učitavanje lokalnih mjerenja…</p>{:else if error}<p role="alert">{error} <button onclick={()=>sync(true)}>Pokušaj ponovno</button></p>{:else if report&&row}
 <div class="insight" aria-live="polite">
   <h3>{headline(row)}</h3>
   {#if view==='details'}<small>Mjerenja {row.currentCount}/3 · Osobne reference {row.referenceCount}/3 · Usporedive metrike {row.comparable}/3</small>{/if}
 </div>
 {#snippet measurementCards()}
 <div class="cards">
 {#each keys as k}
 {@const m=row.metrics[k]} {@const r=m.reference} {@const scale=rangeScale(r)}
 <article>
   <h4>{names[k]}</h4><b class="reading">{measurement(r.current,r.unit)}</b>
   <span class="position" data-position={r.position}>{positionLabel(r)}</span>
   {#if scale}
   <div class="scale" aria-hidden="true" data-position={r.position}>
     <span style:left={scale.left+'%'} style:width={scale.width+'%'}></span>
     <i style:left={scale.point+'%'}></i>
   </div>
   {/if}
   {#if view==='overview'}
   <small>Medijan {measurement(r.median28d,r.unit)}</small>
   {:else}<small>Osobni raspon · {r.typical?r.typical.map(v=>measurement(v,r.unit)).join(' – '):'—'}</small>{/if}
   {#if m.retained||r.freshness==='stale'}<small class="warn">Posljednji poznati podatak</small>{/if}
   {#if view==='details'}<details class="technical"><summary>Referenca i izvor</summary>
   <p>Osobni medijan {value(r.median28d,r.unit)} · odstupanje {value(r.delta,r.unit)} ({r.relativePercent==null?'—':numberText(r.relativePercent)+' %'}).</p>
   <p>{dateLabel(r.windowStart)} – {dateLabel(r.windowEnd)} · {r.sampleDays}/{r.expectedDays} dana, potrebno {r.minimumDays}.</p>
   <p>{m.source} · dohvat {m.fetchedAt??'nepoznat'}. Zadnji pokušaj · {statuses[m.attemptStatus]??'nepoznato'} {m.attemptedAt??''}.</p></details>{/if}
 </article>
 {/each}
 </div>
 {/snippet}
 {@const t=row.previousTraining}
 {#if view==='overview'}
  {@render history(report)}
  {@render measurementCards()}
  {#key t.date}
   <details class="preceding" bind:open={showWorkouts}>
    <summary>Trening dan prije · {dateLabel(t.date)}</summary>
    {#if showWorkouts}
     {#if !t.activityCoverage}<p>Popis aktivnosti može biti nepotpun.</p>
     {:else if !t.activityCount}<p>Dan bez treninga.</p>{/if}
     {#if t.load!=null && t.activityCount}<p>Opterećenje {numberText(t.load)}{#if t.durationSeconds!=null} · {measurement(t.durationSeconds,'s').replace(/^0 h /,'')}{/if}</p>{/if}
     {#each t.activities as a (a.id)}
      <div class="prior-workout">
       <strong>{a.isRun?'Trčanje':a.type==='indoor_cycling'?'Sobni bicikl':activityNames[a.type]??a.type.replaceAll('_',' ')}</strong>
       {#if a.duration!=null} · {measurement(a.duration,'s').replace(/^0 h /,'')}{/if}
       <WatchRating id={a.id} day={t.date}/>
      </div>
     {/each}
    {/if}
   </details>
  {/key}
 {:else}
  {@render measurementCards()}
 {/if}
 <section class="training-patterns" aria-label="Obrasci nakon treninga">
   <h4>Obrasci tijekom {span} dana</h4>
   <small>Jutro nakon evidentiranog treninga</small>
   <div class="pattern-result">
     <strong>{patternHeadline(matches.length,comparableMornings.length)}</strong>
     <p>Niži HRV, viši puls i kraći san zajedno · {matches.length} od {comparableMornings.length} usporedivih jutara.</p>
   </div>
   <div class="signals">
     {#each keys as k}
       {@const available=mornings.filter(d=>d.metrics[k].reference.position!=null)}
       {@const hits=available.filter(d=>d.metrics[k].reference.position===signals[k].direction)}
       <div><span>{signals[k].label}</span><b>{available.length?hits.length+' / '+available.length:'—'}</b><small>{available.length?'usporedivih jutara':'Bez usporedivih jutara'}</small></div>
     {/each}
   </div>
   {#if matches.length}<small class="match-dates">Jutra sa sva tri odstupanja · {matches.map(d=>dateLabel(d.date)).join(' · ')}</small>{/if}
   {#if view==='details'}<small>Svaki dan s evidentiranim treningom računa se jednom. U usporedbu ulaze jutra s dostupnim mjerenjima i osobnim rasponom.</small>{/if}
 </section>
 {#snippet history(report:Report)}
 <div class="history">
   <div class="history-heading"><h4>Oporavak kroz {span} dana</h4><small>Odabrano · {dateLabel(focus)}</small></div>
   <div class="days" style:--count={span}>
   {#each report.rows as d}
     <button class="day" aria-pressed={focus===d.date} aria-label={dateLabel(d.date)+', usporedive metrike '+d.comparable+' od 3, izvan raspona '+d.outside} title={dateLabel(d.date)} onclick={()=>focus=d.date}>
       <span aria-hidden="true">{Number(d.date.slice(-2))}.</span>
       {#each keys as k}<i data-position={d.metrics[k].reference.position}></i>{/each}
     </button>
   {/each}
   </div>
   <div class="ends"><span>{dateLabel(report.rows[0].date)}</span><span>{dateLabel(report.end)}</span></div>
   <small>Redom odozgo · HRV, puls, san</small>
   <div class="legend"><span data-position="within">U rasponu</span><span data-position="below">Ispod</span><span data-position="above">Iznad</span><span>Bez usporedbe</span></div>
   {#if view==='details'}<small>Osobni raspon obuhvaća srednjih 50 % mjerenja iz prethodnih 28 dana.</small>{/if}
 </div>

 {/snippet}
 {#if view==='overview'}
   <a class="explore" href="#lab-recovery-panel-baseline">Istraži oporavak i osobnu bazu ↗</a>
 {:else}
 {@render history(report)}
 <details><summary>Trening i subjektivni zapisi · {dateLabel(t.date)}</summary>
 <p>{t.activityCoverage?'Potpuna arhiva aktivnosti':'Nepotpuna arhiva aktivnosti'} · evidentirano {t.activityCount}. Dnevni zbroj opterećenja {numberText(t.load)} · trčanje {t.runningMeters===null?'—':value(t.runningMeters/1000,'km')} · trajanje {value(t.durationSeconds,'s')}.</p>
 {#each t.activities as a}<div>{activityNames[a.type]??a.type.replaceAll('_',' ')} · RPE {numberText(a.rpe)}</div>{/each}
 <p>Dnevni umor {numberText(t.fatigue)}. Vrijeme osjećaja nije potvrđeno.</p></details>
 <details><summary>Statistika svih dana u razdoblju</summary>
 <p>Sva tri mjerenja s referencama · {report.completeDays}/{span} dana.</p>
 {#each keys as k}{@const s=report.summary[k]}<p><b>{names[k]}</b> · mjerenje {s.current}, referenca {s.references}. Ispod / unutar / iznad IQR-a · {s.below} / {s.within} / {s.above}. Bez usporedbe {s.unavailable}. Završni niz · {s.consecutive} dana {positions[s.finalPosition??'']??''}.</p>{/each}
 {#each [[report.patterns.lowHrvHighRhr,'HRV ispod i puls iznad osobnog IQR-a'],[report.patterns.withShortSleep,'Isti obrazac uz trajanje sna ispod IQR-a']] as entry}
 {@const p=entry[0] as Pattern}<p>{entry[1]} · {p.days} od {p.documented} dokumentiranih dana. Niz do {report.end} · {p.consecutive}.</p>{/each}
 <p>IQR obuhvaća srednjih 50 % osobnih mjerenja. Nedostajući dan prekida potvrđeni niz. Istodobna odstupanja opisuju mjerenja toga dana.</p></details>
 {/if}
 {/if}
 {/if}</div>{/if}
</details>
<style>
 .brief .controls label,.brief select{max-width:100%;min-width:0}
 .brief select{min-height:var(--studio-ui-touch,44px)}
 .brief .history{padding:.75rem;border-radius:var(--studio-ui-radius-card,14px)}
 .brief .day i{height:9px}
 .brief .day{min-height:56px}
 .brief .insight h3{font-size:clamp(var(--studio-lead),3cqw,var(--studio-section))}
 .brief .preceding{margin-top:.7rem;padding-left:.9rem}
 .brief .preceding summary,.explore{min-height:var(--studio-ui-touch,44px);align-content:center}
 .explore{display:inline-block;color:var(--cyan);font-size:var(--studio-ui-text-detail,var(--text-detail))}
 .prior-workout{padding:.65rem 0;border-top:1px solid var(--line);font-size:var(--studio-ui-text-detail,var(--text-detail))}
 .brief .training-patterns{background:var(--surface);padding:.9rem}
 @container(max-width:620px){
   .brief article{display:grid;grid-template-columns:1fr auto;align-items:center;gap:.1rem .5rem;padding:.65rem .8rem}
   .brief .reading{font-size:1.13rem;margin:0}
   .brief .scale{grid-column:1/-1;grid-row:3;margin:.4rem .3rem}
   .brief .position{margin:0}
   .brief .warn{grid-column:1/-1}
   .brief .history{padding:.6rem}
 }

 .recovery{container-type:inline-size}
 .cover{gap:1rem;background:var(--ui-raised);border-radius:var(--studio-ui-radius-card,14px)}
 .cover strong{display:block;font-size:clamp(var(--studio-lead),3cqw,var(--studio-number));letter-spacing:-.035em}
 small,.ends,.legend{display:block;font-size:var(--text-caption);color:var(--muted)}
 .chevron{display:grid;place-items:center;width:34px;height:34px;border:1px solid var(--line);border-radius:50%;color:var(--cyan)}
 .recovery[open] .chevron{transform:rotate(180deg)}
 .content{padding:clamp(12px,3cqw,24px)}
 .controls,.legend,.ends{display:flex;gap:.65rem;flex-wrap:wrap}
 label{display:grid;gap:.25rem;color:var(--muted);font-size:var(--text-caption)}
 select{font:inherit;background:var(--surface-hi);color:var(--text);border:1px solid var(--line);border-radius:var(--studio-ui-radius-control,10px);padding:.5rem}
 .insight{margin:1.35rem 0 1rem}
 h3,h4{margin:0;color:var(--text)}
 h3{font-size:clamp(var(--studio-section),3cqw,var(--studio-figure));letter-spacing:-.04em}
 h4{font-size:.95rem}
 .cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.65rem}
 article,.history{border:1px solid var(--line);border-radius:var(--studio-ui-radius-card,14px);padding:1rem;background:var(--surface)}
 .reading{display:block;letter-spacing:-.035em;font-size:var(--studio-value);margin:.35rem 0}
 [data-position="within"]{--tone:var(--mint)}
 [data-position="below"]{--tone:var(--cyan)}
 [data-position="above"]{--tone:var(--amber)}
 .position{display:inline-block;font-size:var(--text-caption);font-weight:650;color:var(--tone,var(--muted));margin-bottom:.4rem}
 .scale{height:5px;border-radius:var(--studio-ui-radius-mark);background:var(--line);position:relative;margin:.55rem .35rem .7rem}
 .scale span{position:absolute;height:100%;min-width:2px;background:var(--muted);border-radius:var(--studio-ui-radius-mark)}
 .scale i{position:absolute;top:50%;width:11px;height:11px;transform:translate(-50%,-50%);border:2px solid var(--surface);border-radius:50%;background:var(--tone)}
 .history-heading{display:flex;align-items:baseline;justify-content:space-between;gap:.45rem;flex-wrap:wrap}
 .technical{margin-top:.7rem;border-top:1px solid var(--line)}
 .recovery .technical summary,.content>details summary{display:list-item;padding:.65rem 0;list-style:disclosure-closed;color:var(--text);font-size:var(--studio-ui-text-detail,var(--text-detail));cursor:pointer}
 .recovery details[open]>summary{list-style:disclosure-open}
 .training-patterns{margin:1rem 0;padding:clamp(.85rem,2cqw,1.3rem);border:1px solid var(--line);border-radius:var(--studio-ui-radius-card,14px);background:var(--ui-raised)}
 .training-patterns h4{font-size:var(--studio-lead)}
 .pattern-result{margin:1rem 0}
 .pattern-result strong{font-size:clamp(var(--studio-lead),2.4cqw,var(--studio-number));line-height:1.25}
 .pattern-result p{margin:.25rem 0}
 .signals{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.5rem;margin-bottom:.75rem}
 .signals>div{display:grid;padding:.65rem .8rem;border:1px solid var(--line);border-radius:var(--studio-ui-radius-control,10px);background:var(--surface)}
 .signals span{font-size:var(--studio-ui-text-detail,var(--text-detail))}
 .signals b{font-size:var(--studio-section);font-variant-numeric:tabular-nums;color:var(--cyan)}
 .match-dates{margin-bottom:.5rem;color:var(--text)}
 @container(max-width:620px){.signals{grid-template-columns:1fr}.signals>div{grid-template-columns:1fr auto;align-items:center}.signals small{grid-column:1/-1}}
 .history{margin:1rem 0}
 .days{display:grid;grid-template-columns:repeat(var(--count),minmax(0,1fr));margin:.65rem 0 .25rem}
 .day{display:grid;gap:3px;padding:5px 2px;color:var(--muted);font:inherit;font-size:var(--studio-label);border:0;border-radius:var(--studio-ui-radius-mark);background:transparent;min-width:0}
 .day i,.legend span:before{background:var(--tone,var(--ui-stroke));border-radius:var(--studio-ui-radius-line)}
 .day i{height:6px}
 .day:hover,.day[aria-pressed=true]{color:var(--text);background:var(--surface-hi)}
 .day[aria-pressed=true]{outline:1px solid var(--text);outline-offset:-1px}
 .recovery :focus-visible{outline:2px solid var(--cyan);outline-offset:2px}
 .ends{justify-content:space-between;margin-bottom:.6rem}
 .legend{margin:.25rem 0 .45rem}
 .legend span:before{display:inline-block;width:8px;height:8px;content:'';margin-right:5px}
 .warn{color:var(--amber)}
 p{overflow-wrap:anywhere;color:var(--muted);font-size:var(--studio-ui-text-detail,var(--text-detail))}
 @container(max-width:1000px){.days{grid-template-columns:repeat(14,minmax(0,1fr));row-gap:5px}}
 @container(max-width:620px){.cards{grid-template-columns:1fr}.reading{margin:.15rem 0}.days{grid-template-columns:repeat(7,minmax(0,1fr))}.day{min-height:var(--studio-ui-touch,44px);padding:4px}}
</style>
