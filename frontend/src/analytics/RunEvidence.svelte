<script lang="ts">
 import {windText} from '../lib/runWind';
 import {tick} from 'svelte';
 import RunSectionPicker from './RunSectionPicker.svelte';
 import RunVerdict from './RunVerdict.svelte';
 import RunQuestions from './RunQuestions.svelte';
 import {hoursMinutes,numberText as fmt} from '../lib/analyticsApi';
 import {mealLabels} from '../lib/nutritionApi';
 import {shortDay} from '../lib/trainingFuel';
 import {initialFilters,type SectionChoice,type EvidenceFilters,type EvidenceReport,type EvidenceResult,type EvidenceRow} from '../lib/runEvidence';

 let {reviewNames,section,total,outdoor,selectSection,report,loading,error,days,filters,analysis,onFilters,onDays,onOpen,retry,
   weatherBusy,weatherCount,partial,loadWeather,openDiary}:{
   reviewNames:(ids:string[])=>void;section:SectionChoice|null;total:number;outdoor:boolean;selectSection:(s:SectionChoice|null)=>void;
   report:EvidenceReport|null;loading:boolean;error:boolean;days:number;filters:EvidenceFilters;
   analysis:EvidenceResult|null;onFilters:(filters:EvidenceFilters)=>void;onDays:(days:number)=>void;
   onOpen:()=>void;retry:()=>void;weatherBusy:boolean;weatherCount:number;partial:number;loadWeather:()=>void;
   openDiary:(day:string)=>void;
 }=$props();
 let heading:HTMLElement;
 let open=$state(false);
 let panels=$state({filters:false,meals:false,context:false,runs:false,pairs:false,excluded:false,help:false});
 let reason=$state('');
 let pairDay=$state('');
 let showIncluded=$state(false),showExcluded=$state(false);
 const pairDates=$derived([...new Set((analysis?.pairExamples??[]).flatMap(p=>[p.first,p.second]))].sort().reverse());
 const shownDate=$derived(pairDates.includes(pairDay)?pairDay:pairDates[0]);
 const pace=$derived(filters.metric==='paceSecondsPerKm');
 const measured=$derived(pace?'Tempo':'Puls');
 const exposure=$derived(filters.exposure===1?'dan prije':'zbroj za dva dana');
 const meals=$derived(analysis?.meals.filter(m=>m.current!=null || m.count>0 || filters.meal===m.key)??[]);
 const choices=$derived(Array.from(new Set([...Object.keys(mealLabels),...meals.map(m=>m.key)])));
 const noWeather=$derived(report?.anchor.type==='treadmill_running');
 const available=$derived(analysis?.weatherCandidates.length??0);
 const selectedReason=$derived(analysis?.rejected.some(r=>r.reason===reason)?reason:'');
 const missing=$derived(analysis?.rows.filter(row=>row.reason && (!selectedReason || row.reason===selectedReason))??[]);
 const filtersList=[
   ['sleep','San','do 1 h'],['load','Opterećenje','do 20 %'],['energy','Energija','do 10 %'],
   ['weather','Temperatura i vjetar','do 3 °C i 3 km/h'],['profile','Profil rute','nagib po četvrtini'],
   ['allowUnknown','Nepoznata svrha','uključi i neoznačene']
 ] as const;

 export async function showComparisons(){
   open=true;
   await tick();
   heading.focus({preventScroll:true});
   heading.scrollIntoView({block:'start'});
 }
 async function follow(){
   const target=document.getElementById('run-followup');
   if(!target)return;
   if(target instanceof HTMLDetailsElement)target.open=true;
   await tick();
   target.querySelector<HTMLElement>('summary,[tabindex],button')?.focus({preventScroll:true});
   target.scrollIntoView({block:'start'});
 }
 function update(changes:Partial<EvidenceFilters>){
   reason='';pairDay='';
   onFilters({...filters,...changes});
 }
 function amount(value:number|null,unit:string){
   if(value==null)return '—';
   if(unit==='h')return hoursMinutes(value*3600);
   return fmt(value)+(unit==='/10'?'':' ')+unit;
 }
 function paceText(seconds:number|null){
   if(seconds==null)return '—';
   const rounded=Math.round(seconds);
   return Math.floor(rounded/60)+':'+String(rounded%60).padStart(2,'0')+' min/km';
 }
 function performance(row:EvidenceRow){
   return pace?paceText(row.run.paceSecondsPerKm):amount(row.run.avgHeartRate,'bpm');
 }
 function difference(delta:number|null){
   if(delta==null)return '—';
   if(Math.abs(delta)<.05)return pace?'0 s/km · jednak tempo':'0 bpm · jednak puls';
   return (delta>0?'+':'−')+fmt(Math.abs(delta))+(pace?' s/km '+(delta>0?'sporije':'brže'):' bpm '+(delta>0?'viši puls':'niži puls'));
 }
 function dates(row:EvidenceRow){
   const [before,earlier]=row.run.food;
   return (filters.exposure===2?shortDay(earlier.date)+' – ':'')+shortDay(before.date);
 }
 function selectRun(row:EvidenceRow){
   const {id,date,name,type,distanceMeters,elevationGain,paceSecondsPerKm,avgHeartRate}=row.run;
   if(row.run.section){
     document.dispatchEvent(new CustomEvent('analytics:activity-select',{detail:{id,date,name,type,isRun:true,distanceMeters:row.run.section.totalMeters}}));
     return;
   }
   document.dispatchEvent(new CustomEvent('analytics:activity-select',{detail:{
     id,date,name,type,distanceMeters,elevationGain,paceSecondsPerKm,avgHeartRate,isRun:true
   }}));
 }
