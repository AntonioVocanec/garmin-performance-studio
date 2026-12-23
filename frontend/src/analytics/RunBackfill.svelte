<script lang="ts">
 import {onMount,tick} from 'svelte';
 import {analytics} from '../lib/analyticsApi';
 const fields:Record<string,string>={km:'Puni kilometri',pulse:'Puls',power:'Snaga',wind:'Vjetar',series:'Intervali s poznatim zadacima',food:'Potvrđeni ugljikohidrati dan prije'};
 const limits=[4,12,24] as const;
 type Limit=typeof limits[number];
 const nextTask={metrics:'Osnovna mjerenja',intervals:'Intervali i oporavak',weather:'Temperatura, vlaga i vjetar'};
 const reason={
  anchor:'Najnovije trčanje.',pair:'Dopuna bi mogla omogućiti usporedbu pri sličnom tempu i opterećenju.',
  comparable:'Trening sličan polaznom trčanju.',intervals:'Nedostaju podaci o dionicama ili odmoru.',recent:'Noviji zapis s nepotpunim podacima.'
 };
 type PriorityPlan={
  focus:'latest'|'monitor'|'none';comparable:number;temperature:number;wind:number;pairCandidates:number;
  recovery:number;recoveryTotal:number;recoveryPending:number;next:keyof typeof nextTask|null;reason:keyof typeof reason|null;
 };
 type ActivitySync={enabled:boolean;running:boolean;total:number;done:number;measured:number;partial:number;limit:number;used:number;checked?:number;updated?:number;reason?:string;storageState?:'uncertain'|'retrying'};
 const reasons:Record<string,string>={budget:'Dnevni limit dosegnut',limited:'Garmin je ograničio dohvat',account:'Provjeri Garmin račun i prijavu',offline:'Privremeno odgođeno',catalogue:'Čekam provjeren popis aktivnosti'};
 const stamp=(seconds?:number)=>seconds?new Date(seconds*1000).toLocaleString('hr-HR'):'—';
 type State={activitySync?:ActivitySync;priorityPlan?:PriorityPlan;wind?:boolean;windUsed?:number;windLimit?:Limit;weatherDone?:number;bothDone?:number;windDone?:number;windTotal?:number;windDeferred?:number;windPending?:number;coverage?:Record<string,number>;automatic?:boolean;priority?:boolean;eta?:number|null;enabled:boolean;running:boolean;wait:number;days:number;total:number;done:number;partial:number;deferred:number;limited:boolean;failures:number};
 let current=$state<State|null>(null),span=$state(90),busy=$state(false),failed=$state(false);
 let dailyLimit=$state<Limit>(12),weatherError=$state(false);
 let details:HTMLDetailsElement;
 let active=true;
 let tracking:AbortController|undefined;
 function focusArchive(target:HTMLElement){
   tracking?.abort();
   const controller=tracking=new AbortController();
   const stop=()=>controller.abort();
   const options={signal:controller.signal,capture:true};
   for(const event of ['pointerdown','wheel','touchstart','keydown','dashboard:navigation'])
     window.addEventListener(event,stop,options);
   target.addEventListener('blur',stop,options);
   // WebKit can restore the parent section after focus when earlier reports finish loading.
   const observer=new IntersectionObserver(([entry])=>{
     if(controller.signal.aborted||document.activeElement!==target||location.hash!=='#my-performance')return;
     if(!entry.isIntersecting)target.scrollIntoView({block:'start',behavior:'instant'});
   });
   const deadline=setTimeout(stop,1200);
   controller.signal.addEventListener('abort',()=>{clearTimeout(deadline);observer.disconnect()});
   target.focus({preventScroll:true});
   target.scrollIntoView({block:'start',behavior:'instant'});
   observer.observe(target);
 }
 async function revealWeather(){
   const panel=document.getElementById('my-performance-panel');
   if(!panel?.hasAttribute('data-open-weather'))return;
   if(location.hash!=='#my-performance'){panel.removeAttribute('data-open-weather');return}
   if(!current&&!failed)return;
   const weather=panel.getAttribute('data-open-weather')!=='archive';
   panel.removeAttribute('data-open-weather');
   details.open=true;
   await tick();
   // Let navigation finish its own section scroll before positioning the subheading.
   requestAnimationFrame(()=>requestAnimationFrame(()=>{
     if(!active||location.hash!=='#my-performance')return;
     const target=(weather?details.querySelector('h4'):null)??details.querySelector('summary')!;
     focusArchive(target);
   }));
 }
 async function sync(action?:'start'|'pause'|'retry'|'auto'|'wind'|'limit'|'resumeV2'|'pauseV2'|'checkV2'){
   if(busy||(action?.endsWith('V2')&&current?.activitySync?.reason==='storage'))return;
   busy=true;
   const weather=action==='wind'||action==='limit';
   try{
    const x=action?.endsWith('V2')?await analytics<State>('/activity-sync',undefined,{action:action.slice(0,-2)}):weather?await analytics<State>('/run-wind',undefined,{
      ...(action==='limit'?{}:{enabled:!current?.wind}),
      ...(current?.windLimit!=null&&(action==='limit'||!current.wind)?{dailyLimit}:{})
    })
      :action==='auto'?await analytics<State>('/run-automation',undefined,{enabled:!current?.automatic}):await analytics<State>('/run-history',undefined,action?{action,days:action==='retry'&&current?current.days:span}:undefined);
    if(!active)return;
    if(!current||(action&&action!=='auto'&&!weather))span=x.days;
    if(!current||weather||dailyLimit===current.windLimit)dailyLimit=x.windLimit??12;
    if(weather)weatherError=false;
    current=x;failed=false;
   }catch{if(weather)weatherError=true;else failed=true}
   finally{busy=false;if(active)void revealWeather()}
 }
 onMount(()=>{
   void sync();
   window.addEventListener('dashboard:navigation',revealWeather);
   const timer=setInterval(()=>{
    if(!document.hidden&&(current?.enabled||current?.activitySync?.enabled)&&document.getElementById('my-performance-root')?.getClientRects().length)void sync();
   },20000);
   return ()=>{active=false;tracking?.abort();clearInterval(timer);window.removeEventListener('dashboard:navigation',revealWeather)};
 });
