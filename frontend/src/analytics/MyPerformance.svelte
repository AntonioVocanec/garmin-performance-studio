<script lang="ts">
 import {zagrebToday} from '../lib/api';
 import {onMount,untrack} from 'svelte';
 import {analytics,selectedDate,numberText as fmt,shift} from '../lib/analyticsApi';
 import {onVisibleDate} from '../lib/dashboardViews';
 import {analyseRun} from '../lib/selectedRun';
 import {runTool,revealTool} from '../lib/runTools';
 import {pace,dateText,names,diff,type Local,type PerformanceData,type N} from '../lib/runPerformance';
 import RunCurve from './RunCurve.svelte';
 import RunBackfill from './RunBackfill.svelte';
 import RunFullArchive from './RunFullArchive.svelte';
 import RunProfile from './RunProfile.svelte';
 import RunOutlook from './RunOutlook.svelte';
 import RunPurposeHistory from './RunPurposeHistory.svelte';
 import RunMonitor from './RunMonitor.svelte';
 let purposes=$state<RunPurposeHistory>(),monitor=$state<RunMonitor>();
 $effect(()=>{
   const target=$runTool;
   if(!target||target.kind==='nutrition'||!day||!purposes||!monitor)return;
   return revealTool(target,()=>{
     if(target.kind==='purposes')void purposes?.focusRuns(target.ids);
     else void monitor?.reveal();
   });
 });
 function purposeChanged(){
   window.dispatchEvent(new Event('run:purpose-changed'));
 }
 let saving=$state(false);
 let localRead:AbortController|undefined;
 async function archive(run:PerformanceData['runs'][number]){
  if(saving)return;
  saving=true;issue='';
  try{
   const updated=await analytics<Local>('/run-archive',undefined,{day:run.date,activityId:run.id});
   if(updated.activityId!==run.id||updated.day!==run.date)throw Error();
   run.stored=updated.km.length;
   run.repeats=updated.work.length;
   if(current===run){
    localRead?.abort();
    local=updated;
    issue=updated.km.length?'Mjerenja su spremljena.':'Nema dovoljno pouzdanih mjerenja za cijeli kilometar.';
   }
  }catch{if(current===run)issue='Dohvat mjerenja nije uspio. Pokušaj ponovno.'}
  finally{saving=false}
 }
 let day=$state(''),span=$state(28),reload=$state(0),limit=$state(10);
 let publication=$state(0),deferred=$state(false);
 let data=$state<PerformanceData|null>(null),error=$state(''),id=$state(''),local=$state<Local|null>(null),issue=$state('');
 let trend=$state(1);
 const metric=$derived(data?.comparisons[trend]);
 function label(row:PerformanceData['comparisons'][number]){
  return labels[row.key]+(row.anchor?' · '+(row.key==='pace'?row.anchor+' bpm':pace(row.anchor)+' /km'):'');
 }
 const plan=$derived(data?.plan??null);
 const current=$derived(data?.runs.find(r=>r.id===id));
 const labels:Record<string,string>={pace:'Tempo',pulse:'Puls',efficiency:'Metri po otkucaju',finish:'Puls na kraju dužine',onset:'Prva trajna promjena',active:'Pad pulsa u lakšoj dionici',rest:'Pad pulsa u pauzi'};
 function diary(date:string){
  const input=document.querySelector<HTMLInputElement>('#date');
  if(input&&input.value!==date){
   input.value=date;
   input.dispatchEvent(new Event('change',{bubbles:true}));
  }
 }
 function today(){
  const input=document.querySelector<HTMLInputElement>('#date');
  if(!input)return;
  input.value=zagrebToday();
  input.dispatchEvent(new Event('change',{bubbles:true}));
 }
 function display(k:string,v:N){
  return v==null?'—':k==='pace'?pace(v):fmt(v,k==='efficiency'?2:1)+(k==='onset'?' km':k==='efficiency'?' m':' bpm');
 }
 onMount(()=>{
   day=selectedDate();
   const panel=document.querySelector<HTMLDetailsElement>('#my-performance-panel')!;
   const update=()=>{day=panel.open?selectedDate():''};
   const refreshPurposes=()=>{if(panel.open)reload++};
   panel.addEventListener('toggle',update);
   window.addEventListener('run:purpose-changed',refreshPurposes);
   const clear=onVisibleDate('performance',update,()=>{
     if(panel.open&&!panel.closest('[hidden]'))deferred=true;
   });
   return ()=>{clear();panel.removeEventListener('toggle',update);window.removeEventListener('run:purpose-changed',refreshPurposes)};
 });
 $effect(()=>{
   if(deferred&&!saving){
     deferred=false;
     if(day)untrack(()=>publication++);
   }
 });
 $effect(()=>{
   reload;publication;span;day;
   if(!untrack(()=>data?.day===day&&data?.days===span)){data=null;id='';limit=10;}
   error='';
   if(!day)return;
   const c=new AbortController();
   void analytics<PerformanceData>('/run-performance?day='+day+'&days='+span,c.signal)
    .then(d=>{
      if(c.signal.aborted||d.day!==day||d.days!==span)return;
      data=d;
      if(id){
        const index=d.runs.findIndex(r=>r.id===id);
        if(index<0)id='';else limit=Math.max(limit,index+1);
      }
    })
    .catch(()=>{if(!c.signal.aborted)error='Lokalna povijest nije dostupna. Pokušaj osvježiti prikaz.'});
   return ()=>c.abort();
 });
 $effect(()=>{
   const r=current;
   local=null;issue='';
   if(!r)return;
   const c=localRead=new AbortController();
   void analytics<Local>('/run-local?day='+r.date+'&activityId='+r.id,c.signal)
    .then(d=>{if(!c.signal.aborted&&d.activityId===r.id&&d.day===r.date)local=d})
    .catch(()=>{if(!c.signal.aborted)issue='Mjerenja nisu dostupna.'});
   return ()=>{c.abort();if(localRead===c)localRead=undefined};
 });
