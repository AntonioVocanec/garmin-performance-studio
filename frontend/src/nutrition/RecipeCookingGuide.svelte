<script lang="ts">
 import {tick} from 'svelte';
 import {fmt,recipeIngredientName,type Recipe} from '../lib/nutritionApi';

 let {recipe}:{recipe:Recipe}=$props();
 let dialog=$state<HTMLDialogElement>(), launch=$state<HTMLButtonElement>(), heading=$state<HTMLHeadingElement>();
 let step=$state(0);
 let completed=$state<number[]>([]);
 const steps=$derived(recipe.steps);
 const ingredients=$derived(recipe.cookingIngredients??[]);
 const done=$derived(step===steps.length);
 const normalized=(value:string)=>value.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'');
 const visibleIngredients=$derived.by(()=>{
   const references=recipe.stepIngredients?.[step];
   if(references?.length)return references.map(index=>ingredients[index-1]).filter(Boolean);
   const instruction=normalized(steps[step]??'');
   return ingredients.filter(item=>[item.nameHr,item.nameEn,item.name].some(name=>name&&instruction.includes(normalized(name))));
 });
 async function focusStep(){await tick();if(dialog?.open)heading?.focus()}
 function start(){step=0;completed=[];dialog?.showModal();void focusStep()}
 function advance(){
   if(done)return;
   if(!completed.includes(step))completed=[...completed,step];
   step++;
   void focusStep();
 }
 function back(){if(step>0)step--;void focusStep()}
</script>

{#if steps.length}
 <button bind:this={launch} class="btn nutrition-primary" type="button" aria-haspopup="dialog" onclick={start}>Pokreni kuhanje</button>
 <dialog bind:this={dialog} class="panel nutrition-dialog cooking-dialog" aria-label={'Vodič za kuhanje · '+recipe.name} onclose={()=>launch?.focus()}>
   <header>
     <p class="quiet">{recipe.name}</p>
     <button class="btn" type="button" onclick={()=>dialog?.close()}>Zatvori</button>
   </header>
   <progress value={completed.length} max={steps.length} aria-label="Dovršeni koraci"></progress>
   {#if done}
     <h3 bind:this={heading} tabindex="-1">Priprema je gotova</h3>
     <p>Označio si svih {steps.length} koraka.</p>
     <button class="btn nutrition-primary" type="button" onclick={()=>dialog?.close()}>Gotovo</button>
   {:else}
     <h3 bind:this={heading} tabindex="-1">Korak {step+1} od {steps.length}</h3>
     <p class="instruction">{steps[step]}</p>
     {#if visibleIngredients.length}
       <h4>Količine sastojaka za cijeli recept</h4>
       <ul>{#each visibleIngredients as item}
         <li>{recipeIngredientName(item.nameEn,item.nameHr)||item.name} · {fmt(item.quantity,3)} {item.unit==='piece'?'kom':item.unit}{item.optional?' · opcionalno':''}</li>
       {/each}</ul>
     {:else if ingredients.length}
       <details><summary>Količine za cijeli recept</summary>
         <ul>{#each ingredients as item}
           <li>{recipeIngredientName(item.nameEn,item.nameHr)||item.name} · {fmt(item.quantity,3)} {item.unit==='piece'?'kom':item.unit}</li>
         {/each}</ul>
       </details>
     {/if}
     <footer>
       {#if step>0}<button class="btn" type="button" onclick={back}>Prethodni</button>{/if}
       <button class="btn nutrition-primary" type="button" onclick={advance}><span aria-hidden="true">✓</span> {step+1===steps.length?'Završi pripremu':'Dovrši korak i nastavi'}</button>
     </footer>
   {/if}
 </dialog>
{/if}

<style>
 .cooking-dialog {width:min(46rem,calc(100% - 1.5rem));max-height:calc(100dvh - 2rem);background:var(--surface);color:var(--text);overflow:auto}
 .cooking-dialog header,.cooking-dialog footer {display:flex;align-items:center;justify-content:space-between;gap:.65rem;flex-wrap:wrap}
 .cooking-dialog footer {margin-top:1rem}
 .cooking-dialog progress {display:block;width:100%;margin:.75rem 0;accent-color:var(--cyan)}
 .instruction {font-size:clamp(1rem,3vw,1.3rem);line-height:1.55;white-space:pre-wrap;overflow-wrap:anywhere}
</style>
