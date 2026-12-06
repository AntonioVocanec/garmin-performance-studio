<script lang="ts">
 import RecipeProgress from './RecipeProgress.svelte';
 import { onDestroy } from 'svelte';
 import { fmt, nutritionApi, type AiSubstitutionOption, type AiSubstitutionRecipe } from '../lib/nutritionApi';

 let {draftId,recipe,onapply,disabled=false}:{
   draftId:string;
   recipe:AiSubstitutionRecipe;
   onapply:(index:number,option:AiSubstitutionOption)=>void;
   disabled?:boolean;
 }=$props();

 let ingredientIndex=$state<number|undefined>();
 let notes=$state(''),searched=$state(false);
 const ingredient=$derived(ingredientIndex===undefined?undefined:recipe.ingredients[ingredientIndex]);
 const content=$derived(JSON.stringify({
   name:recipe.name,portions:recipe.portions,method:recipe.method,tags:recipe.tags,steps:recipe.steps,
   ingredients:recipe.ingredients.map(({name,searchName,quantity,unit,state,foodId})=>({name,searchName,quantity,unit,state,foodId})),
 }));
 let dialog=$state<HTMLDialogElement>();
 let open=$state(false),loading=$state(false),error=$state(''),snapshot=$state('');
 let options=$state<AiSubstitutionOption[]>([]);
 let request:AbortController|undefined;
 onDestroy(()=>request?.abort());

 $effect(()=>{
   if(open&&snapshot!==content){
     request?.abort();
     dialog?.close();
   }
 });

 function show(){
   if(disabled||!recipe.ingredients.length)return;
   ingredientIndex=undefined;
   notes='';
   error='';
   options=[];
   searched=false;
   snapshot=content;
   open=true;
   dialog?.showModal();
 }
 async function search(event:SubmitEvent){
   event.preventDefault();
   event.stopPropagation();
   if(ingredientIndex===undefined||!ingredient||loading||snapshot!==content)return;
   request?.abort();
   const controller=new AbortController();
   request=controller;
   options=[];
   error='';
   loading=true;
   searched=true;
   try{
     const result=await nutritionApi<{options:AiSubstitutionOption[]}>(`/ai/drafts/${encodeURIComponent(draftId)}/substitutions`,'POST',
       {confirmation:true,ingredientIndex,notes:notes.trim(),recipe:JSON.parse(snapshot)},controller.signal);
     if(!controller.signal.aborted)options=result.options;
   }catch(problem){
     if(!controller.signal.aborted)error=problem instanceof Error?problem.message:'AI zamjena trenutačno nije dostupna.';
   }finally{
     if(!controller.signal.aborted)loading=false;
   }
 }
 function close(){
   if(dialog?.open)return;
   request?.abort();
   loading=false;
   open=false;
 }
 function apply(option:AiSubstitutionOption){
   if(!option.applicable||disabled||ingredientIndex===undefined||snapshot!==content)return;
   dialog?.close();
   onapply(ingredientIndex,option);
 }
 const unitLabel=(unit:string)=>unit==='piece'?'kom':unit;
</script>

{#if recipe.ingredients.length}
 <button type="button" class="btn" aria-haspopup="dialog"
   title="Šalje sastojke, količine i upute ovog recepta AI-ju"
   {disabled} onclick={show}>Pronađi zamjenu</button>
{/if}
<dialog class="panel nutrition-dialog substitution-dialog" bind:this={dialog} onclose={close} aria-label="Zamjena sastojka">
 {#if open}
   <div class="meal-dialog-header">
     <h3>Zamjena sastojka</h3>
     <button type="button" class="btn" onclick={()=>dialog?.close()}>Zatvori</button>
   </div>
   <form onsubmit={search}>
     <label>Sastojak
       <select bind:value={ingredientIndex} disabled={loading} onchange={()=>{options=[];error='';searched=false}}>
         <option value={undefined}>Odaberi sastojak</option>
         {#each recipe.ingredients as item,index}
           <option value={index}>{item.name} · {fmt(item.quantity,3)} {unitLabel(item.unit)}</option>
         {/each}
       </select>
     </label>
     <label>Dodatna uputa AI-ju
       <textarea bind:value={notes} maxlength="500" rows="2" disabled={loading}
         placeholder="Npr. ne volim češnjak pa ga izostavi" oninput={()=>{options=[];error='';searched=false}}></textarea>
     </label>
     <button type="submit" class="btn nutrition-primary" disabled={loading||ingredientIndex===undefined}>Generiraj zamjenu</button>
   </form>
   {#if ingredient}<p>{fmt(ingredient.quantity,3)} {unitLabel(ingredient.unit)} u cijelom receptu · {fmt(recipe.portions,3)} porcija</p>{/if}
   {#if loading}<RecipeProgress status="AI traži zamjene…"/>
   {:else if error}<p class="error" role="alert">{error}</p>
   {:else if searched&&!options.length}<p>AI nije pronašao prikladnu zamjenu za ovaj recept.</p>
   {/if}
   {#each options as option}
     <article class="nutrition-notice">
       {#if option.replacements.length}<ul>
         {#each option.replacements as item}
           <li>{fmt(item.quantity,3)} {unitLabel(item.unit)} · {item.name}
             {#if !item.foodId} · Potrebna deklaracija{/if}</li>
         {/each}
       </ul>{:else}<p>Izostavi {ingredient?.name} iz recepta.</p>{/if}
       {#if option.ratio}<p>Omjer · {option.ratio}</p>{/if}
       <p>{option.note}</p>
       {#if option.stepUpdates.length}
         <details>
           <summary>Promjene u pripremi</summary>
           <ul>{#each option.stepUpdates as step (step.position)}<li>Korak {step.position} · {step.instruction}</li>{/each}</ul>
         </details>
       {/if}
       {#if option.restricted}<p>Prijedlog ne prolazi provjeru ograničenja iz profila.</p>{/if}
       {#each option.stockIssues as issue}
         <p>{issue.name} · {issue.kind==='unmatched'?'Nema povezane zalihe':'Nedostaje '+fmt(issue.missing,3)+' '+unitLabel(issue.unit)}</p>
       {/each}
       <button type="button" class="btn nutrition-primary" disabled={!option.applicable||disabled}
         onclick={()=>apply(option)}>Primijeni zamjenu</button>
     </article>
   {/each}
 {/if}
</dialog>

<style>
 .substitution-dialog {background:var(--surface)}
 .substitution-dialog form,.substitution-dialog label {display:grid;gap:.45rem}
 .substitution-dialog article {margin-top:.65rem}
 .substitution-dialog h3 {overflow-wrap:anywhere;min-width:0}
 .substitution-dialog ul {padding-inline-start:1.25rem}
</style>
