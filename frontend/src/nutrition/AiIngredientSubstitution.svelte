<script lang="ts">
 import { onDestroy } from 'svelte';
 import { fmt, nutritionApi, type AiSubstitutionOption, type AiSubstitutionRecipe } from '../lib/nutritionApi';

 let {draftId,recipe,ingredientIndex,onapply,disabled=false}:{
   draftId:string;
   recipe:AiSubstitutionRecipe;
   ingredientIndex:number;
   onapply:(option:AiSubstitutionOption)=>void;
   disabled?:boolean;
 }=$props();

 const uid=$props.id();
 const ingredient=$derived(recipe.ingredients[ingredientIndex]);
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

 async function show(){
   if(!ingredient||loading)return;
   request?.abort();
   const controller=new AbortController();
   request=controller;
   snapshot=content;
   options=[];
   error='';
   loading=true;
   open=true;
   dialog?.showModal();
   try{
     const result=await nutritionApi<{options:AiSubstitutionOption[]}>(`/ai/drafts/${encodeURIComponent(draftId)}/substitutions`,'POST',
       {confirmation:true,ingredientIndex,recipe:JSON.parse(snapshot)},controller.signal);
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
   if(!option.applicable||disabled||snapshot!==content)return;
   dialog?.close();
   onapply(option);
 }
 const unitLabel=(unit:string)=>unit==='piece'?'kom':unit;
</script>

{#if ingredient}
 <button type="button" class="btn" aria-haspopup="dialog" aria-label={'Pronađi zamjenu za '+ingredient.name}
   title="Šalje sastojke, količine i upute ovog recepta AI-ju"
   {disabled} onclick={show}>Pronađi zamjenu</button>
{/if}
<dialog class="panel nutrition-dialog substitution-dialog" bind:this={dialog} onclose={close} aria-labelledby={uid+'-title'}>
 {#if open&&ingredient}
   <div class="meal-dialog-header">
     <h3 id={uid+'-title'}>Zamjena za {ingredient.name}</h3>
     <button type="button" class="btn" onclick={()=>dialog?.close()}>Zatvori</button>
   </div>
   <p>{fmt(ingredient.quantity,3)} {unitLabel(ingredient.unit)} u cijelom receptu · {fmt(recipe.portions,3)} porcija</p>
   {#if loading}<p role="status">Tražim zamjene…</p>
   {:else if error}<p class="error" role="alert">{error}</p>
   {:else if !options.length}<p>AI nije pronašao prikladnu zamjenu za ovaj recept.</p>
   {/if}
   {#each options as option}
     <article class="nutrition-notice">
       <ul>
         {#each option.replacements as item}
           <li>{fmt(item.quantity,3)} {unitLabel(item.unit)} · {item.name}
             {#if !item.foodId} · Potrebna deklaracija{/if}</li>
         {/each}
       </ul>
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
 .substitution-dialog article {margin-top:.65rem}
 .substitution-dialog h3 {overflow-wrap:anywhere;min-width:0}
 .substitution-dialog ul {padding-inline-start:1.25rem}
</style>
