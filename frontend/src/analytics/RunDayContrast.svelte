<script lang="ts">
 import {windText} from '../lib/runWind';
 import {untrack} from 'svelte';
 import RunInsights from './RunInsights.svelte';
 import RunEconomy from './RunEconomy.svelte';
 import RunEnergyBalance from './RunEnergyBalance.svelte';
 import RunMass from './RunMass.svelte';
 import RunRecoveryWindow from './RunRecoveryWindow.svelte';
 import {runStory} from '../lib/runStory';
 import {zagrebToday} from '../lib/api';
 import {numberText as fmt,hoursMinutes} from '../lib/analyticsApi';
 import {nutritionApi} from '../lib/nutritionApi';
 import {pace,dateText,diff,type Local,type N} from '../lib/runPerformance';
 let {local,openDiary,intent,detailed}:{detailed:boolean;local:Local;openDiary:(d:string)=>void;intent:string}=$props();
 const d=$derived(local.diagnostics!);
 const now=$derived(d.current);
 const report=$derived(d.overview!);
 const prev=$derived(report.previous);
 const today=$derived(now.day===zagrebToday());
 const similar=$derived(prev&&now.pace!=null&&Math.abs(now.pace-prev.pace)<=6);
 const delta=$derived(prev&&now.pulse!=null?now.pulse-prev.pulse:null);
 const usual=$derived(local.explanation?.main);
 const pulse=$derived([usual,local.explanation?.other].find(x=>x?.key==='pulse'));
 const full=$derived(report.quality==='ok'&&prev?.quality==='ok');
 const lowSleep=(m?:N)=>m!=null&&(m>720||m<180);
 const reason=$derived(report.quality==='missing'&&intent==='intervals'&&!d.work.length
  ?'Za analizu radnih ponavljanja nije potvrđen njihov raspored. Tempo i puls cijelog treninga provjeri u sažetku.'
  :report.quality==='missing'&&intent==='intervals'
  ?'Nema dovoljno valjanih mjerenja tempa ili pulsa tijekom ponavljanja. Prosjek cijelog treninga ostaje zaseban.'
  :report.quality==='missing'?'Nedostaje valjan prosjek tempa ili pulsa za ovo trčanje.':
  report.quality==='partial'||prev?.quality==='partial'?'Puls nije dovoljno pokriven po kilometrima. Provjeri zapis na satu.':
  lowSleep(now.sleep)||lowSleep(prev?.sleep)?'Provjeri trajanje sna za '+dateText(lowSleep(now.sleep)?now.day:prev!.day)+' Zapis izrazito odstupa.':
  intent==='undecided'?'Provjeri namjenu treninga prije usporedbe.':
  intent==='intervals'&&!d.work.length?'Za provjeru intervala nedostaje potvrđen raspored s mjerenjima.':
  prev&&usual?.stable===false?'Rezultat prema uobičajenom ovisi o jednom ranijem trčanju.':
  prev&&!full?'Nema dovoljno podataka po kilometrima za provjeru pulsa.':'');
 const label=(day:string)=>new Intl.DateTimeFormat('hr-HR',{weekday:'short',day:'numeric',month:'numeric',timeZone:'UTC'}).format(new Date(day));
 const value=(n?:N,unit='')=>n==null?'—':fmt(n)+unit;
 const sleep=(n?:N)=>n==null?'—':hoursMinutes(n*60).replace(/ (h|min)/g,'\u00a0$1');
 const short=(day:string)=>day.slice(8)+'. '+day.slice(5,7)+'.';
 const meals=$derived(report.days);
 const lag=$derived(report.earlier);
 const before=$derived(meals.at(-2)?.carbs);
 const last=$derived(meals.at(-1)?.carbs);
 const both=$derived(last!=null&&before!=null);
 let loading=$state(false),totals=$state<Record<string,number>|null>(null);
 const facts=$derived(local.facts);
 const story=$derived(runStory(local,zagrebToday(),totals));
 let request:AbortController|undefined;
 // An archive refresh can replace the object without changing the diary days.
 const energyKey=$derived([local.activityId,now.day,now.diary,!!facts,!!prev,today,meals.at(-1)?.kcal].join('|'));
 $effect(()=>{
  void energyKey;
  const automatic=untrack(()=>facts&&today&&prev&&meals.at(-1)?.kcal!=null);
  totals=null;
  loading=false;
  if(automatic)untrack(()=>void compareEnergy());
  return ()=>request?.abort();
 });
 async function compareEnergy(){
  if(loading)return;
  const controller=request=new AbortController();
  loading=true;
  const result:Record<string,number>={};
  try{
   const data=await nutritionApi<{status:string;history:{date:string;totalCalories:N;provisional:boolean;stale?:boolean}[]}>('/trends/expenditure?start='+meals[0].day+'&end='+now.diary,'GET',undefined,controller.signal);
   const seen=new Set<string>();
   for(const r of data.history){
    if(seen.has(r.date)){delete result[r.date];continue}
    seen.add(r.date);
    if(!r.stale&&r.provisional===false&&r.totalCalories!=null&&r.totalCalories>0&&Number.isFinite(r.totalCalories))result[r.date]=r.totalCalories;
   }
  }catch{ /* The food log remains available offline. */ }
  finally{if(!controller.signal.aborted){totals=result;loading=false}}
 }
