<script lang="ts">
 import {useNotes} from '../lib/runNotes.svelte';
 const notes=useNotes();
 import RunEnergyBalance from './RunEnergyBalance.svelte';
 import RunIsolatedDays,{type DayContext} from './RunIsolatedDays.svelte';
 import RunRepeatReference,{intervalText,type Repeats} from './RunRepeatReference.svelte';
 import RunReturn from './RunReturn.svelte';
 import {untrack} from 'svelte';
 import {nutritionApi} from '../lib/nutritionApi';
 import {analytics,numberText as fmt,shift} from '../lib/analyticsApi';
 import {dateText,diff,type N} from '../lib/runPerformance';

 let {day,activityId,refresh,onInsight}:{day:string;activityId:string;refresh:number;onInsight:(message:string)=>void}=$props();
 type Pair={low:string;high:string;lowIntake:number;highIntake:number;lowPulse:number;highPulse:number;delta:number};
 type Pairs={n:number;delta:N;lower:number;higher:number;limited:boolean;pairs:Pair[]};
 type Period={
   days:number;start:string;end:string;carbs:N;kcal:N;load:N;restDays:N;diaryDays:number;loadDays:number;
   carbsPairs:Pairs;kcalPairs:Pairs;
 };
 type Group={n:number;pulse:N;delta:N};
 type Lag=DayContext & {
   windows:Period[];longHours:N;longBucket:N;restDays:N;similar:number;
   afterLong:(Group&{hours:number})[];rest:(Group&{days:number})[];
 };
 type Reference={n:number;dates:string[];center:N;delta:N;factors:string[]};
 type Expected={
   tier?:'none'|'basic'|'adjusted'|'verified';basic?:Reference;adjusted?:Reference;repeats?:Repeats|null;
   status:'ok'|'task'|'sensor'|'history'|'validation'|'uncertain';actual:N;center:N;low:N;high:N;delta:N;
   n:number;dates:string[];mae:N;checks:{day:string;n:number;actual:number;predicted:number}[];factors:string[];
 };
 import RunWeek,{type WeekDay,type WeatherProfile} from './RunWeek.svelte';
 type Report={week?:WeekDay[];weatherProfile?:WeatherProfile[];ok:true;day:string;activityId:string;lag:Lag;expected:Expected};
 const factors:Record<string,string>={pace:'tempo',duration:'trajanje',ascent:'uspon',power:'snaga',
   temp:'temperatura',humidity:'vlažnost zraka',head:'vjetar u prsa ili u leđa',load:'opterećenje'};
 const amount=(value:N,unit:string)=>value==null?'—':fmt(value)+' '+unit;
 const restLabel=(days:number)=>days===1?'1 dan':days===3?'3 ili više dana':days+' dana';
 const hoursLabel=(hours:number)=>hours===0?'Bez dugog u 96 h':hours===24?'Do 24 h':'Više od '+(hours-24)+' do '+hours+' h';
 function reference(e:Expected){
   return e.tier==='adjusted'?e.adjusted:e.tier==='basic'?e.basic:null;
 }
 function reason(e:Expected){
   if(e.repeats)return intervalText(e.repeats);
   if(e.status==='uncertain')return 'Ranije pogreške bile su prevelike za pouzdan raspon. Dostupna je samo usporedba s medijanom.';
   const r=reference(e);
   if(r?.center!=null&&r.delta!=null)return (e.tier==='basic'?'Osnovna':'Prilagođena')+' usporedba · uobičajeno '+fmt(r.center)+' bpm, izmjereno '+fmt(e.actual)+' bpm ('+diff(r.delta)+' bpm). Pogreška procjene još nije provjerena.';
   if(e.status==='history'&&e.basic)return 'Za osnovnu usporedbu imamo '+e.basic.n+' od 3 potrebna datuma pri sličnom tempu.';
   switch(e.status){
    case 'task':return 'Procjena vrijedi za lagana i regeneracijska cestovna trčanja od barem 2 km.';
    case 'sensor':return 'Za procjenu nedostaju pouzdana mjerenja odabranog trčanja.';
    case 'history':return 'Premalo sličnih trčanja za procjenu pulsa ('+e.n+' od potrebnih 5).';
    case 'validation':return 'Za procjenu pulsa imamo '+e.n+' sličnih trčanja, ali tek '+e.checks.length+' od 3 potrebne provjere.';
    default:return '';
   }
 }
 function insight({expected:e,lag}:Report){
   const model=e.status==='ok'
    ?'Osobna procjena '+fmt(e.center)+' bpm, okvirni raspon '+fmt(e.low)+'–'+fmt(e.high)+' bpm, izmjereno '+fmt(e.actual)+' bpm. Prosječna apsolutna pogreška u ranijim provjerama bila je '+fmt(e.mae)+' bpm. Broj provjera · '+e.checks.length+'.'
    :reason(e);
   const context=[];
   if(lag.restDays)context.push(restLabel(lag.restDays)+' bez zabilježene aktivnosti');
   if(lag.longHours!=null)context.push(fmt(lag.longHours)+' h od starta dužine.');
   return context.length?model+' Prije starta · '+context.join(' · '):model;
 }

 let open=$state(false),retry=$state(0),days=$state(1),failed=$state(false);
 let report=$state.raw<Report|null>(null);
 const period=$derived(report?.lag.windows.find(w=>w.days===days));
 type Burn={date:string;totalCalories:N;provisional:boolean;stale?:boolean};
 let calories=$state.raw<Burn[]|null>(null),loadingEnergy=$state(false);
 let energyFailed=$state(false);
 let energyRequest:AbortController|undefined;
 async function checkEnergy(){
  if(loadingEnergy||!period)return;
  loadingEnergy=true;energyFailed=false;
  const controller=energyRequest=new AbortController();
  try{
   const data=await nutritionApi<{status?:string;history:Burn[]}>('/trends/expenditure?start='+shift(day,-7)+'&end='+shift(day,-1),'GET',undefined,controller.signal);
   if(data.status==='unavailable'||!Array.isArray(data.history))throw Error();
   if(!controller.signal.aborted)calories=data.history;
  }catch{if(!controller.signal.aborted){calories=null;energyFailed=true}}
  finally{if(!controller.signal.aborted)loadingEnergy=false}
 }
 const balance=$derived.by(()=>{
  if(!period||period.kcal==null||!calories)return null;
  let spent=0;
  for(let i=1;i<=period.days;i++){
   const records=calories.filter(r=>r.date===shift(day,-i));
   const r=records[0];
   if(records.length!==1||r.stale||r.provisional!==false||r.totalCalories==null||!Number.isFinite(r.totalCalories)||r.totalCalories<=0)return null;
   spent+=r.totalCalories;
  }
  return period.kcal-spent;
 });
 $effect(()=>{
  if(!report||!period)return;
  const selected=period.carbsPairs;
  const trend=selected.limited?'Odabir parova nije potvrđen.':selected.n>=3&&selected.delta!=null?
   'Puls uz veći unos UH − puls uz manji unos UH · medijan '+diff(selected.delta)+' bpm. Broj parova · '+selected.n+'. Povezanost ne dokazuje uzrok.':
   'Za usporedbu pulsa uz veći unos UH imamo '+selected.n+' od 3 potrebna para.';
  onInsight(insight(report)+(days===1&&notes.carbs?'':' '+(days===1?'Dan prije':'Ukupno za '+days+' dana prije trčanja')+' · '+trend));
 });
 // A closed section retains the last insight until its source data changes.
 $effect(()=>{
   day;activityId;refresh;
   report=null;failed=false;calories=null;loadingEnergy=false;energyFailed=false;
   const publish=untrack(()=>onInsight);
   publish('');
   return ()=>{energyRequest?.abort();publish('')};
 });
 $effect(()=>{
   retry;refresh;
   const query={day,activityId};
   if(!open||untrack(()=>report))return;
   const ctrl=new AbortController();
   failed=false;
   void analytics<Report>('/run-outlook?'+new URLSearchParams(query),ctrl.signal).then(data=>{
     if(ctrl.signal.aborted)return;
     if(!data.ok||data.day!==query.day||data.activityId!==query.activityId||
        !Array.isArray(data.lag?.windows)||!Array.isArray(data.expected?.checks))throw Error();
     report=data;

   }).catch(()=>{if(!ctrl.signal.aborted)failed=true});
   return ()=>ctrl.abort();
 });
