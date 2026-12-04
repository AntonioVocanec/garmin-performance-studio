<script lang="ts">
 import {onMount,tick} from 'svelte';
 import NutritionConsumption from './NutritionConsumption.svelte';
 import {foodStockLabel, matchingFoods, stockByFood} from '../lib/foodSearch';
 import {DashboardApiError} from '../lib/api';
 import {nutritionApi as api,validateShoppingPreview,type ShoppingPreviewItem,fmt,mealLabels,defaultMealEnabled,locationLabels,type Food,type Recipe,type Lot,type Entry,type Diary,type Profile,type ConsumptionReport,type Shopping,type Energy,type Overview,type CookingPreview,type Nutrients,type BarcodeProduct,type UsdaDraft} from '../lib/nutritionApi';
 import {nutritionGroupFor,nutritionViewForHash} from '../lib/nutritionViews';
 import DiaryCompletionDialog, {type DiaryCompletionSummary} from './DiaryCompletionDialog.svelte';
 import DailyEnergyCard from './DailyEnergyCard.svelte';
 import DailyMicronutrients from './DailyMicronutrients.svelte';
 import {dailyCalories,mealCalories} from '../lib/mealTargets';
 import MealSettingsDialog from './MealSettingsDialog.svelte';
 import DiaryEntryNutrients from './DiaryEntryNutrients.svelte';
 import DiaryMealCard from './DiaryMealCard.svelte';
 import NutritionProfile from './NutritionProfile.svelte';
 import PreviousMeals from './PreviousMeals.svelte';
 import UsdaFoodPicker from './UsdaFoodPicker.svelte';
 import CatalogEditor from './CatalogEditor.svelte';
 import BarcodePicker from './BarcodePicker.svelte';
 import NutritionCharts from './NutritionCharts.svelte';
 const nutrientTabs = [{id:'energy',label:'Energija'}, {id:'micros',label:'Vitamini i minerali'}] as const;
 type NutrientTab = typeof nutrientTabs[number]['id'];
 let nutrientTab = $state<NutrientTab>('energy');
 let nutrientTouch: {id:number;x:number;y:number}|null = null;

 function nutrientKey(event:KeyboardEvent){
   if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
   event.preventDefault();
   nutrientTab = event.key==='Home'?'energy':event.key==='End'?'micros':nutrientTab==='energy'?'micros':'energy';
   document.getElementById('nutrition-nutrient-tab-'+nutrientTab)?.focus();
 }
 function beginNutrientSwipe(event:PointerEvent){
   if(event.pointerType!=='touch'||!event.isPrimary)return;
   const target=event.target;
   if(target instanceof Element && target.closest('button,a,input,select,summary'))return;
   nutrientTouch={id:event.pointerId,x:event.clientX,y:event.clientY};
 }
 function endNutrientSwipe(event:PointerEvent){
   if(nutrientTouch?.id!==event.pointerId)return;
   const dx=event.clientX-nutrientTouch.x,dy=event.clientY-nutrientTouch.y;
   nutrientTouch=null;
   if(Math.abs(dx)<55||Math.abs(dx)<Math.abs(dy)*1.5)return;
   nutrientTab=dx<0?'micros':'energy';
 }

 let view=$state('overview'),active=$state(false),date=$state(''),loading=$state(false),busy=$state(false),error=$state(''),message=$state('');
 let foods=$state<Food[]>([]),recipes=$state<Recipe[]>([]),lots=$state<Lot[]>([]),profile=$state<Profile>({version:0}),diary=$state<Diary|null>(null),overviewResponse=$state<Overview|null>(null),lists=$state<Shopping[]>([]),energy=$state<Energy|null>(null);
 let trendsRevision=$state(0),sourceRefresh=$state(0);
 let history=$state<{id:string;operation_id:string;created_at:string;reason:string;delta:number;reversed_by:string|null}[]>([]);
 let foodEdit=$state<Food|null>(null),recipeEdit=$state<Recipe|null>(null),search=$state(''),recipeFilter=$state('');
 let editorOpen=$state(false),editorVersion=$state(0);
 let receiptDialog:HTMLDialogElement;
 let receiptSearch=$state<HTMLInputElement>(),receiptAmount=$state<HTMLInputElement>();
 let savingRecipe=$state(false);
 let ingredientDialog:HTMLDialogElement;
 let ingredientDraft=$state<UsdaDraft|null>(null);
 let logDraft=$state<UsdaDraft|null>(null);
 let ingredientPicker=$state<'barcode'|'catalog'|null>(null);
 let ingredientBarcode=$state<{code:string;product:BarcodeProduct|null}|null>(null);
 let savingIngredient=$state(false);
 let acceptIngredient:((food:Food)=>void)|undefined;
 let logRecipe=$state<Recipe|null>(null);
 let savingReceiptFood=$state(false);
 let receiptQuery=$state(''),receiptError=$state(''),receiptAddingFood=$state(false);
 let receiptFood=$state(''),receiptQuantity=$state(''),receiptLocation=$state('pantry'),receiptCost=$state(''),receiptDate=$state('');
 let logKind=$state('food'),logSource=$state(''),logQuantity=$state(''),logMeal=$state('lunch');
 type RecentFood = {foodId:string;quantity:string;unit:string;meals:Record<string,string>};
 let recentFoods=$state<RecentFood[]>([]);
 let mealViewport=$state<{height:number;top:number}>();
 let logSubmit=$state<HTMLButtonElement>();
 let continueAfterShortage=false;
 let prepRecipe=$state(''),prepQuantity=$state(''),prepLocation=$state('fridge'),prepMass=$state('');
 let prepRecipeVersion=$state<Recipe|null>(null),preparedDate=$state('');
 let scheduledRecipe=$state(''),scheduledQuantity=$state('1');
 let scheduleSelection=0;
 let prepPreview=$state<(CookingPreview & {fingerprint:string})|null>(null);
 let prepOptionalPositions=$state<number[]>([]);
 let scale=$state<Record<string,{portions:string;factor:string;feasible:boolean;ingredients:{name:string;unit:string;quantity:string;optional:boolean}[];nutrients:Nutrients;missing:{name:string;quantity:string}[];warnings:string[]}>>({});
 let schedule=$state<{id:string;planned_date:string;name:string;recipe_version_id:string;portions:number}[]>([]);
 let consumption=$state<ConsumptionReport|null>(null);
 let consumptionListSaved=$state(false);
 let scheduleId=$state<string|null>(null),plannedPrepDate=$state('');
 let shoppingPreview=$state<{items:ShoppingPreviewItem[];token:string}|null>(null);
 let shoppingStart=$state(''),shoppingEnd=$state('');
 let shoppingRevision=0;
 let aiRetry=$state(false);
 let aiLots=$state<string[]>([]),aiPreview=$state<{previewId:string;items:{name:string;quantity:string;unit:string}[];staticInstructions:string}|null>(null),aiConfirmed=$state(false),aiDrafts=$state<{id:string;recipe:{name:string;steps:string[];ingredients:{foodId:string;quantity:string}[]}}[]>([]);
 let controller:AbortController|undefined,energyController:AbortController|undefined;
 const titles:Record<string,string>={overview:'Moj dan',trends:'Trendovi prehrane',consumption:'Potrošnja zaliha',recipes:'Recepti',prep:'Meal Prep',portions:'Gotove porcije','ai-recipes':'AI recepti',inventory:'Zalihe',shopping:'Kupovina',catalog:'Katalog namirnica','inventory-history':'Povijest inventara'};
 let mealDialog: HTMLDialogElement;
 let completionSummary=$state<DiaryCompletionSummary|null>(null);
 let completionTrigger:HTMLElement|null=null;
 let mealReturnFocus:HTMLButtonElement|undefined;
 let profileDetails=$state<HTMLDetailsElement>();
 let logError=$state('');
 let editingEntry=$state<Entry|null>(null);
 let confirmEntryDelete=$state(false);
 let returnToEntry=false;
 let entryDeleteTrigger=$state<HTMLButtonElement>();
 let cancelEntryDeleteButton=$state<HTMLButtonElement>();
 let shortageFor=$state('');
 let shortages=$state<{name:string;unit:string;quantity:string}[]>([]);
 const logBody=$derived({date,meal:logMeal,kind:logKind,sourceId:logSource,quantity:logQuantity});
 const logFingerprint=$derived(JSON.stringify({entryId:editingEntry?.id,...logBody}));
 const confirmShortage=$derived(shortageFor===logFingerprint);
 let logSourceError=$state('');
 let mealPortions=$state<Lot[]>([]);
 let mealSourcesLoading=$state(false), profileReady=$state(false);
 let mealSourceRequest=0;
 let logSourceField=$state<HTMLSelectElement>();
 let logFoodSearch=$state<HTMLInputElement>();
 let logQuantityInput=$state<HTMLInputElement>();
 let logQuery=$state('');
 let logStock=$state<Map<string,number>|null>(null);
 let logAddingFood=$state(false);
 let previousMealsOpen=$state(false), repeatingMeal=$state(false);
 let previousMealsTrigger=$state<HTMLButtonElement>();
 let photoOpen=$state(false), photoLoading=$state(false), photoSaving=$state(false);
 let PhotoEditor=$state<typeof import('./MealPhotoEditor.svelte').default>();
 let photoTrigger=$state<HTMLButtonElement>();
 let logScanning=$state(false);
 let logBarcode=$state<{code:string;product:BarcodeProduct|null}|null>(null);
 let barcodeTrigger=$state<HTMLButtonElement>();
 let logReceiving=$state(false), logReceiptError=$state(''), logReceiptNotice=$state('');
 let logReceiptInput=$state<HTMLInputElement>();
 let savingLogFood=$state(false);
 const isDailyView=$derived(view==='overview');
 const overview=$derived(overviewResponse?.diary.date===date?overviewResponse:null);
 const stockOverview=$derived(overviewResponse?.diary.date===receiptToday()?overviewResponse:null);
 const mealChoices=$derived(Object.entries(mealLabels).map(([key,defaultName])=>({
   key, label:profile.mealSettings?.[key]?.name??defaultName,
   enabled:profile.mealSettings?.[key]?.enabled??defaultMealEnabled(key),
 })));
 const enabledMeals=$derived(mealChoices.filter(meal=>meal.enabled));
 const diaryMealLabels=$derived(Object.fromEntries(mealChoices.map(({key,label})=>[key,label])));
 const calorieGoal=$derived(dailyCalories(diary?.targets.calories));
 const caloriesByMeal=$derived(mealCalories(profile.mealTargets,calorieGoal,enabledMeals.map(meal=>meal.key)));
 const recipeCategories=$derived(Object.fromEntries(mealChoices
   .filter(meal=>meal.enabled||meal.key===(recipeEdit?.category??'lunch')).map(({key,label})=>[key,label])));
 const dayMeals=$derived(mealChoices.map(meal=>({
   ...meal, targetCalories:caloriesByMeal[meal.key], entries:diary?.entries.filter(entry=>entry.meal===meal.key)??[],
 })).filter(meal=>meal.enabled||meal.entries.length));
 const selectedPortion=$derived(logKind==='portion'?mealPortions.find(l=>l.id===logSource):undefined);
 const portionQuantity=$derived(Number(logQuantity.replace(',','.')));
 const nutritionSection=$derived('nutrition-'+view);
 const navigationGroup=$derived(nutritionGroupFor(nutritionSection));
 const navigationLinks=$derived([navigationGroup.primary,...navigationGroup.secondary]);
 function shift(day:string,n:number){const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)}
 function weekStart(day:string){return shift(day,-((new Date(day+'T12:00:00Z').getUTCDay()+6)%7))}
 const inventoryLots=$derived(lots);
 const matchingReceiptFoods=$derived(foods.filter(food=>
   food.name.toLocaleLowerCase('hr').includes(receiptQuery.trim().toLocaleLowerCase('hr'))));
 const shoppingRange=$derived({start:shoppingStart,end:shoppingEnd});
 const shoppingRangeValid=$derived(Boolean(shoppingStart&&shoppingEnd&&shoppingEnd>=shoppingStart));
 const receiptItem=$derived(foods.find(f=>f.id===receiptFood));
 const receiptUnit=$derived(receiptItem?.unit==='piece'?'kom':receiptItem?.unit??'');
 function recipeChoices(frozen:{id:string;name:string}|null){
   const choices=recipes.map(r=>({id:r.versionId,name:r.name}));
   if(frozen&&!choices.some(r=>r.id===frozen.id)){
     choices.push({id:frozen.id,name:frozen.name+' · spremljena verzija'});
   }
   return choices;
 }
 const options=$derived(logKind==='food'
   ? foods.map(f=>({id:f.id,name:f.name,unit:f.unit}))
   : logKind==='recipe'
     ? recipeChoices(logRecipe?{id:logRecipe.versionId,name:logRecipe.name}:null).map(r=>({...r,unit:'porcija'}))
     : mealPortions.map(l=>({id:l.id,name:`${l.name} · ${l.quantity} porcija`,unit:'porcija'})));
 const logHasQuery=$derived(Boolean(logQuery.trim()));
 const logFood=$derived(logKind==='food'?foods.find(food=>food.id===logSource):undefined);
 const logFoodMatches=$derived(matchingFoods(foods,logQuery,logStock));
 const recentChoices=$derived(recentFoods.flatMap(recent=>{
   const food=foods.find(item=>item.id===recent.foodId&&item.unit===recent.unit);
   return food?[{food,recent}]:[];
 }).sort((a,b)=>(b.recent.meals[logMeal]??'').localeCompare(a.recent.meals[logMeal]??'')));
 const showCameraActions=$derived(!previousMealsOpen&&!photoOpen&&!logScanning&&!logAddingFood&&!logReceiving&&!editingEntry&&logKind==='food');
 function recentFoodCalories(food:Food, quantity:string):number|null {
   const kcal=food.nutrients?.kcal;
   if(kcal==null)return null;
   const gramsPerUnit = food.nutritionData?.basis==='100ml'
     ? (food.unit==='ml'?1:null)
     : food.unit==='g'?1:food.gramsPerUnit;
   return gramsPerUnit==null?null:Number(kcal)*Number(quantity)*Number(gramsPerUnit)/100;
 }
 function suggestedFoodQuantity(food:Food){
   return recentFoods.find(item=>item.foodId===food.id&&item.unit===food.unit)?.quantity??'';
 }
 function chooseLogFood(food:Food, useRecent=false){
   logDraft=null;
   if(!foods.some(item=>item.id===food.id))foods=[...foods,food];
   logSource=food.id;
   logQuantity=suggestedFoodQuantity(food);
   shortageFor='';
   logReceiptNotice='';
   logQuery='';
   logSourceError='';
   logAddingFood=false;
   logBarcode=null;
   logScanning=false;
   void tick().then(()=>(useRecent&&logQuantity?logSubmit:logQuantityInput)?.focus());
 }
 function returnFromLogCatalog(){
   logDraft=null;
   logAddingFood=false;
   if(logBarcode){
     logBarcode=null;
     logScanning=true;
     return;
   }
   void tick().then(()=>logFoodSearch?.focus());
 }
 const prepChoices=$derived(recipeChoices(prepRecipeVersion?{id:prepRecipeVersion.versionId,name:prepRecipeVersion.name}:null));
 const selectedPrepRecipe=$derived(recipes.find(r=>r.versionId===prepRecipe)??prepRecipeVersion);
 const preparedLots=$derived(inventoryLots.filter(l=>l.batch_id));
 const availablePortions=$derived(new Map((overview?.portions??[]).map(l=>[l.id,l])));
 const portionCards=$derived([...preparedLots,...[...availablePortions.values()].filter(l=>!preparedLots.some(p=>p.id===l.id))]);
 const prepBody=$derived({recipeVersionId:prepRecipe,portions:prepQuantity,location:prepLocation,asOf:date,cookedMass:prepMass||null,scheduleId,optionalIngredientPositions:[...prepOptionalPositions].sort((a,b)=>a-b)});
 const shownRecipes=$derived(recipes.filter(r=>r.name.toLocaleLowerCase('hr').includes(search.toLocaleLowerCase('hr'))&&(!recipeFilter||r.tags.includes(recipeFilter))));
 const balance=$derived(
   diary?.date===date && energy?.date===date && diary.nutrients.kcal!=null && energy.totalCalories!=null
     ? Number(diary.nutrients.kcal)-energy.totalCalories : null
 );
 async function load(){if(!active||!date)return;const requestedDate=date,overviewDate=view==='inventory'?receiptToday():date,revision=contextRevision;controller?.abort();controller=new AbortController();const signal=controller.signal;loading=true;error='';
 if(view==='consumption'){
   consumption=null;
   consumptionListSaved=false;
   const end=requestedDate>receiptToday()?receiptToday():requestedDate;
   try{
     const report=await api<ConsumptionReport>(`/inventory/consumption?end=${end}`,'GET',undefined,signal);
     if(!signal.aborted&&revision===contextRevision&&date===requestedDate){
       if(report.end!==end)throw new Error('Datum primljenog izvještaja ne odgovara odabranom razdoblju.');
       consumption=report;
     }
   }catch(e){
     if(!signal.aborted&&revision===contextRevision)error=e instanceof Error?e.message:String(e);
   }finally{if(!signal.aborted&&revision===contextRevision)loading=false}
   return;
 }
 if(isDailyView||view==='trends'){
   if(view==='trends')trendsRevision++;
   const current=()=>active&&!signal.aborted&&revision===contextRevision&&date===requestedDate;
   const report=(section:string,e:unknown)=>{
     if(current())error=[error,section+' · '+(e instanceof Error?e.message:String(e))].filter(Boolean).join(' ');
   };
   profileReady=false;
   await Promise.all([
     api<Diary>(`/diary?date=${requestedDate}`,'GET',undefined,signal).then(async value=>{
       if(!current())return;
       if(value.date!==requestedDate)throw new Error('Datum primljenog dnevnika ne odgovara odabranom danu.');
       const reveal=!diary&&location.hash==='#nutrition-diary';
       diary=value;
       if(reveal){await tick();if(current())window.dispatchEvent(new Event('dashboard:content-updated'))}
     }).catch(e=>{if(current())diary=null;report('Dnevnik',e)}).finally(()=>{if(current())loading=false}),
     api<Profile>('/profile','GET',undefined,signal).then(value=>{
       if(current()){profile=value;profileReady=true}
     }).catch(e=>report('Profil prehrane',e)),
   ]);
   return;
 }
 try{const [f,r,l,p,d,o,sl,h,sch]=await Promise.all([api<Food[]>('/foods','GET',undefined,signal),api<Recipe[]>('/recipes','GET',undefined,signal),api<Lot[]>('/inventory','GET',undefined,signal),api<Profile>('/profile','GET',undefined,signal),api<Diary>(`/diary?date=${date}`,'GET',undefined,signal),api<Overview>(`/dashboard?date=${overviewDate}`,'GET',undefined,signal),api<Shopping[]>('/shopping/lists','GET',undefined,signal),api<typeof history>('/inventory/history','GET',undefined,signal),api<typeof schedule>('/prep/schedule','GET',undefined,signal)]);if(signal.aborted||date!==requestedDate||revision!==contextRevision||!active)return;
 if(d.date!==requestedDate){diary=null;throw new Error('Datum primljenog dnevnika ne odgovara odabranom danu. Osvježi prehranu.')}
 const revealDiary=!diary&&location.hash==='#nutrition-diary';
 foods=f;recipes=r;lots=l;profile=p;if(!prepQuantity&&p.prepPortions)prepQuantity=String(p.prepPortions);diary=d;overviewResponse=o.diary.date===overviewDate?o:null;lists=sl;history=h;schedule=sch;
 if(revealDiary){
   await tick();
   if(revision===contextRevision&&location.hash==='#nutrition-diary')window.dispatchEvent(new Event('dashboard:content-updated'));
 }}
 catch(e){if(!signal.aborted&&revision===contextRevision)error=e instanceof Error?e.message:String(e)}finally{if(!signal.aborted)loading=false}}
 async function loadEnergy(){
   energyController?.abort();
   energy=null;
   if(!active||!date||view==='consumption')return;
   const requestedDate=date,revision=contextRevision;
   energyController=new AbortController();
   const signal=energyController.signal;
   const unavailable:Energy={date:requestedDate,status:'unavailable',source:'Garmin',fetchedAt:null,
     totalCalories:null,activeCalories:null,restingCalories:null,localEstimate:null,provisional:false};
   try{
     const result=await api<Energy>(`/energy?date=${requestedDate}`,'GET',undefined,signal);
     if(signal.aborted||date!==requestedDate||revision!==contextRevision||!active)return;
     energy=result.date===requestedDate ? result : unavailable;
   }catch{
     if(!signal.aborted&&date===requestedDate&&revision===contextRevision&&active)energy=unavailable;
   }
 }
 function refresh(){
   if(active){invalidateShopping();void load();void loadEnergy()}
 }
 function refreshDashboard(){
   if(active&&view==='trends')sourceRefresh++;
   refresh();
 }
 let contextRevision=0;
 function clearNotices(){
  contextRevision++;error='';message='';logError='';
  completionSummary=null;
  mealDialog?.close();
  receiptDialog?.close();
  ingredientDialog?.close();
  if(profileDetails)profileDetails.open=false;
  prepPreview=null;preparedDate='';scheduleSelection++;invalidateShopping();scale={};
  aiPreview=null;aiConfirmed=false;aiRetry=false;
 }
 async function pickRecipeIngredient(mode:'barcode'|'catalog',choose:(food:Food)=>void,draft:UsdaDraft|null=null){
   ingredientDraft=draft;
   acceptIngredient=choose;
   ingredientBarcode=null;
   ingredientPicker=mode;
   await tick();
   if(view==='recipes'&&!ingredientDialog.open)ingredientDialog.showModal();
 }
 function chooseRecipeIngredient(food:Food){
   if(!ingredientDialog.open||view!=='recipes')return;
   if(!foods.some(item=>item.id===food.id))foods=[...foods,food];
   const choose=acceptIngredient;
   ingredientDialog.close();
   choose?.(food);
 }
 async function onRecipeSaved(saved:Recipe,logPortion:boolean){
   const index=recipes.findIndex(recipe=>recipe.id===saved.id);
   if(index===-1)recipes=[...recipes,saved];
   else recipes[index]=saved;
   recipeEdit=null;
   if(logPortion){
     location.hash='#nutrition-diary';
     openLinkedMeal({recipe:saved});
   }else await load();
 }
 async function confirmDiary(){
   if(!diary||busy)return;
   const day=date, complete=!diary.complete, revision=contextRevision;
   const trigger=document.activeElement instanceof HTMLElement?document.activeElement:null;
   let summary:DiaryCompletionSummary|undefined;
   await action(()=>api<Diary & {completionSummary?:DiaryCompletionSummary}>(`/diary/days/${day}`,'PUT',{complete}),
     complete?'Dan je potvrđen.':'Dnevnik je ponovno otvoren.',{
       apply:result=>{summary=result?.completionSummary},
     });
   if(complete&&revision===contextRevision&&summary?.date===day){
     completionTrigger=trigger;
     completionSummary=summary;
   }
 }
 function closeCompletion(){
   completionSummary=null;
   if(completionTrigger?.isConnected)completionTrigger.focus({preventScroll:true});
 }
 async function action<T>(
  work:()=>Promise<T>,
  success='Promjena je spremljena.',
  options:{apply?:(result:T)=>void;isCurrent?:()=>boolean;onError?:(error:unknown)=>void;showError?:boolean;reloadAfterSuccess?:boolean}={},
 ){
  if(busy)return;
  const revision=contextRevision;
  const isCurrent=()=>active&&revision===contextRevision&&(options.isCurrent?.()??true);
  busy=true;error='';message='';
  try{
   const result=await work();
   if(!isCurrent())return;
   options.apply?.(result);
   message=success;
   if(options.reloadAfterSuccess!==false)await load();
  }catch(e){
   if(isCurrent()){
    options.onError?.(e);
    if(options.showError!==false)error=e instanceof Error?e.message:String(e);
   }
  }finally{busy=false}
 }
 function invalidateShopping(){
   shoppingRevision++;
   shoppingPreview=null;
 }
 function resetShoppingRange(){
   shoppingStart=date?weekStart(date):'';
   shoppingEnd=shoppingStart?shift(shoppingStart,6):'';
 }
 async function previewShopping(e:SubmitEvent){
   e.preventDefault();
   if(!shoppingRangeValid)return;
   const range={...shoppingRange};
   invalidateShopping();
   const revision=shoppingRevision;
   await action(()=>api<{items:unknown;token:string}>('/shopping/preview?includeToken=true','POST',range),
     'Pregled manjka je spreman.',{
       reloadAfterSuccess:false,
       isCurrent:()=>revision===shoppingRevision,
       apply:result=>{
         const items=validateShoppingPreview(result?.items);
         if(!result||typeof result.token!=='string'||!/^[a-f0-9]{64}$/.test(result.token)){
           throw new Error('Podaci pregleda kupovine nisu valjani.');
         }
         shoppingPreview={items,token:result.token};
       },
     });
 }
 async function saveConsumptionShopping(items:{foodId:string;quantity:string}[]){
   if(!consumption||consumptionListSaved)return;
   const end=consumption.end;
   await action(()=>api('/shopping/lists/from-consumption','POST',{end,items}),
     'Popis prema potrošnji je spremljen.',{
       apply:()=>{consumptionListSaved=true},
       reloadAfterSuccess:false,
     });
 }
 async function createEmptyShopping(){
   await action(()=>api('/shopping/lists/empty','POST'),'Prazan popis za kupovinu je spremljen.');
 }
 async function saveShopping(){
   if(!shoppingPreview||!shoppingRangeValid)return;
   const body={...shoppingRange,previewToken:shoppingPreview.token};
   await action(()=>api('/shopping/lists','POST',body),'Popis za kupovinu je spremljen.',{
     apply:invalidateShopping,
     onError:e=>{if(e instanceof DashboardApiError&&e.status===409)invalidateShopping()},
   });
 }
 function navigate(){const previousView=view,wasActive=active;const hash=location.hash;active=document.querySelector('main.shell')?.getAttribute('data-active-view')==='nutrition'||hash.startsWith('#nutrition-')||hash==='#view-nutrition';view=nutritionViewForHash(hash);if(previousView!==view||wasActive!==active)clearNotices();if(active&&date&&(!diary||previousView!==view||!wasActive)){void load();if(energy?.date!==date)void loadEnergy()}}
 onMount(()=>{
   const input=document.getElementById('date') as HTMLInputElement;
   date=input.value;
   resetDateInputs();
   navigate();
   const viewport=window.visualViewport;
   const updateMealViewport=()=>{
     if(viewport)mealViewport={height:viewport.height,top:viewport.offsetTop};
   };
   updateMealViewport();
   viewport?.addEventListener('resize',updateMealViewport);
   viewport?.addEventListener('scroll',updateMealViewport);
   const changed=()=>{
     clearNotices();
     date=input.value;
     resetDateInputs();
     controller?.abort();
     energyController?.abort();
     energy=null;
     diary=null;
     overviewResponse=null;
     refresh();
   };
   window.addEventListener('dashboard:navigation',navigate);
   window.addEventListener('popstate',navigate);
   input.addEventListener('change',changed);
   document.getElementById('refresh')?.addEventListener('click',refreshDashboard);
   return()=>{
     viewport?.removeEventListener('resize',updateMealViewport);
     viewport?.removeEventListener('scroll',updateMealViewport);
     controller?.abort();
     energyController?.abort();
     window.removeEventListener('dashboard:navigation',navigate);
     window.removeEventListener('popstate',navigate);
     input.removeEventListener('change',changed);
     document.getElementById('refresh')?.removeEventListener('click',refreshDashboard);
   };
 });
 function resetDateInputs(){
   plannedPrepDate=date>receiptToday()?date:receiptToday();
   resetShoppingRange();
 }
 function receiptToday(){
   return new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Zagreb',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 }
 async function openReceipt(food?:Food){
   receiptAddingFood=false;
   receiptError='';
   receiptFood=food?.id??'';
   receiptQuery='';
   receiptQuantity='';
   receiptLocation='pantry';
   receiptDate=receiptToday();
   receiptCost='';
   receiptDialog.showModal();
   if(food){await tick();receiptAmount?.focus()}
 }
 async function returnToReceipt(food?:Food){
   if(!receiptDialog.open)return;
   if(food){
     if(!foods.some(item=>item.id===food.id))foods=[...foods,food];
     receiptFood=food.id;
     receiptQuery=food.name;
   }
   receiptAddingFood=false;
   await tick();
   if(receiptDialog.open){
     if(food)receiptAmount?.focus();
     else receiptSearch?.focus();
   }
 }
 async function saveReceipt(e:SubmitEvent){
   e.preventDefault();
   if(busy||!receiptItem)return;
   receiptError='';
   let saved=false;
   const body={foodId:receiptFood,quantity:receiptQuantity,location:receiptLocation,
     cost:receiptCost||null,receivedOn:receiptDate};
   await action(()=>api('/inventory/receipts','POST',body),'Namirnica je zaprimljena u zalihe.',{
     apply:()=>{saved=true},
     onError:e=>{receiptError=e instanceof Error?e.message:String(e)},
     showError:false,
   });
   if(saved)receiptDialog.close();
 }
 async function loadMealSource(){
   const request=++mealSourceRequest,kind=logKind,revision=contextRevision,day=date;
   const current=()=>request===mealSourceRequest&&revision===contextRevision&&active&&isDailyView&&day===date;
   mealSourcesLoading=true;
   logError='';
   try{
     if(kind==='food'){
       logStock=null;
       void api<RecentFood[]>(`/diary/recent-foods?date=${day}`).then(result=>{
         if(current())recentFoods=result;
       }).catch(()=>{ /* The catalogue remains searchable without recent suggestions. */ });
       void api<Lot[]>(`/inventory?asOf=${day}`).then(lots=>{
         if(current())logStock=stockByFood(lots);
       }).catch(()=>{ /* The catalogue remains searchable when stock is unavailable. */ });
       const result=await api<Food[]>('/foods');
       if(current())foods=result;
     }else if(kind==='recipe'){
       const result=await api<Recipe[]>('/recipes');
       if(current())recipes=result;
     }else{
       const result=await api<Lot[]>(`/prep/portions?asOf=${day}`);
       if(current())mealPortions=result;
     }
   }catch(e){
     if(current()){
       if(kind==='food')foods=[];else if(kind==='recipe')recipes=[];else mealPortions=[];
       logError=e instanceof Error?e.message:String(e);
     }
   }finally{if(current())mealSourcesLoading=false}
 }
 async function openMeal({
   source,entry,meal='lunch',trigger,deleteEntry=false,
 }: {source?:{portionId?:string;recipe?:Recipe};entry?:Entry;meal?:string;trigger?:HTMLButtonElement;deleteEntry?:boolean}={}){
   logError='';
   logSourceError='';
   shortageFor='';
   logQuery='';
   logAddingFood=false;
   logReceiving=false;
   logReceiptNotice='';
   editingEntry=entry??null;
   confirmEntryDelete=deleteEntry;
   returnToEntry=false;
   logRecipe=source?.recipe??null;
   logKind=source?.recipe?'recipe':source?.portionId?'portion':'food';
   logSource=source?.recipe?.versionId??source?.portionId??'';
   logQuantity=entry?.quantity??(source?'1':'');
   recentFoods=[];
   logMeal=entry||enabledMeals.some(choice=>choice.key===meal)?meal:(enabledMeals[0]?.key??'lunch');
   const revision=contextRevision;
   await tick();
   if(active&&isDailyView&&revision===contextRevision&&!mealDialog.open){
     // Some browsers do not focus a button when clicked. Establish the modal's return target.
     mealReturnFocus=trigger;
     if (!source) trigger?.focus({preventScroll:true});
     mealDialog.showModal();
     if(deleteEntry)cancelEntryDeleteButton?.focus({preventScroll:true});
     if(!entry){
       if(logKind==='food')logFoodSearch?.focus();
       void loadMealSource();
     }
   }
 }
 function openLinkedMeal(source:{portionId?:string;recipe?:Recipe}){
   // The dashboard handles the anchor at document level before opening the form.
   const day=date;
   requestAnimationFrame(()=>{if(isDailyView&&date===day)void openMeal({source,meal:source.recipe?.category??'lunch'})});
 }
 function mealClosed(){
   if(mealDialog.open)return;
   previousMealsOpen=false;
   logQuery='';
   logDraft=null;
   photoOpen=false;
   logScanning=false;
   logBarcode=null;
   if (active && isDailyView && document.activeElement===document.body) {
     const focusTarget=mealReturnFocus?.isConnected?mealReturnFocus:document.getElementById('nutrition-diary-heading');
     focusTarget?.focus({preventScroll:true});
   }
   editingEntry=null;
   confirmEntryDelete=false;
   returnToEntry=false;
   mealReturnFocus=undefined;
 }
 function askToDeleteEntry(){
   confirmEntryDelete=true;
   returnToEntry=true;
   logError='';
   void tick().then(()=>cancelEntryDeleteButton?.focus({preventScroll:true}));
 }
 function cancelEntryDelete(){
   if(!returnToEntry){mealDialog.close();return}
   confirmEntryDelete=false;
   logError='';
   void tick().then(()=>entryDeleteTrigger?.focus({preventScroll:true}));
 }
 async function deleteDiaryEntry(){
   const operation=editingEntry?.operation_id;
   if(!operation||busy||!confirmEntryDelete)return;
   logError='';
   const revision=contextRevision;
   let removed=false;
   await action(()=>api(`/operations/${encodeURIComponent(operation)}/reverse`,'POST'), 'Unos je obrisan.', {
     apply:()=>{removed=true},showError:false,
     onError:error=>{logError=error instanceof Error?error.message:String(error)},
   });
   if(removed&&revision===contextRevision&&mealDialog.open)mealDialog.close();
 }
 async function openMealPhoto(){
   if(photoLoading)return;
   photoLoading=true;
   const revision=contextRevision;
   try{
     PhotoEditor??=(await import('./MealPhotoEditor.svelte')).default;
     if(revision===contextRevision&&mealDialog.open)photoOpen=true;
   }catch{
     if(revision===contextRevision&&mealDialog.open)logError='Obrazac za fotografiju nije dostupan. Nastavi ručnim unosom.';
   }finally{photoLoading=false}
 }
 function returnFromPhoto(){
   photoOpen=false;
   void tick().then(()=>photoTrigger?.focus());
 }
 async function openLogReceipt(){
   logReceiptError='';
   logReceiving=true;
   await tick();
   logReceiptInput?.focus();
 }
 async function closeLogReceipt(){
   logReceiving=false;
   await tick();
   logQuantityInput?.focus();
 }
 async function saveLogReceipt(event:SubmitEvent){
   event.preventDefault();
   if(!logFood||busy)return;
   const fields=new FormData(event.currentTarget as HTMLFormElement);
   const foodId=logFood.id;
   const receivedOn=String(fields.get('receivedOn'));
   logReceiptError='';
   let saved=false;
   await action(()=>api('/inventory/receipts','POST',{
     foodId,
     quantity:String(fields.get('quantity')),
     location:String(fields.get('location')),
     receivedOn,
   }),'Namirnica je zaprimljena u zalihe.',{
     apply:()=>{saved=true;shortageFor=''},
     onError:e=>{logReceiptError=e instanceof Error?e.message:String(e)},
     showError:false,
     reloadAfterSuccess:false,
   });
   if(saved){
     logReceiptNotice=receivedOn>date
       ? 'Zaliha je spremljena. Datum primitka je poslije odabranog obroka.'
       : 'Zaliha je spremljena. Provjeri količinu obroka i potvrdi unos.';
     await closeLogReceipt();
     void loadMealSource();
   }
 }
 async function log(e:SubmitEvent){
   e.preventDefault();
   const form=e.currentTarget as HTMLFormElement;
   if(busy||confirmEntryDelete||(editingEntry?!editingEntry.quantityEditable:mealSourcesLoading))return;
   logError='';
   if (!editingEntry && !logSource) {
     logSourceError=logKind==='portion'?'Odaberi gotovu porciju.':logKind==='recipe'?'Odaberi recept.':'Odaberi namirnicu.';
     await tick();
     (logSourceField??logFoodSearch)?.focus();
     return;
   }
   logSourceError='';
   if (!form.reportValidity()) return;
   const fingerprint=logFingerprint;
   const revision=contextRevision;
   const addAnother=!editingEntry&&(confirmShortage?continueAfterShortage:e.submitter?.getAttribute('value')==='another');
   let saved=false;
   await action(
     ()=>editingEntry
       ? api(`/diary/entries/${editingEntry.id}/quantity`,'POST',{quantity:logQuantity,allowShortage:confirmShortage})
       : api('/diary/entries','POST',{...logBody,allowShortage:confirmShortage}),
     editingEntry?'Količina je ispravljena.':'Obrok je zabilježen.',
     {apply:()=>{saved=true},showError:false,
      onError:e=>{
        const details=e instanceof DashboardApiError
          ? e.details as {code?:string;shortages?:typeof shortages}|undefined : undefined;
        if(details?.code==='diary_stock_shortage'&&details.shortages){
          shortages=details.shortages;
          shortageFor=fingerprint;
          continueAfterShortage=addAnother;
        }else logError=e instanceof Error?e.message:String(e);
      }},
   );
   if(!saved||revision!==contextRevision||!mealDialog.open)return;
   if(!addAnother){mealDialog.close();return;}
   logKind='food';
   logSource='';
   logQuery='';
   logQuantity='';
   logReceiptNotice='';
   shortageFor='';
   await tick();
   if(revision===contextRevision&&mealDialog.open){
     logFoodSearch?.focus();
     void loadMealSource();
   }
 }
 async function lotAction(e:SubmitEvent,lot:Lot){e.preventDefault();const data=new FormData(e.currentTarget as HTMLFormElement);const kind=String(data.get('kind'));await action(()=>api(`/inventory/${kind}`,'POST',{lotId:lot.id,quantity:String(data.get('quantity')),reason:String(data.get('reason')),location:String(data.get('location')),expectedVersion:lot.version}))}
 async function purchase(e:SubmitEvent,item:Shopping['items'][number]){e.preventDefault();const f=new FormData(e.currentTarget as HTMLFormElement);await action(()=>api('/shopping/receive','POST',{itemId:item.id,quantity:String(f.get('quantity')),location:String(f.get('location')),cost:String(f.get('cost'))||null,expectedVersion:item.version,receivedOn:String(f.get('receivedOn'))||null}))}
 async function previewPrep(e:SubmitEvent){
  e.preventDefault();
  const body={...prepBody,optionalIngredientPositions:[...prepBody.optionalIngredientPositions]};
  const fingerprint=JSON.stringify(body);
  prepPreview=null;preparedDate='';
  await action(()=>api<CookingPreview>('/prep/preview','POST',body),
   'Provjeri sastojke i količine prije potvrde kuhanja.',{
    reloadAfterSuccess:false,
    isCurrent:()=>fingerprint===JSON.stringify(prepBody),
    apply:result=>{prepPreview={...result,fingerprint}},
   });
 }
 $effect(()=>{if(prepPreview&&prepPreview.fingerprint!==JSON.stringify(prepBody))prepPreview=null});
 async function commitPrep(){
  if(!prepPreview?.feasible||prepPreview.fingerprint!==JSON.stringify(prepBody))return;
  const fingerprint=prepPreview.fingerprint;
  const body={...prepBody,optionalIngredientPositions:[...prepBody.optionalIngredientPositions],previewToken:prepPreview.previewToken};
  await action(()=>api('/prep/batches','POST',body),
   'Kuhanje je potvrđeno; gotove porcije su u zalihama.',{
    isCurrent:()=>fingerprint===JSON.stringify(prepBody),
    apply:()=>{prepPreview=null;scheduleId=null;preparedDate=body.asOf},
    onError:e=>{if(e instanceof DashboardApiError&&(e.status===409||e.status===422))prepPreview=null},
   });
 }
 function scaleBody(form:HTMLFormElement){
  const data=new FormData(form);
  return {portions:String(data.get('portions'))||null,byInventory:data.get('byInventory')==='on',asOf:date};
 }
 async function previewScale(e:SubmitEvent,recipe:Recipe){
  e.preventDefault();
  const form=e.currentTarget as HTMLFormElement,body=scaleBody(form);
  const fingerprint=JSON.stringify(body),versionId=recipe.versionId;
  delete scale[recipe.id];
  await action(()=>api<(typeof scale)[string]>(`/recipes/${recipe.id}/scale-preview`,'POST',body),
   'Skaliranje je pregled, original je sačuvan.',{
    reloadAfterSuccess:false,
    isCurrent:()=>form.isConnected&&JSON.stringify(scaleBody(form))===fingerprint&&recipes.find(r=>r.id===recipe.id)?.versionId===versionId,
    apply:result=>{scale[recipe.id]=result},
   });
 }
 async function openUsdaEditor(){
  foodEdit=null;editorOpen=true;
  await tick();
  document.querySelector<HTMLInputElement>('.usda-picker input')?.focus();
 }
 function resetAi(){aiPreview=null;aiConfirmed=false;aiRetry=false;aiDrafts=[]}
 function selectedLots(){return JSON.stringify([...aiLots].sort())}
 async function previewAi(){
  const lotIds=[...aiLots],selection=selectedLots();
  resetAi();
  await action(()=>api<NonNullable<typeof aiPreview>>('/ai/preview','POST',{lotIds}),
   'Pregledaj namirnice prije potvrde.',{
    isCurrent:()=>selectedLots()===selection,
    apply:result=>{aiPreview=result},
   });
 }
 async function generateAi(){
  if(!aiPreview||!aiConfirmed)return;
  const previewId=aiPreview.previewId,selection=selectedLots();
  aiDrafts=[];
  await action(()=>api<{drafts:typeof aiDrafts}>('/ai/generate','POST',{previewId,confirmation:true}),
   'Prijedlozi su spremni za pregled.',{
    isCurrent:()=>aiConfirmed&&aiPreview?.previewId===previewId&&selectedLots()===selection,
    onError:()=>{resetAi();aiRetry=true},
    apply:result=>{aiDrafts=result.drafts;aiPreview=null;aiConfirmed=false},
   });
 }
 function setPrepRecipe(recipe:Recipe){
   scheduleId=null;
   scheduleSelection++;
   prepRecipeVersion=null;
   prepRecipe=recipe.versionId;
   prepQuantity=recipe.portions;
   prepOptionalPositions=[];
   prepPreview=null;
   preparedDate='';
 }
 async function loadScheduledPrep(item:(typeof schedule)[number]){
   const selection=++scheduleSelection;
   const revision=contextRevision;
   const id=item.recipe_version_id;
   error='';
   try{
     const recipe=recipes.find(r=>r.versionId===id)??await api<Recipe>(`/recipes/versions/${encodeURIComponent(id)}`);
     if(selection!==scheduleSelection||revision!==contextRevision||view!=='prep')return;
     setPrepRecipe(recipe);
     prepRecipeVersion=recipe;
     prepQuantity=String(item.portions/1000);
     scheduleId=item.id;
     await tick();
     document.getElementById('nutrition-prep-heading')?.focus();
   }catch(e){
     if(selection===scheduleSelection&&revision===contextRevision)error=e instanceof Error?e.message:String(e);
   }
 }
 async function savePrepSchedule(e:SubmitEvent){
   e.preventDefault();
   const body={plannedDate:plannedPrepDate,recipeVersionId:scheduledRecipe,portions:scheduledQuantity};
   await action(()=>api('/prep/schedule','POST',body),'Priprema je zakazana.',{
     apply:()=>{scheduledRecipe='';scheduledQuantity='1'},
   });
 }
 function sourceName(id:string){return foods.find(f=>f.id===id)?.name??'Namirnica'}

</script>

<div class="nutrition" class:daily-layout={isDailyView} aria-busy={loading||busy}>
 {#if active && navigationGroup.secondary.length}
 <nav class="nutrition-subnav" aria-label={'Odjeljci · '+navigationGroup.label}>
   {#each navigationLinks as link (link.id)}
     <a href={'#'+link.id} aria-current={link.id===nutritionSection?'page':undefined}>{link.label}</a>
   {/each}
 </nav>
 {/if}
 <div class="nutrition-toolbar">
   <div class="nutrition-heading">
     <h2>{titles[view]}</h2>
     <span class="badge"><time datetime={date}>{date}</time></span>
     {#if isDailyView && diary && (diary.complete || diary.entries.length)}
       <span class="badge">{diary.complete?'Potvrđen dan':'Dnevnik nije zaključen'}</span>
     {/if}
   </div>
   {#if active && view==='inventory'}
     <button class="btn nutrition-primary" onclick={()=>openReceipt()} disabled={loading||busy}>Zaprimi namirnicu</button>
   {/if}
   <button class="btn" onclick={refreshDashboard} disabled={loading}>Osvježi prehranu</button>
   {#if active && view!=='consumption'}<NutritionProfile ready={(!isDailyView&&view!=='trends')||profileReady} {profile} {date} onchange={load} bind:details={profileDetails}/>{/if}
 </div>
 {#if error}<div class="nutrition-notice error" role="alert">{error}</div>{/if}
 {#if message}<div class="nutrition-notice" role="status">{message}</div>{/if}
 {#if loading&&!diary}<div class="loading">Učitavam prehranu…</div>{/if}
 {#if active}
 {#if isDailyView && diary}
 <div class="nutrition-day">
   <section class="panel nutrition-nutrient-card" aria-label="Dnevni unos">
     <div class="nutrition-nutrient-tabs" role="tablist" aria-label="Dnevni unos hranjivih tvari">
       {#each nutrientTabs as tab (tab.id)}
         <button type="button" role="tab" id={'nutrition-nutrient-tab-'+tab.id}
           aria-controls={'nutrition-nutrient-panel-'+tab.id} aria-selected={nutrientTab===tab.id}
           tabindex={nutrientTab===tab.id?0:-1} onclick={()=>nutrientTab=tab.id} onkeydown={nutrientKey}>{tab.label}</button>
       {/each}
     </div>
     <div class="nutrition-nutrient-panels" role="group" onpointerdown={beginNutrientSwipe} onpointerup={endNutrientSwipe}
       onpointercancel={()=>nutrientTouch=null}>
       <div role="tabpanel" id="nutrition-nutrient-panel-energy" aria-labelledby="nutrition-nutrient-tab-energy"
         tabindex="0" hidden={nutrientTab!=='energy'}>
         <DailyEnergyCard {diary} {energy} settingsReady={profileReady} busy={busy||loading}
           onsettings={()=>{if(profileDetails){profileDetails.open=true;profileDetails.querySelector('summary')?.focus()}}}
           oncomplete={confirmDiary}/>
       </div>
       <div role="tabpanel" id="nutrition-nutrient-panel-micros" aria-labelledby="nutrition-nutrient-tab-micros"
         tabindex="0" hidden={nutrientTab!=='micros'}>
         {#key diary.date}
           <DailyMicronutrients labels={diaryMealLabels} items={diary.micronutrients} entries={diary.entries}/>
         {/key}
       </div>
     </div>
   </section>
   <article class="panel nutrition-day-meals" id="nutrition-diary">
     <div class="nutrition-diary-heading">
       <h3 id="nutrition-diary-heading" tabindex="-1">Dnevnik prehrane</h3>
       {#key date}<MealSettingsDialog {profile} goal={calorieGoal} disabled={busy||!profileReady} onsaved={updated=>profile=updated}/>{/key}
     </div>
     {#each dayMeals as meal (date+meal.key)}
       <DiaryMealCard {meal} {busy} {loading}
         onadd={trigger=>openMeal({meal:meal.key,trigger})}
         onentry={(entry,trigger)=>openMeal({entry,meal:meal.key,trigger})}
         onremove={(entry,trigger)=>openMeal({entry,meal:meal.key,trigger,deleteEntry:true})}/>
     {/each}
   </article>
 </div>
 {:else if view==='trends' && date}
 <article class="panel">
   <h3>Garmin energetski kontekst · odabrani dan</h3>
   <p class="quiet"><time datetime={date}>{date}</time> · {energy==null?'Učitavanje':energy.totalCalories==null?'Nedostupno':energy.provisional?'Potrošnja do zadnje sinkronizacije':energy.status==='partial'?'Djelomični Garminovi podaci':'Dostupno'}</p>
   <strong class="nutrition-value">{fmt(energy?.totalCalories,0)} <small>kcal ukupno</small></strong>
   <p>Aktivno {fmt(energy?.activeCalories,0)} kcal · mirovanje {fmt(energy?.restingCalories,0)} kcal</p>
   {#if diary?.date===date}
     <p>Uneseno {fmt(diary.nutrients.kcal,0)} kcal · {diary.complete?'Dnevnik je potpun':'Dnevnik je nepotpun'}</p>
     <p>Razlika (unos − potrošnja): {fmt(balance,0)} kcal</p>
   {/if}
   {#if energy?.localEstimate!=null}<p class="quiet">Procjena ukupne potrošnje do kraja dana · ≈{fmt(energy.localEstimate,0)} kcal</p>{/if}
 </article>
 <NutritionCharts {date} {energy} revision={trendsRevision} {sourceRefresh}/>

 {:else if view==='inventory'}
 {#if stockOverview && stockOverview.lowStock.length}
   <article class="panel">
     <h3>Upozorenja zaliha</h3>
     <ul class="nutrition-stock-alerts">
       {#each stockOverview.lowStock as food (food.id)}
         <li><strong>{food.name}</strong><span>Ispod minimalne zalihe od {food.minimumQuantity} {food.unit}</span></li>
       {/each}
     </ul>
   </article>
 {/if}
 <p class="quiet">Trenutačne zalihe.</p>
 <div class="nutrition-grid">{#each inventoryLots as lot (lot.id)}<article class="panel"><h3>{lot.name}</h3><strong class="nutrition-value">{lot.quantity} <small>{lot.unit}</small></strong><p>{locationLabels[lot.location]}</p><p>Raspoloživo {lot.availableQuantity??'—'} {lot.unit}</p><p class="quiet">Primitak ili priprema {lot.receivedOn??'datum nije poznat; zaliha je isključena iz raspoloživosti'}</p><details><summary>Otpad, premještanje ili korekcija</summary><form class="nutrition-form" onsubmit={(e)=>lotAction(e,lot)}><label>Operacija<select name="kind"><option value="waste">Otpad</option><option value="transfers">Premjesti količinu</option><option value="adjustments">Postavi ispravno stanje</option></select></label><label>Količina<input name="quantity" required inputmode="decimal"/></label><label>Lokacija<select name="location">{#each Object.entries(locationLabels) as [k,l]}<option value={k}>{l}</option>{/each}</select></label><label>Razlog<input name="reason" required maxlength="300"/></label><button class="btn" disabled={busy}>Potvrdi promjenu</button></form></details></article>{:else}<article class="panel"><p class="quiet">Nema namirnica na stanju. Odaberi Zaprimi namirnicu za prvi primitak.</p></article>{/each}</div>
 {:else if view==='ai-recipes'}
 <article class="panel"><h3>AI Recipe Assistant</h3><p class="quiet">Odaberi namirnice. Prije slanja prikazat će se točan sadržaj zahtjeva. AI budžet postavljaš u profilu.</p>{#each lots.filter(l=>l.food_id) as l}<label class="nutrition-check"><input type="checkbox" value={l.id} bind:group={aiLots} onchange={resetAi}/>{l.name} · {l.quantity} {l.unit}</label>{/each}<button class="btn" disabled={busy||!aiLots.length} onclick={previewAi}>{aiRetry?'Novi pregled za slanje':'Prikaži sadržaj za slanje'}</button>
 {#if aiPreview}<div class="nutrition-notice"><h4>OpenAI-ju se šalje</h4>{#each aiPreview.items as i}<p>{i.name} · {i.quantity} {i.unit}</p>{/each}<details><summary>Statičke upute</summary><p>{aiPreview.staticInstructions}</p></details><label class="nutrition-check"><input type="checkbox" bind:checked={aiConfirmed}/>Potvrđujem slanje prikazanih naziva i količina OpenAI-ju</label><button class="btn" disabled={busy||!aiConfirmed} onclick={generateAi}>Generiraj recepte</button></div>{/if}
 {#each aiDrafts as draft}<details class="nutrition-notice"><summary>{draft.recipe.name}</summary>{#each draft.recipe.ingredients as i}<p>{sourceName(i.foodId)} · {i.quantity}</p>{/each}<ol>{#each draft.recipe.steps as s}<li>{s}</li>{/each}</ol><button class="btn" disabled={busy} onclick={()=>action(()=>api(`/ai/drafts/${draft.id}/save`,'POST'))}>Spremi recept lokalno</button></details>{/each}</article>
 {:else if view==='catalog'}
 <details class="panel nutrition-details" bind:open={editorOpen}><summary>{foodEdit?'Uredi namirnicu':'Nova namirnica'}</summary>
 {#key JSON.stringify([date,foodEdit?.id,editorVersion])}
 <CatalogEditor mode="food" {foods} food={foodEdit} showLookup={editorOpen} onexisting={f=>{foodEdit=f;editorOpen=true}}
   onrefresh={load} onchange={async()=>{foodEdit=null;editorVersion++;message='Namirnica je spremljena u katalog.';await load()}}/>
 {/key}{#if foodEdit}<button type="button" class="btn" onclick={()=>foodEdit=null}>Završi uređivanje namirnice</button>{/if}</details>
 <details class="panel nutrition-details"><summary>Provjereni nutritivni izvori · USDA</summary>
 <p>Pronađi izvor i pregledaj vrijednosti u obrascu prije spremanja.</p>
 <button class="btn" onclick={openUsdaEditor}>Otvori USDA pretragu u obrascu</button></details>
 <details class="panel nutrition-details"><summary>Katalog namirnica · {foods.length}</summary>{#each foods as f}<div class="nutrition-row"><span>{f.name} · {f.state} · {f.source} · {f.retrievedAt??"datum izvora nije dostupan"}</span><button class="btn" onclick={()=>{foodEdit=f;editorOpen=true}}>Uredi</button></div>{:else}<p class="quiet">Katalog je prazan.</p>{/each}</details>
 {:else if view==='inventory-history'}
 <article class="panel"><h3>Promjene zaliha</h3>{#each history as h}<div class="nutrition-row"><span>{h.created_at} · {h.reason} · {fmt(h.delta/1000)}</span><button class="btn" disabled={busy||Boolean(h.reversed_by)} onclick={()=>action(()=>api(`/operations/${h.operation_id}/reverse`,'POST'))}>Poništi operaciju</button></div>{:else}<p class="quiet">Nema zaprimanja ni promjena zaliha.</p>{/each}</article>
 {:else if view==='recipes'}
 <div class="nutrition-fields"><label>Pretraži recepte<input type="search" bind:value={search}/></label><label>Prehrambena oznaka<input bind:value={recipeFilter} placeholder="Prazno za sve"/></label></div>
 <details class="panel nutrition-details" open={Boolean(recipeEdit)}>
   <summary>{recipeEdit?'Uredi recept':'Novi recept'}</summary>
   {#key recipeEdit?.id}
     <CatalogEditor mode="recipe" bind:saving={savingRecipe} {foods} recipe={recipeEdit} categories={recipeCategories} onIngredientReceipt={openReceipt} stock={stockByFood(inventoryLots)}
       {onRecipeSaved} onIngredientPicker={pickRecipeIngredient} recipeLogDate={date}/>
   {/key}
   {#if recipeEdit}<button class="btn" disabled={savingRecipe} onclick={()=>recipeEdit=null}>Završi uređivanje</button>{/if}
 </details>
 <div class="nutrition-grid">{#each shownRecipes as r}<article class="panel"><h3>{r.name}</h3><p>{r.portions} porcija{r.minutes==null?'':' · '+r.minutes+' min'}</p><p>{fmt(r.perPortion.kcal,0)} kcal · {fmt(r.perPortion.protein)} g proteina / porcija · {fmt(r.costPerPortion,2)} EUR</p><p class="quiet">{r.nutritionComplete?'Nutritivni podaci dostupni':'Nutritivni podaci nepotpuni'} · cijena prema zabilježenim nabavama</p><details><summary>Sastojci, izvori cijena i priprema</summary>{#each r.priceSources??[] as source}<p class="quiet">Nabavna cijena: {source.name} · {source.date}</p>{/each}{#each r.ingredients as i}<p>{sourceName(i.foodId)} · {i.quantity} {foods.find(f=>f.id===i.foodId)?.unit}</p>{/each}<ol>{#each r.steps as s}<li>{s}</li>{/each}</ol></details><div class="nutrition-actions"><a class="btn nutrition-primary" href="#nutrition-diary" onclick={()=>openLinkedMeal({recipe:r})}>Evidentiraj porciju</a><button class="btn" disabled={savingRecipe} onclick={()=>recipeEdit=r}>Uredi</button><button class="btn" disabled={busy} onclick={()=>action(()=>api(`/recipes/${r.id}/duplicate`,'POST'))}>Dupliciraj</button></div>
 <form class="nutrition-form" onsubmit={(e)=>previewScale(e,r)} oninput={()=>delete scale[r.id]} onchange={()=>delete scale[r.id]}><label>Željene porcije za pripremu<input name="portions" inputmode="decimal" value={r.portions}/></label><label class="nutrition-check"><input type="checkbox" name="byInventory"/>Najveći broj porcija prema zalihama</label><button class="btn" disabled={busy}>Pregled skaliranja</button></form>{#if scale[r.id]}<p>{scale[r.id].portions} porcija · faktor {scale[r.id].factor} · {scale[r.id].feasible?'izvedivo':'nedostaju sastojci'}</p>{#if scale[r.id].nutrients}
     <p>{fmt(scale[r.id].nutrients.kcal)} kcal za pripremu · {fmt(r.perPortion.kcal)} kcal po porciji</p>
   {/if}
   <ul aria-label="Sastojci za željeni broj porcija">
     {#each scale[r.id].ingredients??[] as item}
       <li>{item.name} · {fmt(item.quantity,3)} {item.unit==='piece'?'kom':item.unit}{item.optional?' · opcionalno':''}</li>
     {/each}
   </ul>
   {#each scale[r.id].missing as m}<p>{m.name}: nedostaje {m.quantity}</p>{/each}{/if}</article>{:else}<article class="panel">Nema recepata za ovaj filtar.</article>{/each}</div>
 {:else if view==='prep'}
 <article class="panel">
   <h3 id="nutrition-prep-heading" tabindex="-1">Priprema unaprijed</h3>
   <p class="quiet">Datum kuhanja · {date}. Pregled provjerava zalihe za ovaj dan.</p>
   {#if scheduleId}
     <div class="nutrition-notice nutrition-actions">
       <span>Preuzeto iz rasporeda · {schedule.find(item=>item.id===scheduleId)?.planned_date??'datum nije dostupan'}</span>
       <button class="btn" disabled={busy} onclick={()=>{scheduleId=null;prepPreview=null}}>Odvoji od rasporeda</button>
     </div>
   {/if}
   <form class="nutrition-form" onsubmit={previewPrep}>
     <fieldset class="nutrition-prep-fields" disabled={busy&&Boolean(prepPreview)}>
       <div class="nutrition-fields">
         <label>Recept<select required bind:value={prepRecipe} disabled={Boolean(scheduleId)}
           onchange={()=>{scheduleSelection++;prepRecipeVersion=null;prepOptionalPositions=[];prepPreview=null;preparedDate=''}}>
           <option value="">Odaberi</option>
           {#each prepChoices as recipe (recipe.id)}<option value={recipe.id}>{recipe.name}</option>{/each}
         </select></label>
         <label>Porcije<input required inputmode="decimal" bind:value={prepQuantity} readonly={Boolean(scheduleId)}/></label>
         <label>Gotova masa · g<input inputmode="decimal" bind:value={prepMass} placeholder="Izmjerena, opcionalno"/></label>
         <label>Lokacija<select bind:value={prepLocation}>{#each Object.entries(locationLabels) as [key,label]}
           <option value={key}>{label}</option>
         {/each}</select></label>

       </div>
       {#each selectedPrepRecipe?.ingredients??[] as ingredient,position}
         {#if ingredient.optional}
           <label class="nutrition-check"><input type="checkbox" value={position} bind:group={prepOptionalPositions}/>Uključi opcionalni sastojak · {sourceName(ingredient.foodId)}</label>
         {/if}
       {/each}
       <p class="quiet">Isključeni opcionalni sastojci izostaju iz potrošnje i kalorija. Najmanja količina je 0,001 inventarne jedinice.</p>
       <button class="btn nutrition-primary" disabled={busy}>Provjeri pripremu</button>
     </fieldset>
   </form>
   {#if prepPreview}
     <div class="nutrition-notice nutrition-cooking-preview">
       <h4>Pregled kuhanja</h4>
       <p><strong>{prepPreview.portions} porcija</strong> · {prepPreview.feasible?'sastojci su dostupni':'pregled nije spreman za potvrdu'}</p>
       {#each prepPreview.issues as issue}<p>{issue.message}</p>{/each}
       {#each prepPreview.warnings as warning}<p>{warning}</p>{/each}
       {#if prepPreview.ingredientAvailability}
         <dl class="nutrition-cooking-needs">
           {#each prepPreview.ingredientAvailability as ingredient (ingredient.foodId)}
             <div>
               <dt>{ingredient.name}</dt>
               <dd>Potrebno {ingredient.required} {ingredient.unit} · raspoloživo {ingredient.available} {ingredient.unit}
                 {#if Number(ingredient.missing)>0} · <strong>nedostaje {ingredient.missing} {ingredient.unit}</strong>{/if}
               </dd>
             </div>
           {/each}
         </dl>
       {:else}
         {#each prepPreview.ingredients as ingredient}<p>{ingredient.name} · potrebno {ingredient.quantity} {ingredient.unit}</p>{/each}
         {#each prepPreview.missing as item}<p>{item.name} · nedostaje {item.quantity} {item.unit}</p>{/each}
       {/if}
       <p>{fmt(prepPreview.nutrients.kcal,0)} kcal · proteini {fmt(prepPreview.nutrients.protein)} g · UH {fmt(prepPreview.nutrients.carbs)} g · masti {fmt(prepPreview.nutrients.fat)} g</p>
       <p>Trošak utrošenih zaliha {fmt(prepPreview.cost,2)} EUR · masa po porciji {fmt(prepPreview.massPerPortion)} g</p>
       <button class="btn nutrition-primary" disabled={busy||!prepPreview.feasible||prepPreview.fingerprint!==JSON.stringify(prepBody)}
         onclick={commitPrep}>Potvrdi kuhanje i potrošnju sastojaka</button>
     </div>
   {/if}
   {#if preparedDate===date}
     <a class="btn nutrition-link nutrition-result-link" href="#nutrition-portions">Otvori gotove porcije</a>
   {/if}
 </article>
 <article class="panel">
   <h3>Raspored pripreme</h3>
   <p class="quiet">Zakazivanje rezervira mjesto u rasporedu. Sastojci se troše tek potvrdom kuhanja.</p>
   <form class="nutrition-form" onsubmit={savePrepSchedule}>
     <div class="nutrition-fields">
       <label>Recept za zakazivanje<select required bind:value={scheduledRecipe} onchange={()=>{
         scheduledQuantity=recipes.find(recipe=>recipe.versionId===scheduledRecipe)?.portions??'1';
       }}>
         <option value="">Odaberi</option>
         {#each recipes as recipe (recipe.versionId)}<option value={recipe.versionId}>{recipe.name}</option>{/each}
       </select></label>
       <label>Porcije za zakazivanje<input required inputmode="decimal" bind:value={scheduledQuantity}/></label>
       <label>Planirani datum pripreme<input type="date" required min={receiptToday()} bind:value={plannedPrepDate}/></label>
     </div>
     <button class="btn" disabled={busy}>Zakaži pripremu</button>
   </form>
   {#each schedule as item (item.id)}
     <div class="nutrition-row">
       <span>{item.planned_date} · {item.name} · {fmt(item.portions/1000,3)} porcija</span>
       <div class="nutrition-actions">
         <button class="btn" disabled={busy||scheduleId===item.id} onclick={()=>loadScheduledPrep(item)}>Odaberi za kuhanje</button>
         <button class="btn" disabled={busy} onclick={()=>action(()=>api(`/prep/schedule/${item.id}`,'DELETE'),
           'Zakazana priprema je otkazana.',{apply:()=>{scheduleSelection++;if(scheduleId===item.id){scheduleId=null;prepPreview=null}}})}>Otkaži plan</button>
       </div>
     </div>
   {:else}
     <p class="quiet">Nema zakazanih priprema.</p>
   {/each}
 </article>
 {:else if view==='portions'}
 <div class="nutrition-grid">
   {#each portionCards as portion (portion.id)}
     {@const available=availablePortions.get(portion.id)}
     {@const physical=preparedLots.find(lot=>lot.id===portion.id)}
     <article class="panel">
       <h3>{portion.name}</h3>
       <strong class="nutrition-value">{fmt(available?.quantity??(overview?0:null),3)} <small>raspoloživih porcija</small></strong>
       <p>{locationLabels[portion.location]}</p>
       <p class="quiet">Fizički na stanju sada {fmt(physical?.quantity??0,3)} · priprema {portion.receivedOn??'datum nije dostupan'}</p>
       {#if available}
         <a class="btn nutrition-link" href="#nutrition-diary" onclick={()=>openLinkedMeal({portionId:portion.id})}>Zabilježi konzumaciju</a>
       {:else if overview}
         <p class="quiet">{portion.receivedOn&&portion.receivedOn>date?'Porcija nije bila pripremljena na odabrani dan.':'Porcija nije raspoloživa za odabrani datum.'}</p>
       {/if}
     </article>
   {:else}
     {#if !loading}<article class="panel"><p class="quiet">Nema gotovih porcija. Potvrđeno kuhanje stvara porcije za kasniju evidenciju.</p><a class="btn nutrition-link" href="#nutrition-prep">Otvori pripremu</a></article>{/if}
   {/each}
 </div>
 {:else if view==='consumption'}
 {#if loading}
   <p class="quiet" role="status">Učitavam potrošnju zaliha…</p>
 {:else if consumption}
   <NutritionConsumption report={consumption} {busy} saved={consumptionListSaved} oncreate={saveConsumptionShopping}/>
 {/if}
 {:else if view==='shopping'}
 <div class="nutrition-actions">
   <a class="btn nutrition-link nutrition-primary" href="#nutrition-consumption">Izradi popis iz potrošnje</a>
   <button class="btn" type="button" disabled={busy||loading} onclick={createEmptyShopping}>Novi prazan popis</button>
 </div>
 {#each lists as list (list.id)}<article class="panel"><h3>{list.name}</h3><details><summary>Ručno dodaj namirnicu</summary><form class="nutrition-form" onsubmit={(e)=>{e.preventDefault();const f=new FormData(e.currentTarget as HTMLFormElement);void action(()=>api(`/shopping/lists/${list.id}/items`,'POST',{foodId:String(f.get('foodId')),quantity:String(f.get('quantity')),packageSize:String(f.get('packageSize'))||null}))}}><label>Namirnica<select name="foodId" required><option value="">Odaberi</option>{#each foods as f}<option value={f.id}>{f.name} · {f.unit}</option>{/each}</select></label><label>Količina<input name="quantity" required inputmode="decimal"/></label><label>Veličina pakiranja<input name="packageSize" inputmode="decimal"/></label><button class="btn" disabled={busy}>Dodaj na listu</button></form></details>{#each list.items as item (item.id)}<details class="nutrition-notice"><summary>{item.name} · {fmt(item.quantity,3)} {item.unit} · {item.received?'zaprimljeno':item.checked?'kupljeno':'za kupnju'}</summary>
 {#if !item.received}<form class="nutrition-form" onsubmit={(e)=>{e.preventDefault();const f=new FormData(e.currentTarget as HTMLFormElement);void action(()=>api(`/shopping/items/${item.id}`,'PATCH',{quantity:String(f.get('quantity')),packageSize:String(f.get('packageSize'))||null,checked:f.get('checked')==='on',expectedVersion:item.version}))}}><label>Potrebna količina<input name="quantity" value={item.quantity} required inputmode="decimal"/></label><label>Veličina pakiranja<input name="packageSize" value={item.packageSize??''} inputmode="decimal"/></label>{#if item.packageSize}<p>Pakiranja: {fmt(Math.ceil(Number(item.quantity)/Number(item.packageSize)),0)}</p>{/if}<label class="nutrition-check"><input type="checkbox" name="checked" checked={item.checked}/>Kupljeno (još ne mijenja inventar)</label><button class="btn" disabled={busy}>Spremi stavku</button></form>
 <details><summary>Zaprimi kupljeno u inventar</summary>{#if item.archived}<p class="quiet">Primitak vraća namirnicu u aktivni katalog.</p>{/if}<form class="nutrition-form" onsubmit={(e)=>purchase(e,item)}><label>Datum stvarnog primitka<input type="date" name="receivedOn" value={receiptToday()} required/></label><label>Stvarno primljena količina · {item.unit==='piece'?'kom':item.unit==='portion'?'porcija':item.unit}<input name="quantity" value={item.quantity} required inputmode="decimal"/></label><label>Lokacija<select name="location">{#each Object.entries(locationLabels) as [k,l]}<option value={k}>{l}</option>{/each}</select></label><label>Ukupna cijena · EUR<input name="cost" inputmode="decimal"/></label><button class="btn" disabled={busy}>Potvrdi prijem u inventar</button></form></details>{/if}</details>{/each}</article>{:else}<article class="panel">Nema spremljenih popisa za kupovinu.</article>{/each}
 <article class="panel">
   <h3 id="nutrition-shopping-builder" tabindex="-1">Manjkovi za odabrano razdoblje</h3>
   <form class="nutrition-form" onsubmit={previewShopping}>
     <div class="nutrition-fields">
       <label>Početak razdoblja<input type="date" required bind:value={shoppingStart} oninput={invalidateShopping}/></label>
       <label>Kraj razdoblja<input type="date" required min={shoppingStart} bind:value={shoppingEnd} oninput={invalidateShopping}/></label>
     </div>
     <button class="btn" disabled={busy||!shoppingRangeValid}>Izračunaj manjkove</button>
   </form>
   {#if shoppingPreview}
     {#if !shoppingPreview.items.length}
       <p>Nema izračunatih manjkova za odabrano razdoblje.</p>
       <p class="quiet">Možeš izraditi praznu listu i ručno dodati namirnice.</p>
     {/if}
     {#each shoppingPreview.items as item}
       <p>{item.name}: nedostaje {fmt(item.quantity,3)} {item.unit} · {fmt(item.cost,2)} EUR · cijena {item.priceDate??'nepoznata'}</p>
     {/each}
     <button class="btn" disabled={busy} onclick={saveShopping}>{shoppingPreview.items.length?'Spremi novu listu':'Izradi praznu listu'}</button>
   {/if}
 </article>
 {/if}
 {/if}
 {#if completionSummary}<DiaryCompletionDialog summary={completionSummary} onclose={closeCompletion}/>{/if}
 <dialog class="panel nutrition-dialog" bind:this={receiptDialog}
   onclose={()=>{if(!receiptDialog.open)receiptAddingFood=false}} oncancel={(e)=>{if(busy||savingReceiptFood)e.preventDefault()}} aria-labelledby="nutrition-receipt-title">
   <article>
     {#if receiptAddingFood}
       <h3 id="nutrition-receipt-title">Nova namirnica</h3>
       <CatalogEditor mode="food" {foods} initialName={receiptQuery.trim()} showLookup bind:saving={savingReceiptFood}
         onexisting={returnToReceipt} onchange={returnToReceipt} onrefresh={load}/>
       <button class="btn" disabled={savingReceiptFood} onclick={()=>returnToReceipt()}>Natrag na primitak</button>
     {:else}
       <h3 id="nutrition-receipt-title">Prijem namirnica</h3>
       <form class="nutrition-form" onsubmit={saveReceipt}>
         <fieldset disabled={busy} class="nutrition-receipt-fields">
           {#if view==='recipes' && receiptItem}
             <strong>{receiptItem.name}</strong>
             <p class="quiet">Upiši stvarno primljenu količinu. Količinu sastojka za recept unosiš zasebno.</p>
           {:else}
           <label>Pronađi namirnicu<input bind:this={receiptSearch} type="search" maxlength="150"
             bind:value={receiptQuery} oninput={()=>{receiptFood=''}} placeholder="Npr. zobene pahuljice"/></label>
           <div class="nutrition-actions">
             <label>Namirnica<select required bind:value={receiptFood}>
               <option value="">Odaberi</option>
               {#each matchingReceiptFoods as food (food.id)}
                 <option value={food.id}>{food.name} · {food.unit==='piece'?'kom':food.unit}</option>
               {/each}
             </select></label>
             <button class="btn" type="button" onclick={()=>receiptAddingFood=true}>Nova namirnica</button>
           </div>
           {#if !matchingReceiptFoods.length}<p class="quiet">Nema podudaranja u katalogu. Možeš dodati novu namirnicu.</p>{/if}
           {/if}
           <div class="nutrition-fields">
             <label>Količina za prijem{receiptUnit?' · '+receiptUnit:''}<input bind:this={receiptAmount} required
               disabled={!receiptItem} inputmode="decimal" bind:value={receiptQuantity}/></label>
             <label>Lokacija<select bind:value={receiptLocation}>{#each Object.entries(locationLabels) as [key,label]}
               <option value={key}>{label}</option>
             {/each}</select></label>
             <label>Datum stvarnog primitka<input type="date" required max={receiptToday()} bind:value={receiptDate}/></label>

             <label>Nabavna cijena ukupno · EUR<input inputmode="decimal" bind:value={receiptCost} placeholder="Nepoznato"/></label>
           </div>
         </fieldset>
         {#if receiptError}<p class="error" role="alert">{receiptError}</p>{/if}
         <div class="nutrition-actions">
           <button class="btn nutrition-primary" disabled={busy||!receiptItem}>Potvrdi prijem</button>
           <button class="btn" type="button" disabled={busy} onclick={()=>receiptDialog.close()}>Odustani</button>
         </div>
       </form>
     {/if}
   </article>
 </dialog>
 <dialog class="panel nutrition-dialog" bind:this={ingredientDialog} aria-labelledby="recipe-ingredient-title"
   oncancel={event=>{if(savingIngredient)event.preventDefault()}}
   onclose={()=>{ingredientPicker=null;ingredientBarcode=null;acceptIngredient=undefined}}>
   <h3 id="recipe-ingredient-title">{ingredientPicker==='barcode'?'Skeniraj sastojak':'Nova namirnica za recept'}</h3>
   {#if ingredientPicker==='barcode'}
     <BarcodePicker {foods} onchoose={chooseRecipeIngredient} backLabel="Natrag na recept"
       oncreate={(code,product)=>{ingredientBarcode={code,product};ingredientPicker='catalog'}}
       onback={()=>ingredientDialog.close()}/>
   {:else if ingredientPicker==='catalog'}
     <CatalogEditor mode="food" {foods} initialDraft={ingredientDraft} showLookup={!ingredientBarcode&&!ingredientDraft} barcode={ingredientBarcode}
       bind:saving={savingIngredient} onexisting={chooseRecipeIngredient} savedLabel="Spremi i odaberi"
       onchange={async food=>{if(food)chooseRecipeIngredient(food)}} onrefresh={load}/>
     <button type="button" class="btn" disabled={savingIngredient} onclick={()=>ingredientDialog.close()}>Natrag na recept</button>
   {/if}
 </dialog>
 {#snippet quantityInput(unit:string)}
   <label>Količina · {unit==='piece'?'kom':unit==='portion'?'porcija':unit}
     <input required inputmode="decimal" bind:this={logQuantityInput} bind:value={logQuantity}/>
   </label>
 {/snippet}
 <dialog class="panel nutrition-dialog" class:meal-camera-dialog={showCameraActions}
   style:--meal-viewport-height={mealViewport?mealViewport.height+'px':undefined}
   style:--meal-viewport-top={mealViewport?mealViewport.top+'px':undefined}
   bind:this={mealDialog} onclose={mealClosed}
   oncancel={(event)=>{
     if(busy||savingLogFood||photoSaving||repeatingMeal)event.preventDefault();
     else if(confirmEntryDelete){event.preventDefault();cancelEntryDelete()}
   }} aria-labelledby="nutrition-meal-dialog-title">
   <header class="meal-dialog-header">
     <h3 id="nutrition-meal-dialog-title">{previousMealsOpen?'Prethodni obroci':photoOpen?'Fotografiraj obrok':logScanning?'Skeniraj barkod':logAddingFood?(logDraft?'Pregled USDA deklaracije':'Nova namirnica'):logReceiving?'Dodaj u zalihe':editingEntry?(confirmEntryDelete?'Obriši unos':'Detalji unosa'):'Dodaj obrok'}</h3>
     <button type="button" class="btn" disabled={busy||savingLogFood||photoSaving||repeatingMeal}
       onclick={()=>confirmEntryDelete?cancelEntryDelete():mealDialog.close()}>Zatvori</button>
   </header>
   {#if editingEntry && confirmEntryDelete}
     <p>Obrisati unos <strong>{editingEntry.name}</strong> ({fmt(editingEntry.quantity,3)} {editingEntry.unit==='piece'?'kom':editingEntry.unit==='portion'?'porcija':editingEntry.unit})?</p>
     {#if logError}<p class="error" role="alert">{logError}</p>{/if}
     <div class="nutrition-actions">
       <button class="btn" type="button" bind:this={cancelEntryDeleteButton} disabled={busy} onclick={cancelEntryDelete}>Otkaži</button>
       <button class="btn nutrition-delete-entry" type="button" disabled={busy} onclick={deleteDiaryEntry}>Obriši</button>
     </div>
   {:else if previousMealsOpen}
     <PreviousMeals {date} meal={logMeal} mealLabel={diaryMealLabels[logMeal]} bind:saving={repeatingMeal}
       onback={()=>{previousMealsOpen=false;void tick().then(()=>previousMealsTrigger?.focus())}}
       onsaved={()=>{mealDialog.close();void load()}}/>
   {:else if photoOpen && PhotoEditor}
     <PhotoEditor {date} meal={logMeal} mealLabel={diaryMealLabels[logMeal]} {foods} bind:saving={photoSaving} onback={returnFromPhoto}
       onfood={food=>{if(!foods.some(item=>item.id===food.id))foods=[...foods,food]}}
       onsaved={()=>{mealDialog.close();void load()}}/>
   {:else if logScanning}
     <BarcodePicker {foods} onchoose={chooseLogFood}
       oncreate={(code,product)=>{logBarcode={code,product};logScanning=false;logAddingFood=true}}
       onback={()=>{logScanning=false;void tick().then(()=>barcodeTrigger?.focus())}}/>
   {:else if logAddingFood}
     <CatalogEditor mode="food" {foods} initialDraft={logDraft} initialName={logQuery.trim()} bind:saving={savingLogFood}
       barcode={logBarcode} savedLabel="Spremi i odaberi" suggestSimilar={!logBarcode} stock={logStock} onexisting={chooseLogFood}
       onchange={async food=>{if(food)chooseLogFood(food)}} onrefresh={loadMealSource}/>
     <button class="btn" type="button" disabled={savingLogFood} onclick={returnFromLogCatalog}>Natrag na obrok</button>
   {:else if logReceiving && logFood}
     <p><strong>{logFood.name}</strong></p>
     <form class="nutrition-form" onsubmit={saveLogReceipt}>
       <div class="nutrition-fields">
         <label>Količina za zalihu · {logFood.unit==='piece'?'kom':logFood.unit}
           <input name="quantity" required inputmode="decimal" bind:this={logReceiptInput}/>
         </label>
         <label>Datum stvarnog primitka
           <input name="receivedOn" type="date" value={receiptToday()} max={receiptToday()} required/>
         </label>
         <label>Lokacija<select name="location">
           {#each Object.entries(locationLabels) as [key,label]}<option value={key}>{label}</option>{/each}
         </select></label>
       </div>
       <p class="quiet">Upiši stvarno primljenu količinu. Obrok potvrđuješ zasebno nakon primitka.</p>
       {#if logReceiptError}<p class="error" role="alert">{logReceiptError}</p>{/if}
       <div class="nutrition-actions">
         <button type="submit" class="btn nutrition-primary" disabled={busy}>Spremi zalihu</button>
         <button type="button" class="btn" disabled={busy} onclick={closeLogReceipt}>Natrag na obrok</button>
       </div>
     </form>
   {:else}
   <p class="quiet">Datum unosa · {date}</p>
   <form class="nutrition-form" novalidate onsubmit={log}>
   <div class="nutrition-fields">
     {#if editingEntry}
       <h4>{editingEntry.name}</h4>
       {#if editingEntry.quantityEditable}
         {@render quantityInput(editingEntry.unit)}
       {:else}
         <p>Količina · {fmt(editingEntry.quantity,3)} {editingEntry.unit==='piece'?'kom':editingEntry.unit==='portion'?'porcija':editingEntry.unit}</p>
       {/if}
       <DiaryEntryNutrients entry={editingEntry}/>
     {:else}
     {#if logKind==='portion'}
       <p>Gotova porcija</p>
     {:else}
     <label>Vrsta
       <select bind:value={logKind} onchange={()=>{logSource='';logQuantity=logKind==='food'?'':'1';logQuery='';logReceiptNotice='';logSourceError='';shortageFor='';void loadMealSource()}}>
         <option value="food">Namirnica</option>
         <option value="recipe">Recept</option>
       </select>
     </label>
     {/if}
     <div class="meal-lookup">
       {#if logKind==='food'}
         <label>Pretraži namirnice
           <input type="search" bind:this={logFoodSearch} bind:value={logQuery} maxlength="150"
             placeholder="Npr. zobene pahuljice ili mlijeko"
             aria-invalid={logSourceError?'true':undefined}
             aria-describedby={logSourceError?'meal-source-error':undefined}
             oninput={()=>{logSource='';logQuantity='';logReceiptNotice='';logSourceError='';shortageFor=''}}
             onkeydown={event=>{if(event.key==='Enter')event.preventDefault()}}/>
         </label>
       {/if}
       {#if logKind==='food' && !logHasQuery && !logSource}
         <button type="button" class="btn" bind:this={previousMealsTrigger} onclick={()=>previousMealsOpen=true}>Prethodni obroci</button>
       {/if}
       {#if logKind==='food' && !logHasQuery && !logSource && recentChoices.length}
         <p class="quiet">Nedavne namirnice</p>
         <ul class="meal-search-results meal-recent-results" aria-label="Nedavne namirnice">
           {#each recentChoices as {food,recent} (food.id)}
             {@const calories=recentFoodCalories(food,recent.quantity)}
             <li><button type="button" class="btn" onclick={()=>chooseLogFood(food,true)}>
               <span>{food.name}</span>
               <small>{fmt(recent.quantity,3)} {food.unit==='piece'?'kom':food.unit}{#if calories!=null}{' · '}{fmt(calories,1)} kcal{/if}</small>
             </button></li>
           {/each}
         </ul>
       {/if}
       {#if logKind==='food' && logHasQuery}
         {#if mealSourcesLoading}
           <p class="quiet" role="status">Učitavam katalog…</p>
         {:else if logFoodMatches.length}
           <ul class="meal-search-results" aria-label="Pronađene namirnice">
             {#each logFoodMatches as food (food.id)}
               <li><button type="button" class="btn" onclick={()=>chooseLogFood(food)}>
                 <span>{food.name}</span><small>{foodStockLabel(food,logStock)}</small>
               </button></li>
             {/each}
           </ul>
         {/if}
         <UsdaFoodPicker automatic name={logQuery} apply={draft=>{logDraft=draft;logAddingFood=true}}/>
       {:else if logKind!=='food' || logSource || !recentChoices.length}
       <label>Odaberi
         <select required disabled={mealSourcesLoading} bind:this={logSourceField} bind:value={logSource}
           aria-invalid={logSourceError?'true':undefined}
           aria-describedby={logSourceError?'meal-source-error':undefined}
           onchange={()=>{
             const food=foods.find(item=>item.id===logSource);
             if(logKind==='food')logQuantity=food?suggestedFoodQuantity(food):'';
             if(logKind==='recipe'&&logRecipe?.versionId!==logSource){
               logQuantity='1';
               logRecipe=recipes.find(item=>item.versionId===logSource)??null;
               void loadMealSource();
             }
             logSourceError='';logReceiptNotice='';shortageFor='';
           }}>
           <option value="">Odaberi</option>
           {#each options as o}<option value={o.id}>{o.name}</option>{/each}
         </select>
       </label>
       {/if}
       {#if logKind==='food' && !mealSourcesLoading}
         <div class="nutrition-actions">
           <button type="button" class="btn" onclick={()=>logAddingFood=true}>Dodaj namirnicu ručno</button>
         </div>
       {/if}
       {#if logSourceError}<p class="error meal-source-error" id="meal-source-error" role="alert">{logSourceError}</p>{/if}
     </div>
     {/if}
     {#if !editingEntry}
     {@render quantityInput(options.find(o=>o.id===logSource)?.unit??'jedinica')}
     <label>Obrok
       <select bind:value={logMeal}>{#each enabledMeals as meal (meal.key)}<option value={meal.key}>{meal.label}</option>{/each}</select>
     </label>
     {/if}
   </div>
 {#if !editingEntry && (logKind==='recipe'||logKind==='portion') && logSource}
   <div role="group" aria-label="Pojedene porcije" class="nutrition-actions">
     <strong>Pojedene porcije</strong>
     {#each ['0,5','1','2'] as amount}
       <button class="btn" type="button" disabled={busy} aria-pressed={portionQuantity===Number(amount.replace(',','.'))}
         onclick={()=>{logQuantity=amount;logError='';shortageFor=''}}>{amount}</button>
     {/each}
   </div>
   {#if logKind==='recipe' && logRecipe && logRecipe.versionId===logSource}
     <p class="quiet" aria-live="polite">Cijeli recept daje {fmt(logRecipe.portions,3)} porcija.
       {#if /^\d+(?:[.,]\d{1,3})?$/.test(logQuantity.trim()) && portionQuantity>0 && logRecipe.perPortion.kcal!=null}
         Odabrana količina · {fmt(Number(logRecipe.perPortion.kcal)*portionQuantity)} kcal.
       {/if}
     </p>
   {/if}
 {/if}
 {#if !editingEntry && selectedPortion}
   <p class="quiet">Raspoloživo {fmt(selectedPortion.quantity,3)} porcija na {date}.
   {#if portionQuantity>0 && portionQuantity<=Number(selectedPortion.quantity)}
     Nakon upisa ostat će {fmt(Number(selectedPortion.quantity)-portionQuantity,3)} porcija.
   {/if}</p>
 {/if}
 {#if confirmShortage}
   <div class="nutrition-notice" role="alert">
     <strong>Zalihe su preniske.</strong>
     <ul>{#each shortages as item}<li>{item.name} · nedostaje {fmt(item.quantity,3)} {item.unit==='piece'?'kom':item.unit==='portion'?'porcija':item.unit}</li>{/each}</ul>
     <p>Možeš spremiti obrok. Sa zalihe se skida raspoloživa količina.</p>
   </div>
 {/if}
 {#if logReceiptNotice}<p class="quiet" role="status">{logReceiptNotice}</p>{/if}
 {#if !editingEntry && logFood}
   <div class="nutrition-actions">
     {#if logStock}<span class="quiet">{foodStockLabel(logFood,logStock)} za odabrani dan</span>{/if}
     <button class="btn" type="button" disabled={busy||mealSourcesLoading} onclick={openLogReceipt}>Dodaj u zalihe</button>
   </div>
 {/if}
 {#if logError}<p class="error" role="alert">{logError}</p>{/if}
 <div class="nutrition-actions">
   {#if !editingEntry || editingEntry.quantityEditable}
   <button class="btn nutrition-primary" bind:this={logSubmit} disabled={busy||(!editingEntry&&mealSourcesLoading)}>{confirmShortage?'Spremi unatoč manjku':editingEntry?'Spremi količinu':'Potvrdi unos'}</button>
   {/if}
   {#if editingEntry?.operation_id}
     <button class="btn nutrition-delete-entry" type="button" bind:this={entryDeleteTrigger} disabled={busy} onclick={askToDeleteEntry}>Obriši unos</button>
   {/if}
   {#if !editingEntry && !confirmShortage}
     <button class="btn" type="submit" value="another" disabled={busy||mealSourcesLoading}>Spremi i dodaj još</button>
   {/if}
   <button class="btn" type="button" disabled={busy} onclick={()=>mealDialog.close()}>Odustani</button>
 </div></form>
 {#if showCameraActions}
   <div class="meal-camera-actions" role="group" aria-label="Brzi unos kamerom">
     <button type="button" class="btn" bind:this={barcodeTrigger} disabled={busy} onclick={()=>logScanning=true}>Skeniraj barkod</button>
     <button type="button" class="btn" bind:this={photoTrigger} disabled={photoLoading||busy} onclick={openMealPhoto}>Fotografiraj obrok</button>
   </div>
 {/if}
 {/if}
 </dialog>
</div>

<style>
 .nutrition-delete-entry {border-color:#b56b6b;color:#ffb1b1}
</style>
