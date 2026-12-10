<script lang="ts">
 import {numberText as fmt} from '../lib/analyticsApi';

 type CarbComparison = {
   basis?:'recorded'; reason?:string|null; delta:number|null; availableDays:number; referenceDays:number;
   estimatedDays:number; current:{estimated:boolean;recorded?:{value:string|null;covered:number;estimated:boolean};total?:number}; reference:number|null;
 };
 type Group = {
   delta:number|null; current:number|null; reference:number|null; threshold:number;
   metric?:string; mad:number|null; distinctDates:number|null; notable:boolean; count:number;
   references?:{run:{date:string};food:{date:string;complete:boolean;entryCount:number;metrics:Record<string,{recorded?:{value:string|null}}>}}[];
   nutrition?:{carbs:CarbComparison};
 };
 let {group,carbTarget}:{group:Group;carbTarget?:string|number|null}=$props();
 const isPace=$derived(group.metric==='paceSecondsPerKm');
 const outcome=$derived(isPace?'tempo':'puls');
 function pace(seconds:number|null) {
   if(seconds===null)return '—';
   const rounded=Math.round(seconds);
   return Math.floor(rounded/60)+':'+String(rounded%60).padStart(2,'0')+' min/km';
 }
 const dateLabel=(date:string)=>new Intl.DateTimeFormat('hr-HR',{day:'numeric',month:'long',timeZone:'UTC'}).format(new Date(date+'T12:00:00Z'));
 const onlyReference=$derived(group.references?.length===1?group.references[0]:null);
 const carbs=$derived(group.nutrition?.carbs);
</script>