</script>
<details class="backfill" bind:this={details}>
 <summary>Popunjavanje arhive {current?'· '+current.done+'/'+current.total+' trčanja · '+(current.enabled?'uključeno':'pauzirano'):''}</summary>
 {#if failed}<p role="status">Stanje arhive nije dostupno.</p>{/if}
 {#if current}
  {#if current.activitySync}
   {@const syncState=current.activitySync}
   <section aria-label="Sve aktivnosti · V2">
    <strong>Svi sportovi · {syncState.reason==='storage'?(syncState.storageState==='uncertain'?'Dopuna čeka provjeru spremljenog stanja.':'Čeka se sigurno spremanje stanja.'):syncState.enabled?(syncState.running?'Dohvaćam':reasons[syncState.reason||'']||'Uključeno'):'Pauzirano'}</strong>
    <progress aria-label="Obrađene aktivnosti" value={syncState.done} max={syncState.total||1}></progress>
    <p>Obrađeno {syncState.done}/{syncState.total} · čeka {syncState.total-syncState.done} · s mjerenjima {syncState.measured} · nepotpuno {syncState.partial}</p>
    <small>Zahtjevi danas (UTC) {syncState.used}/{syncState.limit} · zadnja provjera {stamp(syncState.checked)} · Dopuna {stamp(syncState.updated)}</small>
    {#if syncState.reason==='storage'}<button disabled={busy} onclick={()=>sync()}>Provjeri stanje</button>
    {:else}
    <div><button disabled={busy} onclick={()=>sync(syncState.enabled?'pauseV2':'resumeV2')}>{syncState.enabled?'Pauziraj sve sportove':'Nastavi sve sportove'}</button>
    <button disabled={busy||!syncState.enabled} onclick={()=>sync('checkV2')}>Provjeri nedostajuće</button></div>
    {/if}
   </section>
  {/if}
  <progress aria-label="Dovršeni treninzi" value={current.done} max={current.total||1}></progress>
  <p>Posljednjih {current.days} dana do danas · potpuno {current.done}/{current.total} · djelomično {current.partial} · odgođeno {current.deferred}</p>
  <small>{current.running?'Obrađujem trening. ':''}
   {#if !current.enabled}Obrada je pauzirana. Spremljeni podaci ostaju dostupni.
   {:else if current.limited}Garmin ograničava dohvat. Nastavak za približno {Math.ceil(current.wait/60)} min.
   {:else if current.priorityPlan?.next&&current.wait>0}Sljedeća provjera za približno {Math.ceil(current.wait/60)} min.
   {:else if current.done===current.total&&!current.windPending&&!current.priorityPlan?.next}Pratim nova trčanja.
   {:else if current.failures>=3}Dohvat je privremeno usporen zbog nepotpunih zapisa.
   {/if}</small>
  {#if current.priorityPlan && !failed}
   {@const plan=current.priorityPlan}
   {#if current.enabled&&plan.next}
    <div class="priority">
     <strong>Sljedeće na redu · {nextTask[plan.next]}</strong>
     {#if plan.reason}<small>{reason[plan.reason]}</small>{/if}
    </div>
   {/if}
   {#if plan.recoveryTotal}
    <small>Pad pulsa nakon 30 ili 60 s · {plan.recovery}/{plan.recoveryTotal} odmora od barem 30 s.
     {#if plan.recoveryPending}Broj starijih treninga za ponovnu provjeru · {plan.recoveryPending}.{/if}
    </small>
   {/if}
  {/if}
  {#if current.coverage}
   <div class="grid">
    {#each Object.entries(fields) as [key,title]}
     <span>{title} <b>{current.coverage[key]}/{key==='series'?current.coverage.intervals:current.total}</b></span>
    {/each}
   </div>
   <small>Puls, snaga i vjetar računaju se kad postoje za svaki puni kilometar. UH traže potvrđen dnevnik bez procjena.</small>
   {#if current.eta!=null}<small>{current.priority?'Prednost ima otvoreni trening. ':''}Najraniji završetak preostalih pokušaja za približno {Math.max(1,Math.ceil(current.eta/60))} min. Odgođeni zapisi i čekanje izvora mogu produljiti obradu.</small>{/if}
  {/if}
  <div>
   <label>Dubina arhive <select bind:value={span}>{#each [90,180,365] as n}<option value={n}>{n} dana</option>{/each}</select></label>
   {#if !current.enabled||current.days!==span}<button class="btn" disabled={busy} onclick={()=>sync('start')}>{current.enabled?'Promijeni razdoblje':'Pokreni popunjavanje'}</button>{/if}
   {#if current.enabled}<button class="btn" disabled={busy} onclick={()=>sync('pause')}>Pauziraj</button>{/if}
   {#if current.enabled&&(current.deferred||current.windDeferred)}<button class="btn" disabled={busy||current.limited} onclick={()=>sync('retry')}>Ponovi odgođene</button>{/if}
  </div>
  <small>Dohvat se nastavlja i kad zatvoriš stranicu. Novi pokušaj za nedostupne zapise slijedi za 24 sata. Za novi izračun osvježi izvedbu.</small>
 {/if}
 {#if current?.wind!=null}
  {@const missing=current.windTotal!=null&&current.bothDone!=null?Math.max(0,current.windTotal-current.bothDone):null}
  <h4 tabindex="-1">Vremenski podaci · posljednjih 90 dana</h4>
  {#if missing!=null}
   <strong>Potpuno {current.bothDone}/{current.windTotal} trčanja · nedostaje {missing}</strong>
   <progress aria-label="Trčanja s vjetrom, temperaturom i vlagom" value={current.bothDone} max={current.windTotal||1}></progress>
  {/if}
  <small>Vjetar na ruti · {current.windDone}/{current.windTotal}{#if current.weatherDone!=null} · temperatura i vlaga · {current.weatherDone}/{current.windTotal}{/if}</small>
  {#if current.priorityPlan&&current.priorityPlan.focus!=='none'&&!failed}
   {@const plan=current.priorityPlan}
   <div class="priority">
    <strong>{plan.focus==='monitor'?'Za tvoja pitanja o vremenu':'Za usporedbu sa zadnjim prepoznatim trčanjem'}</strong>
    {#if plan.comparable}
     <small>Slični treninzi · broj datuma s podacima</small>
     <div class="dates">
      <span>Temperatura <b>{plan.temperature}/{plan.comparable}</b></span>
      <span>Vjetar <b>{plan.wind}/{plan.comparable}</b></span>
     </div>
     {#if plan.pairCandidates}
      <small>Nepotpuni vremenski podaci za moguće usporedbe · {plan.pairCandidates} {plan.pairCandidates===1?'datum':'datuma'}. Tempo i prethodno opterećenje su slični. Za usporedbu se moraju razlikovati i vremenski uvjeti.</small>
     {/if}
    {:else}
     <small>U posljednjih 90 dana još nema sličnih treninga za ovu usporedbu.</small>
    {/if}
    {#if !current.wind}<small>Automatski dohvat vremenskih podataka je isključen.</small>{/if}
   </div>
  {/if}
  {#if current.wind&&current.windPending!=null&&current.windDeferred!=null}
   <small>Na čekanju {current.windPending} · odgođeno {current.windDeferred}{#if missing!=null}{' · '}čeka osnovna mjerenja {Math.max(0,missing-current.windPending-current.windDeferred)}{/if}</small>
  {/if}
  {#if current.windLimit!=null}
   <div>
    <label>Dnevni limit pokušaja
     <select bind:value={dailyLimit} disabled={busy}>
      {#each limits as n}<option value={n}>{n}</option>{/each}
     </select>
    </label>
    {#if current.wind&&dailyLimit!==current.windLimit}
     <button class="btn" disabled={busy} onclick={()=>sync('limit')}>Spremi limit</button>
    {/if}
   </div>
   <small role="status">Danas iskorišteno {current.windUsed??'—'}/{current.windLimit} pokušaja. Računaju se i neuspješni pokušaji.
    {#if current.wind&&current.enabled&&current.windUsed!=null&&current.windUsed>=current.windLimit&&missing!==0}
     <b>Dnevni limit je dosegnut. Dohvat se automatski nastavlja sutra.</b>
    {/if}
   </small>
  {/if}
  {#if weatherError}<small role="alert">Postavku dohvata nije moguće spremiti. Pokušaj ponovno.</small>{/if}
  <small>Ako uključiš dohvat, poslužitelj će s Garmina pročitati rutu. Open-Meteu šalje samo datum i područje zaokruženo na 0,1°. U arhivu sprema procjenu vjetra po kilometru te temperaturu i vlagu za trening. GPS trag ostaje privatan.</small>
  <button class="btn" aria-pressed={current.wind} disabled={busy} onclick={()=>sync('wind')}>{current.wind?'Isključi':'Uključi'} dohvat {current.windLimit!=null?'vremenskih podataka':'vjetra'} za 90 dana</button>
  {#if current.wind}<small>{#if !current.enabled}Pokreni popunjavanje arhive za nastavak. {/if} Isključivanje čuva spremljene procjene.</small>{/if}
 {/if}
 {#if current?.automatic!=null}
  <div><button class="btn" aria-pressed={current.automatic} disabled={busy} onclick={()=>sync('auto')}>Automatsko spremanje procjena · {current.automatic?'uključeno':'isključeno'}</button></div>
  <small>Procjene se provjeravaju svakih 15 minuta. Isključivanjem zadržavaš postojeće procjene.</small>
 {/if}
 <button class="btn" disabled={busy} onclick={()=>sync()}>Provjeri stanje arhive</button>
</details>
<style>
 .backfill > summary::before{content:'›';display:inline-block;margin-inline-end:.65rem;color:var(--cyan)}
 .backfill[open] > summary::before{transform:rotate(90deg)}
 .priority{display:grid;grid-template-columns:minmax(0,1fr);padding:.7rem;gap:.3rem;margin:.5rem 0;border-inline-start:3px solid var(--cyan);border-radius:0 .6rem .6rem 0;background:var(--surface-hi);overflow-wrap:anywhere}
 .priority small{margin:0}
 .dates{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(7rem,100%),1fr));gap:.3rem;font-size:.85rem}
 .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr));gap:.5rem}
 .grid span{background:#45d5eb0a;border-radius:.5rem;padding:.5rem;font-size:.85rem}
 b{display:block;color:var(--mint)}button{max-width:100%;white-space:normal}
 summary{color:var(--cyan);cursor:pointer;padding:.6rem 0}
 progress{width:100%;accent-color:var(--mint)}
 h4{scroll-margin-top:1rem}
 label{display:flex;align-items:center;gap:.45rem;flex-wrap:wrap}
 select{min-height:44px;background:var(--surface-hi);color:inherit;border:1px solid var(--line);border-radius:.5rem;padding:.4rem;font:inherit}
 div{display:flex;gap:.5rem;flex-wrap:wrap;align-items:end}
 small{display:block;color:var(--muted);margin:.65rem 0}
</style>
