<script lang="ts">
 import {captureOnBackground,takeCheckpoint} from '../lib/tabResume';
 import { onMount, tick } from 'svelte';
 import { foodEnergyForQuantity, foodStateLabels, foodStockLabel, matchingFoods } from '../lib/foodSearch';
 import { fmt, nutritionApi, type Food, type RecentFood, type FoodSearchDraft, type AiRecipeIngredient } from '../lib/nutritionApi';
 import PieceQuantityHint from './PieceQuantityHint.svelte';
 import {knownPieceMass,preferredPieceUnit,piecesToGramInput,weighedPieceQuantity,type PieceQuantityUnit} from '../lib/pieceQuantity';
 import FoodSearchPicker from './UsdaFoodPicker.svelte';

 let { resumeKey, foods, stock, date, disabled, onadd, onpick, onreceipt, proposal }:{
   resumeKey:string;
   foods:Food[];
   stock:Map<string,number>|null;
   date?:string;
   disabled:boolean;
   proposal?:AiRecipeIngredient;
   onadd:(food:Food,amount:string,gramsInput?:string)=>void;
   onpick?:(mode:'barcode'|'catalog',choose:(food:Food)=>void,draft?:FoodSearchDraft)=>void;
   onreceipt?:(food:Food)=>void;
 }=$props();
 const id=$props.id();
 let dialog=$state<HTMLDialogElement>(), searchInput=$state<HTMLInputElement>(), amountInput=$state<HTMLInputElement>();
 let open=$state(false), query=$state(''), amount=$state(''), substitutionConfirmed=$state(false);
 let selected=$state<Food|null>(null), recent=$state<RecentFood[]>([]);
 let entryUnit=$state<PieceQuantityUnit>('piece');
 let providerPicker=$state<ReturnType<typeof FoodSearchPicker>>();
 function openAlternative(mode:'barcode'|'catalog'){
   // A previous preview must never overwrite a newly opened manual/barcode editor.
   providerPicker?.cancelPending();
   onpick?.(mode,select);
 }
 const knownMass=$derived(knownPieceMass(selected));
 const byWeight=$derived(entryUnit==='g' && !!knownMass);
 const canonical=$derived(byWeight ? weighedPieceQuantity(amount,knownMass!)?.quantity??'' : amount);
 function switchUnit(event:Event){
   const next=(event.currentTarget as HTMLSelectElement).value as PieceQuantityUnit;
   if(!knownMass||next===entryUnit)return;
   amount=next==='g'?piecesToGramInput(amount,knownMass):weighedPieceQuantity(amount,knownMass)?.quantity??'';
   entryUnit=next;
 }


 const term=$derived(query.trim());
 const matches=$derived.by(()=>{
   if(!term)return [];
   const results=matchingFoods(foods,term,stock);
   if(proposal&&term===proposal.searchName){
     const seen=new Set(results.map(food=>food.id));
     results.push(...matchingFoods(foods,proposal.name,stock).filter(food=>!seen.has(food.id)));
   }
   return results.slice(0,20);
 });
 const isSubstitution=$derived(Boolean(proposal&&selected&&(selected.state!==proposal.state||selected.unit!==proposal.unit)));
 const recentChoices=$derived(recent.flatMap(entry=>{
   const food=foods.find(item=>item.id===entry.foodId&&item.unit===entry.unit);
   return food?[{food,quantity:entry.quantity}]:[];
 }));
 const validAmount=$derived(/^\d+(?:[.,]\d{1,3})?$/.test(canonical.trim())&&Number(canonical.replace(',','.'))>0&&Number(canonical.replace(',','.'))<1e9);
 const energy=$derived(foodEnergyForQuantity(selected,canonical));

 $effect(()=>{
   recent=[];
   if(!open||!date)return;
   const controller=new AbortController();
   void nutritionApi<RecentFood[]>(`/diary/recent-foods?date=${encodeURIComponent(date)}`,'GET',undefined,controller.signal)
     .then(result=>{if(!controller.signal.aborted)recent=result})
     .catch(()=>{ /* The food search stays available if diary history fails. */ });
   return ()=>controller.abort();
 });

 onMount(()=>{
   const key=resumeKey+'-picker';
   const capture=()=>open ? {query,amount,selected,substitutionConfirmed,entryUnit} : null;
   const saved=takeCheckpoint<ReturnType<typeof capture>>(key);
   if(saved){
     ({query,amount,selected,substitutionConfirmed}=saved);
     entryUnit=saved.entryUnit==='g'?'g':'piece';
     open=true;
     requestAnimationFrame(()=>{if(dialog?.isConnected && !dialog.open)dialog.showModal()});
   }
   return captureOnBackground(key,capture);
 });

 async function show(event:MouseEvent){
   // Let the native dialog remember its actual launcher, including on WebKit
   // where a primary click does not itself focus a button. No focus on close.
   if(event.currentTarget instanceof HTMLButtonElement)event.currentTarget.focus({preventScroll:true});
   query=proposal?.searchName??'';
   selected=null;
   open=true;
   dialog?.showModal();
   await tick();
   if(dialog?.open)searchInput?.focus();
 }

 async function select(food:Food, quantity=''){
   if(!dialog?.open)return;
   selected=food;
   substitutionConfirmed=false;
   amount=proposal?(food.state===proposal.state&&food.unit===proposal.unit?proposal.quantity:''):quantity;
   entryUnit=preferredPieceUnit(food);
   const mass=knownPieceMass(food);
   if(entryUnit==='g'&&mass)amount=piecesToGramInput(amount,mass);
   await tick();
   if(dialog?.open)amountInput?.focus();
 }

 async function clearSelection(){
   selected=null;
   await tick();
   if(dialog?.open)searchInput?.focus();
 }

 function add(){
   if(!selected||!validAmount||disabled||(isSubstitution&&!substitutionConfirmed))return;
   dialog?.close();
   onadd(selected,canonical.trim().replace(',','.'),byWeight?amount.trim():undefined);
 }
