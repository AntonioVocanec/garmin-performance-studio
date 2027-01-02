<script lang="ts">
 import {onDestroy} from 'svelte';
 import {fmt,nutritionApi,type Recipe,type Nutrients} from '../lib/nutritionApi';

 let {recipe,date}:{recipe:Recipe;date:string}=$props();
 const panelId=$props.id();
 type Ingredient={foodId:string;name:string;unit:string;quantity:string;optional:boolean};
 type Shortage={foodId:string;name:string;unit:string;required:string;available:string;quantity:string};
 type Preview={portions:string;ingredients:Ingredient[];nutrients:Nutrients;stock?:{maxPortions:string|null;missing:Shortage[]}|null};
 let open=$state(false), portions=$state<string|null>(null), checkStock=$state(false);
 let result=$state<Preview|null>(null), loading=$state(false), error=$state('');
 let active:AbortController|undefined;
 const requested=$derived((portions??recipe.portions).trim());
 const valid=$derived(/^\d+(?:[.,]\d{1,3})?$/.test(requested)&&Number(requested.replace(',','.'))>0&&Number(requested.replace(',','.'))<1e9);
 const unit=(value:string)=>value==='piece'?'kom':value;
 onDestroy(()=>active?.abort());

 function clear(){
   active?.abort();
   active=undefined;
   result=null;
   error='';
   loading=false;
 }

 function toggle(){
   open=!open;
   if(open)void calculate();
   else clear();
 }

 async function calculate(){
   if(!open||!valid)return;
   active?.abort();
   const controller=new AbortController();
   active=controller;
   loading=true;
   error='';
   try{
     const preview=await nutritionApi<Preview>('/recipes/'+encodeURIComponent(recipe.id)+'/scale-preview','POST',
       {portions:requested,asOf:date,checkStock},controller.signal);
     if(!controller.signal.aborted)result=preview;
   }catch(problem){
     if(!controller.signal.aborted)error=problem instanceof Error?problem.message:'Izračun trenutačno nije dostupan.';
   }finally{
     if(!controller.signal.aborted)loading=false;
   }
 }
</script>

<div class="recipe-scale">
 <button class="btn" type="button" aria-expanded={open} aria-controls={panelId} onclick={toggle}>
   {open?'Zatvori pregled porcija':'Prilagodi porcije'}
 </button>
 <section id={panelId} aria-label="Pregled porcija" hidden={!open}>
 {#if open}
   <h4>Prilagodi broj porcija</h4>
   <form class="nutrition-form" onsubmit={event=>{event.preventDefault();void calculate()}}>
     <label>Željene porcije za pripremu
       <input inputmode="decimal" required value={portions??recipe.portions}
         oninput={event=>{portions=event.currentTarget.value;clear()}} />
     </label>
     <p class="quiet">Originalni recept daje {fmt(recipe.portions,3)} porcija.</p>
     {#if !valid}<p class="quiet">Upiši broj porcija veći od nule, s najviše tri decimale.</p>{/if}
     <button type="submit" class="btn" disabled={loading||!valid}>Izračunaj količine</button>
     <label class="nutrition-check">
       <input type="checkbox" checked={checkStock} onchange={event=>{
         checkStock=event.currentTarget.checked;
         if(checkStock||loading)void calculate();
       }}/>
       Provjeri moje zalihe
     </label>
     <p class="quiet">Prikaži koliko porcija možeš napraviti i što ti nedostaje za odabranu količinu.</p>
   </form>
   {#if loading}<p role="status">Izračunavam pregled…</p>{/if}
   {#if error}<p class="error" role="alert">{error}</p>{/if}
   {#if result}
     <h4>{fmt(result.portions,3)} porcija</h4>
     {#if result.nutrients?.kcal!=null}
       <p>{fmt(result.nutrients.kcal)} kcal za pripremu · {fmt(recipe.perPortion.kcal)} kcal po porciji</p>
     {/if}
     {#if result.ingredients?.length}
       <ul aria-label="Sastojci za željeni broj porcija">
         {#each result.ingredients as item}
           <li>{item.name} · {fmt(item.quantity,3)} {unit(item.unit)}{item.optional?' · opcionalno':''}</li>
         {/each}
       </ul>
     {/if}
     {#if checkStock&&result.stock&&!loading&&!error}
       <div class="stock-preview">
         <h4>Prema stanju zaliha</h4>
         {#if result.stock.maxPortions===null}
           <p>Recept ima samo opcionalne sastojke.</p>
         {:else}
           <p>Najviše <strong>{fmt(result.stock.maxPortions,3)} porcija</strong> prema obaveznim sastojcima.</p>
           {#if result.stock.missing.length}
             <p>Nedostaje za {fmt(result.portions,3)} porcija:</p>
             <ul aria-label="Sastojci koji nedostaju">
               {#each result.stock.missing as item (item.foodId)}
                 <li><strong>{item.name} · {fmt(item.quantity,3)} {unit(item.unit)}</strong>
                   <small>Potrebno {fmt(item.required,3)} {unit(item.unit)} · na zalihi {fmt(item.available,3)} {unit(item.unit)}</small>
                 </li>
               {/each}
             </ul>
           {:else}
             <p>Imaš dovoljno obaveznih sastojaka za odabrani broj porcija.</p>
           {/if}
         {/if}
       </div>
     {/if}
   {/if}
 {/if}
 </section>
</div>

<style>
 .recipe-scale {margin-top:.65rem}
 section:not([hidden]) {display:grid;gap:.45rem;margin-top:.7rem;min-width:0}
 h4,p,ul {margin:0}
 form {margin:.3rem 0}
 form button {justify-self:start}
 .stock-preview {display:grid;gap:.4rem;padding:.65rem .75rem;border:1px solid var(--line);border-radius:var(--studio-ui-radius-control)}
 .stock-preview small {display:block;color:var(--muted)}
 li {overflow-wrap:anywhere}
</style>