</script>
<div class="history">
 <p class="quiet">Procjena izvedbe temelji se na tvojim ranijim trčanjima. <a href="#training-readiness">Provjeri današnju spremnost</a></p>
 <header>
  <label>Razdoblje <select bind:value={span}>{#each [28,56,90,180,365] as n}<option value={n}>{n} dana</option>{/each}</select></label>
  <button class="btn" onclick={()=>reload++}>Osvježi izvedbu</button>
 </header>
 {#if day}
  {#key day}
   <RunPurposeHistory bind:this={purposes} {day} refresh={reload} changed={purposeChanged}/>
  {/key}
  <RunMonitor bind:this={monitor} refresh={publication}/>
 {/if}
 {#if error}<p role="alert">{error}</p>
  {#if day!==zagrebToday()}<button class="btn" onclick={today}>Vrati se na danas</button>{/if}
 {:else if !data}<p role="status">Učitavam lokalna mjerenja…</p>
 {:else}
  {@const stored=data.runs.filter(r=>r.stored).length}
  {#if data.current===false}
   <header><strong>Gledaš stanje na {dateText(data.day)}</strong>
    <button class="btn" onclick={today}>Vrati se na danas</button>
   </header>
  {/if}
  <section class="prep">
   {#if plan}
    <div class="task">
     <header><span>{data.current===false?'Prvi nepovezani trening od odabranog datuma':'Zadatak iz plana'} · Runna</span><strong>{dateText(plan.day)}</strong></header>
     <h3>{names[plan.intent]} {plan.fast?'· uključuje brži blok':''} {plan.km?'· '+fmt(plan.km,2)+' km':''}
     {plan.duration?'· '+plan.duration.map(s=>fmt(s/60,0)).join('–')+' min':''}</h3>
     <small>{plan.title}</small>
    </div>
    {#if data.current!==false&&data.day===(data.today??zagrebToday())}
     {#each plan.food.filter(f=>f.date<=data!.day&&(!f.complete||f.estimated||f.carbs==null)) as f}
      <p class="reminder"><strong>Prije treninga · {dateText(plan.day)}</strong>
       {f.estimated?'Provjeri procijenjeni unos.':!f.complete?'Dopuni dnevnik i potvrdi ga kad dan završi.':'Provjeri nedostaju li ugljikohidrati u obrocima.'}
       <a href="#nutrition-diary" onclick={()=>diary(f.date)}>Provjeri dnevnik za {dateText(f.date)}</a>
      </p>
     {/each}
    {/if}
    <RunOutlook {plan} saved={data.saved} refresh={()=>reload++}/>
    <h4>Ugljikohidrati (UH) i energija prije treninga</h4>
    <div class="grid">
     {#each plan.food as f,i}
      <article><span>{i?'Dva dana prije':'Dan prije'} · {dateText(f.date)}</span>
       <strong>{fmt(f.carbs)} g UH · {fmt(f.kcal,0)} kcal</strong>
       <small>{f.date>data.day?data.current===false?'Nakon odabranog datuma':'Dan tek slijedi':f.complete?'Potvrđen dnevnik':f.carbs==null&&f.kcal==null?'Nema zapisa':'Dnevnik još nije potvrđen'}{f.estimated?' · s procjenom':''}</small>
      </article>
     {/each}
    </div>
    {#each plan.reference as ref,i}
     {@const food=plan.food.slice(0,i+1)}
     {@const ready=food.every(f=>f.complete&&!f.estimated&&f.carbs!=null&&f.kcal!=null)}
     <p><b>{i?'Zbroj oba dana':'Dan prije'}</b> ·
      {#if ref.carbs!=null&&ref.kcal!=null}
       medijan {fmt(ref.carbs)} g UH i {fmt(ref.kcal,0)} kcal ({ref.n} datuma).
       {#if ready}Razlika {diff(food.reduce((s,f)=>s+f.carbs!,0)-ref.carbs)} g UH i {diff(food.reduce((s,f)=>s+f.kcal!,0)-ref.kcal,0)} kcal.{/if}
      {:else}{ref.n} od potrebna 3 datuma s potpunim dnevnikom bez procjena.{/if}
     </p>
    {/each}
    <small>U posljednjih godinu dana pronađeno je {plan.similar} datuma iste namjene i slične duljine (±20 %). Osobni medijan opisuje dosadašnji unos.</small>
    <details><summary>Opterećenje prije treninga</summary>
     {#if plan.rolling.length}<p>Do {dateText(data.day)} u {plan.asOf} · {plan.rolling.map(r=>r.hours+' h · '+fmt(r.load)).join(' / ')}</p>
     {:else}<p>Za usporedbu 24, 48 i 72 sata nedostaje pouzdano vrijeme sinkronizacije.</p>{/if}
     {#each plan.loads as l}<p>Prethodno {l.days} kalendarskih dana · {fmt(l.load)} · pokriveno {l.known}/{l.days}</p>{/each}
     <small>Današnji zapis još nije konačan. Razdoblja se preklapaju.</small>
    </details>
   {:else}<p>U Runna planu za sljedeća dva tjedna nema prepoznatog nadolazećeg trčanja.</p>{/if}
   {#if !plan}<RunOutlook {plan} saved={data.saved} refresh={()=>reload++}/>{/if}
   {#if data.validation}
    <details><summary>Koliko bi procjena bila precizna na ranijim treninzima?</summary>
     <p>Provjera unatrag za {span} dana. Za svako trčanje uzimamo samo ranije datume iz prethodnih godinu dana. Uspoređujemo cijele treninge jednake namjene i vrste, slične duljine (±20 %), a za intervale tražimo i isti raspored dionica.</p>
     {#each data.validation as v}
      <p><b>{names[v.intent]} · {v.n} datuma</b></p>
      {#if v.n>=3}
       <p>Tipična pogreška tempa {fmt(v.pace.error)} s/km i pulsa {fmt(v.pulse.error)} bpm.</p>
       <small>Stvarna izvedba u odnosu na procjenu · {diff(v.pace.bias)} s/km i {diff(v.pulse.bias)} bpm. Plus znači sporije ili viši puls.</small>
      {:else}<p>Za prikaz pogreške nedostaje još {3-v.n} od 3 datuma.</p>{/if}
     {:else}<p>Nema treninga s tri usporediva ranija datuma.</p>{/each}
     <small>Ova simulacija koristi zabilježenu udaljenost i stroži odabir usporedbi. Svaki datum vrijedi jednako. Tipična pogreška je medijan apsolutnih odstupanja. Stvarne procjene spremljene prije treninga prikazuju se zasebno.</small>
    </details>
   {/if}
  </section>
  <RunBackfill/>
  <RunFullArchive/>
  {#if data.samples}<RunCurve samples={data.samples} first={data.first}/>{/if}
  {#if data.profiles}<RunProfile profiles={data.profiles} first={data.first}/>{/if}
  <section>
   <h3>Kako se mijenja izvedba?</h3>
   <p>Usporedi tempo pri sličnom pulsu ili puls pri sličnom tempu. Za ukupni volumen i rekorde otvori <a href="#performance-trends">Trendove</a>.</p>
   <p>{dateText(data.first)} – {dateText(data.day)} · {data.runs.length} vanjskih trčanja</p>
   <small>Prethodno razdoblje od {dateText(data.start)} do {dateText(shift(data.first,-1))} Broj u zagradi označava dane. Razlika medijana prikazuje se od 3 datuma u oba razdoblja.</small>
   <label>Trend kroz četiri dijela razdoblja
    <select bind:value={trend}>{#each data.comparisons as row,i}<option value={i}>{label(row)}</option>{/each}</select>
   </label>
   {#if metric?.trend}
    <div class="trend">
     {#each metric.trend as part}
      <article><small>Od {dateText(part.first).slice(0,6)}</small>
       <strong>{display(metric.key,part.value)}</strong><small>Datuma · {part.n}</small></article>
     {/each}
    </div>
   {/if}
   {#each data.comparisons as row,i}
    {#if i===0||i===4||i===9}
     <h4>{i===0?'Tempo pri sličnom pulsu (±3 bpm)':i===4?'Puls pri sličnom tempu (±6 s/km)':'Ekonomičnost, završnica i intervali'}</h4>
     <div class="row heading"><span>Mjera</span><span>Sada</span><span>Prije</span><span>Razlika</span></div>
    {/if}
    <div class="row">
     <span>{row.anchor?(row.key==='pace'?row.anchor+' bpm':pace(row.anchor)+' /km'):labels[row.key]}</span>
     {#each [row.now,row.before] as s}<span>{display(row.key,s.value)} <small>({s.n})</small></span>{/each}
     <b>{row.delta==null?'—':diff(row.delta,row.key==='efficiency'?2:1)+(row.key==='pace'?' s/km':row.key==='efficiency'?' m':row.key==='onset'?' km':' bpm')}</b>
    </div>
   {/each}
   <small>Tempo, puls i metri po otkucaju koriste lagana trčanja i oporavak od 2 km na standardnim trčanjima. Minus u tempu znači brže. Uvjeti i rute mogu se razlikovati.</small>
   <details><summary>Što znači završnica i koliko je usporedba precizna?</summary>
    <p>Na dužinama uspoređujemo zadnja dva puna kilometra s prva dva u istom neprekinutom bloku, bez prvog kilometra treninga. Za puls tražimo sličan tempo i uspon. Početak promjene obuhvaća samo dužine s utvrđenom promjenom. Pad pulsa uspoređujemo za najčešći spremljeni protokol s mjerenjima.</p>
    <p>Tipična apsolutna pogreška procjene prema ranijim datumima · tempo {fmt(data.error.pace.value)} s/km ({data.error.pace.n} datuma) · puls {fmt(data.error.pulse.value)} bpm ({data.error.pulse.n} datuma).</p>
    <small>Svaki datum provjerava se samo prema najmanje tri ranija datuma iz oba razdoblja iste namjene, slične duljine i uspona. Mala pogreška na malom uzorku nije jamstvo za idući trening.</small>
   </details>
  </section>
  <section>
   <header><h3>Povijest mjerenja</h3><span>{stored}/{data.runs.length} s kilometrima</span></header>

   <small>Otvaranje zapisa čita lokalnu povijest. Za dodatna mjerenja možeš dohvatiti jedan trening s Garmina. Nakon dohvata osvježi izvedbu za novi izračun.</small>
   {#each data.runs.slice(0,limit) as r (r.id)}
    <button class="record" aria-expanded={id===r.id} onclick={()=>id=id===r.id?'':r.id}>
     <span>{dateText(r.date)} · {names[r.intent]} · {fmt(r.km,2)} km<strong>{r.name}</strong></span>
     <span>{r.stored?r.stored+' km spremljeno':'Bez kilometara'}{r.repeats?' · '+r.repeats+' dionica':''}{r.start?' · promjena od '+r.start+'. km':''}</span>
    </button>
    {#if id===r.id}
     <a href="#run-analysis" onclick={()=>analyseRun({activityId:r.id,activityType:r.type,date:r.date})}>Otvori Analizu trčanja</a>
     <div class="archive-actions">
      {#if local}
       <small>{local.km.length} km s mjerenjima · {local.work.length} dionica · {local.revision==null?'Unosi nedostupni':'Broj unosa hrane i tekućine: '+local.events.length}</small>
       <button class="btn" disabled={saving} onclick={()=>archive(r)}>Dohvati mjerenja s Garmina</button>
      {/if}
      {#if issue||!local}<p role="status">{issue||'Učitavam mjerenja…'}</p>{/if}
      <a href="#run-analysis" onclick={event=>{
       if(event.ctrlKey||event.metaKey||event.altKey||event.shiftKey)return;
       document.getElementById('run-analysis-panel')!.dataset.openIntake='1';
       analyseRun({activityId:r.id,activityType:r.type,date:r.date});
      }}>Unos tijekom trčanja i mjerenja</a>
     </div>
    {/if}
   {:else}<p>Nema zapisa u odabranom razdoblju.</p>{/each}
   {#if limit<data.runs.length}<button class="btn" onclick={()=>limit+=10}>Prikaži još treninga</button>{/if}
  </section>
 {/if}
</div>
<style>
 .archive-actions{display:grid;justify-items:start;gap:.65rem;margin:.75rem 0 1.25rem}.archive-actions a{padding:.75rem 0}
 .reminder{display:grid;gap:.22rem;border-left:3px solid var(--mint);padding:.55rem .8rem}
 .reminder a{color:var(--cyan);min-height:var(--studio-ui-touch,44px);align-content:center}
 .history,section,article,.record span{display:grid;grid-template-columns:minmax(0,1fr);gap:.65rem;overflow-wrap:anywhere;min-width:0}
 .history{gap:.9rem;padding-top:.7rem}
 .task{padding:.75rem .85rem;background:color-mix(in srgb,var(--ui-teal) 6.3%,transparent);border-radius:.65rem;display:grid;gap:.22rem}
 .task strong{color:var(--mint);font-size:.87rem}
 .task h3{line-height:1.35;text-wrap:pretty}
 @media(max-width:520px){
  .history>header:first-child{font-size:.84rem;gap:.35rem}
  .history>header:first-child label{display:grid;gap:.18rem}
  .history>header:first-child button{align-self:end;font-size:inherit;padding-inline:.6rem}
  .prep header{font-size:.9rem;gap:.15rem}
 }
 section{border-top:1px solid var(--line);padding-top:1rem}
 h3,h4,p{margin:0}h4{margin-top:.7rem}
 header,label,.record{display:flex;justify-content:space-between;align-items:center;gap:.55rem;flex-wrap:wrap}
 header>span,summary,.row b,.record span:last-child{color:var(--cyan)}
 .prep{background:var(--ui-raised);border:1px solid var(--line);border-radius:1rem;padding:clamp(.65rem,2vw,1.15rem)}
 .trend{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:.3rem}
 .trend article{padding:.45rem;gap:.2rem;font-size:.88rem}
 select{min-width:0;max-width:100%;min-height:var(--studio-ui-touch,44px);background:var(--surface-hi);color:inherit;border:1px solid var(--line);border-radius:.55rem;padding:.45rem;font:inherit}
 @media(max-width:470px){.trend{grid-template-columns:repeat(2,minmax(0,1fr))}}
 .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(215px,100%),1fr));gap:.6rem}
 article,.record{border-radius:.7rem;padding:.75rem;background:var(--ui-wash);border:1px solid var(--line)}
 article strong{color:var(--mint)}
 small,article span,.heading{color:var(--muted)}
 small{line-height:1.55}
 summary,.record{cursor:pointer;min-height:var(--studio-ui-touch,44px);align-content:center}
 .record{color:inherit;font:inherit;text-align:left;width:100%;font-size:.87rem}
 .record span{gap:.15rem}.record[aria-expanded=true]{border-color:var(--cyan)}
 .row{display:grid;grid-template-columns:1.25fr 1fr 1fr .95fr;gap:.3rem;align-items:center;font-size:clamp(var(--studio-label),1.5vw,var(--studio-body));font-variant-numeric:tabular-nums;border-bottom:1px solid var(--line);padding-bottom:.55rem}
 .row>*:not(:first-child){text-align:right}
 @media(max-width:540px){.row small{display:block}.row{line-height:1.35}.record span:last-child{font-size:.8rem}}
</style>