</script>

{#if prev&&story}
 <div class="yesterday story">
  <h5>Kako sam trčao?</h5>
  <strong>{story.headline||'Za usporedbu provjeri datum i podatke trčanja.'}</strong>
  {#if story.trust && now.diary===prev.day && now.pulse!=null && now.pace!=null}
   <div class="matched" aria-label="Jedan par trčanja">
    {#each [now,prev] as r,i}
     {@const sensor=i?facts?.previousSensor:facts?.sensor}
     <div>
      <span>{today?(i?'Jučer':'Danas'):short(r.day)}</span>
      <b>{fmt(r.pulse)} bpm</b> {pace(r.pace)} min/km
      {#if sensor && sensor.expected>0}<small>Mjerenja · {sensor.measured}/{sensor.expected} km</small>{/if}
     </div>
    {/each}
   </div>
  {/if}
  <h5>Što je bilo drukčije?</h5>
  {#if !story.course&&!story.timing&&!story.history}<p>Nemamo dodatnu pouzdanu usporedbu s ranijim trčanjima.</p>{/if}
  {#if story.course}<p>{story.course}</p>{/if}
  {#if story.timing}<p class="timing" hidden={!detailed&&!!story.course}>{story.timing}</p>{/if}
  {#if story.controls}<p hidden={!detailed}>{story.controls}</p>{/if}
  {#if story.history}<p class="reference" hidden={!detailed&&!!story.course&&!local.explanation?.conflict}>{story.history}</p>{/if}
  <h5>Što je moglo pridonijeti?</h5>
  {#if !story.weather&&!story.context}<p>Nema dovoljno podataka o uvjetima ili prehrani.</p>{/if}
  {#if story.weather}<p>{story.weather}</p>{/if}
  {#if story.context}
   <p>{story.highlight}</p>
   {#if story.extra}<details hidden={!detailed}><summary>Što još znamo?</summary><p>{story.extra}</p></details>{/if}
  {/if}
  <h5>Koliko je zaključak pouzdan?</h5>
  <p class="caution">{detailed&&story.caution?story.caution:'Iz dva trčanja ne možemo utvrditi uzrok razlike.'}</p>
  {#if reason}<p class="attention">{reason}</p>{/if}
  <RunInsights {detailed}/>
 </div>
{:else if prev&&delta!=null}
 <div class="yesterday">
  <h5>Kako sam trčao?</h5>
  <strong>{today?'Danas':dateText(now.day)} {similar?'pri sličnom tempu':'pri različitom tempu'} puls je bio
   {Math.abs(delta)<.05?'jednak kao':fmt(Math.abs(delta))+'\u00a0bpm '+(delta<0?'niži':'viši')+' nego'} {today?'jučer':dateText(prev.day)}{today?'.':''}</strong>
  <h5>Što je bilo drukčije?</h5>
  <div class="versus">
   {#each [now,prev] as r}
    <span>{label(r.day)}</span><b>{value(r.pulse)} bpm</b><span>{pace(r.pace)} min/km</span><span>{fmt(r.km!,2)} km</span>
   {/each}
  </div>
  {#if similar&&full&&prev.n>=3&&Math.abs(delta)>=1}
   <p>Na <b>{delta<0?prev.lower:prev.higher} od {prev.n}</b> usporedivih kilometara puls je bio {delta<0?'niži':'viši'}.</p>
  {:else if !similar}<p>Tempo se razlikuje za više od 6 s/km. Puls nije izravno usporediv.</p>{/if}
  <h5>Što je moglo pridonijeti?</h5>
  {#if both}
   <p>Unos ugljikohidrata dan prije trčanja · <b>{fmt(last!)} g</b> ({short(now.diary)}) prema <b>{fmt(before!)} g</b> ({short(now.second)}).</p>
  {:else}<p>Za usporedbu prehrane nedostaje potpun dnevnik.</p>{/if}
  <h5>Koliko je zaključak pouzdan?</h5>
  <p>Iz dva trčanja ne možemo izdvojiti učinak ranijih obroka.</p>
 </div>
{/if}
{#if facts&&!prev&&facts.sensor.status==='check'}<p class="attention">Provjeri zapis pulsa prije tumačenja rezultata.</p>{/if}
{#if !prev||!story}
 {#if reason}<p class="attention">{reason}</p>{/if}
 <RunInsights {detailed}/>
{/if}
<details class="method">
 <summary>Provjeri usporedbu i 3 dana prehrane<span aria-hidden="true"></span></summary>
 {#if prev}
  <b>Trčanja i uvjeti</b>
  {#if facts && !(story?.trust && now.diary===prev.day && now.pulse!=null && now.pace!=null)}
   <div class="versus">
    {#each [now,prev] as r}
     <span>{label(r.day)}</span><b>{value(r.pulse)} bpm</b><span>{pace(r.pace)} min/km</span><span>{fmt(r.km!,2)} km</span>
    {/each}
   </div>
  {/if}
  <p>Uspoređujemo istu vrstu i namjenu trčanja uz razliku duljine do 20 %. Kilometre istog rednog broja uspoređujemo ako se tempo razlikuje do 6 s/km, pokrivenost dionice je barem 95 %, pulsa barem 90 %, a stajanje traje do 5 s. Rute mogu biti različite.</p>
  <table class="matrix" aria-label="Usporedba uvjeta i sna">
   <thead><tr><th scope="col">Uvjeti</th><th scope="col">{short(now.day)}</th><th scope="col">{short(prev.day)}</th></tr></thead>
   <tbody>
    <tr><th scope="row">Temperatura</th><td>{value(now.temp,' °C')}</td><td>{value(prev.temp,' °C')}</td></tr>
    <tr><th scope="row">Vlaga</th><td>{value(now.humidity,' %')}</td><td>{value(prev.humidity,' %')}</td></tr>
    <tr><th scope="row">Vjetar (km/h)</th><td>{windText(now.head,false)}</td><td>{windText(prev.head,false)}</td></tr>
    <tr><th scope="row">San</th><td>{sleep(now.sleep)}</td><td>{sleep(prev.sleep)}</td></tr>
   </tbody>
  </table>
  <small>Vjetar je medijan procjena po kilometrima. Crtica označava podatak koji nedostaje.</small>
 {/if}
 {#if facts}
  {#each [facts.sensor,facts.previousSensor] as sensor,i}
   {#if sensor}
    <p class:attention={sensor.status!=='ok'}>{short(i?prev!.day:now.day)} · Puls i tempo · {sensor.measured}/{sensor.expected} km. {sensor.warnings.join(' ')}</p>
   {/if}
  {/each}
  {#if prev}
   {#if facts.economy}<RunEconomy economy={facts.economy} previous/>{/if}
   <small>Razliku tempa manju od 1 s/km opisujemo kao praktički jednak tempo. Procjene vjetra razlikuju se za manje od 1 km/h kad ih opisujemo kao slične.</small>
   {#each [usual,local.explanation?.other] as ref}
    {#if ref}
     <p>{ref.key==='pulse'?'Puls pri sličnom tempu':'Tempo pri sličnom pulsu'} · medijan {ref.key==='pulse'?fmt(ref.center)+' bpm':pace(ref.center)+' min/km'} ({ref.n} datuma). Razlika · {diff(ref.delta)} {ref.key==='pulse'?'bpm':'s/km'}.</p>
     <small>{ref.stable===true?'Zaključak ostaje isti bez bilo kojeg pojedinog datuma.':ref.stable===false?'Rezultat ovisi o jednom ranijem datumu.':'Za provjeru postojanosti trebaju četiri datuma.'} Prag za isticanje · {fmt(ref.threshold)} {ref.key==='pulse'?'bpm':'s/km'}.</small>
    {/if}
   {/each}
  {/if}
 {:else if pulse&&pulse!==usual}
  <p>U odnosu na {pulse.n} ranijih datuma pri sličnom tempu · {diff(pulse.delta)} bpm. Osobni medijan je {fmt(pulse.center)} bpm.</p>
 {/if}
 {#if !facts||!prev||!usual}
 <b>Provjera usporedbe{usual?' · '+(usual.key==='pace'?'tempo':'puls'):''}</b>
 <p>{usual?.stable===true?'Zaključak prema uobičajenom ostaje isti kad redom izostavimo po jedan raniji datum.':usual?.stable===false?'Bez jednog ranijeg datuma mijenja se smjer ili važnost razlike.':'Za provjeru osjetljivosti trebaju barem četiri usporediva ranija datuma.'}</p>
 {/if}
 <small>{#if !facts}Puls je dovoljno pokriven na {now.measured} od {now.expected} punih kilometara odabranog trčanja. {/if}Pokrivenost pulsa ne potvrđuje točnost senzora.</small>
 {#if facts}<RunRecoveryWindow {facts} {intent}/>{/if}
 <b>Tri dana prije trčanja</b>
 {#each meals as m}
  {@const spent=totals?.[m.day]}
  <div class="meal">
   <a href="#nutrition-diary" onclick={()=>openDiary(m.day)} aria-label={'Dnevnik za '+dateText(m.day)}>{label(m.day)}</a>
   <div>{#if m.issue}{m.issue==='open'?'Nepotvrđen dnevnik':m.issue==='estimate'?'Sadrži procjenu':'Nepotpun dnevnik'}
    {:else}<b>{value(m.carbs,' g UH')}</b> · {value(m.kcal,' kcal')}{/if}
    <small>{m.count===0?'Bez zabilježene aktivnosti':'Opterećenje · '+value(m.load)}</small>
    {#if spent!=null&&m.kcal!=null}
     <small>Garmin · {fmt(spent,0)} kcal<RunEnergyBalance balance={m.kcal-spent} places={0}/></small>
    {:else if totals&&m.kcal!=null}<small>Potrošnja nije dostupna.</small>{/if}
   </div>
  </div>
 {/each}
 {#if facts?.reference.center!=null}
  <small>Uobičajeni unos · medijan {fmt(facts.reference.center)} g UH ({facts.reference.n} potpunih dnevnika u 28 dana prije ta tri dana). Za isticanje tražimo barem 7 dnevnika te dva dana s unosom barem 15 % i 30 g iznad medijana.</small>
 {/if}
 {#if prev}<p>Datumi {short(meals[0].day)} i {short(meals[1].day)} zajednički su trodnevnim razdobljima prije oba trčanja. Dnevnik obuhvaća cijeli dan.</p>{/if}
 {#if meals.some(m=>m.kcal!=null)}
  <button class="btn" onclick={compareEnergy} aria-disabled={loading}>{loading?'Dohvaćam potrošnju…':totals?'Ponovi usporedbu s Garminom':'Usporedi unos s potrošnjom'}</button>
  {#if totals}<small role="status">{Object.keys(totals).length?'Garmin procjenjuje ukupnu potrošnju. Manjak znači negativnu bilancu i pozitivan deficit. Iz toga ne možemo procijeniti zalihe glikogena.':'Nema dostupnih procjena potrošnje. Pokušaj ponovno.'}</small>{/if}
 {/if}
 {#if facts}<RunMass {local}/>{/if}
 <b>Što je s unosom dva i tri dana ranije?</b>
 <p>{#if lag.limited}Odabir neovisnih parova nije potvrđen. Rezultat ne prikazujemo.
 {:else if lag.delta==null}Odabrano je {lag.n} od 3 potrebna para. Još ne možemo procijeniti povezanost s pulsom.
 {:else}Puls uz veći unos UH − puls uz manji unos UH · {diff(lag.delta)} bpm (medijan). Niži u {lag.lower}, viši u {lag.higher} od {lag.n} parova. To ne dokazuje odgođeni učinak.{/if}</p>
 <small>Uspoređujemo ranija trčanja bez preklapanja dnevnika. Tražimo najveći broj neovisnih parova pa najmanje ukupno odstupanje. Zbroj UH dva i tri dana prije mora se razlikovati za barem 60 g i 15 % većeg unosa. Dan prije dopuštamo razliku do 30 g UH i 30 u opterećenju, a u tempu do 6 s/km.</small>
</details>
<style>
 .yesterday,.method{font-variant-numeric:tabular-nums;line-height:1.45}
 strong{display:block;font-size:var(--studio-lead);line-height:1.4;text-wrap:pretty}
 .versus{display:grid;align-items:center;gap:.45rem .7rem;padding:.65rem 0;grid-template-columns:repeat(4,auto);justify-content:space-between;color:var(--muted);font-size:.88rem}
 .matrix{min-width:0;border-collapse:collapse;width:100%;font-size:.86rem;color:var(--muted)}
 .matrix td,.matrix th{white-space:normal;text-align:right;padding:.3rem .1rem;font:inherit;letter-spacing:normal;text-transform:none}
 .matrix thead th{font-weight:650}
 .matrix th:first-child{text-align:left}
 .versus b,.matrix th,b{color:var(--text)}
 .versus b:first-of-type{color:var(--cyan)}
 .versus,.meal,.matrix{border-bottom:1px solid var(--line)}
 .attention{color:var(--ui-yellow);font-size:.9rem}
 p{margin:.4rem 0}
 .method{border-top:1px solid var(--line);margin:.55rem 0 .35rem;font-size:.92rem}
 summary span::after{content:'+'}
 details[open] summary span::after{content:'−'}
 summary{display:flex;align-items:center;justify-content:space-between;gap:.45rem;min-height:var(--studio-ui-touch,44px);cursor:pointer;padding:.65rem 0;font-weight:650;color:var(--cyan)}
 .meal{display:grid;grid-template-columns: minmax(4.5rem,25%) 1fr;align-items:center;gap:.5rem;padding:.45rem 0}
 a{display:flex;align-items:center;min-height:var(--studio-ui-touch,44px);color:var(--cyan)}
 button{white-space:normal;margin-top:.6rem;max-width:100%}
 small{display:block;color:var(--muted);font-size:.87rem;margin:.35rem 0}
 .method>b{display:block;margin-top:.8rem}
 .yesterday h5{font-size:.87rem;font-weight:650;letter-spacing:normal;color:var(--cyan);margin:.85rem 0 .25rem;text-transform:none}
 .yesterday h5:first-child{margin-top:0}
 .matched{display:flex;flex-wrap:wrap;gap:8px 26px;margin:12px 0;color:var(--muted);font-size:14px}
 .matched div{padding:2px 0 2px 12px;border-left:3px solid var(--mint);line-height:1.55}
 .matched div+div{border-color:var(--violet)}
 .matched span{display:block;font-weight:600}
 .matched b{color:var(--text);font-size:var(--studio-control)}
 .matched small{margin:0;font-size:13px}
 @container (max-width:430px){
  .matched{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}
  .matched div{padding-inline-start:7px;font-size:13px}
  .matched b{display:block}
 }
 .story p{margin:.22rem 0;text-wrap:pretty}
 .story .caution{color:var(--muted);font-size:.94rem}
 .yesterday,.method{container-type:inline-size}
 @container (max-width: 355px){
  .versus{grid-template-columns:1fr 1fr;text-align:right;gap:.12rem .45rem}
  .versus>*:nth-child(odd){text-align:left}
  .versus>*:nth-child(4n+3),.versus>*:nth-child(4n){padding-bottom:.4rem}
 }
</style>
