<script module lang="ts">
 export type DiaryCompletionSummary={
   date:string;streak:number;supplementsTaken?:number;supplementShortages?:number;
   week:{date:string;state:'complete'|'incomplete'|'upcoming'}[];
   calories:{averageDelta:string|null;days:number;windowDays:number};
 };
</script>

<script lang="ts">
 import {onMount} from 'svelte';
 import {fmt} from '../lib/nutritionApi';

 let {summary,onclose}:{summary:DiaryCompletionSummary;onclose:()=>void}=$props();
 let dialog:HTMLDialogElement;
 const weekdays=['Pon','Uto','Sri','Čet','Pet','Sub','Ned'];
 const labels={complete:'potvrđen',incomplete:'nije potvrđen',upcoming:'nakon odabranog datuma'};
 const difference=$derived(summary.calories.averageDelta===null?null:Math.round(Number(summary.calories.averageDelta)));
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
 <p>Kalorijski cilj · zadnjih {summary.calories.windowDays} dana</p>
 {#if difference===null}
   <p class="quiet">Prosjek još nije dostupan.</p>
 {:else}
   <p>{difference===0?'U prosjeku si bio na cilju.':'Prosječno '+fmt(Math.abs(difference),0)+' kcal dnevno '+(difference>0?'iznad cilja.':'ispod cilja.')}</p>
   <p class="quiet">Izračun iz {summary.calories.days} od {summary.calories.windowDays} dana.</p>
 {/if}
 <button type="button" class="btn nutrition-primary" onclick={()=>dialog.close()}>Gotovo</button>
</dialog>

<style>
 .diary-completion {width:min(440px,calc(100% - 24px))}
 .streak {display:flex;align-items:baseline;gap:.45rem;margin:.5rem 0}
 .streak strong {font-size:clamp(2rem,8vw,3rem);color:var(--cyan)}
 ol {display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:.15rem;list-style:none;padding:.75rem 0;border-block:1px solid var(--line);margin:.5rem 0}
 li {display:grid;justify-items:center;gap:.2rem;font-size:var(--text-detail)}
 li[aria-current] {font-weight:750}
 li span:last-child {color:var(--muted)}
 li span.complete:last-child {color:var(--mint);font-weight:750}
 .btn {min-height:44px}
</style>