<aside aria-label={isPace?"Tumačenje tempa i prehrane":"Tumačenje pulsa i prehrane"} class="interpretation">
 <h4>Kako protumačiti {outcome}?</h4>
 {#if group.delta===null}
  <p>{group.current===null?'Za odabrano trčanje nedostaje mjerenje '+(isPace?'tempa.':'pulsa.'):isPace?'U odabranom razdoblju nema usporedivog trčanja pri sličnom pulsu.':'Za ovaj tempo nema usporedivog trčanja u odabranom razdoblju.'}</p>
 {:else}
  {#if isPace}
   <p><b>{pace(group.current)}</b> na ovom treningu · referentni medijan <b>{pace(group.reference)}</b>.</p>
   <p>{group.delta===0?'Tempo je jednak referentnom medijanu.':'Svaki kilometar bio je '+fmt(Math.abs(group.delta))+' s '+(group.delta<0?'brži':'sporiji')+' pri sličnom pulsu.'}
    {#if Math.abs(group.delta)<group.threshold}
     Razlika je ispod praga od {fmt(group.threshold)} s/km koji aplikacija koristi za isticanje odstupanja.
    {:else if group.notable}
     Razlika doseže prag od {fmt(group.threshold)} s/km i veća je od tipičnog odstupanja među referentnim trčanjima ({fmt(group.mad)} s/km).
    {:else if group.mad!==null && group.distinctDates!==null && group.distinctDates>=3}
     Razlika doseže prag od {fmt(group.threshold)} s/km, ali je unutar tipičnog odstupanja među referentnim trčanjima ({fmt(group.mad)} s/km).
    {:else}
     Razlika doseže prag od {fmt(group.threshold)} s/km.
    {/if}
    {#if group.distinctDates!==null && group.distinctDates<3}
     Broj referentnih datuma je {group.distinctDates}. Za isticanje odstupanja trebaju najmanje tri.
    {:else if group.distinctDates===null}
     Za procjenu pouzdanosti nedostaju podaci o različitim datumima i raspršenosti tempa.
    {/if}
   </p>
  {:else}
  <p><b>{group.current===null?'—':fmt(group.current)} bpm</b> na ovom treningu · prosjek usporedivih trčanja <b>{fmt(group.reference,2)} bpm</b>.</p>
  {#if Math.abs(group.delta)<group.threshold}
   <p>Puls je praktično jednak referenci. Razlika je ispod praga od {fmt(group.threshold)} bpm koji aplikacija koristi za isticanje odstupanja.{#if group.count>1 && group.mad!==null} Tipično odstupanje pulsa među referentnim trčanjima iznosi {fmt(group.mad)} bpm.{/if}</p>
  {:else if group.distinctDates!==null && group.distinctDates<3}
   <p>Za isticanje razlike trebaju trčanja s najmanje tri različita referentna datuma. Trenutačno ih je {group.distinctDates}.</p>
  {:else if group.notable}
   <p>Puls je {group.delta<0?'niži':'viši'} za {fmt(Math.abs(group.delta))} bpm. Razlika doseže prag od {fmt(group.threshold)} bpm i veća je od tipičnog odstupanja među referentnim trčanjima ({fmt(group.mad)} bpm).</p>
  {:else}
   <p>Razlika od {fmt(Math.abs(group.delta))} bpm unutar je tipičnog odstupanja među referentnim trčanjima ({fmt(group.mad)} bpm).</p>
  {/if}
  {/if}
  <h5>Jesu li ugljikohidrati imali ulogu?</h5>
  {#if carbs?.basis==='recorded' && carbs.current.recorded?.value!=null}
   <p>U dnevniku prethodnog dana evidentirano je <b>{fmt(carbs.current.recorded.value)} g</b> ({carbs.current.recorded.covered}/{carbs.current.total} unosa). {#if Number(carbTarget)>0}To je {fmt(Number(carbs.current.recorded.value)/Number(carbTarget)*100,0)} % dnevnog cilja od {fmt(carbTarget)} g.{/if}</p>
  {/if}
  {#if carbs && carbs.delta!==null}
   <p>{carbs.delta===0?'Dan prije treninga unos je bio jednak referentnom medijanu.':'Dan prije treninga unos je bio '+fmt(Math.abs(carbs.delta))+' g '+(carbs.delta>0?'veći':'manji')+' od referentnog medijana ('+fmt(carbs.reference)+' g).'} {carbs.basis==='recorded'?'Potvrđeni dnevnici s evidentiranim zbrojem':'Usporedivi dnevnici'}: {carbs.availableDays} od {carbs.referenceDays}.{(carbs.basis==='recorded'?carbs.current.recorded?.estimated:carbs.current.estimated)||carbs.estimatedDays?' Usporedba uključuje procjenu.':''} {#if carbs.basis==='recorded'}Izvori mogu različito računati vlakna. {/if}Jedan trening ne može pokazati je li unos utjecao na {outcome}.</p>
  {:else if carbs?.reason==='no_usable_reference_diaries' && onlyReference && !onlyReference.food.complete}
   <p><b>Utjecaj ugljikohidrata na {outcome} ovdje se ne može procijeniti.</b>
    Usporedivo je samo trčanje od {dateLabel(onlyReference.run.date)}.
    {#if onlyReference.food.metrics.carbs.recorded?.value!=null}
     U dnevniku od {dateLabel(onlyReference.food.date)} zabilježeno je {fmt(onlyReference.food.metrics.carbs.recorded.value)} g.
    {/if}
    Dnevnik za taj dan nije potvrđen kao potpun pa ne znamo ukupan unos prije tog trčanja.</p>
  {:else}
   <p>{#if carbs?.reason==='empty_current_diary'}Dnevnik dana prije treninga je prazan. {:else if carbs?.reason==='unconfirmed_current_diary'}Dnevnik dana prije treninga još nije potvrđen. {:else if carbs?.reason==='incomplete_current_nutrient'}Dio unosa prethodnog dana nema evidentiranu količinu ugljikohidrata. {/if}{#if carbs}{carbs.basis==='recorded'?'Potvrđeni referentni dnevnici s evidentiranim zbrojem':'Usporedivi referentni dnevnici'}: {carbs.availableDays} od {carbs.referenceDays}. {/if}Nema dovoljno podataka za zaključak o vezi unosa i {isPace?'tempa':'pulsa'}.</p>
  {/if}
  <p class="next"><b>Što pratiti</b> · {carbs?.delta!=null || carbs?.current.recorded?.value!=null && carbs.reason==='no_usable_reference_diaries'?'U povijesti usporedi više trčanja sa sličnim snom i prethodnim opterećenjem.':'Za iduća slična trčanja potvrdi dnevnik prethodnog dana i upiši ugljikohidrate na istoj osnovi. Prati ponavlja li se razlika uz sličan san i opterećenje.'}</p>
 {/if}
</aside>

<style>
 .interpretation {padding:1rem 1.15rem;margin:.75rem 0 1rem;background:var(--surface-hi);border-inline-start:3px solid var(--mint);border-radius:.5rem;line-height:1.55}
 .interpretation h4,.interpretation h5 {font-size:1rem;margin:0 0 .25rem}
 .interpretation h5 {margin-top:.85rem}
 .interpretation p {margin:.3rem 0;max-width:85ch}
 .interpretation .next {margin-top:.8rem;color:var(--muted)}
</style>
