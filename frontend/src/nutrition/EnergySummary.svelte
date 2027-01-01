<script lang="ts">
 import EnergyDonut from './EnergyDonut.svelte';
 import {amount,display,energySummary,percentage,percent} from '../lib/energyBalance';
 import {fmt,type Diary,type Energy} from '../lib/nutritionApi';

 let {diary,energy,pending}:{diary:Diary;energy:Energy|null;pending:boolean}=$props();

 let dialog:HTMLDialogElement;
 $effect(()=>{
   const date=diary.date;
   return ()=>{if(date && dialog?.open)dialog.close()};
 });
 let selection=$state({ring:0,segment:-1});
 const summary=$derived(energySummary(diary,energy,'target'));
 // A recorded zero is valid, while missing kcal makes the exact daily intake unknown.
 const missingEnergy=$derived(diary.entries.filter(entry=>!entry.plan && amount(entry.nutrients.kcal)===null));
 const selected=$derived(summary.rings[selection.ring]);
 const scale=$derived(selected.slices.reduce((sum,row)=>sum+(row.kcal??0),0));

 function open(ring:number,segment:number){
   selection={ring,segment};
   dialog.showModal();
 }
</script>

<div class="energy-center">
 <div class="rings">
   {#each summary.rings as ring,i}
     <EnergyDonut {ring} open={segment=>open(i,segment)}/>
   {/each}
 </div>
 {#if summary.maintenance}
   <div class="maintenance" aria-live="polite" aria-atomic="true">
     <span>{summary.maintenance.label}</span>
     <b>{summary.maintenance.value==null?'—':display(summary.maintenance.value)+' kcal'}</b>
   </div>
 {/if}
 <div class="result" aria-live="polite">
   <strong>{summary.status}</strong>
   {#if summary.percent!==null}<span>{percentage(summary.percent)} cilja</span>{/if}
 </div>
 <div class="context">
   {#if pending}Učitavam Garminove podatke…
   {:else if summary.spent.active!==null}<span>Aktivno · {fmt(summary.spent.active)} kcal</span>{/if}
   {#if !pending && energy?.awaitingConfirmation}
     <span role="status">Privremena potrošnja{summary.spent.total!==null?' · '+fmt(summary.spent.total)+' kcal':''}. Čeka se potvrda Garmina.</span>
   {:else if !pending && energy && !energy.provisional && summary.spent.total!==null}
     <span>Ukupna potrošnja · {fmt(summary.spent.total)} kcal</span>
   {/if}
   {#if !diary.complete}<span>Dnevnik je nepotpun</span>{/if}
   {#if diary.calorieGoalProvisional && amount(diary.targets.calories)!==null && !energy?.awaitingConfirmation}<span>Privremeni cilj i razlika – čeka se Garminova potvrda.</span>{/if}
 </div>
 {#if missingEnergy.length}
   <div class="energy-warning" role="status" aria-label="Nedostaju kalorije">
     <strong>Nedostaju kalorije za:</strong>
     <ul>
       {#each missingEnergy as entry (entry.id)}
         {@const kind=entry.nutrients.sourceKind}
         <li>{kind==='recipe'||kind==='portion'?'Recept':kind==='food'?'Namirnica':'Unos'}: {entry.name}</li>
       {/each}
     </ul>
     <span>Ispravi deklaraciju ili recept pa ponovno unesi stavke. Stari unosi ne mijenjaju se automatski.</span>
   </div>
 {/if}
 <dialog class="panel nutrition-dialog" bind:this={dialog} aria-label="Detalji energije">
   <header><h3>{selected.title}</h3><button class="btn" type="button" onclick={()=>dialog.close()}>Zatvori</button></header>
   <div class="total">{display(selected.value,selected.signed)} kcal</div>
   <p>{selected.source} · {diary.date}</p>
   {#each selected.slices as row,i}
     <div class="segment" class:chosen={selection.segment===i}>
       <span><i style:background={'var(--'+row.color+')'}></i>{row.name}{row.grams!=null?' · '+fmt(row.grams,1)+' g':''}</span>
       <b>{row.kcal===null?'Nema podatka':fmt(row.kcal,1)+' kcal'}{scale && row.kcal!==null?' · '+percentage(percent(row.kcal,scale)):''}</b>
     </div>
   {/each}
   {#if selected.reference}<p>{selected.reference}</p>{/if}
   <p>{selected.note}</p>
 </dialog>
</div>

<style>
 .energy-center {grid-column:1/-1;min-width:0;container-type:inline-size;font-variant-numeric:tabular-nums}
 .rings {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:clamp(.25rem,2cqi,1.25rem)}
 .result,.context {display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:.1rem .7rem;
    color:var(--muted);font-size:var(--nutrition-text-detail,var(--text-detail));text-align:center;line-height:1.45}
 .maintenance {display:flex;align-items:baseline;justify-content:space-between;gap:.45rem;flex-wrap:wrap;
    margin-top:.8rem;padding:.6rem 0;border-block:1px solid var(--line);font-size:.92rem;color:var(--muted)}
 .maintenance b {font-weight:600;color:var(--text);font-size:1rem}
 .result {margin-top:.85rem}
 .maintenance + .result {margin-top:.5rem}
 @container (min-width:30rem) {.maintenance {justify-content:center;gap:.75rem}}
 .result strong {color:var(--text);font-weight:650}
 .context {min-height:1.35rem;font-size:var(--text-caption);margin-top:.25rem}
 .energy-warning {margin-top:.7rem;padding:.65rem .8rem;border:1px solid color-mix(in srgb,var(--amber) 55%,var(--line));
    border-radius:.6rem;font-size:var(--nutrition-text-detail,var(--text-detail));line-height:1.45;overflow-wrap:anywhere;}
 .energy-warning strong {color:var(--amber);font-weight:650}
 .energy-warning ul {margin:.3rem 0;padding-inline-start:1.2rem;color:var(--text)}
 .energy-warning span {color:var(--muted)}
 dialog {width:min(30rem,calc(100% - 2rem));font-variant-numeric:tabular-nums}
 header,.segment {display:flex;align-items:center;justify-content:space-between;gap:.4rem;flex-wrap:wrap}
 .total {font-size:1.8rem;font-weight:650}
 .segment {padding:.7rem .3rem;border-bottom:1px solid var(--line);font-size:var(--nutrition-text-detail,var(--text-detail))}
 .chosen {background:color-mix(in srgb,var(--cyan) 10%,transparent)}
 i {display:inline-block;margin-right:.45rem;width:.6rem;height:.6rem;border-radius:50%}
 p {color:var(--muted);font-size:var(--nutrition-text-detail,var(--text-detail));margin:.65rem 0}
 @container (max-width:22rem) {.result {font-size:.82rem}}
</style>
