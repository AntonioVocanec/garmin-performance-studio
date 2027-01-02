<script lang="ts">
 import {onMount,tick} from 'svelte';
 import {DashboardApiError} from '../lib/api';
 import {fmt,mealLabels,nutritionApi} from '../lib/nutritionApi';
 import {piecesToGramInput,weighedPieceQuantity} from '../lib/pieceQuantity';
 import FoodIcon from './FoodIcon.svelte';
 import {recipeIcon} from './recipeIcons';

 type Item={id:string;name:string;unit:string;quantity:string;kcal:string|null;repeatable:boolean;
   labelIcon?:string;recipeIconId?:string|null;gramsPerUnit?:string};
 type Meal={date:string;entries:Item[]};
 type Draft={item:Item;quantity:string;unit:string;included:boolean};
 type Shortage={name:string;quantity:string;unit:string};
 let {date,meal,mealLabel=mealLabels[meal],saving=$bindable(false),confirmation=$bindable(null),onsaved}:{
   date:string;meal:string;mealLabel?:string;saving?:boolean;confirmation?:string|null;onsaved:()=>void;
 }=$props();
 let meals=$state<Meal[]>([]), selection=$state<{date:string;rows:Draft[]}|null>(null);
 let loading=$state(true), error=$state(''), shortages=$state<Shortage[]>([]);
 let reviewForm=$state<HTMLFormElement>(), historyList=$state<HTMLUListElement>();
 const dayLabel=(day:string)=>new Intl.DateTimeFormat('hr-HR',{weekday:'long',day:'numeric',month:'numeric',timeZone:'UTC'}).format(new Date(day+'T12:00Z'));
 const unitLabel=(unit:string)=>unit==='piece'?'kom':unit==='portion'?'porcija':unit;
 const plural=new Intl.PluralRules('hr');
 const countLabel=(n:number)=>n+' '+(plural.select(n)==='one'?'stavka':plural.select(n)==='few'?'stavke':'stavki');

 let active=true;
 const controller=new AbortController();
 async function loadHistory(){
   loading=true;error='';
   try{
     const result=await nutritionApi<Meal[]>('/diary/previous-meals?'+new URLSearchParams({date,meal}),'GET',undefined,controller.signal);
     if(active)meals=result;
   }catch(cause){if(active)error=cause instanceof Error?cause.message:'Povijest obroka nije dostupna.'}
   finally{if(active)loading=false}
 }
 onMount(()=>{
   void loadHistory();
   return ()=>{active=false;controller.abort()};
 });

 function draft(item:Item):Draft{
   const mass=item.gramsPerUnit;
   const grams=mass?piecesToGramInput(item.quantity,mass):'';
   // Only edit in grams when the initial conversion preserves the exact inventory amount.
   const weighed=mass&&grams&&weighedPieceQuantity(grams,mass)?.quantity===item.quantity;
   return {item,quantity:(weighed?grams:item.quantity).replace('.',','),unit:weighed?'g':item.unit,included:item.repeatable};
 }

 function preview({item,unit,quantity}:Draft){
   const value=quantity.trim().replace(',','.');
   const valid=/^\d{1,9}(?:\.\d{1,3})?$/.test(value)&&Number(value)>0;
   const weighed=unit==='g'&&item.unit==='piece';
   const converted=weighed&&valid&&item.gramsPerUnit?weighedPieceQuantity(value,item.gramsPerUnit):null;
   const amount=weighed?converted?.quantity:valid?value:null;
   // Use the immutable diary snapshot just as repeat_meal does, without rounding between edits.
   const kcal=amount&&item.kcal!=null&&Number(item.quantity)>0
     ?Number((Number(item.kcal)*Number(amount)/Number(item.quantity)).toPrecision(15)):null;
   return {amount,kcal,actual:converted?.rounded?converted.actualGrams:null};
 }

 function energy(values:(string|number|null)[]){
   const known=values.filter(v=>v!=null);
   if(!known.length)return '— kcal';
   const sum=known.reduce<number>((total,v)=>total+Number(v),0);
   return (known.length<values.length?'najmanje ':'')+fmt(Number(sum.toPrecision(15)))+' kcal';
 }
 const included=$derived(selection?.rows.filter(row=>row.included)??[]);
 const invalid=$derived(included.some(row=>!preview(row).amount));
 const total=$derived(invalid?'— kcal':energy(included.map(row=>preview(row).kcal)));
 $effect(()=>{confirmation=included.length?(shortages.length?'Spremi unatoč manjku':'Potvrdi ponavljanje obroka'):null});

 function changed(){shortages=[];error=''}
 async function select(item:Meal){
   selection={date:item.date,rows:item.entries.map(draft)};
   changed();
   await tick();
   reviewForm?.closest('.meal-dialog-scroll')?.scrollTo(0,0);
   reviewForm?.querySelector('input')?.focus({preventScroll:true});
 }
 async function toggle(row:Draft){
   if(saving||!row.item.repeatable)return;
   const index=included.indexOf(row);
   row.included=!row.included;
   changed();
   await tick();
   if(!reviewForm)return;
   const next=row.included?included.indexOf(row):Math.min(index,included.length-1);
   const target=row.included?'input':'.omit';
   const focus=reviewForm.querySelectorAll<HTMLElement>(target)[next]??reviewForm.querySelector<HTMLButtonElement>('.restore');
   focus?.focus();
 }
 async function backToHistory(){
   const sourceDate=selection?.date;
   selection=null;changed();
   await tick();
   historyList?.querySelector<HTMLButtonElement>('[data-date="'+sourceDate+'"]')?.focus();
 }

 async function save(event:SubmitEvent){
   event.preventDefault();
   if(saving||!selection||!included.length)return;
   if(invalid){
     error='Provjeri označene količine. Unesi pozitivan broj s najviše tri decimale.';
     reviewForm?.querySelector<HTMLInputElement>('[aria-invalid="true"]')?.focus();
     return;
   }
   saving=true;error='';
   try{
     const excluded=selection.rows.filter(row=>!row.included).map(row=>row.item.id);
     await nutritionApi('/diary/repeat-meal','POST',{
       date,meal,sourceDate:selection.date,allowShortage:shortages.length>0,
       entries:included.map(row=>({entryId:row.item.id,quantity:preview(row).amount})),
       ...(excluded.length?{excludedEntryIds:excluded}:{}),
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

{#snippet picture(item:Item)}
 <span class="illustration" aria-hidden="true">
   {#if item.recipeIconId!==undefined}
     <img src={recipeIcon(item.recipeIconId).src} alt="" width="34" height="34" loading="lazy" />
   {:else}
     <FoodIcon name={item.name} labelIcon={item.labelIcon}/>
   {/if}
 </span>
{/snippet}

<section class="past-meals" aria-label={mealLabel}>
 <p class="destination"><strong>{mealLabel}</strong> · unos za {dayLabel(date)}</p>
 {#if selection}
   <form id="repeat-meal-form" bind:this={reviewForm} onsubmit={save}>
     <div class="summary">
       <div><h4>{dayLabel(selection.date)}</h4><small>{countLabel(included.length)}</small></div>
       <div class="sum" role="status" aria-atomic="true"><small>Ukupno</small><strong>{total}</strong></div>
     </div>
     {#each included as row,i (row.item.id)}
       {@const result=preview(row)}
       {@const unit=unitLabel(row.unit)}
       <div class="edit-row">
         {@render picture(row.item)}
         <div class="identity">
           <label for={'repeat-qty-'+i}>{row.item.name}</label>
           <span id={'repeat-kcal-'+i}>{fmt(result.kcal)} kcal{#if result.actual} · {result.actual.replace('.',',')} g{/if}</span>
         </div>
         <div class="amount">
           <input id={'repeat-qty-'+i} aria-label={row.item.name+' · '+unit} aria-describedby={result.amount?'repeat-kcal-'+i:'repeat-error-'+i}
             aria-invalid={!result.amount} required inputmode="decimal" autocomplete="off"
             disabled={saving} bind:value={row.quantity} oninput={changed}/>
           <span class:portion={unit==='porcija'} aria-hidden="true">{unit}</span>
         </div>
         <button class="omit" type="button" disabled={saving} onclick={()=>toggle(row)}
           aria-label={'Izostavi · '+row.item.name} title="Izostavi iz novog unosa">
           <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
             <path d="M6 6l12 12M6 18 18 6"/>
           </svg>
         </button>
         {#if !result.amount}<small class="invalid" id={'repeat-error-'+i}>Unesi količinu veću od nule, s najviše tri decimale.</small>{/if}
       </div>
     {/each}
     {#if shortages.length}
       <div class="nutrition-notice" role="alert">
         <strong>Zalihe su preniske.</strong>
         <ul>{#each shortages as item}<li>{item.name} · nedostaje {fmt(item.quantity,3)} {unitLabel(item.unit)}</li>{/each}</ul>
       </div>
     {/if}
     {#if error}<p class="error" role="alert">{error}</p>{/if}
     {#if !included.length}<p class="quiet">Vrati barem jednu stavku za novi unos.</p>{/if}
     {#each selection.rows.filter(row=>!row.included) as row (row.item.id)}
       <div class="skipped">
         <span>{row.item.name}<small>{row.item.repeatable?'Izostavljeno iz novog unosa':'Nije dostupno za ponavljanje'}</small></span>
         {#if row.item.repeatable}
           <button class="restore" type="button" disabled={saving} onclick={()=>toggle(row)} aria-label={'Vrati · '+row.item.name}>Vrati</button>
         {/if}
       </div>
     {/each}
     <button type="button" class="back" disabled={saving} onclick={backToHistory} aria-label="Natrag na prethodne obroke">
       <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="m14 6-6 6 6 6"/></svg>
       Prethodni obroci
     </button>
   </form>
 {:else if loading}<p role="status">Učitavam prethodne obroke…</p>
 {:else if error}
   <p role="alert" class="error">{error}</p>
   <button type="button" class="btn" onclick={loadHistory}>Pokušaj ponovno</button>
 {:else if !meals.length}<p class="quiet">Nema prethodnih unosa za ovaj obrok u odabranom tjednu.</p>
 {:else}
   <ul bind:this={historyList} class="previous-meals-list" aria-label="Prethodni obroci ovog tjedna">
     {#each meals as group (group.date)}
       {@const repeatable=group.entries.some(item=>item.repeatable)}
       <li>
         <div class="source-heading">
           <div>
             <h4>{dayLabel(group.date)}</h4>
             <small>{countLabel(group.entries.length)} · {energy(group.entries.map(item=>item.kcal))}</small>
           </div>
           {#if repeatable}
             <button type="button" class="pick" data-date={group.date} onclick={()=>select(group)} aria-label={'Ponovi obrok · '+dayLabel(group.date)}>
               <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14M12 5v14"/></svg>
               Ponovi
             </button>
           {/if}
         </div>
         {#each group.entries as item (item.id)}
           {@const row=draft(item)}
           <div class="history-row">
             {@render picture(item)}
             <span class="identity"><strong>{item.name}</strong><small>{fmt(row.quantity.replace(',','.'),3)} {unitLabel(row.unit)}{#if !item.repeatable} · Nedostupno za ponavljanje{/if}</small></span>
             <span class="calories">{fmt(item.kcal)} kcal</span>
           </div>
         {/each}
       </li>
     {/each}
   </ul>
 {/if}
</section>

<style>
 :global(.meal-camera-dialog[open]:has(.past-meals)){height:auto}
 :global(.meal-camera-dialog:has(.past-meals) .meal-floating-actions:has(button)){border-top:1px solid var(--line);padding-top:.75rem}
 @media(max-width:540px){
   :global(.meal-camera-dialog[open]:has(.past-meals)){width:calc(100% - 16px);max-width:calc(100% - 16px);padding:12px}
   :global(.meal-camera-dialog:has(.past-meals) .meal-floating-confirm){width:100%}
 }
 .past-meals{container-type:inline-size;color:var(--text);font-variant-numeric:tabular-nums}
 .past-meals p.destination{color:var(--muted);font-size:.875rem;margin:.5rem 0 1rem}
 .destination strong{color:var(--text);font-weight:600}
 .past-meals h4{margin:0;line-height:1.35;letter-spacing:-.02em;font-size:var(--studio-lead);font-weight:650}
 h4::first-letter{text-transform:uppercase}
 .past-meals small,.identity span{display:block;color:var(--muted);font-size:.83rem;line-height:1.35;margin-top:.18rem}
 .previous-meals-list{display:grid;list-style:none;padding:0;gap:1rem;margin:0}
 .previous-meals-list li{border:1px solid var(--line);border-radius:var(--studio-ui-radius-card,14px);overflow:hidden}
 .source-heading,.summary,.skipped,.history-row,.edit-row{display:flex;align-items:center;gap:.75rem;min-width:0}
 .source-heading,.summary,.skipped{justify-content:space-between}
 .source-heading,.summary{padding:.75rem .875rem;background:var(--surface-hi)}
 .source-heading,.summary,.history-row:not(:last-child),.edit-row,.skipped{border-bottom:1px solid var(--line)}
 .summary{border:0;border-radius:var(--studio-ui-radius-card,14px);margin-bottom:.25rem}
 .sum{text-align:end}
 .sum small{margin:0}
 .sum strong{font-size:1.15rem;letter-spacing:-.025em;font-weight:650}
 .history-row{padding:.72rem .875rem}
 .calories{font-weight:600;font-size:.92rem;text-align:right}
 .illustration{display:grid;place-items:center;flex:none;--food-icon-size:34px}
 .identity,.skipped>span{min-width:0;flex:1;overflow-wrap:anywhere}
 .identity strong,.past-meals .identity label{display:block;font-size:.94rem;color:var(--text);font-weight:600;line-height:1.35}
 .past-meals .identity label{cursor:text}
 .past-meals :is(.omit,.restore,.pick,.back){display:inline-flex;align-items:center;justify-content:center;gap:.35rem;min-height:44px;min-width:44px;padding:.5rem .7rem;border:1px solid transparent;border-radius:var(--studio-ui-radius-control,10px);background:transparent;color:var(--cyan);font:inherit;font-weight:600;font-size:.9rem;cursor:pointer;transition:background .16s ease-out,color .16s ease-out}
 .past-meals .pick{background:var(--surface);border-color:var(--line)}
 .past-meals .back{margin-top:.5rem;padding-left:0}
 .past-meals .omit{color:var(--muted);padding:0}
 .past-meals :is(.omit,.restore,.back):hover{background:var(--surface-hi);color:var(--text)}
 .past-meals .pick:hover{border-color:var(--cyan)}
 .past-meals :is(button,input):focus-visible{outline:2px solid var(--cyan);outline-offset:2px}
 .past-meals :is(button,input):disabled{cursor:default;opacity:.6}
 .edit-row{display:grid;grid-template-columns:34px minmax(0,1fr) auto 44px;padding:.9rem 0 .9rem .25rem;gap:.7rem}
 .identity span{color:var(--text);font-weight:500}
 .amount{position:relative;display:flex;align-items:center;min-width:0}
 .amount span{position:absolute;inset-inline-end:.65rem;pointer-events:none;color:var(--muted);font-size:.83rem}
 .past-meals .amount input{box-sizing:border-box;width:7rem;max-width:100%;min-width:0;min-height:44px;font:inherit;font-size:var(--studio-control);font-variant-numeric:tabular-nums;text-align:right;padding:.45rem 2.45rem .45rem .4rem}
 .past-meals .amount input[aria-invalid=true]{border-color:var(--red)}
 .past-meals .amount:has(.portion) input{width:8.5rem;padding-right:4rem}
 .past-meals .invalid{grid-column:2/-1;color:var(--red);margin:0}
 .skipped{color:var(--muted);font-size:.87rem;padding:.65rem .25rem}
 @container (max-width:455px){
   .source-heading,.summary,.history-row{padding:.65rem;gap:.55rem}
   .edit-row{grid-template-columns:34px minmax(0,1fr) 44px;gap:.6rem;padding:.75rem 0}
   .edit-row .identity{grid-column:2/4;grid-row:1;display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:baseline;gap:.5rem}
   .identity span{margin:0;font-size:.9rem;font-weight:600;text-align:right;max-width:7rem}
   .edit-row .illustration{grid-row:1/3;align-self:start}
   .amount{grid-column:2;grid-row:2}
   .past-meals .amount input,.past-meals .amount:has(.portion) input{width:100%;padding-left:.7rem;text-align:left}
   .past-meals .omit{grid-column:3;grid-row:2;background:var(--surface-hi)}
   .past-meals .pick{padding:.4rem .55rem}
   .summary h4,.source-heading h4{font-size:.95rem}
 }
 @container (max-width:305px){
   .edit-row{padding:.55rem 0;gap:.45rem}
   .past-meals .identity label{font-size:.875rem}
   .identity span{font-size:.83rem}
   .calories{font-size:.83rem}
   .source-heading,.summary{flex-wrap:wrap}
   .sum strong{font-size:var(--studio-control)}
 }
 @media(prefers-reduced-motion:reduce){.past-meals :is(.omit,.restore,.pick,.back){transition:none}}
</style>