</script>

<button type="button" class="btn" aria-haspopup="dialog" {disabled} onclick={show}>{proposal?'Odaberi deklaraciju':'+ Dodaj sastojak'}</button>
<dialog class="panel nutrition-dialog recipe-ingredient-picker" bind:this={dialog} aria-labelledby={id+'-title'}
 onclose={()=>{if(!dialog?.open)open=false}}>
 {#if open}
   <div class="meal-dialog-header">
     <h3 id={id+'-title'}>{proposal?'Deklaracija sastojka':'Dodaj sastojak'}</h3>
     <button type="button" class="btn" onclick={()=>dialog?.close()}>Zatvori</button>
   </div>
   {#if proposal}
     <p>AI prijedlog · {proposal.name} · {fmt(proposal.quantity,3)} {proposal.unit==='piece'?'kom':proposal.unit}
       · {foodStateLabels[proposal.state]??proposal.state}</p>
   {/if}
   {#if selected}
     <div class="ingredient-selection">
       <strong>{selected.name}</strong>
       {#if knownMass}
         <label>Jedinica količine
           <select value={entryUnit} onchange={switchUnit}><option value="g">g</option><option value="piece">kom</option></select>
         </label>
       {:else if selected.unit==='piece'}
         <small class="quiet">Za unos u gramima prvo potvrdi masu komada u Zalihe → Uredi deklaraciju.</small>
       {/if}
       <label>Količina novog sastojka · {byWeight?'g':selected.unit==='piece'?'kom':selected.unit}
         <input inputmode="decimal" bind:this={amountInput} bind:value={amount}
           onkeydown={event=>{if(event.key==='Enter'){event.preventDefault();add()}}}/>
       </label>
       {#if byWeight && knownMass}<PieceQuantityHint {amount} mass={knownMass}/>{/if}
       {#if validAmount&&energy!=null}<p>{fmt(energy)} kcal</p>{/if}
       {#if isSubstitution}
         <p>Odabrana deklaracija ima drugo stanje ili jedinicu · {foodStateLabels[selected.state]??selected.state},
           {selected.unit==='piece'?'kom':selected.unit}.</p>
         <label class="nutrition-check"><input type="checkbox" bind:checked={substitutionConfirmed}/>Potvrđujem zamjenu sastojka</label>
       {/if}
       <div class="nutrition-actions">
         <button type="button" class="btn nutrition-primary" disabled={!validAmount||disabled||(isSubstitution&&!substitutionConfirmed)} onclick={add}>
           {proposal?'Potvrdi deklaraciju':'Dodaj sastojak'}
         </button>
         <button type="button" class="btn" onclick={clearSelection}>Odustani od odabira</button>
       </div>
       {#if onreceipt}
         <div class="nutrition-actions"><small>{foodStockLabel(selected,stock)}</small>
           <button type="button" class="btn" onclick={()=>{if(selected)onreceipt?.(selected)}}>Dodaj u zalihe</button>
         </div>
       {/if}
     </div>
   {:else}
     <label>Pronađi sastojak
       <input type="search" bind:this={searchInput} bind:value={query} placeholder="Npr. zobene pahuljice ili mlijeko"
         onkeydown={event=>{
           if(event.key==='Enter'||event.key==='Escape')event.preventDefault();
           if(event.key==='Escape')dialog?.close();
         }}/>
     </label>
     {#if term}
       {#if matches.length}
         <h4>Moje namirnice</h4>
         <ul class="meal-search-results ingredient-results" aria-label="Pronađeni sastojci">
           {#each matches as food (food.id)}
             <li><button type="button" class="btn" onclick={()=>select(food)}>
               <span>{food.name}</span><small>{foodStockLabel(food,stock)} · {foodStateLabels[food.state]??food.state}</small>
             </button></li>
           {/each}
         </ul>
       {/if}
       {#if onpick&&(term.length>=2&&term.length<=100)}
         <FoodSearchPicker bind:this={providerPicker} automatic name={term} apply={draft=>onpick?.('catalog',select,draft)}/>
       {/if}
     {:else if recentChoices.length}
       <h4>Nedavne namirnice</h4>
       <ul class="meal-search-results meal-recent-results" aria-label="Nedavne namirnice">
         {#each recentChoices as {food,quantity} (food.id)}
           {@const calories=foodEnergyForQuantity(food,quantity)}
           <li><button type="button" class="btn" onclick={()=>select(food,quantity)}>
             <span>{food.name}</span>
             <small>{fmt(quantity,3)} {food.unit==='piece'?'kom':food.unit}{#if calories!=null}{' · '}{fmt(calories)} kcal{/if}</small>
           </button></li>
         {/each}
       </ul>
     {/if}
     {#if onpick}
       <div class="nutrition-actions">
         <button type="button" class="btn" onclick={()=>openAlternative('barcode')}>Skeniraj barkod</button>
         <button type="button" class="btn" onclick={()=>openAlternative('catalog')}>Unesi namirnicu ručno</button>
       </div>
     {/if}
   {/if}
 {/if}
</dialog>

<style>
 .recipe-ingredient-picker { background:var(--surface); }
 .recipe-ingredient-picker label, .recipe-ingredient-picker h4, .nutrition-actions { margin-top:.75rem; }
 .ingredient-selection { display:grid; gap:.4rem; margin-top:.75rem; }
 .ingredient-selection strong { overflow-wrap:anywhere; }
 .ingredient-results { max-height:16rem; overflow-y:auto; }
</style>
