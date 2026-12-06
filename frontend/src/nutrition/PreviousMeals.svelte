<script lang="ts">
 import {onMount,tick} from 'svelte';
 import {DashboardApiError} from '../lib/api';
 import {fmt,mealLabels,nutritionApi} from '../lib/nutritionApi';

 type Item={id:string;name:string;unit:string;quantity:string;kcal:string|null;repeatable:boolean};
 type Meal={date:string;entries:Item[]};
 type Shortage={name:string;quantity:string;unit:string};
 let {date,meal,mealLabel=mealLabels[meal],saving=$bindable(false),confirmation=$bindable(null),onsaved}:{
   date:string;meal:string;mealLabel?:string;saving?:boolean;confirmation?:string|null;onsaved:()=>void;
 }=$props();
 let meals=$state<Meal[]>([]), selection=$state<Meal|null>(null);
 let loading=$state(true), error=$state(''), shortages=$state<Shortage[]>([]);
 let reviewForm=$state<HTMLFormElement>(), historyList=$state<HTMLUListElement>();
 let active=true;
 const dayLabel=(day:string)=>new Intl.DateTimeFormat('hr-HR',{weekday:'long',day:'numeric',month:'numeric',timeZone:'UTC'}).format(new Date(day+'T12:00Z'));
 const unitLabel=(unit:string)=>unit==='piece'?'kom':unit==='portion'?'porcija':unit;

 onMount(()=>{
   const controller=new AbortController();
   void nutritionApi<Meal[]>('/diary/previous-meals?'+new URLSearchParams({date,meal}),'GET',undefined,controller.signal)
     .then(result=>{if(active)meals=result})
     .catch(cause=>{if(active)error=cause instanceof Error?cause.message:'Povijest obroka nije dostupna.'})
     .finally(()=>{if(active)loading=false});
   return ()=>{active=false;controller.abort()};
 });

 async function select(item:Meal){
   selection={date:item.date,entries:item.entries.map(entry=>({...entry}))};
   shortages=[];error='';
   await tick();
   reviewForm?.querySelector('input')?.focus();
 }

 async function backToHistory(){
   const sourceDate=selection?.date;
   selection=null;shortages=[];error='';
   await tick();
   historyList?.querySelector<HTMLButtonElement>('[data-date="'+sourceDate+'"]')?.focus();
 }

 $effect(()=>{confirmation=selection?(shortages.length?'Spremi unatoč manjku':'Potvrdi ponavljanje obroka'):null});
 const notValidQuantity=(value:string)=>!/^\d+(?:[.,]\d{1,3})?$/.test(value.trim())||Number(value.replace(',','.'))<=0;

 async function save(event:SubmitEvent){
   event.preventDefault();
   if(saving||!selection)return;
   if(selection.entries.some(item=>notValidQuantity(item.quantity))){
     error='Unesi količinu veću od nule, s najviše tri decimale.';
     return;
   }
   saving=true;error='';
   try{
     await nutritionApi('/diary/repeat-meal','POST',{
       date,meal,sourceDate:selection.date,allowShortage:shortages.length>0,
       entries:selection.entries.map(item=>({entryId:item.id,quantity:item.quantity.trim()})),
     });
     if(active)onsaved();
   }catch(cause){
     if(!active)return;
     const details=cause instanceof DashboardApiError?cause.details as {code?:string;shortages?:Shortage[]}|undefined:undefined;
     if(details?.code==='diary_stock_shortage')shortages=details.shortages??[];
     else error=cause instanceof Error?cause.message:'Obrok se ne može spremiti.';
   }finally{saving=false}
 }
</script>

<p class="quiet">{mealLabel} · unos za {dayLabel(date)}</p>
{#if selection}
 <form id="repeat-meal-form" class="nutrition-form" bind:this={reviewForm} onsubmit={save}>
   <h4>{dayLabel(selection.date)}</h4>
   {#each selection.entries as item (item.id)}
     <label>{item.name} · {unitLabel(item.unit)}
       <input bind:value={item.quantity} required inputmode="decimal" disabled={saving} oninput={()=>{shortages=[];error=''}}/>
     </label>
   {/each}
   {#if shortages.length}
     <div class="nutrition-notice" role="alert">
       <strong>Zalihe su preniske.</strong>
       <ul>{#each shortages as item}<li>{item.name} · nedostaje {fmt(item.quantity,3)} {unitLabel(item.unit)}</li>{/each}</ul>
     </div>
   {/if}
   {#if error}<p class="error" role="alert">{error}</p>{/if}
   <div class="nutrition-actions">
     <button type="button" class="btn" disabled={saving} onclick={backToHistory}>Natrag na prethodne obroke</button>
   </div>
 </form>
{:else}
 {#if loading}<p role="status">Učitavam prethodne obroke…</p>
 {:else if error}<p class="error" role="alert">{error}</p>
 {:else if !meals.length}<p class="quiet">Nema prethodnih unosa za ovaj obrok u odabranom tjednu.</p>
 {:else}
   <ul bind:this={historyList} class="previous-meals-list" aria-label="Prethodni obroci ovog tjedna">
     {#each meals as item (item.date)}
       {@const known=item.entries.filter(entry=>entry.kcal!==null)}
       {@const repeatable=item.entries.every(entry=>entry.repeatable)}
       <li class="nutrition-notice">
         <strong>{dayLabel(item.date)}</strong>
         <small>{item.entries.length} stavki{known.length?' · '+(known.length<item.entries.length?'najmanje ':'')+fmt(known.reduce((sum,entry)=>sum+Number(entry.kcal),0))+' kcal':''}</small>
         <p>{item.entries.map(entry=>entry.name).join(', ')}</p>
         {#if repeatable}
           <button type="button" class="btn" data-date={item.date} onclick={()=>select(item)} aria-label={'Ponovi obrok · '+dayLabel(item.date)}>+</button>
         {:else}<p class="quiet">Neke stavke ovog obroka više se ne mogu ponoviti.</p>{/if}
       </li>
     {/each}
   </ul>
 {/if}
{/if}

<style>
 .previous-meals-list {list-style:none;padding:0;display:grid;gap:.5rem;max-height:14rem;overflow:auto;overscroll-behavior:contain}
 .previous-meals-list li:has(button) {position:relative;padding-inline-end:3.75rem}
 .previous-meals-list li button {position:absolute;inset-block-start:.6rem;inset-inline-end:.6rem;min-width:44px;min-height:44px;font-size:1.25rem}
 .previous-meals-list small {display:block}
 .previous-meals-list p {overflow-wrap:anywhere}
</style>
