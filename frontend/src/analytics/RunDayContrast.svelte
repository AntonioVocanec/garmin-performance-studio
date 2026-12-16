<script lang="ts">
 import {zagrebToday} from '../lib/api';
 import {numberText as fmt,hoursMinutes} from '../lib/analyticsApi';
 import {nutritionApi} from '../lib/nutritionApi';
 import {pace,dateText,diff,type Local,type N} from '../lib/runPerformance';
 let {local,openDiary,intent}:{local:Local;openDiary:(d:string)=>void;intent:string}=$props();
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
 const reason=$derived(report.quality==='missing'?'Nedostaje pouzdan tempo ili puls.':
  report.quality==='partial'||prev?.quality==='partial'?'Puls nije dovoljno pokriven po kilometrima. Provjeri zapis na satu.':
  lowSleep(now.sleep)||lowSleep(prev?.sleep)?'Provjeri trajanje sna za '+dateText(lowSleep(now.sleep)?now.day:prev!.day)+' Zapis izrazito odstupa.':
  intent==='undecided'?'Provjeri namjenu treninga prije usporedbe.':
  intent==='intervals'&&!d.work.length?'Za provjeru intervala nedostaje potvrđen raspored s mjerenjima.':
  usual?.stable===false?'Rezultat prema uobičajenom ovisi o jednom ranijem trčanju.':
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
 async function compareEnergy(){
  if(loading)return;
  loading=true;
  const result:Record<string,number>={};
  try{
   const data=await nutritionApi<{status:string;history:{date:string;totalCalories:N;provisional:boolean}[]}>('/trends/expenditure?start='+meals[0].day+'&end='+now.diary);
   for(const r of data.history){
    if(r.provisional===false&&r.totalCalories!=null&&r.totalCalories>0&&Number.isFinite(r.totalCalories))result[r.date]=r.totalCalories;
   }
  }catch{ /* The food log remains available offline. */ }
  finally{totals=result;loading=false}
 }
</script>

{#if prev&&delta!=null}
 <div class="yesterday">
  <strong>{today?'Danas':dateText(now.day)} {similar?'pri sličnom tempu':'pri različitom tempu'} puls je bio
   {Math.abs(delta)<.05?'jednak kao':fmt(Math.abs(delta))+'\u00a0bpm '+(delta<0?'niži':'viši')+' nego'} {today?'jučer':dateText(prev.day)}{today?'.':''}</strong>
  <div class="versus">
   {#each [now,prev] as r}
    <span>{label(r.day)}</span><b>{value(r.pulse)} bpm</b><span>{pace(r.pace)} min/km</span><span>{fmt(r.km!,2)} km</span>
   {/each}
  </div>
  {#if similar&&full&&prev.n>=3&&Math.abs(delta)>=1}
   <p>Na <b>{delta<0?prev.lower:prev.higher} od {prev.n}</b> usporedivih kilometara puls je bio {delta<0?'niži':'viši'}.</p>
  {:else if !similar}<p>Tempo se razlikuje za više od 6 s/km. Puls nije izravno usporediv.</p>{/if}
  {#if both}
   <p>Unos ugljikohidrata dan prije trčanja · <b>{fmt(last!)} g</b> ({short(now.diary)}) prema <b>{fmt(before!)} g</b> ({short(now.second)}). Iz dva trčanja ne možemo izdvojiti učinak ranijih obroka.</p>
  {:else}<p>Za usporedbu prehrane nedostaje potpun dnevnik.</p>{/if}
 </div>
{/if}
{#if reason}<p class="attention">{reason}</p>{/if}
<details class="method">
 <summary>Provjeri usporedbu i 3 dana prehrane<span aria-hidden="true"></span></summary>
 {#if prev}
  <b>Trčanja i uvjeti</b>
  <p>Uspoređujemo istu vrstu i namjenu trčanja uz razliku duljine do 20 %. Kilometre istog rednog broja uspoređujemo ako se tempo razlikuje do 6 s/km, pokrivenost pulsa je barem 90 % i stajanje traje do 5 s. Rute mogu biti različite.</p>
  <div class="matrix">
   <span></span><b>{short(now.day)}</b><b>{short(prev.day)}</b>
   <span>Temperatura</span><span>{value(now.temp,' °C')}</span><span>{value(prev.temp,' °C')}</span>
   <span>Vlaga</span><span>{value(now.humidity,' %')}</span><span>{value(prev.humidity,' %')}</span>
   <span>Vjetar (km/h)</span><span>{value(now.head)}</span><span>{value(prev.head)}</span>
   <span>San</span><span>{sleep(now.sleep)}</span><span>{sleep(prev.sleep)}</span>
  </div>
  <small>Vjetar je medijan procjena po kilometrima. Minus znači vjetar u leđa. Crtica označava podatak koji nedostaje.</small>
 {/if}
 {#if pulse&&pulse!==usual}
  <p>U odnosu na {pulse.n} ranijih datuma pri sličnom tempu · {diff(pulse.delta)} bpm. Osobni medijan je {fmt(pulse.center)} bpm.</p>
 {/if}
 <b>Provjera usporedbe</b>
 <p>{usual?.stable===true?'Zaključak prema uobičajenom ostaje isti kad redom izostavimo po jedan raniji datum.':usual?.stable===false?'Bez jednog ranijeg datuma mijenja se smjer ili važnost razlike.':'Za provjeru osjetljivosti trebaju barem četiri usporediva ranija datuma.'}</p>
 <small>Puls je dovoljno pokriven na {now.measured} od {now.expected} punih kilometara odabranog trčanja. To ne potvrđuje točnost senzora.</small>
 <b>Tri dana prije trčanja</b>
 {#each meals as m}
  {@const spent=totals?.[m.day]}
  <div class="meal">
   <a href="#nutrition-diary" onclick={()=>openDiary(m.day)} aria-label={'Dnevnik za '+dateText(m.day)}>{label(m.day)}</a>
   <div>{#if m.issue}{m.issue==='open'?'Nepotvrđen dnevnik':m.issue==='estimate'?'Sadrži procjenu':'Nepotpun dnevnik'}
    {:else}<b>{value(m.carbs,' g UH')}</b> · {value(m.kcal,' kcal')}{/if}
    <small>{m.count===0?'Bez zabilježene aktivnosti':'Opterećenje · '+value(m.load)}</small>
    {#if spent!=null&&m.kcal!=null}
     <small>Garmin · {fmt(spent,0)} kcal<br/>Razlika · {diff(m.kcal-spent,0)} kcal</small>
    {:else if totals&&m.kcal!=null}<small>Potrošnja nije dostupna.</small>{/if}
   </div>
  </div>
 {/each}
 {#if prev}<p>Datumi {short(meals[0].day)} i {short(meals[1].day)} zajednički su trodnevnim razdobljima prije oba trčanja. Dnevnik obuhvaća cijeli dan.</p>{/if}
 {#if meals.some(m=>m.kcal!=null)}
  <button class="btn" onclick={compareEnergy} aria-disabled={loading}>{loading?'Dohvaćam potrošnju…':totals?'Ponovi usporedbu s Garminom':'Usporedi unos s potrošnjom'}</button>
  {#if totals}<small role="status">{Object.keys(totals).length?'Razlika je unos umanjen za Garminovu procjenu ukupne potrošnje. Ne pokazuje zalihe glikogena.':'Nema dostupnih procjena potrošnje. Pokušaj ponovno.'}</small>{/if}
 {/if}
 <b>Što je s unosom dva i tri dana ranije?</b>
 <p>{#if lag.delta==null}Odabrano je {lag.n} od 3 potrebna para. Još ne možemo procijeniti povezanost s pulsom.
 {:else}Uz veći raniji unos razlika pulsa je {diff(lag.delta)} bpm (medijan). Niži u {lag.lower}, viši u {lag.higher} od {lag.n} parova. To ne dokazuje odgođeni učinak.{/if}</p>
 <small>Uspoređujemo ranija trčanja bez preklapanja dnevnika. Prednost dajemo najsličnijim parovima. Zbroj UH dva i tri dana prije mora se razlikovati za barem 60 g i 15 % većeg unosa. Dan prije dopuštamo razliku do 30 g UH i 30 u opterećenju, a u tempu do 6 s/km.</small>
</details>
<style>
 .yesterday,.method{font-variant-numeric:tabular-nums;line-height:1.45}
 strong{display:block;font-size:1.06rem;line-height:1.4;text-wrap:pretty}
 .versus,.matrix{display:grid;align-items:center;gap:.45rem .7rem;padding:.65rem 0;grid-template-columns:repeat(4,auto);justify-content:space-between;color:var(--muted);font-size:.88rem}
 .matrix{grid-template-columns:1.2fr 1fr 1fr;text-align:right}
 .matrix span:nth-child(3n+1){text-align:left}
 .versus b,.matrix b,b{color:var(--text)}
 .versus b:first-of-type{color:var(--cyan)}
 .versus,.meal,.matrix{border-bottom:1px solid var(--line)}
 .attention{color:#ffd394;font-size:.9rem}
 p{margin:.4rem 0}
 .method{border-top:1px solid var(--line);margin:.55rem 0 .35rem;font-size:.92rem}
 summary span::after{content:'+'}
 details[open] summary span::after{content:'−'}
 summary{display:flex;align-items:center;justify-content:space-between;gap:.45rem;min-height:44px;cursor:pointer;padding:.65rem 0;font-weight:650;color:var(--cyan)}
 .meal{display:grid;grid-template-columns: minmax(4.5rem,25%) 1fr;align-items:center;gap:.5rem;padding:.45rem 0}
 a{display:flex;align-items:center;min-height:44px;color:var(--cyan)}
 button{white-space:normal;margin-top:.6rem;max-width:100%}
 small{display:block;color:var(--muted);font-size:.87rem;margin:.35rem 0}
 .method>b{display:block;margin-top:.8rem}
 .yesterday{container-type:inline-size}
 @container (max-width: 355px){
  .versus{grid-template-columns:1fr 1fr;text-align:right;gap:.12rem .45rem}
  .versus>*:nth-child(odd){text-align:left}
  .versus>*:nth-child(4n+3),.versus>*:nth-child(4n){padding-bottom:.4rem}
 }
</style>
