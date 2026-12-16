<script lang="ts">
 import {numberText as fmt} from '../lib/analyticsApi';
 import {dateText,type N} from '../lib/runPerformance';
 import {type Stage,type Economy,difference,pulseTiming} from '../lib/runEconomy';
 import {useNotes} from '../lib/runNotes.svelte';
 import RunReturn from './RunReturn.svelte';
 type Side={sensor:{status?:string};day:string;pulse:N;temperature?:N;longHours?:N;longAbsent?:boolean;previousLoad?:N;food:{carbs:N}[]};
 let {first,second,steps,economy}:{first:Side;second:Side;steps:Stage[];economy:Economy}=$props();
 const notes=useNotes();
 const labels={pace:'Sličan tempo',power:'+ snaga',ascent:'+ uspon',head:'+ vjetar u prsa ili u leđa'};
 const total=$derived(first.pulse==null||second.pulse==null?null:first.pulse-second.pulse);
 const last=$derived(steps.find(r=>r.key==='head'));
 const suspect=$derived([first,second].some(side=>side.sensor.status!=='ok'));
 const ok=$derived(!suspect&&steps[0]?.n>=3&&total!=null);
 const timing=$derived(suspect?'':pulseTiming(economy));
 const finding=$derived(suspect?'Provjeri pouzdanost zapisa pulsa na oba trčanja.':
    last?.delta!=null?'Uz sličan tempo, snagu, uspon i vjetar razlika je '+difference('pulse',last.delta)+' (medijan na '+last.n+' km).':
    'Uz sličan tempo, snagu, uspon i vjetar imamo '+(last?.n??0)+' km. Trebaju barem tri.');
 $effect(()=>{
  const direction=total==null?'':Math.abs(total)<.05?'jednak':fmt(Math.abs(total))+' bpm '+(total<0?'niži':'viši');
  notes.duel=(ok?'Na odabranom trčanju prosječni puls bio je '+direction+' u usporedbi s trčanjem B ('+dateText(second.day)+'). ':'')+finding+(timing?' '+timing:'')+' Uzrok nije utvrđen.';
  return ()=>{notes.duel=''};
 });
 const amount=(v:N|undefined,u='')=>v==null?'—':fmt(v)+u;
 const recovery=(side:Side)=>side.longAbsent?'Bez dužine u 96 h':amount(side.longHours,' h');
 const context=$derived([
   ['Temperatura',amount(first.temperature,' °C'),amount(second.temperature,' °C')],
   ['Od starta dužine',recovery(first),recovery(second)],
   ['Opterećenje dan prije',amount(first.previousLoad),amount(second.previousLoad)],
   ['UH dan prije',amount(first.food.at(-1)?.carbs,' g'),amount(second.food.at(-1)?.carbs,' g')]
 ]);
</script>
<section class="difference" aria-label="Provjera razlike pulsa">
 <h4>Kolika je razlika pod sličnim uvjetima?</h4>
 {#if ok}<div class="step"><span>Prosjek cijelih trčanja · A − B</span><strong>{difference('pulse',total)}</strong></div>{/if}
 {#if timing}<p class="timing">{timing}</p>{/if}
 <p>{finding}</p>
 <details>
  <summary>Provjeri uvjete po kilometrima</summary>
  <small>Na svakom koraku zadržavamo samo kilometre koji zadovoljavaju i prethodne uvjete. Prikazan je medijan razlika pulsa A − B. Minus znači niži puls na odabranom trčanju A.</small>
  {#each steps as step}
   <div class="step">
    <span>{labels[step.key]} · {step.n} km</span><b>{difference('pulse',step.delta)}</b>
    {#if step.excluded||step.missing}
      <small>Izvan granice · {step.excluded} km. Bez mjerenja · {step.missing} km.</small>
    {/if}
   </div>
  {/each}
  <small>Dopuštamo razliku do 6 s/km u tempu, 5 % prosjeka para u snazi, 3 m u usponu i 3 km/h u vjetru u prsa ili u leđa. Uspoređujemo isti redni kilometar. Trasa može biti različita.</small>
  <h5>Što se još razlikovalo?</h5>
  <table>
   <thead><tr><th>Okolnosti</th><th>A</th><th>B</th></tr></thead>
   <tbody>{#each context as [label,a,b]}<tr><th scope="row">{label}</th><td>{a}</td><td>{b}</td></tr>{/each}</tbody>
  </table>
  <small>Crtica označava nedostatak podataka. Skup uspoređenih kilometara mijenja se. Iz promjene medijana ne možemo izračunati koliko je otkucaja uzrokovao pojedini čimbenik.</small>
 </details>
 <RunReturn/>
</section>
<style>
 .difference{min-width:0;margin:.8rem 0;padding:.75rem;background:var(--surface-hi);border-radius:.7rem;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
 h4,h5{font-size:1rem;margin:.5rem 0}p{margin:.45rem 0}
 .step{display:flex;flex-wrap:wrap;gap:.2rem .6rem;justify-content:space-between;border-top:1px solid var(--line);padding:.5rem 0}
 strong,summary{color:var(--cyan)}summary{cursor:pointer;min-height:44px;padding:.7rem 0}
 small{display:block;color:var(--muted);flex-basis:100%}
 table{width:100%;min-width:0;table-layout:fixed;font-size:.86rem;text-align:right;border-collapse:collapse}
 th,td{white-space:normal;padding:.5rem .1rem;border-bottom:1px solid var(--line);text-align:right}
 th:first-child{text-align:left;width:42%;text-transform:none;letter-spacing:normal}
</style>
