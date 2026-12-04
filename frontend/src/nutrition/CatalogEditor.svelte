<script lang="ts">
 import { onDestroy, tick, untrack } from 'svelte';
 import {foodStateLabels, foodStockLabel, matchingFoods} from '../lib/foodSearch';
 import RecipePortionSummary from './RecipePortionSummary.svelte';
 import UsdaFoodPicker from './UsdaFoodPicker.svelte';
 import {DashboardApiError} from '../lib/api';
 import {nutritionApi,fmt,mealLabels,type Food,type Recipe,type UsdaDraft,type BarcodeProduct} from '../lib/nutritionApi';
 let {mode,foods,onchange,recipe=null,food=null,showLookup=false,initialName='',initialDraft=null,savedLabel='Spremi',suggestSimilar=false,stock=null,saving=$bindable(false),onexisting,onrefresh,barcode=null,onRecipeSaved,onIngredientPicker,onIngredientReceipt,recipeLogDate,categories=mealLabels}:{
   mode:'food'|'recipe';foods:Food[];onchange?:(savedFood?:Food)=>Promise<void>;recipe?:Recipe|null;food?:Food|null;
   showLookup?:boolean;initialName?:string;initialDraft?:UsdaDraft|null;savedLabel?:string;suggestSimilar?:boolean;stock?:Map<string,number>|null;
   saving?:boolean;onexisting?:(f:Food)=>void;onrefresh?:()=>Promise<void>;barcode?:{code:string;product:BarcodeProduct|null}|null;
   onRecipeSaved?:(saved:Recipe,log:boolean)=>Promise<void>;
   onIngredientPicker?:(mode:'barcode'|'catalog',choose:(food:Food)=>void,draft?:UsdaDraft)=>void;
   onIngredientReceipt?:(food:Food)=>void;
   recipeLogDate?:string;categories?:Record<string,string>;
 }=$props();
 let destroyed=false;
 onDestroy(()=>{destroyed=true});
 let name=$state(''),source=$state(''),foodState=$state('label'),unit=$state('g'),grams=$state(''),minimum=$state('0'),allergens=$state(''),tags=$state(''),known=$state(false);
 let micros=$state<{name:string;value:string;unit:string}[]>([]);
 const nutrientLabels:Record<string,string>={kcal:'Energija · kcal',protein:'Proteini · g',carbs:'Ugljikohidrati · g',fat:'Masti · g',fiber:'Vlakna · g',
   sugars:'Ukupni šećeri · g',addedSugars:'Dodani šećeri · g',saturatedFat:'Zasićene masti · g'};
 const labelFields=(source:Partial<Record<string,string|null>>={})=>Object.fromEntries(Object.keys(nutrientLabels).map(key=>[key,source[key]??'']));
 let nutrients=$state<Record<string,string>>(labelFields());
 let portions=$state('1'),minutes=$state(''),method=$state('other'),category=$state('lunch'),steps=$state('');
 let ingredients=$state<{foodId:string;quantity:string;optional:boolean}[]>([]);let error=$state('');
 let ingredientQuery=$state('');
 let ingredientSearch=$state<HTMLInputElement>(), ingredientAmountInput=$state<HTMLInputElement>();
 let pendingFood=$state<Food|null>(null), pendingAmount=$state('');
 const ingredientMatches=$derived(ingredientQuery.trim()?matchingFoods(foods,ingredientQuery,stock).slice(0,8):[]);
 const numericQuantity=(value:string)=>value.trim()?Number(value.trim().replace(',','.')):NaN;
 const pendingValid=$derived(/^\d+(?:[.,]\d{1,3})?$/.test(pendingAmount.trim())&&numericQuantity(pendingAmount)>0);
 let summaryMode=$state<'whole'|'portion'>('whole');
 function energyFor(food:Food|null|undefined, amount:string){
   const quantity=numericQuantity(amount);
   const kcal=food?.nutrients.kcal;
   if(!food||!Number.isFinite(quantity)||quantity<=0||kcal==null)return null;
   const conversion=food.nutritionData?.basis==='100ml'
     ? (food.unit==='ml'?1:null) : food.unit==='g'?1:food.gramsPerUnit;
   return conversion==null?null:Number(kcal)*quantity*Number(conversion)/100;
 }
 const ingredientEnergy=$derived(ingredients.map(item=>energyFor(foods.find(food=>food.id===item.foodId),item.quantity)));
 const pendingEnergy=$derived(energyFor(pendingFood,pendingAmount));
 const knownEnergy=$derived(ingredientEnergy.reduce<number>((sum,value)=>sum+(value??0),0));
 const hasEnergy=$derived(ingredientEnergy.some(value=>value!==null));
 const partialEnergy=$derived(ingredientEnergy.some(value=>value===null));
 async function selectIngredient(food:Food){
   if(destroyed)return;
   pendingFood=food;
   pendingAmount='';
   await tick();
   ingredientAmountInput?.focus();
 }
 async function addIngredient(){
   if(!pendingFood||!pendingValid||saving)return;
   ingredients=[...ingredients,{foodId:pendingFood.id,quantity:pendingAmount.trim(),optional:false}];
   pendingFood=null;
   ingredientQuery='';
   error='';
   await tick();
   ingredientSearch?.focus();
 }
 let carbDefinition=$state('unknown'),energyMethod=$state('declared');
 let barcodeBasis=$state('');
 const basis=$derived(barcode?barcodeBasis:food?.nutritionData?.basis??'100g');
 const basisLabel=$derived(basis==='100ml'?'100 ml':basis==='100g'?'100 g':'odabranu osnovicu');
 $effect(()=>{
   if(!barcode)return;
   const product=barcode.product;
   name=product?.name??'';
   source=product?'Open Food Facts':'Deklaracija proizvoda';
   nutrients=Object.fromEntries(Object.keys(nutrientLabels).map(key=>[
     key,product?.nutrients[key as keyof BarcodeProduct['nutrients']]??'',
   ]));
   energyMethod=product&&product.nutrients.kcal==null?'unknown':'declared';
 });
 $effect(()=>{carbDefinition=food?.nutritionData?.carbDefinition??'unknown';energyMethod=food?.nutritionData?.energyMethod??'declared'});
 let draft=$state<UsdaDraft|null>(null),allowDuplicate=$state(false),selectingUsda=$state(false);
 let automaticName='';
 const provenance=$derived(draft?.nutritionData ?? food?.nutritionData);
 const matches=$derived(draft ? foods.filter(f=>f.sourceId===draft?.sourceId && f.source?.startsWith('USDA FoodData Central')) : []);
 const similar=$derived.by(()=>{
   if(!suggestSimilar||food||name.trim().length<3)return [];
   const options=new Map<string,Food>();
   for(const candidate of matchingFoods(foods,name,stock))options.set(candidate.id,candidate);
   if(draft){
     if(initialName.length>=3){
       for(const candidate of matchingFoods(foods,initialName,stock))options.set(candidate.id,candidate);
     }
     for(const candidate of matchingFoods(foods,draft.nutritionData.usda.description,stock))options.set(candidate.id,candidate);
   }
   return [...options.values()].filter(candidate=>!matches.some(match=>match.id===candidate.id)).slice(0,5);
 });
 function setUsdaName(value:string){
  automaticName=value;
  name=value;
 }
 function applyDraft(next:UsdaDraft){
  const previous=draft;
  if(!name.trim()||name===automaticName)setUsdaName(next.nutritionData.usda.description.slice(0,150));
  if(previous&&previous.sourceId!==next.sourceId){
    foodState='label'; grams=''; allergens=''; tags='';
  }
  draft=next; allowDuplicate=false; source=next.source; known=false;
  nutrients=labelFields(next.nutrients);
  micros=[...micros.filter(m=>!Object.hasOwn(next.micronutrients,m.name) && !Object.hasOwn(previous?.micronutrients??{},m.name)),
         ...Object.entries(next.micronutrients).map(([name,m])=>({name,...m}))];
  carbDefinition=next.nutritionData.carbDefinition??'unknown';
  energyMethod=next.nutritionData.energyMethod??'unknown';
 }
 function nutritionData(){
  if(provenance?.usda) return {usda:provenance.usda,originalValues:provenance.originalValues??[],carbDefinition,energyMethod};
  const product=barcode?.product;
  if(product)return {basis,carbDefinition,energyMethod,originalValues:product.originalValues,
    openFoodFacts:{name:product.name,brand:product.brand,code:product.code}};
  const sameValues=food&&Object.entries(nutrients).every(([key,value])=>{
    const saved=food.nutrients[key as keyof typeof food.nutrients];
    return value===''?saved==null:saved!=null&&Number(value.replace(',','.'))===Number(saved);
  });
  const preserve=sameValues&&carbDefinition===food?.nutritionData?.carbDefinition&&energyMethod===food?.nutritionData?.energyMethod;
  return {basis,carbDefinition,energyMethod,openFoodFacts:provenance?.openFoodFacts,
    originalValues:provenance?.openFoodFacts||preserve?food?.nutritionData?.originalValues??[]:[]};
 }
 $effect(()=>{if(recipe){name=recipe.name;portions=recipe.portions;minutes=recipe.minutes==null?'':String(recipe.minutes);method=recipe.method;category=recipe.category;steps=recipe.steps.join('\n');tags=recipe.tags.join(', ');ingredients=recipe.ingredients.map(i=>({...i}))}else if(food){name=food.name;source=food.source;foodState=food.state;unit=food.unit;grams=food.gramsPerUnit??'';minimum=food.minimumQuantity;allergens=food.allergens.join(', ');tags=food.dietaryTags.join(', ');known=food.allergensKnown;micros=Object.entries(food.micronutrients??{}).map(([name,m])=>({name,value:m.value,unit:m.unit}));nutrients=labelFields(food.nutrients)}else if(mode==='food'&&!barcode){name=initialDraft?'':initialName;if(initialDraft){const seed=initialDraft;untrack(()=>applyDraft(seed))}}});
 async function save(e:SubmitEvent){e.preventDefault();if(saving || selectingUsda || (matches.length && !allowDuplicate))return;
 if(mode==='recipe'&&(pendingFood||!ingredients.length)){
   error=pendingFood?'Dodaj odabrani sastojak u recept ili ga ukloni iz pretrage.':'Dodaj barem jedan sastojak.';
   return;
 }
 error='';saving=true;try{
 let savedFood:Food|undefined;
 if(mode==='food'){savedFood=await nutritionApi<Food>(food?`/foods/${food.id}`:barcode?`/barcodes/${barcode.code}`:allowDuplicate?'/foods?allowDuplicate=true':'/foods',food?'PATCH':'POST',{name,state:foodState,unit:basis==='100ml'?'ml':unit,gramsPerUnit:grams||null,minimumQuantity:minimum,allergens:allergens.split(',').map(x=>x.trim()).filter(Boolean),allergensKnown:known,dietaryTags:tags.split(',').map(x=>x.trim()).filter(Boolean),nutrients:Object.fromEntries(Object.entries(nutrients).map(([k,v])=>[k,v||null])),source,sourceId:draft?.sourceId??food?.sourceId??barcode?.product?.code??null,nutritionData:nutritionData(),micronutrients:Object.fromEntries(micros.filter(m=>m.name).map(m=>[m.name,{value:m.value,unit:m.unit}])),expectedVersion:food?.version??1})}
 else {
   const selectedDate=recipeLogDate;
   const saved=await nutritionApi<Recipe>(recipe?`/recipes/${recipe.id}`:'/recipes',recipe?'PATCH':'POST',{
     name,portions,minutes:minutes.trim()?Number(minutes):null,method,category,
     steps:steps.split('\n').map(step=>step.trim()).filter(Boolean),ingredients,
     tags:tags.split(',').map(tag=>tag.trim()).filter(Boolean),expectedVersion:recipe?.version??1,
   });
   if(!destroyed)await onRecipeSaved?.(saved,selectedDate===recipeLogDate&&e.submitter?.getAttribute('value')==='log');
 }
 if(destroyed)return;
 if(mode==='food')await onchange?.(savedFood);
 if(!recipe&&!food){name='';ingredients=[];steps='';portions='1';minutes='';method='other';category='lunch';tags=''}
 }catch(e){if(destroyed)return;error=e instanceof Error?e.message:String(e);if(draft && e instanceof DashboardApiError && e.status===409)await onrefresh?.()}finally{saving=false}}
