<script lang="ts">
 import {hoursMinutes,numberText as fmt} from '../lib/analyticsApi';
 type Delta={delta:number|null;availableDays:number;referenceDays:number;reason?:string|null;basis?:string;estimatedDays:number};
 type Context={delta:number|null;knownDates:number;totalDates:number};
 type Group={metric:string;delta:number|null;mad:number|null;threshold:number;notable:boolean;distinctDates:number;
  contextComparison?:Record<'load'|'sleepSeconds',Context>};
 let {verdict,primary,groups,carbs,energy,estimated,sleep,load,covered}:{
   verdict?:string;primary?:Group;groups:Group[];carbs?:Delta;energy?:Delta;estimated:boolean;
   sleep:number|null;load:number|null;covered:boolean;
 }=$props();
 const titles:Record<string,string>={
   unavailable:'Nema dovoljno podataka za usporedbu',similar:'Izvedba približno jednaka referenci',
   mixed:'Mješovit rezultat',both_lower:'Brži tempo i niži puls',both_higher:'Sporiji tempo i viši puls',
   inconclusive:'Razliku još nije moguće pouzdano izdvojiti'
 };
 const lower=$derived((primary?.delta??0)<0);
 const headline=$derived(verdict==='pace'?(lower?'Osjetno brži tempo':'Osjetno sporiji tempo'):
   verdict==='pulse'?(lower?'Osjetno niži puls':'Osjetno viši puls'):titles[verdict??'']??'Usporedba izvedbe');
 const context=$derived(primary?.contextComparison);
 function difference(key:'sleepSeconds'|'load',item:Context){
   const delta=item.delta;
   if(delta===null)return '';
   const value=key==='sleepSeconds'?(Math.abs(delta)<30?'< 1 min':hoursMinutes(Math.abs(delta))):fmt(Math.abs(delta),2);
   return (delta===0?'jednako medijanu':value+' '+(delta>0?'više':'manje')+' od medijana')+' ('+item.knownDates+'/'+item.totalDates+' datuma)';
 }
 function intake(item:Delta,unit:string){
  return item.delta===0?'jednak unos':fmt(Math.abs(item.delta!))+' '+unit+(item.delta!>0?' više':' manje');
 }
</script>

<aside aria-label="Zajedničko tumačenje">
 <h4>{headline}</h4>
 {#if primary}
  {#if verdict==='similar'}
   <p>Dostupne razlike su ispod praga za isticanje. {groups.some(g=>g.delta===null)?'Usporediv je samo jedan pokazatelj.':''}</p>
  {:else if verdict==='inconclusive'}
   <p>Za isticanje trebaju najmanje tri referentna datuma i razlika veća od tipičnog odstupanja.</p>
  {:else if verdict==='mixed'}
   <p>Tempo i puls promijenili su se u suprotnim smjerovima.</p>
  {/if}
  <p>
   {#if carbs?.delta!=null || energy?.delta!=null}
    Dan prije treninga u odnosu na medijan prije sličnih trčanja
    ({primary.metric==='paceSecondsPerKm'?'sličan puls':'sličan tempo'}) ·
    {#if carbs?.delta!=null}<b>{intake(carbs,'g')} ugljikohidrata</b> {carbs.basis==='recorded'?'prema zapisima':'po EU definiciji'}{/if}{#if carbs?.delta!=null && energy?.delta!=null}{' i '}{/if}{#if energy?.delta!=null}<b>{energy.delta===0?'jednak unos energije':intake(energy,'kcal')}</b>{/if}.
    {#if carbs?.delta!=null}Dnevnici s ugljikohidratima · {carbs.availableDays}/{carbs.referenceDays}.{/if}
    {#if estimated || carbs?.estimatedDays || energy?.estimatedDays}Uključene su procjene.{/if}
   {:else if carbs?.reason==='no_usable_reference_diaries'}
    Nema potvrđenog referentnog dnevnika s potrebnim vrijednostima.
   {:else}
    Nema dovoljno podataka za usporedbu unosa.
   {/if}
  </p>
 {:else}
  <p>Provjeri mjerenja i usporedni prozor. Za ovu aktivnost nema prihvaćenih usporedbi.</p>
 {/if}
 <div class="context">
  <div>San <b>{sleep==null?'—':hoursMinutes(sleep)}</b>
   {#if context?.sleepSeconds?.delta!=null}<small>{difference('sleepSeconds',context.sleepSeconds)}</small>{/if}
  </div>
  <div>Prethodno opterećenje <b>{fmt(load)}</b>
   {#if context?.load?.delta!=null}<small>{difference('load',context.load)}</small>{/if}
   {#if !covered}<small>Arhiva nije potpuna</small>{/if}
  </div>
 </div>
 <p class="limit">{carbs?.delta!=null || energy?.delta!=null?'Jedna usporedba ne dokazuje utjecaj prehrane. U povijesti provjeri ponavlja li se razlika uz sličan san i opterećenje.':'Iz dostupnih zapisa ne može se procijeniti uloga prehrane.'}</p>
</aside>
<style>
 aside{border-inline-start:3px solid var(--mint);background:var(--surface-hi);border-radius:.7rem;padding:.9rem 1rem;margin:.8rem 0}
 h4,p{margin:0}h4{font-size:1.04rem}p{margin-top:.45rem}
 .context{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,13rem),1fr));gap:.5rem;border-top:1px solid var(--line);margin:.7rem 0 0;padding-top:.7rem}
 small,.limit{display:block;color:var(--muted);font-size:var(--text-detail)}
</style>