</script>

{#snippet comparison(summary:Pairs,label:string,unit:string)}
 <div class="comparison">
  <b>{label} · broj parova {summary.n}</b>
  {#if summary.n&&!summary.limited}<small>Puls uz veći unos − puls uz manji unos.</small>{/if}
  {#if summary.limited}
   <p>Odabir parova nije potvrđen.</p>
  {:else if summary.delta==null||summary.n<3}
   <p>Za usporedbu trebaju barem 3 para.</p>
  {:else}
   <p>Nakon većeg unosa · <strong>{diff(summary.delta)} bpm</strong> (medijan razlika).</p>
   <small>Niži puls u {summary.lower} od {summary.n} parova, viši u {summary.higher}, jednak u {summary.n-summary.lower-summary.higher}.</small>
  {/if}
  {#if summary.pairs.length}
   <details>
    <summary>Trčanja u parovima · {label}</summary>
    {#each summary.pairs as pair,i}
     <div class="pair">
      <span>Manji unos · {dateText(pair.low)} · {fmt(pair.lowIntake)} {unit} · {fmt(pair.lowPulse)} bpm</span>
      <span>Veći unos · {dateText(pair.high)} · {fmt(pair.highIntake)} {unit} · {fmt(pair.highPulse)} bpm</span>
      <b>Par {i+1} · veći − manji · {diff(pair.delta)} bpm</b>
     </div>
    {/each}
   </details>
  {/if}
 </div>
{/snippet}

{#snippet recovery(label:string,group:Group,current:boolean,reference:boolean)}
 <div class="row" class:current>
  <span>{label}{current?' · odabrano':''}<small>Broj trčanja · {group.n}</small></span>
  <b>{amount(group.pulse,'bpm')}<small>{reference?'Polazište':group.delta==null?'—':diff(group.delta)+' bpm'}</small></b>
 </div>
{/snippet}

<details class="outlook" id="run-retrospective" bind:open>
 <summary>Očekivani puls, prehrana i oporavak</summary>
 <RunReturn/>
 {#if open}
  {#if failed}
   <p role="alert">Procjena i usporedbe nisu dostupne. <button class="btn" onclick={()=>retry++}>Ponovi dohvat</button></p>
  {:else if !report}
   <p role="status">Uspoređujem ranija trčanja…</p>
  {:else}
   {@const e=report.expected}
   {@const lag=report.lag}
   <h4>{e.repeats?'Puls po ponavljanjima':'Osobni model očekivanog pulsa'}</h4>
   {#if !e.repeats}<small>Povijest za sve provjere u ovom odjeljku · 180 dana prije odabranog trčanja.</small>{/if}
   {#if e.repeats}
    <RunRepeatReference report={e.repeats}/>
   {:else if e.status==='ok'}
    <strong>Provjerena procjena</strong>
    <div class="metrics">
     <span>Okvirni raspon<strong>{fmt(e.low)}–{fmt(e.high)} bpm</strong></span>
     <span>Izmjereno<strong>{fmt(e.actual)} bpm</strong></span>
     <span>Razlika od medijana modela<strong>{diff(e.delta!)} bpm</strong></span>
    </div>
    <p>Naknadna procjena prema izvedenom treningu. Medijan pulsa na sličnim ranijim trčanjima bio je <b>{fmt(e.center)} bpm</b> (broj datuma · {e.n}).</p>
    <p>Prosječna apsolutna pogreška (MAE) · <b>{fmt(e.mae)} bpm</b> iz {e.checks.length} ranijih provjera.</p>
    <details>
     <summary>Kako je provjerena procjena?</summary>
     <p>Provjeravamo trčanja iste namjene u prethodnih 180 dana. Za svako biramo samo ranije datume sa sličnom duljinom i trajanjem (±20 %) te tempom (±6 s/km). Za procjenu treba najmanje pet takvih datuma. Dodatne uvjete provjeravamo kad postoje oba mjerenja. Oko medijana dodajemo i oduzimamo 80. percentil apsolutnih pogrešaka, najmanje 1 bpm. Raspon ne jamči određenu točnost.</p>
     <p>U barem jednoj usporedbi uzeti su u obzir {e.factors.map(k=>factors[k]).filter(Boolean).join(', ')}.</p>
     <small>Slična trčanja · {e.dates.map(dateText).join(' · ')}</small>
     {#each e.checks as check}
      <div class="row">
       <span>{dateText(check.day)}<small>Broj ranijih datuma · {check.n}</small></span>
       <span>Procjena {fmt(check.predicted)} bpm<small>Izmjereno {fmt(check.actual)} bpm</small></span>
      </div>
     {/each}
    </details>
   {:else}
    <p>{reason(e)}</p>
   {/if}

   {#if e.basic&&e.adjusted&&!e.repeats&&e.actual!=null}
    <details class="tiers">
     <summary>Kako se razlikuju razine procjene?</summary>
     {#each [e.basic,e.adjusted] as r,i}
      <div class="row">
       <span>{i?'Prilagođena':'Osnovna'}<small>Broj datuma · {r.n}</small></span>
       <b>{amount(r.center,'bpm')}<small>{r.delta==null?'Trebaju 3 datuma':'Razlika '+diff(r.delta)+' bpm'}</small></b>
      </div>
      <small>{i?'Slična duljina i trajanje (±20 %). Dodatne uvjete provjeravamo kad postoje oba mjerenja.':'Ista namjena i sličan tempo (±6 s/km). Udaljenost se može razlikovati.'}</small>
      {#if i&&r.factors.length}<small>U barem jednom paru provjereni su {r.factors.map(k=>factors[k]).filter(Boolean).join(', ')}.</small>{/if}
      {#if r.dates.length}<small>{r.dates.map(dateText).join(' · ')}</small>{/if}
     {/each}
     <p>Za provjerenu procjenu trebaju barem 5 prilagođenih datuma i 3 prethodne provjere. Broj provjera · {e.checks.length}.</p>
    </details>
   {/if}

   <RunWeek week={report.week} weatherProfile={report.weatherProfile}/>
   <h4>Prehrana i opterećenje prije trčanja</h4>
   <label>Prethodni kalendarski dani
    <select bind:value={days}>
     {#each lag.windows as w}<option value={w.days}>{w.days===1?'1 dan':w.days+' dana'}</option>{/each}
    </select>
   </label>
   <small>Odabir mijenja zbrojeve i parove u ovoj usporedbi te njezin sažetak u zaključku.</small>
   {#if period}
    <p>{dateText(period.start)}{period.days>1?' – '+dateText(period.end):''}</p>
    <small>Zbroj za pune kalendarske dane prije datuma trčanja. Točan razmak između obroka i starta nije poznat.</small>
    <div class="metrics">
     <span>Ugljikohidrati<strong>{amount(period.carbs,'g')}</strong></span>
     <span>Energija<strong>{amount(period.kcal,'kcal')}</strong></span>
     <span>Opterećenje<strong>{fmt(period.load)}</strong></span>
     <span>Dani bez aktivnosti<strong>{fmt(period.restDays)}</strong></span>
    </div>
    <small>Dani s oba podatka o unosu · {period.diaryDays}/{period.days}. Dani s opterećenjem · {period.loadDays}/{period.days}. Crtica označava da podatak nedostaje.</small>
    {#if energyFailed&&period.kcal!=null}<p role="status">Dohvat potrošnje nije uspio. Pokušaj ponovno.</p>{/if}
    {#if period.kcal!=null}
     {#if balance!=null}
      <p>Garminova potrošnja za odabrane dane · {fmt(period.kcal-balance)} kcal</p>
      <RunEnergyBalance {balance}/>
      <small>Manjak energije znači negativnu bilancu i pozitivan deficit. Kod viška su predznaci obrnuti.</small>
     {:else}
      <button class="btn" disabled={loadingEnergy} onclick={checkEnergy}>{loadingEnergy?'Provjeravam…':calories?'Ponovi provjeru potrošnje':'Usporedi s potrošnjom'}</button>
      {#if calories&&!loadingEnergy}<small>Za razliku trebaju konačne, ažurne procjene potrošnje za svaki dan.</small>{/if}
     {/if}
    {/if}
    <h5>Kakav je bio puls nakon većeg unosa?</h5>
    {@render comparison(period.carbsPairs,'Ugljikohidrati','g')}
    {@render comparison(period.kcalPairs,'Energija','kcal')}
    <details>
     <summary>Kako uspoređujemo unos?</summary>
     <p>Datumi u paru označavaju trčanja. Minus znači niži puls uz veći unos. Uspoređujemo isti broj dana prije svakog trčanja.</p>
     <p>Tempo se smije razlikovati do 6 s/km, a ukupno opterećenje do 30. Razlika unosa mora biti barem 15 % većeg unosa i u prosjeku barem 30 g ugljikohidrata ili 200 kcal dnevno.</p>
    </details>
   {/if}

   <RunIsolatedDays {lag} {calories} {energyFailed} {loadingEnergy} {checkEnergy}/>

   <h4>Puls nakon odmora i dugog trčanja</h4>
   <p>Broj ranijih trčanja pri sličnom tempu (±6 s/km) · {lag.similar}.</p>
   <small>Razlika = medijan pulsa skupine − medijan polazišta. Za svaki medijan trebaju barem 3 trčanja.</small>
   <h5>Uzastopni dani bez zabilježene aktivnosti</h5>
   {#if lag.restDays==null}<small>Za odabrano trčanje broj dana nije poznat.</small>{/if}
   {#each lag.rest as group}
    {@render recovery(restLabel(group.days),group,group.days===lag.restDays,group.days===0)}
   {/each}
   <h5>Vrijeme između starta dugog i odabranog trčanja</h5>
   <p>{lag.longBucket==null?'Razmak nije poznat.':lag.longBucket===0?'Nema dugog trčanja u prethodnih 96 h.':amount(lag.longHours,'h')}</p>
   {#each lag.afterLong as group}
    {@render recovery(hoursLabel(group.hours),group,group.hours===lag.longBucket,group.hours===0)}
   {/each}
   <small>Razdoblja od 1 do 7 dana obuhvaćaju neke iste dane. Na puls mogu utjecati i ruta, vrijeme ili umor. Usporedbe ne dokazuju da su prehrana ili odmor uzrokovali promjenu pulsa.</small>
  {/if}
 {/if}
</details>

<style>
 .outlook > summary::before{content:'›';display:inline-block;margin-inline-end:.65rem;color:var(--cyan)}
 .outlook[open] > summary::before{transform:rotate(90deg)}
 .outlook{min-width:0;overflow-wrap:anywhere}
 h4,h5{font-size:var(--studio-control);margin:1rem 0 .45rem}
 h4{color:var(--mint);border-top:1px solid var(--line);padding-top:.85rem}
 h4:first-of-type{border:0;margin-top:0;padding:0}
 p{margin:.45rem 0}
 small{display:block;color:var(--muted);font-size:.875rem}
 summary{min-height:var(--studio-ui-touch,44px);cursor:pointer;padding:.6rem 0}
 label,.row{display:flex;justify-content:space-between;align-items:center;gap:.25rem .75rem;flex-wrap:wrap}
 .metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,9rem),1fr));gap:.6rem;margin:.75rem 0}
 .metrics span{padding:.6rem;background:var(--surface-hi);border-radius:var(--studio-ui-radius-control)}
 .metrics strong{display:block;font-size:1.1rem}
 strong,.current{color:var(--cyan)}
 .comparison,.row,.pair{border-bottom:1px solid var(--line);padding:.55rem 0}
 .pair span{display:block}
 .row>:last-child{margin-left:auto;text-align:right}
</style>
