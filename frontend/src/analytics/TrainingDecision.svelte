<script lang="ts">
 import {zagrebToday} from '../lib/api';
 import {workoutTitle} from '../lib/workoutTitle';
 import {takeCheckpoint} from '../lib/tabResume';
 import {onMount,onDestroy} from 'svelte';
 import {analytics,hoursMinutes,selectedDate,numberText,type PersonalReference} from '../lib/analyticsApi';
 import {viewIsActive} from '../lib/dashboardViews';
 import {decisionAnchor} from '../lib/decisionAnchor';

 type Metric={reference:PersonalReference;source:string;attemptStatus:string;attemptedAt:string|null;fetchedAt:string|null;retained:boolean};
 type Load={days:number;start:string;end:string;covered:number;loadDays:number;load:number|null;restDays:number;distance:number|null;duration:number|null;recordedActivities:number;rated:number};
 type Plan={title:string;distanceKm:number|null;durationMinSeconds:number|null;durationMaxSeconds:number|null;lastSeen:string};
 type Report={anchorId:string|null;treadmill:boolean;nextReviewAt:string|null;subjective:{confirmation:string;reportedAt:string|null};date:string;mode:string;status:string;rules:string[];alternatives:string[];missing:{source:string;reason:string}[];
   calculatedAt:string;eligibleMetrics:string[];metrics:Record<string,Metric>;patterns:Record<string,{consecutive:number}>;
   plans:Plan[];loads:Load[];journal:{fatigue:number;updatedAt:string}|null;
   nutrition:{date:string;entries:number;complete:boolean;metrics:Record<string,{value:string|null;unit:string}>}|null;
   longitudinal:{status:string;date?:string;findings:{metric:string;delta:number;unit:string}[]}|null};
 const intents:Record<string,string>={undecided:'Još nije odlučeno',easy:'Lagano trčanje',recovery:'Regeneracijsko trčanje',tempo:'Tempo trening',intervals:'Intervali',long:'Dužina',rest:'Odmor',other:'Druga aktivnost'};
 const feelings:Record<string,string>={unknown:'Nije evidentirano',well:'Osjećam se dobro',usual:'Uobičajen umor',fatigued:'Izražen umor',pain:'Nova bol',ill:'Simptomi bolesti'};
 const outcomes:Record<string,string>={retrospective:'Retrospektivni kontekst',future:'Budući datum · zdravstvena mjerenja tek slijede.',assessment:'Potrebna je dodatna procjena.',rest:'Planirani odmor.',conservative:'Razmotri konzervativniju alternativu.',insufficient:'Nedovoljno aktualnih podataka.',missing_subjective:'Nedostaje subjektivni kontekst.',missing_intent:'Odaberi namjeru treninga.',context_available:'Dostupan je kontekst za tvoj plan.'};
 const reasons:Record<string,string>={reported_pain:'Prijavio/la si novu bol.',reported_ill:'Prijavio/la si simptome bolesti.',reported_fatigue:'Evidentiran je izražen umor.',joint_iqr:'Današnji HRV je ispod osobnog Q1, a puls u mirovanju iznad Q3.',rest_intent:'Odabrao/la si odmor.',documented_context:'Dostupna su tri osobna usporediva mjerenja i prethodno opterećenje.',date:'Vrijeme odluke i vrijeme kasnijeg osvježavanja mogu se razlikovati.',missing_current:'nedostaje mjerenje',missing_reference:'nedovoljno datuma za referencu',reconfirm:'potrebna ponovna potvrda osjećaja',source_unconfirmed:'svježina ili uspjeh sinkronizacije nisu potvrđeni',incomplete_archive:'nepotpun dnevni zbroj',not_reported:'bez aktualnog unosa',unconfirmed_plan:'namjera još nije potvrđena'};
 const options:Record<string,string>={assess_symptoms:'Procijeni simptome prije razmatranja treninga. Za novu bol ili simptome bolesti potraži stručni savjet. Kod ozbiljnih simptoma, primjerice iznenadne jake boli u prsima ili naglih teškoća s disanjem, u Hrvatskoj nazovi 194 ili 112.',keep_rest:'Zadrži planirani odmor.',lighter:'Razmotri lakši intenzitet.',shorter:'Razmotri kraće trajanje.',rest:'Razmotri odmor.',check_feeling:'Provjeri kako se trenutačno osjećaš.',review_records:'Provjeri dostupne zapise i njihovu svježinu.',choose_intent:'Odaberi što planiraš.',user_choice:'Trajanje i intenzitet odaberi prema planu i stvarnom osjećaju.'};
 const labels:Record<string,string>={hrv:'Noćni HRV',restingHeartRate:'Puls u mirovanju',sleepSeconds:'Trajanje sna',feeling:'Osjećaj',intent:'Namjera',previous_training:'Prethodno opterećenje',paceSecondsPerKm:'Tempo',avgHeartRate:'Puls',averageCadence:'Kadenca',groundContactTime:'Kontakt s podlogom',verticalOscillation:'Vertikalna oscilacija',verticalRatio:'Vertikalni omjer',strideLength:'Duljina koraka',averagePower:'Snaga'};
 const positions:Record<string,string>={below:'Ispod tvog uobičajenog raspona',above:'Iznad tvog uobičajenog raspona',within:'U tvom uobičajenom rasponu'};
 type Draft={intent:string;feeling:string;reportedAt:string|null};
 const storageKey=(date:string)=>'gps-training-decision-v1:'+date;
 let checkpoint: {day:string;draft:Draft}|undefined;
 function legacyDraft(date:string):Draft|undefined{
   let saved=checkpoint?.day===date?checkpoint.draft:undefined;
   try{saved=JSON.parse(localStorage.getItem(storageKey(date))??'null')??saved}
   catch{/* Tab recovery can still supply an earlier selection. */}
   if(saved && Object.hasOwn(intents,saved.intent) && Object.hasOwn(feelings,saved.feeling))return saved;
 }
 async function readSelection(date:string,signal:AbortSignal){
   const old=legacyDraft(date);
   const patch:Partial<Draft>={};
   if(old && old.intent!=='undecided')patch.intent=old.intent;
   if(old && old.feeling!=='unknown' && old.reportedAt && Number.isFinite(Date.parse(old.reportedAt))){
     patch.feeling=old.feeling;patch.reportedAt=old.reportedAt;
   }
   const selection=await analytics<Draft>('/training-selection/'+date,signal,
     Object.keys(patch).length?{...patch,importMissing:true}:undefined);
   if(old){
     try{localStorage.removeItem(storageKey(date))}catch{/* Import is idempotent. */}
     if(checkpoint?.day===date)checkpoint=undefined;
   }
   return selection;
 }
 let saving=$state(false),ready=$state(false),waitingForSync=$state(false);
 let backgroundScheduled=$state(false);
 let failed=$state<{day:string;patch:Partial<Draft>}|null>(null);
 let opened=$state(false),day=$state(''),intent=$state('undecided'),feeling=$state('unknown'),report=$state<Report|null>(null),error=$state('');
 let reportedAt=$state<string|null>(null);
 let ctrl:AbortController|undefined;
 function metricValue(v:number|null,u:string){return u==='s'?hoursMinutes(v):v===null?'—':numberText(v)+' '+u}
 const attemptLabels:Record<string,string>={available:"uspješan",partial:"djelomičan",failed:"neuspješan",unknown:"nepoznat"};
 const timestamp=(v:string)=>!Number.isFinite(Date.parse(v))?"nepoznato":new Intl.DateTimeFormat('hr-HR',{timeZone:'Europe/Zagreb',dateStyle:'short',timeStyle:'medium'}).format(new Date(v));
 const dateLabel=(v:string)=>new Intl.DateTimeFormat('hr-HR',{timeZone:'Europe/Zagreb',dateStyle:'long'}).format(new Date(v+'T12:00:00Z'));
 function planDuration(min:number,max:number|null){
   if(max!==null && max!==min && max<=3600) return Math.round(min/60)+'–'+Math.round(max/60)+' min';
   const start=hoursMinutes(min).replace(/^0 h /,'');
   return max!==null && max!==min ? start+'–'+hoursMinutes(max) : start;
 }
 const loadPeriods:Record<number,string>={1:'Prethodni dan',3:'Prethodna 3 dana',7:'Prethodnih 7 dana'};
 let dirty=true, pending=$state(false), interactive=$state(false), detailsOpen=$state(false);
 let queued:ReturnType<typeof setTimeout>|undefined, expiry:ReturnType<typeof setTimeout>|undefined;
 const visible=()=>opened&&viewIsActive('overview')&&document.visibilityState==='visible';
 let stream:EventSource|undefined;
 let subscribedDay='';
 function syncSubscription(){
   const target=visible()?day:'';
   if(target===subscribedDay)return;
   stream?.close();stream=undefined;subscribedDay=target;
   if(!target)return;
   const source=new EventSource('/api/analytics/training-selection/'+target+'/events');
   stream=source;
   source.onmessage=()=>{
     if(stream===source && visible() && selectedDate()===target && !saving)invalidate();
   };
 }
 function cancel(){
   ctrl?.abort();ctrl=undefined;clearTimeout(queued);clearTimeout(expiry);queued=expiry=undefined;
 }
 function queue(){
   if(dirty&&!saving&&visible()&&queued===undefined)queued=setTimeout(()=>{queued=undefined;void load()},40);
 }
 function invalidate(clear=false){
   cancel();dirty=true;pending=true;error='';
   if(clear)report=null;
   queue();
 }
 function navigate(){
   const d=selectedDate();
   if(day!==d){
     day=d;intent='undecided';feeling='unknown';reportedAt=null;
     ready=false;waitingForSync=false;backgroundScheduled=false;interactive=false;invalidate(true);
   }else queue();
   syncSubscription();
 }
 async function saveSelection(patch:Partial<Draft>){
   const date=day;
   saving=true;failed=null;cancel();dirty=true;
   if(patch.intent)intent=patch.intent;
   if(patch.feeling){feeling=patch.feeling;reportedAt=patch.reportedAt??null}
   try{
     try{
       const scheduled=await window.trainingOutbox.save(date,patch);
       if(day===date){waitingForSync=true;backgroundScheduled=scheduled}
     }catch{
       // Browsers that disable local storage can still save directly while connected.
       await analytics<Draft>('/training-selection/'+date,AbortSignal.timeout(15000),patch);
     }
   }catch{failed={day:date,patch}}
   finally{saving=false;invalidate(true)}
 }
 function confirmFeeling(value:string){
   void saveSelection({feeling:value,reportedAt:value==='unknown'?null:new Date().toISOString()});
 }
 async function load(){
   if(!visible()||!dirty)return;
   dirty=false;
   const c=new AbortController();ctrl=c;
   const d=day,a=$decisionAnchor,id=a?.id??null,belt=a?.treadmill??false;
   const started=performance.now();
   try{
     const local:Partial<Draft>=await window.trainingOutbox.pending(d).catch(()=>({}));
     if(c.signal.aborted || selectedDate()!==d)return;
     waitingForSync=Object.keys(local).length>0;
     if(waitingForSync){
       if(local.intent!==undefined)intent=local.intent;
       if(local.feeling!==undefined){feeling=local.feeling;reportedAt=local.reportedAt??null}
       ready=true;interactive=d===zagrebToday();report=null;
       return;
     }
     const saved=await readSelection(d,c.signal);
     if(c.signal.aborted || selectedDate()!==d)return;
     intent=saved.intent;feeling=saved.feeling;reportedAt=saved.reportedAt;ready=true;
     const r=await analytics<Report>('/training-decision',c.signal,{day:d,feeling,reportedAt,intent,anchor:id,treadmill:belt});
     if(c.signal.aborted||selectedDate()!==d||($decisionAnchor?.id??null)!==id||($decisionAnchor?.treadmill??false)!==belt)return;
     if(r.date!==d||r.anchorId!==id||r.treadmill!==belt)throw Error('Mismatched decision response');
     report=r;interactive=r.mode==='current';
     if(r.nextReviewAt){
       const delay=Date.parse(r.nextReviewAt)-Date.parse(r.calculatedAt)-(performance.now()-started);
       expiry=setTimeout(()=>invalidate(),Math.max(100,delay+50));
     }
   }catch{if(!c.signal.aborted){report=null;ready=true;interactive=d===zagrebToday();error='Procjena treninga trenutačno nije dostupna.'}}
   finally{if(!c.signal.aborted)pending=false}
 }
 onMount(()=>{
   const saved=takeCheckpoint<{intent:string;feeling:string;reportedAt:string|null}>('training-intent');
   if(saved)checkpoint={day:selectedDate(),draft:saved};
   const input=document.getElementById('date');
   let lastSnapshot:unknown=null;
   const snapshot=(e:Event)=>{
     const payload=(e as CustomEvent).detail;
     if(!payload||payload.date!==selectedDate()||payload===lastSnapshot)return;
     lastSnapshot=payload;invalidate();
   };
   const synced=(event:Event)=>{if((event as CustomEvent).detail===day)invalidate(true)};
   window.addEventListener(window.trainingOutbox.tag,synced);
   const anchors=decisionAnchor.subscribe(()=>invalidate(true));
   const resume=()=>{if(document.visibilityState==='visible'){navigate();invalidate()}else syncSubscription()};
   input?.addEventListener('change',navigate);
   window.addEventListener('dashboard:navigation',navigate);
   window.addEventListener('analytics:dashboard',snapshot);
   window.addEventListener('analytics:archive-updated',snapshot);
   document.addEventListener('visibilitychange',resume);
   return ()=>{window.removeEventListener(window.trainingOutbox.tag,synced);stream?.close();stream=undefined;anchors();input?.removeEventListener('change',navigate);window.removeEventListener('dashboard:navigation',navigate);
     window.removeEventListener('analytics:dashboard',snapshot);window.removeEventListener('analytics:archive-updated',snapshot);document.removeEventListener('visibilitychange',resume)};
 });
 onDestroy(cancel);
