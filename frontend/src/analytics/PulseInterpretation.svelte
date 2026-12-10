<script lang="ts">
 import {numberText as fmt} from '../lib/analyticsApi';

 type CarbComparison = {
   reason?:string|null; delta:number|null; availableDays:number; referenceDays:number;
   estimatedDays:number; current:{estimated:boolean}; reference:number|null;
 };
 type Group = {
   delta:number|null; current:number|null; reference:number|null; threshold:number;
   mad:number|null; distinctDates:number; notable:boolean; count:number;
   nutrition?:{carbs:CarbComparison};
 };
 let {group}:{group:Group}=$props();
 const carbs=$derived(group.nutrition?.carbs);
</script>

<aside aria-label="Tumačenje pulsa i prehrane" class="interpretation">
 <h4>Kako protumačiti puls?</h4>
 {#if group.delta===null}
  <p>{group.current===null?'Za odabrano trčanje nedostaje mjerenje pulsa.':'Za ovaj tempo nema usporedivog trčanja u odabranom razdoblju.'}</p>
 {:else}
  <p><b>{group.current===null?'—':fmt(group.current)} bpm</b> na ovom treningu · prosjek usporedivih trčanja <b>{fmt(group.reference,2)} bpm</b>.</p>
  {#if Math.abs(group.delta)<group.threshold}
   <p>Puls je praktično jednak referenci. Razlika je ispod praga od {fmt(group.threshold)} bpm koji aplikacija koristi za isticanje odstupanja.{#if group.count>1 && group.mad!==null} Tipično odstupanje pulsa među referentnim trčanjima iznosi {fmt(group.mad)} bpm.{/if}</p>
  {:else if group.distinctDates<3}
   <p>Za isticanje razlike trebaju trčanja s najmanje tri različita referentna datuma. Trenutačno ih je {group.distinctDates}.</p>
  {:else if group.notable}
   <p>Puls je {group.delta<0?'niži':'viši'} za {fmt(Math.abs(group.delta))} bpm. Razlika doseže prag od {fmt(group.threshold)} bpm i veća je od tipičnog odstupanja među referentnim trčanjima ({fmt(group.mad)} bpm).</p>
  {:else}
   <p>Razlika od {fmt(Math.abs(group.delta))} bpm unutar je tipičnog odstupanja među referentnim trčanjima ({fmt(group.mad)} bpm).</p>
  {/if}
  <h5>Jesu li ugljikohidrati imali ulogu?</h5>
  {#if carbs && carbs.delta!==null}
   <p>{carbs.delta===0?'Dan prije treninga unos je bio jednak referentnom medijanu.':'Dan prije treninga unos je bio '+fmt(Math.abs(carbs.delta))+' g '+(carbs.delta>0?'veći':'manji')+' od referentnog medijana ('+fmt(carbs.reference)+' g).'} Usporedivi dnevnici: {carbs.availableDays} od {carbs.referenceDays}.{carbs.current.estimated||carbs.estimatedDays?' Usporedba uključuje procjenu.':''} Jedan trening ne može pokazati je li unos utjecao na puls.</p>
  {:else}
   <p>{#if carbs?.reason==='empty_current_diary'}Dnevnik dana prije treninga je prazan. {:else if carbs?.reason==='unconfirmed_current_diary'}Dnevnik dana prije treninga još nije potvrđen. {:else if carbs?.reason==='incomplete_current_nutrient'}Za prethodni dan nedostaje potpun zbroj ugljikohidrata na istoj osnovi. {/if}{#if carbs}Usporedivi referentni dnevnici: {carbs.availableDays} od {carbs.referenceDays}. {/if}Nema dovoljno podataka za zaključak o vezi unosa i pulsa.</p>
  {/if}
  <p class="next"><b>Što pratiti</b> · {carbs?.delta!=null?'U povijesti usporedi više trčanja sa sličnim snom i prethodnim opterećenjem.':'Za iduća slična trčanja potvrdi dnevnik prethodnog dana i upiši ugljikohidrate na istoj osnovi. Prati ponavlja li se razlika uz sličan san i opterećenje.'}</p>
 {/if}
</aside>

<style>
 .interpretation {padding:1rem 1.15rem;margin:.75rem 0 1rem;background:var(--surface-hi);border-inline-start:3px solid var(--mint);border-radius:.5rem;line-height:1.55}
 .interpretation h4,.interpretation h5 {font-size:1rem;margin:0 0 .25rem}
 .interpretation h5 {margin-top:.85rem}
 .interpretation p {margin:.3rem 0;max-width:85ch}
 .interpretation .next {margin-top:.8rem;color:var(--muted)}
</style>
