<script lang="ts">
 import {windText} from '../lib/runWind';
 import RunReturn from './RunReturn.svelte';
 import {useNotes} from '../lib/runNotes.svelte';
 import {requestJson} from '../lib/api';
 import {analytics,hoursMinutes,numberText as fmt,shift} from '../lib/analyticsApi';
 import {dateText,diff,pace} from '../lib/runPerformance';

 const factors={
  carbs:{label:'Ugljikohidrati dan prije',when:'uz veći unos ugljikohidrata dan prije',unit:'g',
   rule:'Razlika u unosu mora biti barem 30 g i 15 % većeg unosa.'},
  earlier:{label:'UH dva i tri dana prije',when:'uz više ugljikohidrata ukupno dva i tri dana prije',unit:'g',
   rule:'Zbrajamo unos dva i tri dana prije trčanja. Razlika mora biti barem 60 g i 15 % većeg zbroja. Unos dan prije smije se razlikovati do 30 g.'},
  rest:{label:'Odmor dan prije',when:'nakon dana bez zabilježene aktivnosti',unit:'',
   rule:'Uspoređujemo dan sa zabilježenom aktivnosti i dan bez nje. Izostanak zapisa ne jamči potpuni odmor.'},
  sleep:{label:'San prije trčanja',when:'nakon duljeg sna',unit:'',rule:'Razlika u trajanju sna mora biti barem jedan sat.'},
  load:{label:'Opterećenje dan prije',when:'uz veće opterećenje dan prije',unit:'bod.',rule:'Razlika u opterećenju mora biti barem 40 bodova.'},
  temp:{label:'Temperatura',when:'pri višoj temperaturi',unit:'°C',rule:'Razlika u temperaturi mora biti barem 4 °C.'},
  head:{label:'Vjetar u prsa ili u leđa',when:'uz jači vjetar u prsa ili slabiji u leđa',unit:'km/h',rule:'Razlika mora biti barem 3 km/h. Pri promjeni smjera zbrajamo brzine.'}
 };
 const levels={insufficient:'Nedovoljno parova',mixed:'Bez jasnog obrasca',possible:'Mogući obrazac',stable:'Postojan obrazac u ovom uzorku'};
 const reasons={open:'dnevnik nije potvrđen',estimate:'unos uključuje procjenu',unknown:'nedostaje količina ugljikohidrata',empty:'nema unosa'};
 const sources={carbs:'Ugljikohidrati dan prije',sleep:'San',load:'Opterećenje',weather:'Temperatura i vlaga',head:'Vjetar u prsa ili u leđa'};
 type Key=keyof typeof factors;
 type Prior={day:string;activityId:string};
 type Side={day:string;value:number;pulse:number;pace:number};
 type Question={
  key:Key;known:number;limited:boolean;delta:number|null;stable:boolean;level:keyof typeof levels;
  lower:number;higher:number;pairs:{low:Side;high:Side;delta:number}[];
 };
 type Report=Prior & {
  ok:true;days:number;intent:string;total:number;usable:number;sensorExcluded?:number;coverage:Record<keyof typeof sources,number>;
  issues:{day:string;previous?:boolean;issue:keyof typeof reasons}[];questions:Question[];nextWeather?:Prior[];
 };

 let {day,activityId,refresh,openDiary,weatherChanged}:{
  day:string;activityId:string;refresh:number;openDiary:(d:string)=>void;weatherChanged:()=>void
 }=$props();
 const periods=[90,180,365];
 const storageKey='gps.runPersonalQuestion.v1';
 function readChoice():{key:Key;days:number}|null{
  try{
   const item=JSON.parse(localStorage.getItem(storageKey)??'null');
   if(item&&typeof item.key==='string'&&Object.hasOwn(factors,item.key)&&periods.includes(item.days))return item;
  }catch{/* Browser storage is optional. */}
  return null;
 }
 const saved=readChoice();
 let key=$state<Key>(saved?.key??'carbs'),days=$state(saved?.days??180);
 let remember=$state(!!saved),saveError=$state(false);
 function saveChoice(enabled:boolean){
  try{
   if(enabled)localStorage.setItem(storageKey,JSON.stringify({key,days}));
   else localStorage.removeItem(storageKey);
   remember=enabled;
   saveError=false;
  }catch{saveError=true}
 }
 let open=$state(false),retry=$state(0),error=$state(false);
 let report=$state.raw<Report|null>(null);
 let weatherBusy=$state(false),weatherError=$state(false),weatherId=$state('');
 let weatherNote=$state(''),weatherReason=$state('');
 let weatherController:AbortController|undefined;
 const factor=$derived(factors[key]);
 const question=$derived(report?.questions.find(q=>q.key===key));
 const history=$derived(report?.nextWeather??[]);
 const weatherRun=$derived(history.find(x=>x.activityId===weatherId)??history[0]);
 const sourceKeys=Object.keys(sources) as (keyof typeof sources)[];
 const nutrition=$derived(key==='carbs'||key==='earlier');
 const issues=$derived(report?.issues.filter(i=>key!=='carbs'||i.previous!==false)??[]);
 let visited=$state(false);
 $effect(()=>{if(open)visited=true});
 const active=$derived(visited||remember);
 let taking=$state(false);
 const notes=useNotes();
 $effect(()=>{
  const q=question;
  if(q&&report){
   const count=q.pairs.length;
   const prefix=factor.label+' · '+days+' dana · ';
   const result=q.limited?'odabir parova nije potvrđen.':count<3?
    pairCount(count)+' od najmanje 3. Još nema dovoljno podataka za obrazac.':
    pairCount(count)+'. '+levels[q.level]+'. '+(q.delta!=null?'Medijan razlika pulsa '+factor.when+' iznosi '+diff(q.delta)+' bpm. ':'')+
     'Povezanost ne dokazuje uzrok.';
   notes.pattern=prefix+result;
   notes.carbs=key==='carbs'&&days===180&&!q.limited;
  }else notes.pattern='';
  return ()=>{notes.pattern='';notes.carbs=false};
 });
 function pairCount(n:number){
  const form=new Intl.PluralRules('hr-HR').select(n);
  return n+' '+(form==='one'?'par':form==='few'?'para':'parova');
 }

 $effect(()=>{day;activityId;days;weatherId='';weatherNote=''});
 $effect(()=>{
  taking=false;report=null;error=false;weatherError=false;weatherBusy=false;
  if(!active)return;
  retry;refresh;
  const ctrl=new AbortController();
  const deadline=setTimeout(()=>{if(!ctrl.signal.aborted&&!report)taking=true},5000);
  const target={day,activityId,days:String(days)};
  const first=shift(day,-days),firstDiary=shift(first,-3);
  const prior=(date:string)=>/^\d{4}-\d\d-\d\d$/.test(date)&&date>=first&&date<target.day;
  void analytics<Report>('/run-questions?'+new URLSearchParams(target),ctrl.signal)
   .then(data=>{
    if(ctrl.signal.aborted)return;
    if(!data.ok||data.day!==target.day||data.activityId!==target.activityId||data.days!==Number(target.days)||
      !data.coverage||!Array.isArray(data.questions)||!Array.isArray(data.issues)||
      data.questions.some(q=>!Array.isArray(q.pairs)||q.pairs.some(p=>!prior(p.low.day)||!prior(p.high.day)))||
      data.issues.some(i=>!/^\d{4}-\d\d-\d\d$/.test(i.day)||i.day<firstDiary||i.day>=target.day||!Object.hasOwn(reasons,i.issue))||
      data.nextWeather?.some(r=>!prior(r.day)||r.activityId===target.activityId||!/^[1-9]\d{0,19}$/.test(r.activityId)))throw Error();
    report=data;
   })
   .catch(()=>{if(!ctrl.signal.aborted)error=true});
  return ()=>{clearTimeout(deadline);ctrl.abort();weatherController?.abort()};
 });

 async function fetchWeather(){
  if(!weatherRun||weatherBusy)return;
  const id=weatherRun.activityId;
  const {signal}=weatherController=new AbortController();
  weatherBusy=true;weatherError=false;weatherReason='';weatherNote='';
  try{
   const data=await requestJson<{activityId:string;ok:boolean;weather?:{status:string};wind?:{status:string};reason?:string}>('/api/activities/'+id+'/conditions',{signal,cache:'no-store'});
   if(signal.aborted)return;
   if(!data.ok||data.activityId!==id)throw Error();
   const states=[data.weather?.status,data.wind?.status];
   if(!states.some(s=>s==='available'||s==='partial')){
    weatherReason=data.reason||'Za odabrano trčanje nema mjerenja vremena ni procjene vjetra.';
    throw Error();
   }
   if(states.some(s=>s!=='available'))weatherNote=dateText(weatherRun.day)+' · Dostupan je samo dio vremenskih podataka.';
   retry++;
   weatherChanged();
  }catch{if(!signal.aborted)weatherError=true}
  finally{if(!signal.aborted)weatherBusy=false}
 }
 function value(n:number){
  if(key==='head')return windText(n);
  if(key==='rest')return n===1?'Bez zabilježene aktivnosti':'Zabilježena aktivnost';
  if(key==='sleep')return hoursMinutes(n*60);
  return fmt(n)+' '+factor.unit;
 }