</script>
<details class="panel analytics-panel decision" id="training-decision" ontoggle={(e)=>{opened=e.currentTarget.open;if(opened)navigate();else syncSubscription();invalidate()}}>
 <summary><strong>Trening za odabrani dan</strong></summary>
 {#if opened}
 <div class="decision-body">
  {#if day}<time class="decision-date" datetime={day}>{dateLabel(day)}</time>{/if}
  {#if report?.plans.length}
   <div class="plans" aria-label="Runna plan">
    {#each report.plans as p}
     <div class="plan">
      <small>Runna</small>
      <strong>{workoutTitle(p.title)}</strong>
      {#if p.distanceKm!==null||p.durationMinSeconds!==null}
       <div class="plan-facts">
        {#if p.distanceKm!==null}<span>{numberText(p.distanceKm)} km</span>{/if}
        {#if p.durationMinSeconds!==null}<span>{planDuration(p.durationMinSeconds,p.durationMaxSeconds)}</span>{/if}
       </div>
      {/if}
     </div>
    {/each}
   </div>
  {/if}
  <div class="inputs">
   <label>Namjera treninga
    <select disabled={!ready||saving} value={intent} onchange={(e)=>saveSelection({intent:e.currentTarget.value})}>{#each Object.entries(intents) as [key,title]}<option value={key}>{title}</option>{/each}</select>
   </label>
   {#if interactive}<label>Kako se danas osjećaš?
    <select disabled={saving||!ready} value={feeling} onchange={(e)=>confirmFeeling(e.currentTarget.value)}>{#each Object.entries(feelings) as [key,title]}<option value={key}>{title}</option>{/each}</select>
   </label>{/if}
  </div>
  {#if interactive&&feeling!=='unknown'&&reportedAt}
   <div class="feeling-status">
    <p>Potvrda osjećaja · <time datetime={reportedAt}>{timestamp(reportedAt)}</time>.
    {#if report?.subjective.confirmation==='expired'||report?.subjective.confirmation==='invalid_time'}Provjeri vrijedi li još posljednji unos.{/if}</p>
    <button class="secondary-button" disabled={saving} onclick={()=>confirmFeeling(feeling)}>Ponovno potvrdi osjećaj</button>
   </div>
  {/if}
  {#if !interactive && report?.mode==='retrospective' && feeling!=='unknown'}
   <p>Zabilježeni osjećaj · {feelings[feeling]}{#if reportedAt} · {timestamp(reportedAt)}{/if}</p>
  {/if}
  {#if failed?.day===day}
   <p role="alert">Odabir nije spremljen. <button class="secondary-button" onclick={()=>failed && saveSelection(failed.patch)}>Pokušaj ponovno spremiti</button></p>
  {:else}
   <small class="session-note" role="status">{saving?'Spremanje…':waitingForSync?(backgroundScheduled?'Spremljeno na uređaju. Čeka slanje na poslužitelj. Možeš zatvoriti aplikaciju.':'Spremljeno na uređaju. Za slanje ostavi aplikaciju otvorenu ili je ponovno otvori kad imaš vezu.'):'Odabir se sprema po datumu i dostupan je na tvojim uređajima.'}</small>
  {/if}

  {#if error}<p role="alert" class="assessment">{error} <button class="secondary-button" onclick={()=>invalidate()}>Pokušaj ponovno</button></p>
  {:else if waitingForSync}<p class="quiet">Procjena treninga osvježit će se nakon slanja.</p>
  {:else if !report}<p role="status" class="quiet">Učitavanje lokalnih podataka…</p>
  {:else}
   {@const explanation=report.rules.map(r=>reasons[r]).filter(Boolean).join(' ')}
   <div class="assessment" data-outcome={report.status} aria-live="polite">
    <strong>{outcomes[report.status]}</strong>
    {#if report.mode==='retrospective'}
     <p>Pregled za {dateLabel(report.date)} temelji se na zapisima koji su sada spremljeni. Ako je Garmin neko mjerenje naknadno dopunio, vrijednost koju danas vidiš može se razlikovati od one koja je bila dostupna prije treninga.</p>
     <p>Uz svako dostupno mjerenje možeš pogledati osobni medijan iz prethodnih 28 dana. Tako možeš usporediti tu noć i jutro sa svojim uobičajenim vrijednostima. Opterećenje prethodnih dana daje dodatni kontekst o aktivnosti koja je prethodila treningu.</p>
    {:else if explanation}<p>{explanation}</p>{/if}
    {#each report.alternatives as a}<p>{options[a]}</p>{/each}
    {#if report.missing.length}<div class="limitations"><strong>Ograničenja</strong><ul>{#each report.missing.filter(m=>!(report?.mode==='retrospective' && m.source==='feeling' && feeling!=='unknown')) as m}<li>{#if report.mode==='retrospective' && m.source==='feeling' && m.reason==='not_reported'}
       <b>Osjećaj prije treninga.</b> Za prošli dan ovaj pregled nema potvrdu kako si se osjećao u trenutku odluke. Iz pulsa, HRV-a i trajanja sna ne može se pouzdano zaključiti koliko si tada bio umoran ili koliko ti je trening djelovao zahtjevno.
       {#if report.journal}U dnevniku je za taj dan zabilježen umor {report.journal.fatigue}/10. Vrijeme nastanka tog osjećaja nije poznato.{:else}U dnevniku za taj dan nema zabilježene ocjene umora.{/if}
      {:else}{labels[m.source]??m.source} · {reasons[m.reason]}{/if}</li>{/each}</ul></div>{/if}
   </div>

   {#if Object.keys(report.metrics).length}
    <dl class="metrics" aria-label="Zdravstvena mjerenja">
     {#each Object.entries(report.metrics) as [k,m]}
      <div class="metric-item">
       <dt>{labels[k]}</dt>
       <dd class="metric-value">{metricValue(m.reference.current,m.reference.unit)}</dd>
       <dd class="metric-baseline">Medijan {metricValue(m.reference.median28d,m.reference.unit)}</dd>
       {#if m.reference.position}<dd class="metric-position"><strong>{positions[m.reference.position]} (IQR)</strong></dd>{/if}
       {#if m.reference.typical}<dd class="metric-range">Osobni raspon: {metricValue(m.reference.typical[0],m.reference.unit)} – {metricValue(m.reference.typical[1],m.reference.unit)}</dd>{/if}
      </div>
     {/each}
    </dl>
    <details class="range-help">
     <summary>Što znači „u tvom uobičajenom rasponu” (IQR)?</summary>
     <p>Za svako mjerenje zasebno uzimamo tvoje zabilježene vrijednosti iz 28 dana prije odabranog datuma. Interkvartilni raspon (IQR) obuhvaća srednjih 50 % tih vrijednosti, od 25. do 75. percentila. Medijan je središnja vrijednost kad mjerenja poredaš od najmanjeg do najvećeg.</p>
     <p>Vrijednost između granica ili na samoj granici prikazujemo kao uobičajenu za tebe. Vrijednost ispod ili iznad raspona govori u kojem smjeru odstupa od tvojih nedavnih mjerenja. Za izračun raspona potrebno je barem 7 dana s mjerenjem, a za usporedbu i mjerenje za odabrani dan.</p>
    </details>
   {/if}
   {#if report.loads.length}<p class="previous-load">Prethodni dan · opterećenje <strong>{report.loads[0].load===null?'nedostupno':numberText(report.loads[0].load)}</strong> · {report.loads[0].recordedActivities} evidentiranih aktivnosti</p>{/if}

   <details class="sources" bind:open={detailsOpen}>
    <summary>Izvori i prethodni dani</summary>
    {#if detailsOpen}
     <div class="sources-body">
      {#if report.plans.length}
       <section aria-labelledby="decision-plan-source">
        <h4 id="decision-plan-source">Runna plan</h4>
        <ul class="source-list">
         {#each report.plans as p}
          <li><strong>{p.title}</strong><p>Posljednji zapis · {timestamp(p.lastSeen)}</p></li>
         {/each}
        </ul>
        <p>Provjeri vrijedi li plan i dalje.</p>
       </section>
      {/if}

      {#if Object.keys(report.metrics).length}
       <section aria-labelledby="decision-health-sources">
        <h4 id="decision-health-sources">Zdravstvena mjerenja</h4>
        <ul class="source-list source-grid">
         {#each Object.entries(report.metrics) as [k,m]}
          <li>
           <div class="source-heading">
            <strong>{labels[k]}</strong>
            <span class="source-status">{m.reference.freshness==='fresh'?'Svježe':m.reference.freshness==='stale'?'Zastarjeli dohvat':'Nepoznata svježina'}</span>
           </div>
           <dl class="source-facts">
            <div><dt>Izvor</dt><dd>{m.source}</dd></div>
            <div><dt>Mjerenje dohvaćeno</dt><dd>{m.fetchedAt?timestamp(m.fetchedAt):'Nepoznato'}</dd></div>
            <div><dt>Posljednji pokušaj</dt><dd>{attemptLabels[m.attemptStatus]??'nepoznat'}{m.attemptedAt?' · '+timestamp(m.attemptedAt):''}</dd></div>
            <div><dt>Osobna referenca</dt><dd>{m.reference.sampleDays}/28 dana</dd></div>
           </dl>
           {#if m.retained}<p>Prikazano je prethodno sačuvano mjerenje.</p>{/if}
          </li>
         {/each}
        </ul>
        {#if report.patterns.lowHrvHighRhr}
         <p>Uzastopni dokumentirani dani s HRV-om ispod Q1 i pulsom u mirovanju iznad Q3: <b>{report.patterns.lowHrvHighRhr.consecutive}</b>{#if report.patterns.withShortSleep} · uz san ispod Q1: <b>{report.patterns.withShortSleep.consecutive}</b>{/if}.</p>
        {/if}
       </section>
      {/if}

      {#if report.loads.length}
       <section aria-labelledby="decision-prior-load">
        <h4 id="decision-prior-load">Prethodno opterećenje</h4>
        <ul class="source-list source-grid">
         {#each report.loads as w}
          <li>
           <strong>{loadPeriods[w.days]??w.days+' dana'}</strong>
           <p>{dateLabel(w.start)}{#if w.end!==w.start} – {dateLabel(w.end)}{/if}</p>
           <dl class="source-facts">
            <div><dt>Evidentirano opterećenje</dt><dd>{w.load===null?'Nedostupno':numberText(w.load)}</dd></div>
            <div><dt>Potpuno opterećenje</dt><dd>{w.loadDays}/{w.days} dana</dd></div>
            <div><dt>Potvrđeno bez aktivnosti</dt><dd>{w.restDays} dana</dd></div>
            <div><dt>Udaljenost trčanja</dt><dd>{w.distance===null?'—':numberText(w.distance/1000)+' km'}</dd></div>
            <div><dt>Trajanje aktivnosti</dt><dd>{metricValue(w.duration,'s')}</dd></div>
            <div><dt>RPE</dt><dd>{w.rated}/{w.recordedActivities} aktivnosti</dd></div>
           </dl>
          </li>
         {/each}
        </ul>
       </section>
      {/if}

      {#if report.journal || report.nutrition}
       <section aria-labelledby="decision-other-context">
        <h4 id="decision-other-context">Prehrana i dnevnik</h4>
        {#if report.nutrition}
         <p><strong>{dateLabel(report.nutrition.date)}</strong> · {report.nutrition.complete?'potvrđen dnevnik':'nepotvrđen dnevnik'} · {report.nutrition.entries} evidentiranih unosa</p>
         {#if report.nutrition.metrics.kcal.value!==null}<p>Evidentirana energija · <strong>{numberText(report.nutrition.metrics.kcal.value)} kcal</strong></p>{/if}
        {/if}
        {#if report.journal}<p>Dnevnički umor <strong>{report.journal.fatigue}/10</strong> · zapis uređen {timestamp(report.journal.updatedAt)}. Vrijeme nastanka osjećaja je nepoznato.</p>{/if}
       </section>
      {/if}

      <section aria-labelledby="decision-related">
       <h4 id="decision-related">Dugoročni kontekst</h4>
       {#if $decisionAnchor}
        <div class="anchor-line"><strong>{$decisionAnchor.name}</strong><button class="secondary-button" onclick={()=>decisionAnchor.set(null)}>Ukloni odabir</button></div>
        {#if report.longitudinal?.findings.length}
         {#each report.longitudinal.findings as f}<p>{labels[f.metric]??f.metric} · {numberText(f.delta)} {f.unit} · {report.longitudinal.date}</p>{/each}
        {:else}<p>Za odabrano polazište i datum nema dostupnog dosljednog smjera.</p>{/if}
       {:else}<p>Za dugoročan kontekst odaberi polazno trčanje u povijesti usporedivih trčanja.</p>{/if}
       <nav aria-label="Povezani prikazi"><a href="#training-load">Trening i opterećenje</a><a href="#sleep-recovery">Oporavak</a><a href="#nutrition-trends">Prehrambeni obrasci</a></nav>
      </section>

      <p class="source-note">Dnevni puls u mirovanju može se naknadno promijeniti. Opterećenje je lokalni zbroj evidentiranih aktivnosti. Prehrana služi kao kontekst. Konačna odluka o treningu pripada tebi.</p>
     </div>
    {/if}
   </details>
   {#if report.missing.some(m=>m.reason==='source_unconfirmed')}<p class="quiet">Za novi Garminov dohvat odaberi „Osvježi podatke” uz datum na vrhu Pregleda.</p>{/if}
  {/if}

  <div class="decision-footer">
   {#if report}<p role="status" class="quiet">{pending?'Ponovno čitanje · prethodni rezultat od':'Izračunato'} <time datetime={report.calculatedAt}>{timestamp(report.calculatedAt)}</time>.</p>{/if}
   <button class="secondary-button" onclick={()=>invalidate()}>Ponovno pročitaj lokalne zapise</button>
  </div>
 </div>
 {/if}
</details>
<style>
 .decision>summary{min-height:44px;align-content:center}
 .decision-body{display:grid;gap:14px;padding:12px clamp(12px,2vw,20px) 14px;min-width:0}
 .decision-body p,.metrics,.metrics dd{margin:0}
 .decision-date,.plan small,.session-note,.metric-baseline,.metric-position{color:var(--muted);font-size:var(--text-detail)}
 .decision-date,.plan-facts,.metric-value,.metric-baseline,.previous-load{font-variant-numeric:tabular-nums}
 .plans{display:grid;gap:8px}
 .plan,.assessment{padding:12px 14px;border:1px solid var(--line);border-radius:11px;background:var(--surface-hi)}
 .plan{display:grid;gap:4px;overflow-wrap:anywhere}
 .plan strong,.assessment strong{font-size:1rem}
 .plan-facts{display:flex;flex-wrap:wrap;gap:6px 14px;color:var(--muted);font-size:var(--text-detail)}
 .inputs{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,13rem),1fr));gap:10px}
 .inputs label{display:grid;gap:5px;min-width:0;color:var(--muted);font-size:var(--text-detail)}
 .inputs select{width:100%;min-height:44px;padding:7px 10px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--text);font:inherit}
 .inputs select:focus-visible{outline:2px solid var(--cyan);outline-offset:2px}
 .feeling-status,.decision-footer{display:flex;align-items:center;flex-wrap:wrap;gap:8px 14px;justify-content:space-between}
 .feeling-status{font-size:var(--text-detail);color:var(--muted)}
 .assessment{display:grid;gap:4px;border-inline-start:3px solid var(--cyan)}
 .assessment[data-outcome="assessment"]{border-inline-start-color:var(--amber)}
 .assessment[data-outcome="retrospective"]{gap:8px}
 .assessment[data-outcome="retrospective"] p,.assessment[data-outcome="retrospective"] li{max-width:80ch}
 .assessment p{font-size:var(--text-detail)}
 .metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,9.5rem),1fr));gap:8px}
 .metric-item{min-width:0;padding:10px 12px;border:1px solid var(--line);border-radius:10px}
 .metric-item dt{font-size:var(--text-detail);font-weight:600}
 .metric-value{font-size:1.2rem;font-weight:700}
 .metric-position,.metric-range{font-size:var(--text-caption)}
 .metric-range{grid-column:1/-1;color:var(--muted)}
 .range-help{font-size:var(--text-detail)}
 .range-help summary{min-height:44px;align-content:center;color:var(--cyan);cursor:pointer}
 .range-help summary:focus-visible{outline:2px solid var(--cyan);outline-offset:2px}
 .range-help p{max-width:80ch;margin:.4rem 0;color:var(--muted)}
 .previous-load{font-size:var(--text-detail);color:var(--muted)}
 .previous-load strong{color:var(--text)}
 .decision-footer{border-top:1px solid var(--line);padding-top:8px}
 .sources summary{color:var(--cyan);cursor:pointer;min-height:44px;align-content:center}
 .sources-body{display:grid;gap:16px;padding:12px 0}
 .sources-body section{display:grid;gap:8px;min-width:0}
 .sources-body section+section,.source-note{border-top:1px solid var(--line);padding-top:12px}
 .sources-body h4{margin:0;font-size:var(--text-detail);font-weight:700}
 .sources-body p,.source-facts dt{color:var(--muted);font-size:var(--text-detail)}
 .sources-body strong,.sources-body b{color:var(--text)}
 .source-list{display:grid;gap:8px;padding:0;margin:0;list-style:none}
 .source-grid{grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr))}
 .source-list li{display:grid;align-content:start;gap:6px;min-width:0;padding:10px 12px;border:1px solid var(--line);border-radius:8px;overflow-wrap:anywhere}
 .source-heading,.anchor-line{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:4px 10px}
 .source-status{color:var(--muted);font-size:var(--text-caption)}
 .source-facts{display:grid;gap:5px;margin:0;font-variant-numeric:tabular-nums}
 .source-facts div{display:flex;align-items:baseline;justify-content:space-between;flex-wrap:wrap;gap:0 10px}
 .source-facts dd{margin:0;font-size:var(--text-detail)}
 .sources nav{display:flex;flex-wrap:wrap;gap:0 14px;font-size:var(--text-detail)}
 .sources nav a{display:inline-flex;align-items:center;min-height:44px}
 .sources nav a:focus-visible{outline:2px solid var(--cyan);outline-offset:2px}
 .sources-body .source-note{font-size:var(--text-caption)}
 .secondary-button{padding:6px 10px;min-height:44px;max-width:100%;border:1px solid var(--line);border-radius:8px;background:transparent;color:var(--text);font-size:var(--text-detail)}
 .secondary-button:hover{background:var(--surface-hi)}
 .plan{border-inline-start:3px solid var(--cyan);gap:7px}
 .plan small{color:var(--cyan);font-weight:650}
 .plan strong{font-size:clamp(1.15rem,2vw,1.55rem);line-height:1.25}
 .plan-facts span{padding:2px 9px;border-radius:6px;background:var(--bg);color:var(--text)}
 .limitations{border-top:1px solid var(--line);margin-top:5px;padding-top:8px}
 .limitations strong,.limitations li{font-size:var(--text-detail)}
 .limitations ul{display:flex;flex-wrap:wrap;gap:4px 24px;padding-inline-start:1.1rem;margin:4px 0;color:var(--muted)}
 .metric-item{background:var(--surface-hi)}
 .metric-value{font-size:1.45rem;line-height:1.5}
 @media(max-width:540px){
  .decision-body{gap:12px}
  .metrics{grid-template-columns:1fr}
  .metric-item{display:grid;grid-template-columns:minmax(0,1fr) auto;column-gap:8px;align-items:baseline}
  .metric-value,.metric-position{text-align:right}
 }
</style>
