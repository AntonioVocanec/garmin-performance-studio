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
 {#if summary.goalBasis}
   <dl class="basis" aria-label="Osnova dnevnog cilja" aria-describedby="energy-rest-source">
     <div><dt>Mirovanje</dt><dd>{fmt(summary.goalBasis.rest)} <span>kcal</span></dd></div>
     <div><dt>Aktivno</dt><dd>{fmt(summary.goalBasis.active)} <span>kcal</span></dd></div>
     <div><dt>Održavanje</dt><dd>{fmt(summary.goalBasis.total)} <span>kcal</span></dd></div>
   </dl>
 {/if}
 <div class="rings" class:adjusted={!!summary.maintenance}>
   {#each summary.rings as ring,i (i)}
     <EnergyDonut {ring} maintenance={i===2?summary.maintenance:null} open={segment=>open(i,segment)}/>
   {/each}
 </div>
 <div class="result" aria-live="polite">
   <strong>{summary.status}</strong>
   {#if summary.percent!==null}<span>{percentage(summary.percent)} cilja</span>{/if}
 </div>
 <div class="context">
   {#if summary.goalBasis}<span id="energy-rest-source">{diary.goalParts?.daysUsed===1?'Mirovanje od prethodnog dana.':'Mirovanje prema osnovi cilja.'}</span>{/if}
   {#if pending}Učitavam Garminove podatke…
   {:else if summary.goalBasis && summary.spent.active!==null && summary.spent.active!==summary.goalBasis.active}
     <span>Garmin sada · Aktivno · {fmt(summary.spent.active)} kcal</span>
   {:else if !summary.goalBasis}
     {#if summary.spent.rest!==null}<span>Mirovanje · {fmt(summary.spent.rest)} kcal{energy?.provisional?' dosad':''}</span>{/if}
     {#if summary.spent.active!==null}<span>Aktivno · {fmt(summary.spent.active)} kcal</span>{/if}
   {/if}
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
   {#each selected.slices as row,i (row.name)}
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
 .basis {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:clamp(.25rem,2cqi,1.25rem);
   margin:0 0 .85rem;padding:.65rem 0;border-block:1px solid var(--line);text-align:center;line-height:1.35}
 .basis div {position:relative;min-width:0}
 .basis dt,.basis span {color:var(--muted);font-size:clamp(.75rem,3.8cqi,var(--studio-caption));font-weight:500}
 .basis dd {margin:.12rem 0 0;color:var(--text);font-size:clamp(.9rem,4.7cqi,1.15rem);font-weight:650}
 .basis div + div::before {content:'+';position:absolute;inset:auto auto 0 0;transform:translateX(calc(-50% - clamp(.125rem,1cqi,.625rem)));
    color:var(--muted);font-size:clamp(.85rem,4.6cqi,1.1rem)}
 .basis div:last-child::before {content:'='}
 .rings {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:clamp(.25rem,2cqi,1.25rem)}
 .result,.context {display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:.1rem .7rem;
    color:var(--muted);font-size:var(--nutrition-text-detail,var(--text-detail));text-align:center;line-height:1.45}
 @container (max-width:22rem) {
   .rings.adjusted {grid-template-columns:repeat(2,minmax(0,1fr)) min(43%,7rem)}
 }
 .result {margin-top:.85rem}
 .result strong {color:var(--text);font-weight:650}
 .context {min-height:1.35rem;font-size:var(--text-caption);margin-top:.25rem}
 .energy-warning {margin-top:.7rem;padding:.65rem .8rem;border:1px solid color-mix(in srgb,var(--amber) 55%,var(--line));
    border-radius:.6rem;font-size:var(--nutrition-text-detail,var(--text-detail));line-height:1.45;overflow-wrap:anywhere;}
 .energy-warning strong {color:var(--amber);font-weight:650}
 .energy-warning ul {margin:.3rem 0;padding-inline-start:1.2rem;color:var(--text)}
 .energy-warning span {color:var(--muted)}
 dialog {width:min(30rem,calc(100% - 2rem));font-variant-numeric:tabular-nums}
 header,.segment {display:flex;align-items:center;justify-content:space-between;gap:.4rem;flex-wrap:wrap}
 .total {font-size:var(--studio-emphasis);font-weight:650}
 .segment {padding:.7rem .3rem;border-bottom:1px solid var(--line);font-size:var(--nutrition-text-detail,var(--text-detail))}
 .chosen {background:color-mix(in srgb,var(--cyan) 10%,transparent)}
 i {display:inline-block;margin-right:.45rem;width:.6rem;height:.6rem;border-radius:50%}
 p {color:var(--muted);font-size:var(--nutrition-text-detail,var(--text-detail));margin:.65rem 0}
 @container (max-width:22rem) {.result {font-size:.82rem}}
</style>