</script>

<details class="personal-questions" bind:open>
 <summary>Ponavlja li se ovo kod mene?
  {#if remember&&!open}
   <small>{factor.label} · {days} dana ·
    {#if error||report&&!question}Provjera nije dostupna
    {:else if !question}Provjeravam…
    {:else if question.limited}Odabir parova nije potvrđen
    {:else}{pairCount(question.pairs.length)} · {levels[question.level]}{/if}
   </small>
  {/if}
 </summary>
 <RunReturn/>
 {#if open}
  <div class="choices">
   <label>Osobno pitanje
    <select aria-label="Osobno pitanje" value={key} onchange={e=>{key=e.currentTarget.value as Key;if(remember)saveChoice(true)}}>
     {#each Object.entries(factors) as [id,item]}<option value={id}>{item.label}</option>{/each}
    </select>
   </label>
   <label>Prethodno razdoblje
    <select aria-label="Razdoblje osobnog pitanja" value={days} onchange={e=>{days=Number(e.currentTarget.value);if(remember)saveChoice(true)}}>
     {#each periods as n}<option value={n}>{n} dana</option>{/each}
    </select>
   </label>
  </div>
  <label class="remember">
   <input type="checkbox" checked={remember} onchange={e=>{saveChoice(e.currentTarget.checked);e.currentTarget.checked=remember}}/>
   Prati ovo pitanje za sljedeća trčanja. Pitanje i razdoblje pamti samo ovaj preglednik.
  </label>
  {#if saveError}<small role="alert">Preglednik nije spremio promjenu odabira.</small>{/if}
  {#if error||report&&!question}
   <p role="alert">Provjera nije dostupna. <button class="btn" onclick={()=>retry++}>Ponovi provjeru</button></p>
  {:else if !report||!question}
   <p role="status">Uspoređujem ranija trčanja…</p>
   {#if taking}<p>Provjera traje dulje nego obično. <button class="btn" onclick={()=>retry++}>Ponovi provjeru</button></p>{/if}
  {:else}
   {@const q=question}
   {@const count=q.pairs.length}
   <section aria-label="Rezultat osobnog pitanja" aria-live="polite">
    <b>Kako se pri sličnom tempu razlikuje moj puls {factor.when}?</b>
    <p><strong class:stable={q.stable&&!q.limited}>{q.limited?'Odabir parova nije potvrđen':levels[q.level]}</strong> · {pairCount(count)}</p>
    {#if q.limited}
     <p>Ne možemo potvrditi neovisne parove. Pokušaj s kraćim razdobljem.</p>
    {:else if q.delta!=null&&count>=3}
     <p>{#if q.level!=='mixed'&&Math.abs(q.delta)>=.05}Puls je bio {q.delta<0?'niži':'viši'}. {/if}Medijan razlika pulsa {factor.when} · <b>{diff(q.delta)} bpm</b>.</p>
     {#if q.stable}<small>Obrazac ostaje i kad izostavimo bilo koji pojedini par.</small>
     {:else if q.level==='possible'}<small>{count===3?'Za provjeru postojanosti treba još jedan par.':'Izostavljanje jednog para može promijeniti zaključak.'}</small>{/if}
    {:else}
     <p>Medijan prikazujemo tek od tri para. {report.intent==='undecided'?'Provjeri namjenu trčanja.':days<365?'Možeš proširiti razdoblje.':''}</p>
    {/if}
    {#if count&&!q.limited}
     <small>Puls {factor.when} · niži {q.lower}/{count} · viši {q.higher}/{count} · jednak {count-q.lower-q.higher}/{count}.</small>
    {/if}
    <small>Par čine dva ranija slična trčanja. Odabrano trčanje nije u paru. Razlika ne dokazuje uzrok.</small>
   </section>
   {#if count&&!q.limited}
    <details>
     <summary>Trčanja u parovima · {count}</summary>
     <small>Datumi označavaju trčanja. Minus znači niži puls {factor.when}, a plus viši. {factor.label} · {factor.rule}</small>
     {#each q.pairs as pair,i}
      <div class="sample">
       <b>Par {i+1} · {diff(pair.delta)} bpm</b>
       {#each [pair.low,pair.high] as side}
        <div class="row"><span>{dateText(side.day)} · {value(side.value)}</span><span>{fmt(side.pulse)} bpm · {pace(side.pace)} min/km</span></div>
       {/each}
      </div>
     {/each}
    </details>
   {/if}
   <p>Podatak za ovo pitanje postoji za <b>{q.known} od {report.usable}</b> ranijih datuma s pouzdanim pulsom i tempom.</p>
   <details>
    <summary>Što nedostaje u arhivi?</summary>
    <p>Sličnih datuma · {report.total}. Bez pouzdanog pulsa ili tempa · {report.total-report.usable}.</p>
    {#if report.sensorExcluded}<small>Od toga zbog provjere senzora · {report.sensorExcluded}.</small>{/if}
    <small>Među preostalih {report.usable} datuma nedostaju sljedeći podaci. Na istom datumu može ih nedostajati više.</small>
    {#each sourceKeys as source}
     <div class="row"><span>{sources[source]}</span><b>{report.usable-report.coverage[source]} / {report.usable}</b></div>
    {/each}
    {#if key==='temp'||key==='head'}<small>Automatski dohvat obuhvaća 90 dana do danas. Za starije trčanje odaberi pojedinačni dohvat ispod.</small>{/if}
    <a href="#my-performance" onclick={e=>{if(!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey)document.getElementById('my-performance-panel')?.setAttribute('data-open-weather',key==='temp'||key==='head'?'weather':'archive')}}>Moja izvedba → {key==='temp'||key==='head'?'Vremenski podaci':'Popunjavanje arhive'}</a>
   </details>
   {#if nutrition&&issues.length}
    <details>
     <summary>Dnevnici za provjeru · {issues.length}</summary>
     <small>Prikazani su datumi dnevnika {key==='carbs'?'od dana prije':'iz tri dana prije'} ranijih trčanja. Dopuni samo poznate podatke.</small>
     {#each issues as issue}
      <a href="#nutrition-diary" onclick={()=>openDiary(issue.day)}>{dateText(issue.day)} · {reasons[issue.issue]}</a>
     {/each}
    </details>
   {/if}
   {#if (key==='temp'||key==='head')&&weatherNote}<p role="status">{weatherNote}</p>{/if}
   {#if (key==='temp'||key==='head')&&weatherRun}
    <div class="weather">
     <label>Trčanje bez potpunih vremenskih podataka
      <select value={weatherRun.activityId} disabled={weatherBusy} onchange={e=>{weatherId=e.currentTarget.value;weatherError=false}}>
       {#each history as run}<option value={run.activityId}>{dateText(run.day)}</option>{/each}
      </select>
     </label>
     <small>Na tvoj zahtjev čitamo rutu s Garmina samo za odabrano trčanje. Open-Meteu šaljemo datum i područje zaokruženo na 0,1°. GPS trag ostaje privatan.</small>
     <button class="btn" disabled={weatherBusy} onclick={fetchWeather}>{weatherBusy?'Dohvaćam…':weatherError?'Ponovi dohvat vremena':'Dohvati vrijeme za '+dateText(weatherRun.day)}</button>
     {#if weatherError}<p role="alert">Vremenski podaci nisu dostupni. {weatherReason}</p>{/if}
    </div>
   {/if}
   <details>
    <summary>Kako provjeravamo obrazac?</summary>
    <p>{report.intent==='intervals'?'Uspoređujemo radne dionice istog rasporeda.':'Uspoređujemo cijela trčanja iste namjene.'} Datumi u paru označavaju trčanja. {nutrition?'Unos se odnosi na dane prije njih.':''} Razliku računamo kao puls uz veću vrijednost čimbenika umanjen za puls uz manju.{key==='rest'?' Za odmor od pulsa nakon dana bez aktivnosti oduzimamo puls nakon dana s aktivnosti.':''}</p>
    <p>Svaki datum koristimo samo jednom. U paru tempo smije odstupati do 6 s/km.
     {#if key!=='load'&&key!=='rest'}Opterećenje dan prije smije odstupati do 30 bodova.{/if}</p>
    <p>{factor.rule} {nutrition?'Dnevnici se ne smiju preklapati.':''}</p>
    <p>Tražimo medijan razlika od barem 4 bpm po iznosu i razliku od barem 4 bpm u istom smjeru u najmanje dvije trećine parova. Postojanost provjeravamo izostavljanjem svakog para zasebno.</p>
   </details>
  {/if}
 {/if}
</details>
<style>
 details > summary::before{content:'›';display:inline-block;margin-inline-end:.65rem;color:var(--cyan);font-size:1.12em;line-height:1;transform-origin:center}
 details[open] > summary::before{transform:rotate(90deg)}
 details > summary{list-style:none}
 .personal-questions{min-width:0;font-size:.94rem;line-height:1.45}
 .choices{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(13rem,100%),1fr));gap:.6rem}
 label{display:grid;gap:.25rem;min-width:0;color:var(--muted);font-size:.89rem}
 select,button{width:100%;min-width:0;max-width:100%;min-height:44px;white-space:normal}
 .remember{display:flex;align-items:center;gap:.55rem;min-height:44px;margin:.45rem 0;cursor:pointer}
 input[type=checkbox]{flex:none;width:1.2rem;height:1.2rem;accent-color:var(--mint)}
 section,.weather{background:var(--surface-hi);border-radius:.65rem;padding:.7rem;margin:.5rem 0}
 strong{color:var(--text)}
 strong.stable{color:var(--mint)}
 small{display:block;color:var(--muted);margin:.35rem 0;font-size:.87rem;font-weight:400}
 p{margin:.5rem 0}
 details details,.sample{border-top:1px solid var(--line)}
 details details summary,a{display:list-item;min-height:44px;align-content:center;color:var(--cyan);font-weight:600;cursor:pointer;padding:.55rem 0}
 a{display:block}
 .sample{padding:.55rem 0}
 .row{display:flex;justify-content:space-between;flex-wrap:wrap;gap:.15rem .5rem;margin:.4rem 0}
 .row span:last-child{color:var(--cyan)}
</style>
