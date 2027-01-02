<script module lang="ts">
 type Comparison={averageDelta:string|null;days:number;windowDays:number};
 export type DiaryCompletionSummary={
   date:string;streak:number;supplementsTaken?:number;supplementShortages?:number;
   week:{date:string;state:'complete'|'incomplete'|'upcoming'}[];
   calories:Comparison;weeklyCalories?:Comparison;
 };
</script>

<script lang="ts">
 import {onMount} from 'svelte';
 import {dailyGap} from '../lib/energyWeek';
 import {fmt} from '../lib/nutritionApi';

 let {summary,onclose}:{summary:DiaryCompletionSummary;onclose:()=>void}=$props();
 let dialog:HTMLDialogElement;
 const weekdays=['Pon','Uto','Sri','Čet','Pet','Sub','Ned'];
 const labels={complete:'potvrđen',incomplete:'nije potvrđen',upcoming:'nakon odabranog datuma'};
 const periods=$derived(summary.weeklyCalories?[summary.weeklyCalories,summary.calories]:[summary.calories]);
 onMount(()=>dialog.showModal());
</script>

<dialog class="panel nutrition-dialog diary-completion" bind:this={dialog} {onclose} aria-labelledby="diary-completion-title">
 <h3 id="diary-completion-title">Dnevnik je potpun</h3>
 {#if summary.supplementsTaken}
   <p>Dodaci prehrani · označeno kao „Uzeto” · {summary.supplementsTaken}</p>
   {#if summary.supplementShortages}
     <p class="quiet">Nedovoljna zaliha za dio doza. Provjeri stanje u Zalihama.</p>
   {/if}
 {/if}
 <p class="streak"><strong>{fmt(summary.streak,0)}</strong> {summary.streak===1?'dan':'dana'} zaredom</p>
 <ol aria-label="Potvrđeni dani u tjednu">
   {#each summary.week as day,index (day.date)}
     <li aria-label={weekdays[index]+', '+labels[day.state]} aria-current={day.date===summary.date?'date':undefined}>
       <span>{weekdays[index]}</span>
       <span aria-hidden="true" class:complete={day.state==='complete'}>{day.state==='complete'?'✓':'–'}</span>
     </li>
   {/each}
 </ol>
 <h4>Unos prema osobnom cilju</h4>
 {#each periods as period}
   <div class="period">
     <span>Zadnjih {period.windowDays} dana</span>
     <strong>{dailyGap(period.averageDelta===null?null:Number(period.averageDelta),'budget')}</strong>
     <small>{period.days} od {period.windowDays} dana za usporedbu</small>
   </div>
 {/each}
 <p class="quiet">Uključeni su potvrđeni dani s poznatim unosom i ciljem.</p>
 <button type="button" class="btn nutrition-primary" onclick={()=>dialog.close()}>Gotovo</button>
</dialog>

<style>
 .diary-completion {width:min(440px,calc(100% - 24px))}
 .streak {display:flex;align-items:baseline;gap:.45rem;margin:.5rem 0}
 .streak strong {font-size:clamp(var(--studio-figure),8vw,var(--studio-score));color:var(--cyan)}
 ol {display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:.15rem;list-style:none;padding:.75rem 0;border-block:1px solid var(--line);margin:.5rem 0}
 li {display:grid;justify-items:center;gap:.2rem;font-size:var(--nutrition-text-detail,var(--text-detail))}
 li[aria-current] {font-weight:650}
 li span:last-child {color:var(--muted)}
 li span.complete:last-child {color:var(--mint);font-weight:650}
 .period{display:grid;gap:2px;margin:.65rem 0;font-variant-numeric:tabular-nums}
 .period span,.period small,.quiet{font-size:var(--nutrition-text-detail,var(--text-detail));color:var(--muted)}
 .period:first-of-type span{color:var(--cyan)}
 .btn {min-height:var(--nutrition-touch,44px)}
</style>