</script>
<form class="nutrition-form" onsubmit={save}>
 {#if mode==='food'}<p class="quiet">Nutritivne vrijednosti unesi na {basisLabel}. Količinu za zalihe unosiš zasebno u Prijemu namirnica.</p>{/if}
 {#if barcode}
   <p>Barkod {barcode.code}{barcode.product?.brand?' · '+barcode.product.brand:''}</p>
   {#if barcode.product}
     <p class="quiet">Provjeri vrijednosti i osnovicu na ambalaži. Izvor je <a href={`https://world.openfoodfacts.org/product/${barcode.product.code}`} target="_blank" rel="noreferrer">Open Food Facts</a>.</p>
   {/if}
   <label>Osnovica na ambalaži
     <select required bind:value={barcodeBasis} onchange={()=>{unit=barcodeBasis==='100ml'?'ml':'g';grams=''}}>
       <option value="">Odaberi osnovicu</option><option value="100g">100 g</option><option value="100ml">100 ml</option>
     </select>
   </label>
 {/if}
 {#if !barcode && provenance?.openFoodFacts}
   <p class="quiet">{provenance.openFoodFacts.brand} · <a href={`https://world.openfoodfacts.org/product/${provenance.openFoodFacts.code}`} target="_blank" rel="noreferrer">Open Food Facts</a> · <a href="https://world.openfoodfacts.org/terms-of-use" target="_blank" rel="noreferrer">ODbL</a></p>
 {/if}
 <div class="nutrition-fields"><label>Naziv<input required maxlength="150" bind:value={name}/></label>
 {#if mode==='food'}
 {#if !food && showLookup}<UsdaFoodPicker {name} apply={applyDraft} rename={setUsdaName} bind:selecting={selectingUsda}/>{/if}
 {#if similar.length}
   <div class="nutrition-wide nutrition-notice">
     <strong>Slične namirnice u katalogu</strong>
     <p class="quiet">Ako je to isti proizvod, odaberi postojeći zapis. Dnevnik će tada koristiti njegovu zalihu.</p>
     {#each similar as existing (existing.id)}
       <button type="button" class="btn" disabled={saving} onclick={()=>onexisting?.(existing)}>
         Koristi {existing.name} · {foodStockLabel(existing,stock)}
       </button>
     {/each}
   </div>
 {/if}
 {#if provenance?.usda}
 <div class="nutrition-wide nutrition-notice"><b>{provenance.usda.description}</b><p>{provenance.usda.dataType} · FDC {draft?.sourceId??food?.sourceId} · USDA /100 g</p>
 <p class="quiet">Provjeri stanje i sastav na svojem proizvodu. Polja možeš ispraviti prije spremanja.</p>
 {#if matches.length}<p>Ovaj FDC zapis već postoji u katalogu.</p>
 {#each matches as existing}<button type="button" class="btn" onclick={()=>onexisting?.(existing)}>Odaberi postojeći zapis · {existing.name}{suggestSimilar?' · '+foodStockLabel(existing,stock):''}</button>{/each}
 <label class="nutrition-check"><input type="checkbox" bind:checked={allowDuplicate}/>Želim spremiti zasebnu namirnicu s istim FDC zapisom</label>{/if}</div>
 {/if}
 <label>Stanje namirnice za deklaraciju<select bind:value={foodState}><option value="label">Kako je deklarirano</option><option value="raw">Sirovo</option><option value="cooked">Kuhano</option><option value="dry">Suho</option></select></label>
 <label>Inventarna jedinica<select bind:value={unit} disabled={basis==='100ml'}><option value="g">g</option><option value="ml">ml</option><option value="piece">kom</option></select></label>
 {#if unit!=='g' && basis!=='100ml'}<label>Grama po {unit==='ml'?'ml':'komadu'}<input required={Boolean(provenance?.usda)||(Boolean(barcode)&&basis==='100g')} inputmode="decimal" bind:value={grams}/></label>{/if}
 <label>Izvor podataka<input required readonly={Boolean(provenance?.usda)} maxlength="300" bind:value={source} placeholder="Deklaracija proizvoda / provjereni izvor"/></label>
 <label>Definicija ugljikohidrata<select bind:value={carbDefinition}><option value="unknown">Nije potvrđena</option><option value="eu_available">EU deklaracija · UH odvojeni od vlakana</option><option value="total_including_fiber">Ukupni UH uključuju vlakna · potvrđeno na izvoru</option></select></label>
 <label>Metoda energije<select bind:value={energyMethod}><option value="declared">Deklarirana energija</option><option value="unknown">Nepoznata metoda</option><option value="usda_1008">USDA 1008</option><option value="atwater_general">Atwater opći faktori</option><option value="atwater_specific">Atwater specifični faktori</option></select></label>
 {#each Object.keys(nutrients) as k}<label>{nutrientLabels[k]} na {basisLabel}<input inputmode="decimal" bind:value={nutrients[k]} oninput={()=>{if(k==='kcal' && (provenance?.usda||barcode?.product||provenance?.openFoodFacts))energyMethod='unknown'}} placeholder="Nepoznato"/></label>{/each}
 <label>Alergeni (zarez)<input bind:value={allergens}/></label><label>Potvrđene prehrambene oznake<input bind:value={tags} placeholder="vegetarijansko, bez jaja"/></label>
 {#if !draft}
 <label class="nutrition-check"><input type="checkbox" bind:checked={known}/>Sastav i alergeni provjereni na izvoru</label>
 {/if}
 {:else}
 <label>Broj porcija<input required inputmode="decimal" aria-describedby="recipe-yield-hint" bind:value={portions}/></label>
 <p id="recipe-yield-hint" class="quiet">Na koliko porcija dijeliš navedene količine sastojaka?</p>
 {/if}</div>
 {#if mode==='food'}<details><summary>Postavke zaliha · opcionalno</summary>
 <label>Prag niske zalihe · {unit==='piece'?'kom':unit}<input inputmode="decimal" bind:value={minimum}/></label>
 <p class="quiet">Postavi količinu pri kojoj želiš upozorenje o niskoj zalihi. Vrijednost 0 isključuje upozorenje. Primjer za grame je prag od 200 g.</p>
 </details>{/if}
 {#if mode==='food'}<details><summary>Opcionalni mikronutrijenti · {basisLabel}</summary>{#each micros as micro,i}<div class="nutrition-ingredient"><label>Naziv mikronutrijenta<input required bind:value={micro.name}/></label><label>Vrijednost<input required inputmode="decimal" bind:value={micro.value}/></label><label>Jedinica<select bind:value={micro.unit}><option>mg</option><option>ug</option><option>g</option><option>IU</option></select></label><button type="button" class="btn" onclick={()=>micros=micros.filter((_,j)=>i!==j)}>Ukloni</button></div>{/each}<button type="button" class="btn" onclick={()=>micros.push({name:'',value:'',unit:'mg'})}>Dodaj mikronutrijent</button></details>{/if}
 {#if mode==='recipe'}
   <h4>Sastojci</h4>
   {#each ingredients as item,i}
     {@const ingredient=foods.find(food=>food.id===item.foodId)}
     <div class="nutrition-ingredient">
       <strong class="recipe-ingredient-name">{ingredient?.name??'Spremljeni sastojak'} <small>{fmt(ingredientEnergy[i])} kcal</small></strong>
       <label>Količina · {ingredient?.unit==='piece'?'kom':ingredient?.unit??'—'}<input required inputmode="decimal" bind:value={item.quantity}/></label>
       <button type="button" class="btn" aria-label={'Ukloni sastojak '+(i+1)} onclick={()=>ingredients=ingredients.filter((_,j)=>j!==i)}>Ukloni</button>
     </div>
   {/each}
   <label>Pronađi sastojak<input type="search" bind:this={ingredientSearch} bind:value={ingredientQuery}
     oninput={()=>pendingFood=null} onkeydown={event=>{if(event.key==='Enter')event.preventDefault()}}/></label>
   {#if pendingFood}
     <div class="nutrition-ingredient">
       <strong class="recipe-ingredient-name">{pendingFood.name}</strong>
       <label>Količina novog sastojka · {pendingFood.unit==='piece'?'kom':pendingFood.unit}
         <input bind:this={ingredientAmountInput} inputmode="decimal" bind:value={pendingAmount}
           onkeydown={event=>{if(event.key==='Enter'){event.preventDefault();void addIngredient()}}}/>
       </label>
       {#if pendingValid}<small>{fmt(pendingEnergy)} kcal</small>{/if}
       <button type="button" class="btn" disabled={!pendingValid||saving} onclick={addIngredient}>Dodaj sastojak</button>
     </div>
     <div class="nutrition-actions">
       {#if onIngredientReceipt}
         <small>{foodStockLabel(pendingFood,stock)}</small>
         <button type="button" class="btn" onclick={()=>{if(pendingFood)onIngredientReceipt?.(pendingFood)}}>Dodaj u zalihe</button>
       {/if}
       <button type="button" class="btn" onclick={()=>{pendingFood=null;ingredientSearch?.focus()}}>Odustani od odabira</button></div>
   {:else if ingredientQuery.trim()}
     {#if ingredientMatches.length}
       <ul class="meal-search-results" aria-label="Pronađeni sastojci">
         {#each ingredientMatches as ingredient (ingredient.id)}
           <li><button class="btn" type="button" onclick={()=>selectIngredient(ingredient)}>
             <span>{ingredient.name}</span><small>{foodStockLabel(ingredient,stock)} · {foodStateLabels[ingredient.state]??ingredient.state}</small>
           </button></li>
         {/each}
       </ul>
     {:else}
       <UsdaFoodPicker automatic name={ingredientQuery} apply={draft=>onIngredientPicker?.('catalog',selectIngredient,draft)}/>
     {/if}
   {/if}
   <div class="nutrition-actions">
     <button type="button" class="btn" disabled={saving} onclick={()=>onIngredientPicker?.('barcode',selectIngredient)}>Skeniraj barkod</button>
     <button type="button" class="btn" disabled={saving} onclick={()=>onIngredientPicker?.('catalog',selectIngredient)}>Nova namirnica ili USDA</button>
   </div>
   {#if ingredients.length}
     <div class="nutrition-actions recipe-summary-switch" role="group" aria-label="Nutritivne vrijednosti recepta">
       <button type="button" class="btn" aria-pressed={summaryMode==='whole'} onclick={()=>summaryMode='whole'}>Cijeli recept</button>
       <button type="button" class="btn" aria-pressed={summaryMode==='portion'} onclick={()=>summaryMode='portion'}>Po porciji</button>
     </div>
     {#if summaryMode==='portion'}<RecipePortionSummary {ingredients} {portions}/>
     {:else}
     <p>Broj porcija · {fmt(numericQuantity(portions)>0?numericQuantity(portions):null,3)}</p>
     <p class="quiet" aria-live="polite">
       {#if hasEnergy}
         {partialEnergy?'Najmanje ':''}{fmt(knownEnergy)} kcal ukupno
         {#if numericQuantity(portions)>0} · {partialEnergy?'najmanje ':''}{fmt(knownEnergy/numericQuantity(portions))} kcal po porciji{/if}
         {#if partialEnergy} · Djelomični podaci{/if}
       {:else}Energija sastojaka nije dostupna.{/if}
     </p>
     {/if}
   {/if}
   <label>Upute za pripremu · svaki korak u novom retku<textarea rows="3" bind:value={steps}></textarea></label>
   <details>
     <summary>Dodatne postavke recepta</summary>
     <div class="nutrition-fields">
       <label>Vrijeme · min<input inputmode="numeric" pattern="[0-9]+" bind:value={minutes}/></label>
       <label>Način pripreme<select bind:value={method}><option value="other">Ostalo</option><option value="instant_pot">Instant Pot</option><option value="one_pot">One-pot</option><option value="oven">Pećnica</option><option value="air_fryer">Air fryer</option></select></label>
       <label>Prehrambena oznaka<input bind:value={tags} placeholder="vegetarijansko, bez jaja"/></label>
       <label>Obrok<select bind:value={category}>{#each Object.entries(categories) as [key,label]}<option value={key}>{label}</option>{/each}</select></label>
     </div>
   </details>
 {/if}
 {#if error}<p class="error" role="alert">{error}</p>{/if}
 <div class="nutrition-actions">
   <button class="btn nutrition-primary" disabled={saving || selectingUsda || (matches.length>0 && !allowDuplicate)}>{food||recipe?'Spremi novu verziju':mode==='recipe'?'Spremi recept':savedLabel}</button>
   {#if mode==='recipe'&&!recipe}
     <button type="submit" value="log" class="btn" disabled={saving}>Spremi i evidentiraj porciju</button>
   {/if}
 </div>
</form>

<style>
 .recipe-summary-switch button[aria-pressed=true] {border-color:var(--cyan);font-weight:750}
 .recipe-ingredient-name small {display:block;font-weight:400}
 .recipe-ingredient-name {overflow-wrap:anywhere}
 @media(max-width:760px){.recipe-ingredient-name{grid-column:1/-1}}
</style>
