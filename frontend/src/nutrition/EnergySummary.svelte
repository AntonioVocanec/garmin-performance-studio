<script lang="ts">
 import EnergyDonut from './EnergyDonut.svelte';
 import {display,energySummary,percentage,percent,type Mode} from '../lib/energyBalance';
 import {fmt,type Diary,type Energy} from '../lib/nutritionApi';

 let {mode=$bindable(),diary,energy,pending}:{mode:Mode;diary:Diary;energy:Energy|null;pending:boolean}=$props();

 let dialog:HTMLDialogElement;
 $effect(()=>{
   const date=diary.date;
   return ()=>{if(date && dialog?.open)dialog.close()};
 });
 let selection=$state({ring:0,segment:-1});
 const summary=$derived(energySummary(diary,energy,mode));
 const selected=$derived(summary.rings[selection.ring]);
 const scale=$derived(selected.slices.reduce((sum,row)=>sum+(row.kcal??0),0));
 const modes=[['target','Prehrambeni cilj'],['balance','Energetska bilanca']] as const;

 function open(ring:number,segment:number){
   selection={ring,segment};
   dialog.showModal();
 }
</script>

<div class="energy-center">
 <div role="group" aria-label="Prikaz energije" class="mode">
   {#each modes as [key,label]}
     <button type="button" aria-pressed={mode===key} onclick={()=>mode=key}>{label}</button>
   {/each}
 </div>
 <div class="rings">
   {#each summary.rings as ring,i}
     <EnergyDonut {ring} open={segment=>open(i,segment)}/>
   {/each}
 </div>
 <div class="result" aria-live="polite">
   <strong>{summary.status}</strong>
   {#if summary.percent!==null}<span>{percentage(summary.percent)} {mode==='target'?'cilja':'potrošnje'}</span>{/if}
 </div>
 <div class="context">
   {#if pending}Učitavam Garminove podatke…
   {:else if mode==='balance'}
     <span>{summary.spent.total===null?'Potrošnja nije dostupna':summary.rings[1].source}</span>
     {#if summary.spent.estimate!==null}<span>Procjena za cijeli dan ≈ {fmt(summary.spent.estimate)} kcal</span>{/if}
   {:else if summary.spent.active!==null}<span>Aktivno · {fmt(summary.spent.active)} kcal</span>{/if}
   {#if !diary.complete}<span>Dnevnik je nepotpun</span>{/if}
 </div>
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
 .mode {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px;padding:3px;margin:0 auto 1rem;
   max-width:26rem;background:var(--bg);border-radius:12px}
 .mode button {min-height:44px;background:transparent;color:var(--muted);border:1px solid transparent;
   padding:.25rem;font:inherit;font-size:var(--text-detail);line-height:1.2;cursor:pointer;border-radius:9px}
 .mode button[aria-pressed=true] {border-color:var(--line);color:var(--cyan);background:var(--surface);font-weight:650;box-shadow:inset 0 -2px var(--cyan)}
 .rings {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:clamp(.25rem,2cqi,1.25rem)}
 .result,.context {display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:.1rem .7rem;
    color:var(--muted);font-size:var(--text-detail);text-align:center;line-height:1.45}
 .result {margin-top:.85rem}
 .result strong {color:var(--text);font-weight:650}
 .context {min-height:1.35rem;font-size:var(--text-caption);margin-top:.25rem}
 dialog {width:min(30rem,calc(100% - 2rem));font-variant-numeric:tabular-nums}
 header,.segment {display:flex;align-items:center;justify-content:space-between;gap:.4rem;flex-wrap:wrap}
 .total {font-size:1.8rem;font-weight:700}
 .segment {padding:.7rem .3rem;border-bottom:1px solid var(--line);font-size:var(--text-detail)}
 .chosen {background:color-mix(in srgb,var(--cyan) 10%,transparent)}
 i {display:inline-block;margin-right:.45rem;width:.6rem;height:.6rem;border-radius:50%}
 p {color:var(--muted);font-size:var(--text-detail);margin:.65rem 0}
 @container (max-width:22rem) {.mode button,.result {font-size:.82rem}.mode {margin-bottom:.75rem}}
</style>