</script>

{#snippet dateLink(row:EvidenceRow)}
 <a href="#activity-details" aria-label={'Otvori trčanje '+row.run.date} onclick={()=>selectRun(row)}>{shortDay(row.run.date)}</a>
{/snippet}

{#snippet pairMember(row:EvidenceRow,label:string)}
 <div class="member">
  <small>{label}</small>
  <b>{amount(row.carbs,'g')} · {performance(row)}</b>
  <span>Trčanje {@render dateLink(row)}</span>
  <small>Unos {dates(row)} · {amount(row.kcal,'kcal')}</small>
 </div>
{/snippet}

{#snippet runEntry(row:EvidenceRow)}
 <li>
  <div class="row-title">{@render dateLink(row)} <b>{row.run.name||'Trčanje'}</b></div>
  {#if row.reason}<span class="why">{row.reason}</span>{/if}
  {#if (row.reasons?.length??0)>1}
   <small>Ostali razlozi · {row.reasons!.filter(r=>r!==row.reason).join(' · ')}</small>
  {/if}
  {#if row.run.section}
   {@const sec=row.run.section}
   <small>Cijelo trčanje · {amount(sec.totalMeters,'m')}{sec.routeCoverage!=null?' · podudaranje trase '+fmt(100*sec.routeCoverage)+' %':''}</small>
   {#if row.run.id!==report?.anchor.id && !row.run.reason}
    <small>{sec.roleConfirmed?'Potvrđena ista uloga dionice u planu.':'Uloga dionice u planu nije potvrđena.'}</small>
   {/if}
  {/if}
  <small>{row.run.section?'Odabrana dionica · ':''}{amount(row.run.distanceMeters===null?null:row.run.distanceMeters/1000,'km')} · {paceText(row.run.paceSecondsPerKm)} · {amount(row.run.avgHeartRate,'bpm')}</small>
  <small>San {row.run.sleepSeconds==null?'—':hoursMinutes(row.run.sleepSeconds)} · opterećenje {fmt(row.run.load)}</small>
  <small>UH {dates(row)} · {amount(row.carbs,'g')} · energija {amount(row.kcal,'kcal')}</small>
  {#if row.conditions}<small>{amount(row.conditions.temp,'°C')} · vjetar {windText(row.conditions.head)} · bočni {amount(row.conditions.cross,'km/h')}</small>{/if}
  {#if row.run.retained.length}<small>Zadržana su neka ranija mjerenja oporavka.</small>{/if}
  {#each row.run.food.slice(0,filters.exposure) as food}
   {#if !food.complete || !food.entries || food.carbs==null || food.estimated}
    <a class="diary" href="#nutrition-diary" onclick={()=>openDiary(food.date)}>Provjeri dnevnik za {shortDay(food.date)}</a>
   {/if}
  {/each}
 </li>
{/snippet}

<details class="inquiry" bind:open ontoggle={event=>{if(event.currentTarget.open)onOpen()}}>
 <summary bind:this={heading}>Istraži prehranu i izvedbu</summary>
 {#if open}
  <section aria-label="Istraživanje izvedbe" aria-busy={loading}>
   {#if outdoor && total>=1000}
    <RunSectionPicker {total} choice={section} info={report?.section} {loading} onChange={selectSection}/>
    {#if section&&report?.section&&!loading&&!error}
     {@const candidates=report.candidates.filter(r=>r.reason==='unknownPurpose'&&r.intent==='undecided').map(r=>r.id)}
     {#if candidates.length}<button class="btn" onclick={()=>reviewNames(candidates)}>Provjeri namjene za dionicu · {candidates.length}</button>{/if}
    {/if}
   {/if}
   <small>Pokazatelj dijele sažetak, istraživanje i obrasci prehrane. Razdoblje, dane unosa i obrok biraš za ovu usporedbu i njezino praćenje.</small>
   <div class="toolbar-row">
    <label>Pokazatelj
     <select aria-label="Pokazatelj usporedbe" value={filters.metric} onchange={event=>update({metric:event.currentTarget.value})}>
      <option value="avgHeartRate">Puls pri sličnom tempu</option>
      <option value="paceSecondsPerKm">Tempo pri sličnom pulsu</option>
     </select>
    </label>
    <label>Prethodno razdoblje
     <select aria-label="Razdoblje istraživanja" value={String(days)} onchange={event=>{reason='';onDays(Number(event.currentTarget.value))}}>
      <option value="28">28 dana</option><option value="90">90 dana</option>
     </select>
    </label>
    <label>Zbroj unosa UH
     <select aria-label="Dani unosa UH" value={String(filters.exposure)} onchange={event=>update({exposure:event.currentTarget.value==='1'?1:2})}>
      <option value="1">Dan prije</option><option value="2">Dva prethodna dana</option>
     </select>
    </label>
    <label>Obrok
     <select aria-label="Obrok za usporedbu" value={filters.meal} onchange={event=>update({meal:event.currentTarget.value})}>
      <option value="all">Svi obroci</option>
      {#each choices as key}<option value={key}>{mealLabels[key]??key}</option>{/each}
     </select>
    </label>
   </div>
   {#if error}
    <p role="alert">Usporedbe nisu dostupne. <button class="btn" type="button" onclick={retry}>Pokušaj ponovno</button></p>
   {:else if loading || !analysis || !report}
    <p role="status">{section?'Obrađujem Garminove zapise za odabranu dionicu…':'Tražim usporedive treninge…'}</p>
   {:else}
    {@const result=analysis}
    <div class="finding" aria-live="polite" aria-atomic="true">
     <div class="cap">
      <b>{measured} i UH · {filters.meal==='all'?'svi obroci':mealLabels[filters.meal]??filters.meal}</b>
      <span>{dates(result.anchor)}</span>
     </div>
     <h4>{result.explanation}</h4>
     <dl>
      <div>
       <dt>UH · {exposure}</dt>
       <dd>{amount(result.anchor.carbs,'g')}</dd>
       <dd>Medijan {amount(result.carbs,'g')}</dd>
      </div>
      <div>
       <dt>{measured} · {shortDay(report.day)}</dt>
       <dd>{performance(result.anchor)}</dd>
       <dd>{difference(result.delta)}</dd>
       {#if result.delta!=null}<dd>Odabrano trčanje − medijan ranijih</dd>{/if}
      </div>
      <div>
       <dt>Uključeno</dt>
       <dd>{#if result.rows.length}{result.included.length} / {result.rows.length}{:else}Nema ranijih trčanja{/if}</dd>
       <dd>Ranija trčanja</dd>
      </div>
     </dl>
     {#if result.anchor.reason && !report.anchor.reason}
      {#each result.anchor.run.food.slice(0,filters.exposure) as food}
       <a class="diary" href="#nutrition-diary" onclick={()=>openDiary(food.date)}>Provjeri unos za {shortDay(food.date)}</a>
      {/each}
     {/if}
     <RunVerdict {result} {filters} {report} {openDiary}/>
     {#if section && result.included.length}
      {@const known=result.included.filter(row=>row.run.section?.roleConfirmed===true).length}
      <small>Potvrđena ista uloga dionice u planu · {known} od {result.included.length} ranijih datuma.
       {#if known<result.included.length}Bez te potvrde usporedba je opisna.{/if}</small>
     {/if}
     <p>{result.next}</p>
     {#if filters.exposure===2}<small>Oba dnevnika moraju biti potpuna. Isti se dan unosa ne koristi dvaput.</small>{/if}
    </div>

    {#if section}
     <button type="button" class="btn" onclick={follow}>Prati odabranu dionicu</button>
    {/if}
    <RunQuestions {result} {filters} {weatherBusy} {loadWeather} canLoad={!noWeather&&available>weatherCount}/>
    <details bind:open={panels.filters} class="options">
     <summary>Prilagodi uvjete usporedbe <small>· {filtersList.filter(([key])=>filters[key]).length+Number(!!filters.sectionRoute)} aktivno</small></summary>
     <fieldset>
      <legend>Što treba biti slično?</legend>
      <div class="checks">
       {#if section}
       <label><input type="checkbox" checked={!!filters.sectionRoute} aria-label="Podudarna trasa"
        onchange={e=>update({sectionRoute:e.currentTarget.checked})}/><span>Podudarna trasa<small>90 % uzoraka do 75 m</small></span></label>
       <label><input type="checkbox" checked={filters.profile} aria-label="Sličan profil dionice"
        onchange={e=>update({profile:e.currentTarget.checked})}/><span>Sličan profil dionice<small>Nagib u 4 dijela</small></span></label>
      {/if}
      {#each filtersList as [key,title,note]}
        {@const needsWeather=key==='weather'||key==='profile'}
        {#if !needsWeather || (!noWeather && !section)}
         <label>
          <input type="checkbox" checked={filters[key]} aria-label={title} disabled={needsWeather && !weatherCount && !filters[key]}
           onchange={event=>update({[key]:event.currentTarget.checked})}/>
          <span>{title}<small>{note}</small></span>
         </label>
        {/if}
       {/each}
      </div>
     </fieldset>
     <small>Za energiju se uspoređuje ukupni unos tijekom odabranih dana, neovisno o obroku. Postoci se računaju u odnosu na prosjek dviju vrijednosti.</small>
      {#if section}
      <small>Točke na istoj udaljenosti od starta moraju biti unutar 75 m za najmanje 90 % uzoraka. Profil uspoređuje prosječni nagib svake četvrtine s dopuštenom razlikom od jednog postotnog boda. Vjetar i temperatura cijelog trčanja ne pripisuju se dionici. Uključivanje nepoznate svrhe učitava dodatne zapise s Garmina.</small>
     {:else if !noWeather}
      <div class="weather">
       <p>Uvjeti ranijih trčanja · <b>{available?weatherCount+'/'+available:'nema usporedivih trčanja'}</b></p>
       {#if partial}<small>Nepotpuni podaci o vremenu ili profilu rute · {partial}</small>{/if}
       {#if available>weatherCount || partial}
        <small>Po odabiru se dohvaća do osam trčanja. Open-Meteo prima datume i područja zaokružena na 0,1°. GPS trag ostaje u aplikaciji.</small>
        <button type="button" class="btn" disabled={weatherBusy} onclick={loadWeather}>{weatherBusy?'Učitavam uvjete…':available>weatherCount?'Učitaj uvjete sličnih trčanja':'Ponovi dohvat nepotpunih uvjeta'}</button>
       {/if}
       <small>Temperatura se smije razlikovati do 3 °C, vjetar u prsa ili leđa i bočni vjetar do 3 km/h, a nagib u svakoj četvrtini do jednog postotnog boda. Ako su dostupni podaci za obje polovice, provjeravamo vjetar i u svakoj polovici. Sličan profil ne potvrđuje istu trasu.</small>
      </div>
     {/if}
     <button type="button" class="btn" onclick={()=>update({...initialFilters,metric:filters.metric})}>Vrati zadane uvjete</button>
    </details>

    <details bind:open={panels.meals}>
     <summary>UH po obrocima <small>· {exposure}</small></summary>
     <p>Odaberi obrok za zasebnu usporedbu. U prikaz ulazi zbroj svih zapisa tog obroka {filters.exposure===2?'u oba prethodna dana':'prethodnog dana'}.</p>
     {#if meals.length}
      <div class="facts meal-list">
       <div class="key"><span>Obrok</span><span>Ovaj put</span><span>Medijan</span></div>
       {#each meals as m}
        <button type="button" aria-pressed={filters.meal===m.key}
          onclick={()=>update({meal:filters.meal===m.key?'all':m.key})}>
         <span>{mealLabels[m.key]??m.key}</span>
         <b>{amount(m.current,'g')}</b>
         <span>{#if result.included.length}{amount(m.reference,'g')}<small>{m.count}/{result.included.length} dana</small>{:else}<small>Nema usporedivih dana</small>{/if}</span>
        </button>
       {/each}
      </div>
      <small>Crtica označava da potpuni zbroj nije dostupan. Obrok bez zapisa ne računamo kao 0 g. Medijan se računa na dostupnim obrocima uključenih datuma.</small>
     {:else}<p>Za usporedbu nedostaju potpuni zapisi o obrocima.</p>{/if}
     {#each result.anchor.run.food.slice(0,filters.exposure) as food}
      <a class="diary" href="#nutrition-diary" onclick={()=>openDiary(food.date)}>Dnevnik za {shortDay(food.date)}</a>
     {/each}
    </details>

    <details bind:open={panels.context}>
     <summary>Oporavak i uvjeti na istim datumima</summary>
     {#if result.context.length || (result.anchor.kcal!=null && result.kcal!=null)}
      <div class="facts">
       <div class="key"><span>Pokazatelj</span><span>Ovaj put</span><span>Medijan</span></div>
       {#if result.anchor.kcal!=null && result.kcal!=null}
        <div><span>Energija</span><b>{amount(result.anchor.kcal,'kcal')}</b><span>{amount(result.kcal,'kcal')}<small>{result.included.length}/{result.included.length} dana</small></span></div>
       {/if}
       {#each result.context as item}
        <div>
         <span>{item.label}</span>
         <b>{amount(item.current,item.unit)}</b>
         <span>{amount(item.reference,item.unit)}<small>{item.count}/{result.included.length} dana</small></span>
        </div>
       {/each}
      </div>
      <small>Svaki redak uključuje samo datume s poznatim mjerenjem iz odabrane usporedbe. Različit broj mjerenja može promijeniti rezultat.</small>
     {:else}
      <p>Nema zajedničkih mjerenja za usporedbu. Pogledaj koji uvjeti isključuju ranija trčanja.</p>
     {/if}
     {#if result.anchor.run.retained.length}
      <small>Zadržana su ranija očitanja oporavka za odabrano trčanje.</small>
     {/if}
    </details>

    <details bind:open={panels.runs}>
     <summary>Koja su trčanja ušla u usporedbu?</summary>
     <p>Prethodno razdoblje · {report.start} – {report.end}. Za usporedbu biramo najviše jedno trčanje po datumu.</p>
     {#if result.included.length}
      <details bind:open={showIncluded}>
       <summary>Uključena trčanja · {result.included.length}</summary>
       {#if showIncluded}<ul>{#each result.included as row}{@render runEntry(row)}{/each}</ul>{/if}
      </details>
     {/if}
     {#if result.rejected.length}
      <h5>Zašto su ostala trčanja izostavljena?</h5>
      <small>Brojimo prvi neispunjeni uvjet. Odaberi razlog za pregled trčanja i dodatnih prepreka koje je moguće provjeriti.</small>
      <div class="reasons">
       {#each result.rejected as r}
        <button type="button" aria-pressed={selectedReason===r.reason}
         onclick={()=>{reason=selectedReason===r.reason?'':r.reason;showExcluded=Boolean(reason)}}>
         <span>{r.reason}</span><b>{r.count}</b>
        </button>
       {/each}
      </div>
      <details bind:open={showExcluded}>
       <summary>Izostavljena trčanja · {missing.length}</summary>
       {#if showExcluded}<ul>{#each missing as row}{@render runEntry(row)}{/each}</ul>{/if}
      </details>
     {:else if !result.included.length}
      <p>U odabranom razdoblju nema ranijih trčanja.</p>
     {/if}
    </details>

    <section class="pairs" aria-label="Povijesni parovi">
     <h4>Ponavlja li se veza s UH?</h4>
     <small>Uspoređujemo ranija trčanja međusobno. Odabrano trčanje nije u parovima.</small>
     <div aria-live="polite">
      {#if result.pairDirection}
       <p><b>Nakon manjeg unosa {pace?(result.pairDirection==='higher'?'sporiji tempo':'brži tempo'):(result.pairDirection==='higher'?'viši puls':'niži puls')} u {result.consistent} od {result.pairs.length} parova.</b></p>
      {:else if result.pairs.length}
       <p><b>{result.pairs.length<5?'Premalo parova za zaključak':result.pairSpan<14?'Prekratko razdoblje':filters.allowUnknown?'Svrha treninga nije provjerena':'Smjer nije dovoljno dosljedan'}.</b> Upareno · {result.pairs.length}</p>
      {:else}
       <p><b>Nema parova koji zadovoljavaju odabrane uvjete.</b></p>
      {/if}
      {#if result.pairMedian!=null}
       <small>{measured} uz manji unos UH − {pace?'tempo':'puls'} uz veći unos UH.</small>
       <p>Nakon manjeg unosa UH · <b>{difference(result.pairMedian)}</b> (medijan razlika).</p>
      {/if}
      <small>Datumi za uparivanje · {result.pairCandidates} · raspon prihvaćenih parova {result.pairSpan} dana</small>
     </div>
     {#if result.pairs.length}
      <details bind:open={panels.pairs}>
       <summary>Pregled parova · {result.pairs.length}</summary>
       <p>Razlika se računa nakon manjeg unosa u odnosu na veći. Redoslijed stupaca prati unos UH.</p>
       <ol>
        {#each result.pairs as pair}
         <li>
          <div class="columns">
           {@render pairMember(pair.lower,'Manje UH')}
           {@render pairMember(pair.higher,'Više UH')}
          </div>
          <b class="change">{fmt(pair.carbGap)} g manje · {difference(pair.delta)}</b>
         </li>
        {/each}
       </ol>
      </details>
     {/if}
     {#if result.pairRejected.length}
      <details bind:open={panels.excluded}>
       <summary>Zašto su parovi izostavljeni?</summary>
       <small>Svaka je kombinacija prikazana prema prvom razlogu isključenja. Isti se datum može pojaviti u nekoliko mogućih kombinacija.</small>
       <dl class="counts">
        {#each result.pairRejected as r}
         <div><dt>{r.reason}</dt><dd>{r.count}</dd></div>
        {/each}
       </dl>
       {#if pairDates.length}
        <label>Provjeri parove za datum
         <select value={shownDate} onchange={event=>pairDay=event.currentTarget.value}>
          {#each pairDates as d}<option value={d}>{d}</option>{/each}
         </select>
        </label>
        <ul class="examples">
         {#each (result.pairExamples??[]).filter(pair=>pair.first===shownDate||pair.second===shownDate) as pair}
          <li><b>{shortDay(pair.first===shownDate?pair.second:pair.first)}</b> · {pair.reason}</li>
         {/each}
        </ul>
       {/if}
      </details>
     {/if}
     {#if days===28 && (result.pairs.length<5||result.included.length<3)}
      <button class="btn" type="button" onclick={()=>{reason='';onDays(90)}}>Provjeri zadnjih 90 dana</button>
     {/if}
     {#if section}
      <p>Dionice i cijela trčanja prate se odvojeno. Za novu provjeru odaberi što želiš usporediti.</p>
      <button type="button" class="btn" onclick={()=>selectSection(null)}>Natrag na cijela trčanja</button>
     {:else}
      <button type="button" class="btn" onclick={follow}>Otvori praćenje sljedećeg trčanja</button>
     {/if}
    </section>

    <details bind:open={panels.help}>
     <summary>Kako čitati usporedbe?</summary>
     <p>Uzimamo potpun i potvrđen unos iz dnevnika bez procjena. Izvori mogu različito računati vlakna. Za dva dana trebaju potpuni podaci za oba datuma. Dnevnik ne utvrđuje vrijeme obroka.</p>
     <p>Trčanja trebaju biti iste vrste i namjene, {section?'uz istu dionicu od starta':'unutar 10 % udaljenosti'} i {noWeather?'uz usporedive uvjete na traci':'uz najviše 20 m razlike u usponu'}. {pace?'Puls se smije razlikovati do 5 bpm.':'Tempo se smije razlikovati do 10 s/km.'}</p>
     <p>Za ranije parove tražimo trčanja slična odabranom prema vrsti, namjeni i udaljenosti. Pri uparivanju provjeravamo dodatne uvjete između članova para. Razmak je najviše sedam dana, a svaki datum ulazi u najviše jedan par.</p>
     <p>Razliku UH izdvajamo tek kada dosegne 5 g i 10 % prosjeka obaju unosa. To je pravilo prikaza. Obrazac ističemo uz najmanje pet parova u rasponu od 14 ili više dana, kada se razlika od najmanje {pace?'5 s/km':'3 bpm'} ponovi u istom smjeru u barem 80 % parova.</p>
     <p>Povezanost ne dokazuje uzrok. Uključivanje nepoznate svrhe daje orijentacijsku usporedbu bez isticanja obrasca.</p>
    </details>
   {/if}
  </section>
 {/if}
</details>

<style>
 .inquiry{container-type:inline-size}
 .inquiry :is(summary,button,input,select,a):focus-visible{outline:2px solid var(--cyan);outline-offset:3px}
 .inquiry :is(summary,button,a){cursor:pointer}
 .inquiry summary{padding-block:.65rem;min-height:var(--studio-ui-touch,44px);font-weight:650;line-height:1.45;scroll-margin-top:1rem}
 .inquiry summary:hover{color:var(--cyan)}
 .inquiry details{border-top:1px solid var(--line);margin:0}
 .inquiry details[open]{padding-bottom:.65rem}
 .inquiry details[open]>summary{color:var(--cyan)}
 .inquiry :is(p,h4,h5,ol,ul,dl,dd){margin:0}
 .inquiry :is(p,li,label,button,dt,.facts,.member,.counts){font-size:var(--studio-ui-text-detail,var(--text-detail))}
 .inquiry p+p,.inquiry p+small{margin-top:.4rem}
 .inquiry small{display:block;color:var(--muted);font-size:var(--text-caption);font-weight:450;line-height:1.45}
 .inquiry summary small{display:inline}
 .inquiry h4{font-size:clamp(var(--studio-control),2.1vw,var(--studio-lead));line-height:1.35;letter-spacing:-.02em}
 .inquiry h5{font-size:var(--studio-control);margin:.5rem 0 .25rem}
 .inquiry label{display:grid;min-width:0;gap:.22rem;color:var(--muted)}
 .inquiry label select{width:100%}
 .inquiry :is(button,input){color:var(--text);min-height:var(--studio-ui-touch,44px);min-width:0;white-space:normal;line-height:1.4}
 .inquiry :is(button,input):disabled{cursor:default}
 .inquiry button[aria-pressed=true]{border-color:var(--cyan);color:var(--cyan);background:color-mix(in srgb,var(--cyan) 7%,var(--surface))}
 .inquiry .btn{color:var(--cyan);font-weight:600;max-width:calc(100% - .35rem);margin:.55rem .35rem 0 0}
 .toolbar-row{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:.5rem}
 .finding,.pairs{margin:.85rem 0;background:var(--surface-hi);border-radius:.85rem;padding:.85rem 1rem}
 .finding{border:1px solid var(--ui-edge)}
 .cap{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:.2rem .7rem;font-size:var(--studio-ui-text-detail,var(--text-detail));color:var(--mint);margin-bottom:.32rem}
 .cap span{color:var(--muted)}
 .finding dl{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.65rem;border-block:1px solid var(--line);padding:.6rem 0;margin:.6rem 0}
 .finding dt,.finding dd:last-child{font-size:var(--text-caption);color:var(--muted)}
 .finding dd:first-of-type{font-size:var(--studio-lead);font-weight:650;letter-spacing:-.015em}
 .finding dd:last-child,.finding dt{line-height:1.4}
 .inquiry fieldset{margin:0 0 .55rem;padding:0;min-width:0;border:0}
 .inquiry legend{font-size:var(--studio-ui-text-detail,var(--text-detail));margin-bottom:.4rem}
 .checks{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.45rem}
 .checks label{display:flex;gap:.45rem;align-items:center;min-height:var(--studio-ui-touch,44px);background:var(--surface);border:1px solid var(--line);border-radius:.6rem;padding:.5rem;color:var(--text);cursor:pointer}
 .checks label:has(input:checked){border-color:var(--cyan);background:color-mix(in srgb,var(--cyan) 7%,var(--surface))}
 .checks label:has(input:disabled){color:var(--muted);cursor:default}
 .checks input[type=checkbox]{flex:0 0 1.05rem;width:1.05rem;min-height:1.05rem;height:1.05rem;accent-color:var(--cyan);margin:0}
 .weather{border-top:1px solid var(--line);padding-top:.6rem;margin-top:.7rem}
 .weather .btn{margin-bottom:.35rem}
 .facts{margin:.55rem 0}
 .facts>div,.facts>button{display:grid;width:100%;grid-template-columns:1.35fr 1fr 1fr;gap:.3rem;align-items:center;text-align:right;padding:.5rem .35rem}
 .facts>div{border-bottom:1px solid var(--line)}
 .facts>button{border:1px solid transparent;border-radius:var(--studio-ui-radius-control);background:transparent}
 .facts>button:hover,.reasons button:hover{border-color:var(--cyan)}
 .facts>button>span:first-child{color:var(--cyan);text-decoration:underline;text-underline-offset:.2rem}
 .facts>:is(div,button)>:first-child{text-align:left}
 .facts .key{color:var(--muted);font-size:var(--text-caption);font-weight:600}
 .diary{display:inline-flex;align-items:center;min-height:var(--studio-ui-touch,44px);font-size:var(--studio-ui-text-detail,var(--text-detail));margin-right:.9rem}
 .reasons{display:flex;flex-wrap:wrap;gap:.4rem;margin:.5rem 0}
 .reasons button{display:inline-flex;align-items:center;justify-content:space-between;gap:.55rem;background:var(--surface);border:1px solid var(--line);border-radius:.65rem;padding:.4rem .55rem;text-align:left}
 .reasons b{color:var(--cyan)}
 .why{color:var(--amber)}
 .inquiry :is(ul,ol){padding:0;list-style:none}
 .inquiry li{padding:.5rem 0;border-top:1px solid var(--line)}
 .row-title{display:flex;align-items:center;gap:.5rem}
 .row-title a,.member a{display:inline-flex;flex:none;min-height:var(--studio-ui-touch,44px);align-items:center}
 .pairs h4+small,.pairs div[aria-live]{margin:.35rem 0}
 .pairs p b{color:var(--mint)}
 .columns{display:grid;grid-template-columns:1fr 1fr;gap:.5rem}
 .member{display:flex;flex-direction:column;align-items:start}
 .change{display:block;color:var(--mint);margin-top:.55rem}
 .counts{margin:.5rem 0}
 .counts>div{display:flex;justify-content:space-between;gap:.5rem;padding-block:.3rem;border-bottom:1px solid var(--line)}
 .counts dd{font-weight:650}
 .inquiry .examples{max-height:17rem;overflow:auto;margin-top:.45rem}
 @container(max-width:56rem){
  .toolbar-row{grid-template-columns:repeat(2,minmax(0,1fr))}
 }
 @container(max-width:39rem){
  .checks{grid-template-columns:repeat(2,minmax(0,1fr))}
  .finding,.pairs{padding:.7rem}
 }
 @container(max-width:29rem){
  .toolbar-row{grid-template-columns:minmax(0,1fr)}
  .checks{grid-template-columns:minmax(0,1fr)}
  .finding dl{grid-template-columns:1fr 1fr}
  .finding dl div:last-child{grid-column:1/-1;display:flex;gap:.5rem;align-items:baseline;flex-wrap:wrap}
  .finding dl div:last-child dd:last-child{display:none}
  .facts>button,.facts>div{padding-inline:.15rem;grid-template-columns:1.25fr 1fr 1fr}
 }
</style>
