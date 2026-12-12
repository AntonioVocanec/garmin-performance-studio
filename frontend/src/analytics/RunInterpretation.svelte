<script lang="ts">
 import {hoursMinutes,numberText as fmt} from '../lib/analyticsApi';
 type Delta={delta:number|null;availableDays:number;referenceDays:number;reason?:string|null;basis?:string;estimatedDays:number};
 type Context={delta:number|null;knownDates:number;totalDates:number};
 type Group={metric:string;delta:number|null;mad:number|null;threshold:number;notable:boolean;distinctDates:number;
  contextComparison?:Record<'load'|'sleepSeconds',Context>};
 let {showComparisons,verdict,primary,groups,comparisonMetric,carbs,energy,estimated,sleep,load,covered}:{
   showComparisons:()=>void;verdict?:string;primary?:Group;groups:Group[];comparisonMetric?:string;carbs?:Delta;energy?:Delta;estimated:boolean;
   sleep:number|null;load:number|null;covered:boolean;
 }=$props();
 const titles:Record<string,string>={
   unavailable:'Nema dovoljno podataka za usporedbu',similar:'Izvedba približno jednaka referenci',
   mixed:'Mješovit rezultat',both_lower:'Brži tempo i niži puls',both_higher:'Sporiji tempo i viši puls',
   inconclusive:'Razliku još nije moguće pouzdano izdvojiti'
 };
 const lower=$derived((primary?.delta??0)<0);
 const sparse=$derived(primary && groups.every(g=>g.delta===null || g.distinctDates<3));
 const headline=$derived(sparse?'Premalo sličnih trčanja za zaključak':verdict==='pace'?(lower?'Osjetno brži tempo':'Osjetno sporiji tempo'):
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
  {#if sparse}
   <p>Za isticanje razlike trebaju tri različita datuma po pokazatelju.
    {#each groups as group}
     {#if group.delta!=null}
      {' '}{group.metric==='paceSecondsPerKm'?'Za tempo':'Za puls'} {group.distinctDates===2?'nedostaje još jedan datum.':'nedostaju još dva datuma.'}
     {/if}
    {/each}
   </p>
  {:else if verdict==='similar'}
   <p>Dostupne razlike su ispod praga za isticanje. {groups.some(g=>g.delta===null)?'Usporediv je samo jedan pokazatelj.':''}</p>
  {:else if verdict==='inconclusive'}
   <p>Za isticanje trebaju najmanje tri referentna datuma i razlika veća od tipičnog odstupanja.</p>
  {:else if verdict==='mixed'}
   <p>Tempo i puls promijenili su se u suprotnim smjerovima.</p>
  {/if}
  <p>
   {#if carbs?.delta!=null || energy?.delta!=null}
    Dan prije treninga u odnosu na medijan prije sličnih trčanja
    ({comparisonMetric==='paceSecondsPerKm'?'sličan puls':'sličan tempo'}) ·
    {#if carbs?.delta!=null}<b>{intake(carbs,'g')} ugljikohidrata</b> {carbs.basis==='recorded'?'prema zapisima':'po EU definiciji'}{/if}{#if carbs?.delta!=null && energy?.delta!=null}{' i '}{/if}{#if energy?.delta!=null}<b>{energy.delta===0?'jednak unos energije':intake(energy,'kcal')}</b>{/if}.
    {#if (carbs?.delta!=null && carbs.availableDays<3) || (energy?.delta!=null && energy.availableDays<3)}
     Za barem jedan pokazatelj imamo manje od tri dnevnika.
    {/if}
    {#if estimated || carbs?.estimatedDays || energy?.estimatedDays}Uključene su procjene.{/if}
   {:else if carbs?.reason==='no_usable_reference_diaries'}
    {#if !carbs.referenceDays}Nema zasebnog dnevnika za usporedbu s ranijim trčanjima.{:else}Nema potpunih potvrđenih zapisa za dane prije sličnih trčanja.{/if}
   {:else}
    Nema dovoljno podataka za usporedbu unosa.
   {/if}
  </p>
 {:else}
  <p>U odabranom razdoblju nema usporedivih mjerenja tempa i pulsa za ovu aktivnost.</p>
 {/if}
 {#if context && primary && primary.metric!==comparisonMetric}
  <p class="limit">San i opterećenje uspoređeni su s trčanjima uz {primary.metric==='paceSecondsPerKm'?'sličan puls':'sličan tempo'}.</p>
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
 <p class="limit">{carbs?.delta!=null || energy?.delta!=null?'Jedna usporedba ne dokazuje utjecaj prehrane.':'Iz dostupnih zapisa ne može se procijeniti uloga prehrane.'}</p>
 <button class="btn" onclick={showComparisons}>Provjeri ponavlja li se razlika</button>
</aside>
<style>
 aside{border-inline-start:3px solid var(--mint);background:var(--surface-hi);border-radius:.7rem;padding:.9rem 1rem;margin:.8rem 0}
 button{margin-top:.65rem;min-height:44px;white-space:normal}
 h4,p{margin:0}h4{font-size:1.04rem}p{margin-top:.45rem}
 .context{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,13rem),1fr));gap:.5rem;border-top:1px solid var(--line);margin:.7rem 0 0;padding-top:.7rem}
 small,.limit{display:block;color:var(--muted);font-size:var(--text-detail)}
</style>
