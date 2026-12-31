<script lang="ts">
  import "./nutrition.css";
 import PieceQuantityHint from './PieceQuantityHint.svelte';
 import {knownPieceMass,preferredPieceUnit,piecesToGramInput,weighedPieceQuantity,type PieceQuantityUnit} from '../lib/pieceQuantity';
 import {syncDashboardDay} from '../lib/dashboardDate';
 import {captureOnBackground,captureToday,takeCheckpoint,takeToday,checkpointTab} from '../lib/tabResume';
 import {onMount,tick} from 'svelte';
 import {foodEnergyForQuantity,foodStateLabels,foodStockLabel, matchingFoods, normalizeSearchText, stockByFood} from '../lib/foodSearch';
 import PanelNotice from '../lib/PanelNotice.svelte';
 import AddLabel from './AddLabel.svelte';
 import DaySkeleton from './DaySkeleton.svelte';
 import {delayedDayFeedback} from '../lib/dayLoading';
 import {dailyRevision,changedNutrition,dailyRead,forgetDaily,freshDaily,onRemoteNutritionChange} from '../lib/dailyNutritionCache';
 import {finishSourceRefresh} from '../lib/sourceRefresh';
 import {DashboardApiError, refreshSources, zagrebToday as receiptToday} from '../lib/api';
 import SupplementDialog from './SupplementDialog.svelte';
 import {icon as toolIcon} from '../training/ui.js';
 import {recipeIcon} from './recipeIcons';
 import {massPortions} from '../lib/recipePortions';
 import {nutritionApi as api,readProfile,readDiary,type prepareDiary,fmt,mealLabels,defaultMealEnabled,locationLabels,type Food,type Recipe,type Lot,type Entry,type Diary,type Profile,type ConsumptionReport,type Energy,type CookingPreview,type Nutrients,type BarcodeProduct,type FoodSearchDraft,type RecentFood,recipeMethodLabels,type AiRecipeBrief,type AiRecipeDraft,type AiSubstitutionOption,substitutionMinutes,substitutionSteps} from '../lib/nutritionApi';
 import {nutritionGroupFor,nutritionViewForHash} from '../lib/nutritionViews';
 import DiaryCompletionDialog, {type DiaryCompletionSummary} from './DiaryCompletionDialog.svelte';
 import DailyEnergyCard from './DailyEnergyCard.svelte';
 import {readPhotoDraft,savePhotoDraft} from '../lib/mealPhotoDraft';
 import {dailyCalories,mealCalories} from '../lib/mealTargets';
 import MealSettingsDialog from './MealSettingsDialog.svelte';
 import DiaryEntryNutrients from './DiaryEntryNutrients.svelte';
 import DiaryMealCard from './DiaryMealCard.svelte';
 import SupplementMeal from './SupplementMeal.svelte';
 import MealPhotoDialog from './MealPhotoDialog.svelte';
 import NutritionProfile from './NutritionProfile.svelte';
 import {takeNutritionSettings} from '../profile/navigation';
 import PreviousMeals from './PreviousMeals.svelte';
 import {recipeIngredientName} from '../lib/nutritionApi';
 import RecipeProgress from './RecipeProgress.svelte';
 import aiPreferenceCatalog from '../../../nutrition/ai-recipe-preferences.json';
 import FoodSearchPicker from './UsdaFoodPicker.svelte';
 import CatalogEditor from './LazyCatalogEditor.svelte';
 import BarcodePicker from './BarcodePicker.svelte';
 import StockFoodSearch from './StockFoodSearch.svelte';
 import NutritionCalendar, {type CalendarPreference} from './NutritionCalendar.svelte';
 let {openingDay=null}:{openingDay?:ReturnType<typeof prepareDiary>|null}=$props();
 const calendarPreferenceKey='nutrition-calendar-reference';
 let calendarPreference=$state<CalendarPreference>({mode:'garmin',budget:null});
 function saveCalendarPreference(preference:CalendarPreference){
   calendarPreference=preference;
   try{localStorage.setItem(calendarPreferenceKey,JSON.stringify(preference))}catch{/* The session choice still works. */}
 }
 const nutrientTabs = [{id:'energy',label:'Energija'}, {id:'micros',label:'Vitamini i minerali'}] as const;
 type NutrientTab = typeof nutrientTabs[number]['id'];
 let nutrientTab = $state<NutrientTab>('energy');
 let openedMicrosDate = $state('');
 $effect(() => { if (nutrientTab === 'micros' && diary) openedMicrosDate = diary.date; });
 let nutrientTouch: {id:number;x:number;y:number}|null = null;

 function nutrientKey(event:KeyboardEvent){
   if(event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
   if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
   event.preventDefault();
   nutrientTab = event.key==='Home'?'energy':event.key==='End'?'micros':nutrientTab==='energy'?'micros':'energy';
   document.getElementById('nutrition-nutrient-tab-'+nutrientTab)?.focus();
 }
 function beginNutrientSwipe(event:PointerEvent){
   if(event.pointerType!=='touch'||!event.isPrimary)return;
   const target=event.target;
   // A compact micronutrient row is itself a summary and spans the whole panel.
   if(target instanceof Element && target.closest('button,a,input,select,summary:not([data-nutrient-swipe])'))return;
   nutrientTouch={id:event.pointerId,x:event.clientX,y:event.clientY};
 }
 function endNutrientSwipe(event:PointerEvent){
   if(nutrientTouch?.id!==event.pointerId)return;
   const dx=event.clientX-nutrientTouch.x,dy=event.clientY-nutrientTouch.y;
   nutrientTouch=null;
   if(Math.abs(dx)<55||Math.abs(dx)<Math.abs(dy)*1.5)return;
   nutrientTab=dx<0?'micros':'energy';
 }

 let calendarDay=$state(receiptToday());
 let view=$state('overview'),active=$state(false),date=$state(''),loading=$state(false),busy=$state(false),error=$state('');
 let dayFeedback=$state<'quiet'|'visible'|'slow'>('quiet'), dayLoadFailed=$state(false), dayArrived=$state(false);
 let nutrientPanels=$state<HTMLDivElement>(), mealsPanel=$state<HTMLElement>();
 let panelHeight=$state<number>(), mealsHeight=$state<number>();
 const slowDayMessage='Čekamo odgovor poslužitelja za dnevnik odabranog dana.';

 let foods=$state.raw<Food[]>([]),recipes=$state<Recipe[]>([]),lots=$state.raw<Lot[]>([]),profile=$state<Profile>({version:0}),diary=$state<Diary|null>(null),energy=$state<Energy|null>(null);
 let stockDate=$state('');
 let physicalStockRead=0, physicalStockRetry=$state(false);
 let trendsRevision=$state(0),sourceRefresh=$state(0);
 type StockChange={id:string;operation_id:string;operation_type:string;created_at:string;event_date:string|null;reason:string;delta:number;reversed_by:string|null;name:string;unit:string;location:string};
 let history=$state<StockChange[]>([]);
 const historyGroups=$derived.by(()=>{
   // The server reverses a whole operation, including both sides of a transfer.
   const groups=new Map<string,StockChange[]>();
   for(const change of history){
     const rows=groups.get(change.operation_id);
     if(rows)rows.push(change);
     else groups.set(change.operation_id,[change]);
   }
   return Array.from(groups.values());
 });
 const changeDate=new Intl.DateTimeFormat('hr-HR',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Zagreb'});
 const diaryDate=new Intl.DateTimeFormat('hr-HR',{dateStyle:'medium',timeZone:'UTC'});
 const changeLabels:Record<string,string>={receipt:'Prijem',transfer:'Premještanje',reversal:'Poništenje',
   consumption:'Potrošnja',cooking:'Priprema',prepared:'Gotove porcije'};
 function changeLabel(change:StockChange){
   if(change.operation_type==='adjustment')return 'Ispravak · '+change.reason;
   return changeLabels[change.reason]??change.reason.replace(/^waste: /,'Otpis · ');
 }
 let photoFood=$state(false);
 let stockBarcodeOpen=$state(false), stockSearchOpen=$state(false);
 let stockBarcode=$state<{code:string;product:BarcodeProduct|null;scanLabel?:boolean}|null>(null);
 let stockDraft=$state<FoodSearchDraft|null>(null);
 let stockDialogOwner=0;
 let closeOwnedStockDialog=$state<()=>void>(()=>{});
 function closeStockFood(){stockDialogOwner++;foodEdit=null;photoFood=false;stockBarcodeOpen=false;stockBarcode=null;stockSearchOpen=false;stockDraft=null}
 function openStockFood(mode:'barcode'|'photo'|'search'|'edit',food:Food|null=null){
   catalogNotice=null;closeStockFood();
   const owner=stockDialogOwner;
   closeOwnedStockDialog=()=>{if(owner===stockDialogOwner)closeStockFood()};
   if(mode==='barcode')stockBarcodeOpen=true;
   else if(mode==='photo')photoFood=true;
   else if(mode==='search')stockSearchOpen=true;
   else foodEdit=food;
 }
 async function chooseStockBarcode(food:Food){
   const revision=contextRevision;
   closeStockFood();
   await tick();
   if(active && revision===contextRevision && view==='catalog')await openReceipt(food);
 }
 let foodEdit=$state<Food|null>(null),recipeEdit=$state<Recipe|null>(null),search=$state(''),recipeFilter=$state('');
 let savingDeclaration=$state(false);
 let catalogNotice=$state<{id:string;text:string}|null>(null);
 let receiptDialog:HTMLDialogElement;
 let receiptAmount=$state<HTMLInputElement>();
 let recipeAction=$state('');
 let savingRecipe=$state(false);
 let recipeDialog=$state<HTMLDialogElement>(), recipeDialogTitle=$state<HTMLHeadingElement>();
 let recipeEditTrigger:HTMLButtonElement|undefined;
 let recipeDraft=$state<AiRecipeDraft|null>(null);
 // Keep the user's expansion independent of late recipe list updates.
 let recipeOpen=$derived(Boolean(recipeDraft));
 let newRecipeDetails=$state<HTMLDetailsElement>();
 let confirmRecipeDiscard=$state(false);
 let recipeDiscardOwner=0;
 let closeRecipeDiscard=$state<()=>void>(()=>{});
 function askRecipeDiscard(event?:MouseEvent){
   if(!recipeOpen)return;
   event?.preventDefault();if(savingRecipe||confirmRecipeDiscard)return;
   const owner=++recipeDiscardOwner;
   closeRecipeDiscard=()=>{if(owner===recipeDiscardOwner){recipeDiscardOwner++;confirmRecipeDiscard=false}};
   confirmRecipeDiscard=true;
 }
 async function discardRecipe(){
   if(savingRecipe)return;
   recipeDiscardOwner++;confirmRecipeDiscard=false;recipeDraft=null;recipeOpen=false;
   await tick();checkpointTab();newRecipeDetails?.querySelector('summary')?.focus({preventScroll:true});
 }
 let adoptedDrafts=$state<Record<string,boolean>>({});
 let ingredientDialog:HTMLDialogElement;
 let ingredientDraft=$state<FoodSearchDraft|null>(null);
 let logDraft=$state<FoodSearchDraft|null>(null);
 let ingredientPicker=$state<'barcode'|'catalog'|null>(null);
 let ingredientBarcode=$state<{code:string;product:BarcodeProduct|null;scanLabel?:boolean}|null>(null);
 let savingIngredient=$state(false);
 let acceptIngredient:((food:Food)=>void)|undefined;
 type RecipeChoice=Pick<Recipe,'versionId'|'name'|'portions'|'perPortion'>;
 let mealRecipes=$state<RecipeChoice[]>([]);
 let logRecipe=$state<RecipeChoice|null>(null);
 let receiptError=$state('');
 let receiptFood=$state(''),receiptQuantity=$state(''),receiptLocation=$state('pantry'),receiptCost=$state(''),receiptDate=$state('');
 let logKind=$state('food'),logSource=$state(''),logQuantity=$state(''),logMeal=$state('lunch');
 let recentFoods=$state<RecentFood[]>([]);
 let mealViewport=$state<{height:number;top:number;compact:boolean}>();
 let logSubmit=$state<HTMLButtonElement>();
 let logRecipeSearch=$state<HTMLInputElement>();
 let continueAfterShortage=false;
 let prepRecipe=$state(''),prepQuantity=$state(''),prepLocation=$state('fridge'),prepMass=$state('');
 let prepRecipeVersion=$state<Recipe|null>(null),preparedDate=$state('');
 let scheduledRecipe=$state(''),scheduledQuantity=$state('1');
 let scheduleSelection=0;
 let prepPreview=$state<(CookingPreview & {fingerprint:string})|null>(null);
 let prepOptionalPositions=$state<number[]>([]);
 let schedule=$state<{id:string;planned_date:string;name:string;recipe_version_id:string;portions:number}[]>([]);
 let consumption=$state<ConsumptionReport|null>(null);
 let consumptionError=$state('');
 let consumptionList=$state<{id:string;focus:boolean}|null>(null);
 let scheduleId=$state<string|null>(null),plannedPrepDate=$state('');
 let aiRetry=$state(false);
 let aiPortionMode=$state<'count'|'mass'|'ai'>('count');
 let aiCookedMass=$state(''),aiServingMass=$state('');
 const aiMassResult=$derived(massPortions(aiCookedMass,aiServingMass));
 let aiPortions=$state('2'),aiMeal=$state('lunch'),aiNotes=$state('');
 let aiPreferences=$state<string[]>([]),aiStockOnly=$state(false);
 const aiPreferenceConflict=$derived(aiPreferenceCatalog.conflicts.find(pair=>pair.every(id=>aiPreferences.includes(id))));
 const aiPreferenceLabel=(id:string)=>aiPreferenceCatalog.groups.flatMap(group=>group.items).find(item=>item.id===id)?.label??id;
 let aiCalories=$state<number>(),aiMinutes=$state<number>(),aiMethod=$state<''|keyof typeof recipeMethodLabels>('');
 const aiHeatingConflict=$derived(aiPreferences.includes('no-cook')&&aiPreferenceCatalog.heatingMethods.includes(aiMethod));
 let aiPreview=$state<{previewId:string;brief:AiRecipeBrief;staticInstructions:string;quickInstructions?:string[];stockItems?:{stockRef:number;name:string;quantity:string;unit:string;state:string}[]}|null>(null),aiConfirmed=$state(false);
 let aiDrafts=$state<AiRecipeDraft[]>([]);
 let aiUndo=$state<{id:string;recipe:AiRecipeDraft['recipe']}|null>(null);
 let aiRevision=0;
 let controller:AbortController|undefined,energyController:AbortController|undefined;
 const titles:Record<string,string>={overview:'Moj dan',trends:'Trendovi prehrane',consumption:'Potrošnja zaliha',recipes:'Moji recepti',prep:'Meal Prep',portions:'Gotove porcije','ai-recipes':'AI recepti',catalog:'Zalihe namirnica','catalog-supplements':'Zalihe dodataka prehrani','inventory-history':'Povijest zaliha'};
 const stockDescriptions:Partial<Record<string,string>>={
   catalog:'Radnje: ⋮ ili dugi pritisak.',
   'catalog-supplements':'Radnje: ⋮ ili dugi pritisak.',
   consumption:'Potrošnja: 30 dana do odabranog datuma.',
   'inventory-history':'Primitci, potrošnja i premještanja. Promjene se mogu poništiti.',
 };
 let mealDialog: HTMLDialogElement;
 // The closed dialog must not duplicate the whole food catalogue as hidden options.
 let mealFormMounted=$state(false);
 let completionSummary=$state<DiaryCompletionSummary|null>(null);
 let completionTrigger:HTMLElement|null=null;
 let mealReturnFocus:HTMLButtonElement|undefined;
  let keyboardMealReturn: {button:HTMLButtonElement,day:string,hash:string}|null=null;
  let keyboardMealDismissed=false;
 let profileEditor:{closeSettings:()=>void;openFromProfile:()=>void}|undefined=$state();
 $effect(()=>{if(active&&isDailyView&&profileReady&&profileEditor&&takeNutritionSettings())profileEditor.openFromProfile();});
 let logError=$state('');
 let editingEntry=$state<Entry|null>(null);
 let logEntryUnit=$state<PieceQuantityUnit>('piece');
 let pickedFoodRevision=$state<{id:string;version:number}|null>(null);
 let confirmEntryDelete=$state(false);
 const compactEntry=$derived(!!mealViewport?.compact && !!editingEntry?.quantityEditable && !confirmEntryDelete);
 // Reframe once when the keyboard opens or the field regains focus after
 // scrolling the details. Never reposition on keystrokes or pinch zoom.
 function frameQuantity(){
   if(!compactEntry || !mealDialog?.open || document.activeElement!==logQuantityInput)return;
   const macros=mealDialog.querySelector('.entry-fields > section > dl');
   if(!macros || !logQuantityInput)return;
   const bounds=mealDialog.getBoundingClientRect();
   const fieldTop=logQuantityInput.getBoundingClientRect().top;
   const bottom=macros.getBoundingClientRect().bottom;
   const offset=mealDialog.scrollTop;
   mealDialog.scrollTop=Math.min(offset+fieldTop-bounds.top-8, Math.max(0,offset+bottom-bounds.bottom+8));
 }
 $effect(()=>{
   if(!compactEntry)return;
   const frame=requestAnimationFrame(frameQuantity);
   return ()=>cancelAnimationFrame(frame);
 });
 let returnToEntry=false;
 let entryDeleteTrigger=$state<HTMLButtonElement>();
 let cancelEntryDeleteButton=$state<HTMLButtonElement>();
 let shortageFor=$state('');
 let shortages=$state<{name:string;unit:string;quantity:string}[]>([]);
 let logSourceError=$state('');
 let mealPortions=$state<Lot[]>([]);
 let catalogueFailed=$state(false);
 let mealSourcesLoading=$state(false), profileReady=$state(false);
 let mealSourceController:AbortController|undefined;
 let logSourceField=$state<HTMLSelectElement>();
 let logFoodSearch=$state<HTMLInputElement>();
 let logQuantityInput=$state<HTMLInputElement>();
 let logQuery=$state('');
 // In-memory only; an explicit Add for the same day and meal may resume an
 // unselected food search. Never restore a selected food, quantity, or write.
 let interruptedSearch:{day:string;meal:string;text:string}|null=null;
 let logStock=$state<Map<string,number>|null>(null);
 let logAddingFood=$state(false);
 let previousMealsOpen=$state(false), repeatingMeal=$state(false), repeatConfirmation=$state<string|null>(null);
 let mealTextOpen=$state(false),mealTextLoading=$state(false),mealTextSaving=$state(false);
 let MealTextEditor=$state<typeof import('./MealTextEditor.svelte').default>();
 let photoOpen=$state(false), photoLoading=$state(false), photoSaving=$state(false);
 let PhotoEditor=$state<typeof import('./MealPhotoEditor.svelte').default>();
 let selectedPhoto=$state<string|null>(null);
 let photoMeal=$state<string|null>(null),mealDescription=$state('');
 let logScanning=$state(false);
 let logBarcode=$state<{code:string;product:BarcodeProduct|null;scanLabel?:boolean}|null>(null);
 let logReceiving=$state(false), logReceiptError=$state(''), logReceiptNotice=$state('');
 let logReceiptInput=$state<HTMLInputElement>();
 let savingLogFood=$state(false);
 const isDailyView=$derived(view==='overview');
 const mealChoices=$derived(Object.entries(mealLabels).map(([key,defaultName])=>({
   key, label:profile.mealSettings?.[key]?.name??defaultName,
   enabled:profile.mealSettings?.[key]?.enabled??defaultMealEnabled(key),
 })));
 const enabledMeals=$derived(mealChoices.filter(meal=>meal.enabled));
 const diaryMealLabels=$derived(Object.fromEntries(mealChoices.map(({key,label})=>[key,label])));
 const calorieGoal=$derived(dailyCalories(diary?.targets.calories));
 const caloriesByMeal=$derived(mealCalories(profile.mealTargets,calorieGoal,enabledMeals.map(meal=>meal.key)));
 const recipeCategories=$derived({
   ...Object.fromEntries(mealChoices
     .filter(meal=>meal.enabled||meal.key===recipeEdit?.category||meal.key===(recipeDraft?.recipe.category??'lunch'))
     .map(({key,label})=>[key,label])),
   dessert:'Desert',
 });
 const dayMeals=$derived(mealChoices.map(meal=>({
   ...meal, supplementAmounts:diary?.supplementMeals?.[meal.key], macroInfo:diary?.mealMacros?.[meal.key], fiberInfo:diary?.mealFiber?.[meal.key], targetCalories:caloriesByMeal[meal.key], entries:diary?.entries.filter(entry=>entry.meal===meal.key)??[],
   history:diary?.planHistory?.filter(entry=>entry.meal===meal.key)??[],
 })).filter(meal=>meal.enabled||meal.entries.length||meal.history.length||diary?.mealPhotos?.[meal.key]||diary?.supplements?.some(item=>item.meal===meal.key)));
 const selectedPortion=$derived(logKind==='portion'?mealPortions.find(l=>l.id===logSource):undefined);
 const portionQuantity=$derived(Number(logQuantity.replace(',','.')));
 const nutritionSection=$derived('nutrition-'+view);
 const navigationGroup=$derived(nutritionGroupFor(nutritionSection));
 const navigationLinks=$derived([navigationGroup.primary,...navigationGroup.secondary]);
 const activeNavigationLink=$derived(navigationLinks.find(link=>link.id===nutritionSection)??navigationGroup.primary);
 const inventoryLots=$derived(stockDate===receiptToday()?lots:[]);
 const receiptItem=$derived(foods.find(f=>f.id===receiptFood));
 const receiptUnit=$derived(receiptItem?.unit==='piece'?'kom':receiptItem?.unit??'');
 function recipeChoices(list:RecipeChoice[],frozen:{id:string;name:string}|null){
   const choices=list.map(r=>({id:r.versionId,name:r.name}));
   if(frozen&&!choices.some(r=>r.id===frozen.id)){
     choices.push({id:frozen.id,name:frozen.name+' · spremljena verzija'});
   }
   return choices;
 }
 const options=$derived(logKind==='food'
   ? foods.map(f=>({id:f.id,name:f.name,unit:f.unit}))
   : logKind==='recipe'
     ? recipeChoices(mealRecipes,logRecipe?{id:logRecipe.versionId,name:logRecipe.name}:null).map(r=>({...r,unit:'porcija'}))
     : mealPortions.map(l=>({id:l.id,name:`${l.name} · ${l.quantity} porcija`,unit:'porcija'})));
 const logHasQuery=$derived(Boolean(logQuery.trim()));
 const logFood=$derived(logKind==='food'?foods.find(food=>food.id===logSource):undefined);
 const logPieceMass=$derived(!editingEntry?knownPieceMass(logFood):null);
 const editPieceMass=$derived(editingEntry?.unit==='piece' && editingEntry.nutrients.quantityInputUnit==='g'
   ? editingEntry.nutrients.provenance?.gramsPerUnit??null : null);
 const editWeightConversion=$derived(editPieceMass ? weighedPieceQuantity(logQuantity,editPieceMass) : null);
 const editCanonical=$derived(editPieceMass?editWeightConversion?.quantity??'':logQuantity);

 const logByWeight=$derived(!!logPieceMass && logEntryUnit==='g');
 const logWeightConversion=$derived(logByWeight ? weighedPieceQuantity(logQuantity,logPieceMass!) : null);
 const weighedMealCalories=$derived(logWeightConversion ? foodEnergyForQuantity(logFood,logWeightConversion.quantity):null);
 const logBody=$derived({date,meal:logMeal,kind:logKind,sourceId:logSource,
   ...(!editingEntry && logKind==='food' && logFood ? {expectedFoodVersion:pickedFoodRevision?.id===logSource?pickedFoodRevision.version:logFood.version} : {}),quantity:editingEntry?editCanonical:logByWeight?logWeightConversion?.quantity??'':logQuantity, ...(logByWeight?{quantityInputUnit:'g' as const}:{})});
 const logFingerprint=$derived(JSON.stringify({entryId:editingEntry?.id,...logBody}));
 const confirmShortage=$derived(shortageFor===logFingerprint);
 function changeLogEntryUnit(event:Event){
   const next=(event.currentTarget as HTMLSelectElement).value as PieceQuantityUnit;
   if(!logPieceMass||next===logEntryUnit)return;
   logQuantity=next==='g'?piecesToGramInput(logQuantity,logPieceMass):weighedPieceQuantity(logQuantity,logPieceMass)?.quantity??'';
   logEntryUnit=next;
   pendingQuantityFood=null;
   shortageFor='';logError='';
 }

 const logFoodMatches=$derived(matchingFoods(foods,logQuery,logStock));
 const foodsById=$derived(new Map(foods.map(food=>[food.id,food])));
 const recentChoices=$derived(recentFoods.flatMap(recent=>{
   const food=foodsById.get(recent.foodId);
   return food&&food.unit===recent.unit?[{food,recent}]:[];
 }).sort((a,b)=>(b.recent.meals[logMeal]??'').localeCompare(a.recent.meals[logMeal]??'')));
 const mealTabs=[{id:'recent',label:'Nedavne namirnice'},{id:'history',label:'Prethodni obroci'},{id:'recipes',label:'Recepti'}] as const;
 type MealTab=(typeof mealTabs)[number]['id'];
 const mealTab=$derived<MealTab>(previousMealsOpen?'history':logKind==='recipe'?'recipes':'recent');
 const quickMealFlow=$derived(mealTextOpen||photoOpen||logScanning||logAddingFood||logReceiving);
 const mealDialogBusy=$derived(busy||savingLogFood||photoSaving||mealTextSaving||repeatingMeal);
 const showMealTabs=$derived(!quickMealFlow&&!editingEntry&&logKind!=='portion');
 const sortedMealRecipes=$derived([...mealRecipes].sort((a,b)=>a.name.localeCompare(b.name,'hr')));
 const visibleMealRecipes=$derived.by(()=>{
   const query=normalizeSearchText(logQuery);
   if(!query)return sortedMealRecipes;
   const terms=query.split(' ');
   return sortedMealRecipes.filter(recipe=>{
     const name=normalizeSearchText(recipe.name);
     return terms.every(term=>name.includes(term));
   });
 });
 const mealLabel=$derived(diaryMealLabels[logMeal]??logMeal);
 function switchMealTab(tab:MealTab){
   if(mealDialogBusy||tab===mealTab)return;
   mealDialog.querySelector('.meal-dialog-scroll')?.scrollTo(0,0);
   previousMealsOpen=tab==='history';
   repeatConfirmation=null;
   if(previousMealsOpen)return;
   const kind=tab==='recipes'?'recipe':'food';
   if(logKind===kind)return;
   logKind=kind;
   logSource='';
   logRecipe=null;
   logQuantity=kind==='recipe'?'1':'';
   logQuery='';
   logError='';
   logReceiptNotice='';
   logSourceError='';
   shortageFor='';
   void loadMealSource();
 }
 function mealTabKey(event:KeyboardEvent,index:number){
   if(event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
   const count=mealTabs.length;
   const next=event.key==='Home'?0:event.key==='End'?count-1:
     event.key==='ArrowRight'?(index+1)%count:event.key==='ArrowLeft'?(index+count-1)%count:-1;
   if(next<0||mealDialogBusy)return;
   event.preventDefault();
   const tab=mealTabs[next].id;
   switchMealTab(tab);
   mealDialog.querySelector<HTMLButtonElement>('#meal-entry-tab-'+tab)?.focus();
 }
 function chooseLogRecipe(recipe:RecipeChoice){
   logSource=recipe.versionId;
   logRecipe=recipe;
   logQuantity='1';
   logReceiptNotice='';
   logSourceError='';
   logError='';
   shortageFor='';
   void tick().then(()=>logQuantityInput?.focus());
 }
 function closeQuickMealFlow(){
   if(mealTextOpen)returnFromMealText();
   else if(photoOpen)returnFromPhoto();
   else if(logReceiving)closeLogReceipt();
   else if(logAddingFood)returnFromLogCatalog();
   else if(logScanning){logScanning=false;void tick().then(()=>logFoodSearch?.focus())}
 }
 function suggestedFoodQuantity(food:Food){
   const known=recentFoods.find(item=>item.foodId===food.id&&item.unit===food.unit)?.quantity??'';
   const mass=knownPieceMass(food);
   return known && mass && logEntryUnit==='g'?piecesToGramInput(known,mass):known;
 }
 // A barcode lookup can finish before the recent-food request.
 let pendingQuantityFood:Food|null=null;
 function suggestLogQuantity(food?:Food){
   logEntryUnit=preferredPieceUnit(food);
   logQuantity=food?suggestedFoodQuantity(food):'';
   pendingQuantityFood=food&&!logQuantity?food:null;
 }
 function chooseLogFood(food:Food, useRecent=false){
   logDraft=null;
   if(!foods.some(item=>item.id===food.id))foods=[...foods,food];
   pickedFoodRevision={id:food.id,version:food.version};
   logSource=food.id;
   suggestLogQuantity(food);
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
 const prepChoices=$derived(recipeChoices(recipes,prepRecipeVersion?{id:prepRecipeVersion.versionId,name:prepRecipeVersion.name}:null));
 const selectedPrepRecipe=$derived(recipes.find(r=>r.versionId===prepRecipe)??prepRecipeVersion);
 const portionCards=$derived(stockDate===date?lots.filter(l=>l.batch_id):[]);
 const prepBody=$derived({recipeVersionId:prepRecipe,portions:prepQuantity,location:prepLocation,asOf:date,cookedMass:prepMass||null,scheduleId,optionalIngredientPositions:[...prepOptionalPositions].sort((a,b)=>a-b)});
 const shownRecipes=$derived(recipes.filter(r=>r.name.toLocaleLowerCase('hr').includes(search.toLocaleLowerCase('hr'))&&(!recipeFilter||r.tags.includes(recipeFilter))));
 async function load(forceEnergy=false){
   if(!active||!date)return;
   const requestedDate=date,revision=contextRevision;
   controller?.abort();
   const opening=openingDay?.(isDailyView&&!forceEnergy?requestedDate:'');
   openingDay=null;
   controller=opening?.controller??new AbortController();
   const signal=controller.signal;
   loading=true;error='';
 if(view==='consumption'){
   consumption=null;
   consumptionError='';
   consumptionList=null;
   const end=requestedDate>receiptToday()?receiptToday():requestedDate;
   try{
     const report=await api<ConsumptionReport>(`/inventory/consumption?end=${end}`,'GET',undefined,signal);
     if(!signal.aborted&&revision===contextRevision&&date===requestedDate){
       if(report.end!==end)throw new Error('Datum primljenog izvještaja ne odgovara odabranom razdoblju.');
       consumption=report;
       // Restore only the list created for this period in the current browser tab.
       try{
         const id=sessionStorage.getItem(consumptionListKey(end));
         if(id)consumptionList={id,focus:false};
       }catch{/* Storage is optional. */}
     }
   }catch(e){
     if(!signal.aborted&&revision===contextRevision)consumptionError=e instanceof Error?e.message:String(e);
   }finally{if(!signal.aborted&&revision===contextRevision)loading=false}
   return;
 }
 if(isDailyView||view==='trends'){
   if(view==='trends')trendsRevision++;
   const current=()=>active&&!signal.aborted&&revision===contextRevision&&date===requestedDate;
   const report=(section:string,e:unknown)=>{
     if(current())error=[error,section+' · '+(e instanceof Error?e.message:String(e))].filter(Boolean).join(' ');
   };
   dayFeedback='quiet';
   dayArrived=false;
   dayLoadFailed=false;
   profileReady=!!freshDaily<Profile>('profile');
   const startup=document.getElementById('startup-status');
   if(startup && isDailyView)startup.dataset.waiting=slowDayMessage;
   const stopFeedback=isDailyView && !diary && !startup
     ? delayedDayFeedback(signal, phase=>{if(current())dayFeedback=phase})
     : undefined;
   if(isDailyView)void loadEnergy(forceEnergy);
   const dayProfile=isDailyView ? (opening?.profile??readProfile(signal,forceEnergy)).then(value=>{
     if(current()){profile=value;profileReady=true}
   }).catch(e=>report('Profil prehrane',e)) : undefined;
   const dayDiary=(opening?.diary??readDiary(requestedDate,signal,forceEnergy))
     .then(value=>{
       if(value.date!==requestedDate)throw new Error('Datum primljenog dnevnika ne odgovara odabranom danu.');
       return value;
     }).catch(e=>{report('Dnevnik',e);return null});
   const [value]=await Promise.all([dayDiary,dayProfile]);
   stopFeedback?.();
   if(!current())return;
   const reveal=!diary && location.hash==='#nutrition-diary';
   dayLoadFailed=isDailyView && (!value || !profileReady);
   dayArrived=dayFeedback!=='quiet' && !dayLoadFailed;
   // Keep same-date controls and their open editors mounted during a failed refresh.
   diary=dayLoadFailed ? (diary?.date===requestedDate ? diary : null) : value;
   loading=false;
   dayFeedback='quiet';
   await tick();
   if(!current())return;
   if(isDailyView)window.dispatchEvent(new Event(dayLoadFailed?'nutrition:initial-error':'nutrition:initial-ready'));
   if(reveal && diary)window.dispatchEvent(new Event('dashboard:content-updated'));
   return;
 }
 // Kitchen and stock pages need no diary or Garmin goal resolution. The inventory
 // response contains both physical quantities now and availability on the requested day.
 const asOf=view==='portions'?requestedDate:receiptToday();
 const get=<T,>(path:string)=>api<T>(path,'GET',undefined,signal);
 try{
   const stockTicket=(view==='recipes'||view==='catalog')?++physicalStockRead:null;
   const [catalogue,savedRecipes,stock,settings,changes,planned]=await Promise.all([
     ['catalog','recipes','prep'].includes(view)?get<Food[]>('/foods'):undefined,
     ['recipes','prep'].includes(view)?get<Recipe[]>('/recipes'):undefined,
     view==='portions'?get<Lot[]>(`/inventory?asOf=${asOf}`):
       view==='catalog'?get<Lot[]>('/inventory').catch(()=>null):
       view==='recipes'?get<Lot[]>('/inventory'):undefined,
     ['recipes','ai-recipes','prep','portions'].includes(view)?readProfile(signal,forceEnergy):undefined,
     view==='inventory-history'?get<typeof history>('/inventory/history?wholeOperations=true'):undefined,
     view==='prep'?get<typeof schedule>('/prep/schedule'):undefined,
   ]);
   if(signal.aborted||date!==requestedDate||revision!==contextRevision||!active)return;
   if(catalogue)foods=catalogue;
   if(savedRecipes)recipes=savedRecipes;
   if(stock!==undefined&&(stockTicket===null||stockTicket===physicalStockRead)){
     lots=stock??[];stockDate=stock?asOf:'';if(stockTicket!==null)physicalStockRetry=false;
   }
   if(settings){
     profile=settings;
     if(view==='prep'&&!prepQuantity&&settings.prepPortions)prepQuantity=String(settings.prepPortions);
   }
   if(changes)history=changes;
   if(planned)schedule=planned;
 }catch(e){
   if(!signal.aborted&&revision===contextRevision){
     if(view==='catalog')stockDate='';
     error=e instanceof Error?e.message:String(e);
   }
 }finally{if(!signal.aborted)loading=false}
 }
 async function loadEnergy(force=false,resume=false){
   energyController?.abort();
   if(energy?.date!==date)energy=null;
   if(!active||!date||!(isDailyView||view==='trends')||isDailyView&&date>receiptToday())return;
   const requestedDate=date,revision=contextRevision;
   energyController=new AbortController();
   const signal=energyController.signal;
   const unavailable:Energy={date:requestedDate,status:'unavailable',source:'Garmin',fetchedAt:null,
     totalCalories:null,activeCalories:null,restingCalories:null,localEstimate:null,provisional:false,workoutStatus:'unavailable',workouts:[]};
   try{
     const daily=isDailyView;
     const key=(daily?'energy:':'energy-trends:')+requestedDate;
     const current=()=>!signal.aborted&&date===requestedDate&&revision===contextRevision&&active;
     const read=(continuation?:string,recover=false)=>dailyRead(key,signal,shared=>{
       const query=new URLSearchParams({date:requestedDate});
       if(daily)query.set('daily','true');
       if(continuation)query.set('continuation',continuation);
       else if(force&&!recover)query.set('force','1');
       return api<Energy>(`/energy?${query}`,'GET',undefined,AbortSignal.any([shared,AbortSignal.timeout(continuation?23000:12000)]));
     },value=>value.date===requestedDate && !value.continuation && !value.continuationDeferred &&
       value.status==='available' && value.workoutStatus==='available',60_000,
       force||!!continuation||recover,continuation?'continuation:'+continuation:force&&!recover?'force':'normal');
     const result=resume && energy && (energy.continuation || energy.continuationDeferred)
       ? energy : await read();
     if(!current()||syncDashboardDay())return;
     energy=result.date===requestedDate ? result : unavailable;
     if(result.date===requestedDate){
       await finishSourceRefresh(result,signal,token=>read(token,true),settled=>{
         if(!current()||settled.date!==requestedDate||syncDashboardDay())return false;
         energy=settled;
         return true;
       });
     }
   }catch{
     if(!signal.aborted&&date===requestedDate&&revision===contextRevision&&active)energy=unavailable;
   }
   if(energyController?.signal===signal)energyController=undefined;
 }
 function reloadSection(force=false){
   if(force)sourceRefresh++;
   if(view==='trends'){
     void loadEnergy(force);
   }
   return load(force);
 }
 let requestedServerRefresh = false;
 let deferredServerRefresh: string | null = null;
 function reloadConfirmedServerData(origin: string){
   deferredServerRefresh=null;
   // A delayed daily refresh must not reload the stock or recipe editor just opened.
   if(!active || (origin!==view && !isDailyView && view!=='trends'))return;
   if(document.hidden || document.querySelector('dialog[open], [data-day-saving]')){
     deferredServerRefresh=origin;
     return;
   }
   forgetDaily('source:'+date);
   sourceRefresh++;
   if(!syncDashboardDay(false))void reloadSection(false);
 }
 async function refreshDashboard(){
   if(!active||requestedServerRefresh)return;
   requestedServerRefresh=true;
   const origin=view;
   try{
     const status=await refreshSources();
     if(!status.enabled){if(active&&!syncDashboardDay(true))void reloadSection(true);return;}
   }catch{/* An uncertain admission never triggers a second provider call. */}
   finally{requestedServerRefresh=false}
   reloadConfirmedServerData(origin);
 }
 let contextRevision=0;
 function clearNotices(){
  contextRevision++;physicalStockRetry=false;error='';logError='';
  completionSummary=null;
  photoMeal=null;
  mealDialog?.close();
  receiptDialog?.close();
  closeStockFood();catalogNotice=null;
  ingredientDialog?.close();
  recipeDialog?.close();
  profileEditor?.closeSettings();
  prepPreview=null;preparedDate='';scheduleSelection++;
  aiPreview=null;aiConfirmed=false;aiRetry=false;
 }
 async function pickRecipeIngredient(mode:'barcode'|'catalog',choose:(food:Food)=>void,draft:FoodSearchDraft|null=null){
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
 async function openRecipeEditor(recipe:Recipe,trigger:HTMLButtonElement){
   if(savingRecipe||recipeDialog?.open)return;
   recipeEditTrigger=trigger;
   recipeEdit=recipe;
   await tick();
   if(view!=='recipes'||recipeEdit?.id!==recipe.id||!recipeDialog)return;
   recipeDialog.showModal();
   recipeDialog.scrollTop=0;
   recipeDialogTitle?.focus({preventScroll:true});
 }
 function recipeEditorClosed(){
   if(recipeDialog?.open)return;
   const trigger=recipeEditTrigger;
   recipeEdit=null;
   recipeEditTrigger=undefined;
   void tick().then(()=>{
     if(view==='recipes'&&!recipeDialog?.open&&trigger?.isConnected)trigger.focus({preventScroll:true});
   });
 }
 async function onRecipeSaved(saved:Recipe,logPortion:boolean){
   const revision=contextRevision;
   const index=recipes.findIndex(recipe=>recipe.id===saved.id);
   if(index===-1)recipes=[...recipes,saved];
   else recipes[index]=saved;
   if(recipeEdit){
     await load();
     if(recipeEdit?.id===saved.id&&revision===contextRevision){
       recipeDialog?.close();
     }
     return;
   }
   if(recipeDraft){
     adoptedDrafts[recipeDraft.id]=true;
     recipeDraft=null;
   }
   recipeOpen=false;
   if(logPortion){
     location.hash='#nutrition-diary';
     openLinkedMeal({recipe:saved});
   }else await load();
 }
 async function confirmDiary(trigger:HTMLButtonElement){
   if(!diary||diary.date!==date||busy||loading)return;
   const day=date, complete=!diary.complete, revision=contextRevision;
   const supplementPlan=complete ? diary.supplementCompletion?.token : undefined;
   let stalePlan=false;
   let summary:DiaryCompletionSummary|undefined;
   await action(()=>api<Diary & {completionSummary?:DiaryCompletionSummary}>(`/diary/days/${day}`,'PUT',{complete,supplementPlan}),{
     apply:result=>{summary=result?.completionSummary},
     onError:e=>{stalePlan=e instanceof DashboardApiError && (e.details as {code?:string})?.code==='supplement_plan_changed'},
   });
   if(stalePlan&&revision===contextRevision){
     const message=error;
     forgetDaily('diary:'+day);
     await load();
     if(revision===contextRevision&&!error)error=message;
     return;
   }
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
  options:{apply?:(result:T)=>void;isCurrent?:()=>boolean;onError?:(error:unknown)=>void;showError?:boolean;reloadAfterSuccess?:boolean;status?:string}={},
 ){
  if(busy)return;
  const revision=contextRevision;
  const isCurrent=()=>active&&revision===contextRevision&&(options.isCurrent?.()??true);
  busy=true;recipeAction=options.status??'Obrađujem promjenu…';error='';
  try{
   const result=await work();
   if(!isCurrent())return;
   options.apply?.(result);
   if(options.reloadAfterSuccess!==false)await load();
  }catch(e){
   if(isCurrent()){
    options.onError?.(e);
    if(options.showError!==false)error=e instanceof Error?e.message:String(e);
   }
  }finally{
    busy=false;recipeAction='';
    void tick().then(()=>syncDashboardDay());
  }
 }
 function consumptionListKey(end:string){
   return 'nutrition:consumption-list:'+end;
 }
 async function saveConsumptionShopping(items:{foodId:string;quantity:string}[]){
   if(!consumption)return false;
   const end=consumption.end;
   let saved=false;
   await action(()=>api<{id:string}>('/shopping/lists/from-consumption','POST',{end,items}),{
     reloadAfterSuccess:false,
     isCurrent:()=>consumption?.end===end,
     apply:({id})=>{
       if(!id)throw new Error('Nedostaje oznaka izrađenog popisa.');
       saved=true;
       consumptionList={id,focus:true};
       try{sessionStorage.setItem(consumptionListKey(end),id)}catch{/* Keep the in-memory result. */}
     },
   });
   return saved;
 }
 async function updateShopping(work:()=>Promise<unknown>){
   const id=consumptionList?.id;
   if(!id)return;
   await action(work,{
     reloadAfterSuccess:false,
     isCurrent:()=>consumptionList?.id===id,
     apply:()=>{consumptionList={id,focus:false}},
   });
 }
 function navigate(){
   const previousView=view,wasActive=active;
   active=document.querySelector<HTMLElement>('main.shell')?.dataset.activeView==='nutrition';
   if(!active){
     if(wasActive && mealDialog?.open){
       interruptedSearch=!mealDialogBusy && !editingEntry && logKind==='food' && !logSource &&
           logFoodSearch?.isConnected && logQuery.trim() ? {day:date,meal:logMeal,text:logQuery} : null;
       // CSS hides the panel, not its modal top-layer entry. Release the old
       // route immediately; an in-flight result cannot act on the next visit.
       contextRevision++;
       mealDialog.close();
     }
     return;
   }
   view=nutritionViewForHash(location.hash);
   if(previousView!==view||wasActive!==active)clearNotices();
   if(!wasActive && isDailyView && diary?.date===date && freshDaily<Diary>('diary:'+date)
       && freshDaily<Profile>('profile') && (date>receiptToday()||freshDaily<Energy>('energy:'+date))){
     diary=freshDaily<Diary>('diary:'+date)!;
     profile=freshDaily<Profile>('profile')!;
     energy=freshDaily<Energy>('energy:'+date)??null;
     profileReady=true;dayLoadFailed=false;loading=false;
     return;
   }
   if(date&&(previousView!==view||!wasActive||(isDailyView&&!diary&&!loading))){
     void load();
     // Reports have their own loading and retry controls. Their navigation is ready at mount.
     if(!isDailyView && document.getElementById('startup-status')){
       void tick().then(()=>{if(active && !isDailyView)window.dispatchEvent(new Event('nutrition:initial-ready'))});
     }
     if(view==='trends')void loadEnergy();
   }
 }
 function closeAfterMealSaved(){
   mealDialog.close();
   void load();
 }
 onMount(()=>{
   try{
     const saved=JSON.parse(localStorage.getItem(calendarPreferenceKey)??'null');
     const budget=Number.isSafeInteger(saved?.budget)&&saved.budget>0?saved.budget:null;
     calendarPreference={mode:saved?.mode==='budget'&&budget!==null?'budget':'garmin',budget};
   }catch{/* An unavailable storage area leaves the Garmin default. */}
   const input=document.getElementById('date') as HTMLInputElement;
   date=input.value;
   resetDateInputs();
   navigate();
   const captureNutrition = () => active ? {
     view, nutrientTab, search, recipeFilter, recipeOpen:newRecipeDetails?.open??recipeOpen,
     recipeDraft:view==='recipes' && !savingRecipe ? recipeDraft : null,
     ai:view==='ai-recipes' ? {aiPortions,aiPortionMode,aiCookedMass,aiServingMass,aiMeal,aiNotes,aiPreferences,aiStockOnly,aiCalories,aiMinutes,aiMethod,aiDrafts,aiUndo} : null,
     edit:view==='recipes' && recipeDialog?.open && !savingRecipe ? recipeEdit : null,
   } : null;
   const captureMeal = () => active && isDailyView && date===input.value ? {
     gallery:photoMeal ? {meal:photoMeal, selected:selectedPhoto} : null,
     meal:mealDialog?.open && !mealDialogBusy && !photoOpen ? {
       logMeal,logKind,logSource,logQuantity,logQuery,logRecipe,editingEntry,mealDescription,previousMealsOpen,mealTextOpen,logEntryUnit,pickedFoodRevision,
     } : null,
   } : null;
   const dailyDraft = takeToday<ReturnType<typeof captureMeal>>('nutrition-meal');
   const saved = takeCheckpoint<ReturnType<typeof captureNutrition>>('nutrition');
   if (saved && saved.view===view) {
     nutrientTab=saved.nutrientTab;
     if(dailyDraft?.gallery&&isDailyView){photoMeal=dailyDraft.gallery.meal;selectedPhoto=dailyDraft.gallery.selected;}
     if(saved.ai){
       ({aiPortions,aiMeal,aiNotes,aiPreferences,aiStockOnly,aiCalories,aiMinutes,aiMethod,aiDrafts,aiUndo}=saved.ai);
       aiPortionMode=saved.ai.aiPortionMode??'count';aiCookedMass=saved.ai.aiCookedMass??'';aiServingMass=saved.ai.aiServingMass??'';
     }
     if(view==='recipes'){
       search=saved.search;recipeFilter=saved.recipeFilter;recipeDraft=saved.recipeDraft;recipeOpen=saved.recipeOpen;
       void tick().then(async()=>{
         if(!active || view!=='recipes' || date!==input.value)return;
         if(saved.edit){
           recipeEdit=saved.edit;
           await tick();
           if(active && view==='recipes' && recipeEdit && recipeDialog && !recipeDialog.open)recipeDialog.showModal();
         }
       });
     }
   }
   const stopCapture=captureOnBackground('nutrition',captureNutrition);
   const stopMealCapture=captureToday('nutrition-meal',captureMeal);
   const photoDraft=readPhotoDraft();
   if(active&&isDailyView&&photoDraft?.date===date){
     void openMeal({meal:photoDraft.meal}).then(()=>{
       if(!mealDialog.open||date!==photoDraft.date)return;
       logMeal=photoDraft.meal;
       logSource=photoDraft.source;
       logQuantity=photoDraft.quantity;
       logQuery=photoDraft.query;
       mealDescription=photoDraft.description??'';
       void openMealPhoto(true);
     });
    }else if(active && isDailyView && dailyDraft?.meal){
     const meal=dailyDraft.meal, day=date;
     void openMeal({meal:meal.logMeal,entry:meal.editingEntry??undefined,source:meal.logRecipe?{recipe:meal.logRecipe}:undefined}).then(()=>{
       if(!active || date!==day || !mealDialog.open)return;
       const changeSource=logKind!==meal.logKind;
       ({logKind,logSource,logQuantity,logQuery,mealDescription,previousMealsOpen}=meal);
       pickedFoodRevision=meal.pickedFoodRevision??null;
       logEntryUnit=meal.logEntryUnit==='g'?'g':'piece';
       if(meal.mealTextOpen)void openMealText();
       if(changeSource && !editingEntry)void loadMealSource();
     });
   }
   const stopCacheListener=onRemoteNutritionChange(key=>{
     if(!active)return;
     if(key==='source:'+date && !requestedServerRefresh && (isDailyView||view==='trends'))reloadConfirmedServerData(view);
     else if(isDailyView && (key==='profile'||key==='diary:*'||key==='diary:'+date))void load();
     else if(view==='trends' && (key==='profile'||key.startsWith('diary:')))trendsRevision++;
   });
   const viewport=window.visualViewport;
   const updateMealViewport=()=>{
     if(!viewport)return;
     // Some keyboards resize the page, others only its visible area. Never
     // move the dialog with a pinch-zoomed viewport.
     const {height,offsetTop:top,scale}=viewport;
     mealViewport={height,top,compact:scale===1 && (height<580 || document.documentElement.clientHeight-height>100)};
   };
   updateMealViewport();
   viewport?.addEventListener('resize',updateMealViewport);
   viewport?.addEventListener('scroll',updateMealViewport);
   const changed=(event:Event)=>{
     const today=receiptToday();
     if(input.value===date&&calendarDay===today)return;
     calendarDay=today;
     const next=input.value;
     // A rollover replaces the entire meal list, including the dialog's opener.
     const restoreFocus = isDailyView && event instanceof CustomEvent &&
       (mealReturnFocus || mealsPanel?.contains(document.activeElement));
     const cachedEnergy=isDailyView ? freshDaily<Energy>('energy:'+next) : undefined;
     const cachedDiary=isDailyView && freshDaily<Profile>('profile') && (cachedEnergy || next>receiptToday())
       ? freshDaily<Diary>('diary:'+next) : undefined;
     if(active && isDailyView && diary && !cachedDiary){
       // Read the outgoing geometry once, before changing the DOM. Warm dates bypass this path.
       panelHeight=nutrientPanels?.offsetHeight;
       mealsHeight=mealsPanel?.offsetHeight;
     }
     interruptedSearch=null;
     clearNotices();
     date=next;
     resetDateInputs();
     controller?.abort();
     energyController?.abort();
     energy=cachedEnergy??null;
     diary=cachedDiary??null;
     stockDate='';
     if(!active || document.querySelector('main.shell')?.getAttribute('data-active-view')!=='nutrition')return;
     const loadingDay=reloadSection(event instanceof CustomEvent && event.detail?.forceRefresh===true);
     if(restoreFocus)void loadingDay.then(tick).then(()=>{
       if(active && isDailyView && date===next && document.activeElement===document.body){
         const target=document.getElementById('nutrition-diary-heading') ??
           document.querySelector<HTMLButtonElement>('.daily-calendar .date-trigger');
         target?.focus({preventScroll:true});
       }
     });
   };
   window.addEventListener('dashboard:navigation',navigate);
   window.addEventListener('popstate',navigate);
   let deferredEnergy=false;
   const resumeEnergy=()=>{
     if(document.hidden||!navigator.onLine||!active||!date||!(isDailyView||view==='trends'))return;
     if(deferredServerRefresh){reloadConfirmedServerData(deferredServerRefresh);return;}
     if(document.querySelector('dialog[open]')){deferredEnergy=true;return}
     deferredEnergy=false;
     if(loading || energyController && !energyController.signal.aborted)return;
     if(energy?.continuation || energy?.continuationDeferred)void loadEnergy(false,true);
     else if(isDailyView && diary?.calorieGoalProvisional && !freshDaily('diary:'+date))void load();
     else if(!freshDaily((isDailyView?'energy:':'energy-trends:')+date))void loadEnergy(false,true);
   };
   let deferredCatalogue=false;
   const refreshCatalogue=()=>{
     if(!active||view!=='catalog'){deferredCatalogue=false;return;}
     if(busy||document.querySelector('dialog[open]')){deferredCatalogue=true;return;}
     deferredCatalogue=false;void load();
   };
   const catalogueChanged=(event:StorageEvent)=>{if(event.key==='gps:planner-catalogue')refreshCatalogue()};
   window.addEventListener('storage',catalogueChanged);
   const afterClose=()=>{
     if(deferredServerRefresh)reloadConfirmedServerData(deferredServerRefresh);
     if(deferredEnergy)resumeEnergy();
     if(deferredCatalogue)refreshCatalogue();
   };
   const persisted=(event:PageTransitionEvent)=>{if(event.persisted)resumeEnergy()};
   window.addEventListener('pageshow',persisted);
   window.addEventListener('online',resumeEnergy);
   document.addEventListener('visibilitychange',resumeEnergy);
   document.addEventListener('close',afterClose,true);
   input.addEventListener('change',changed);
   document.getElementById('refresh')?.addEventListener('click',refreshDashboard);
   return()=>{
     mealSourceController?.abort();
     stopCapture();
     stopMealCapture();
     stopCacheListener();
     window.removeEventListener('storage',catalogueChanged);
     viewport?.removeEventListener('resize',updateMealViewport);
     viewport?.removeEventListener('scroll',updateMealViewport);
     controller?.abort();
     energyController?.abort();
     window.removeEventListener('dashboard:navigation',navigate);
     window.removeEventListener('popstate',navigate);
     window.removeEventListener('pageshow',persisted);
     window.removeEventListener('online',resumeEnergy);
     document.removeEventListener('visibilitychange',resumeEnergy);
     document.removeEventListener('close',afterClose,true);
     input.removeEventListener('change',changed);
     document.getElementById('refresh')?.removeEventListener('click',refreshDashboard);
   };
 });
 function resetDateInputs(){
   plannedPrepDate=date>receiptToday()?date:receiptToday();
 }
 function selectDiaryDate(day:string){
   const input=document.getElementById('date');
   if(!(input instanceof HTMLInputElement)||input.value===day)return;
   input.value=day;
   input.dispatchEvent(new Event('change',{bubbles:true}));
 }
 function focusDialogOpener(event:MouseEvent){
   // WebKit can leave the search field focused when a dialog button is tapped.
   if(!(event.target instanceof Element))return;
   if(view==='catalog'||view==='catalog-supplements'||event.target.closest('.meal-supplements,.new-product')){
     event.target.closest<HTMLButtonElement>('button[aria-haspopup="dialog"]')?.focus({preventScroll:true});
   }
 }
 async function openReceipt(food:Food){
   receiptError='';
   receiptFood=food.id;
   catalogNotice=null;
   receiptQuantity='';
   receiptLocation='pantry';
   receiptDate=receiptToday();
   receiptCost='';
   const revision = contextRevision;
   await tick();
   if(!active || revision !== contextRevision || receiptDialog.open || !receiptItem)return;
   receiptDialog.showModal();
   receiptAmount?.focus();
 }
 async function saveReceipt(e:SubmitEvent){
   e.preventDefault();
   if(busy||!receiptItem)return;
   receiptError='';
   let saved=false;
   const body={foodId:receiptFood,quantity:receiptQuantity,location:receiptLocation,
     cost:receiptCost||null,receivedOn:receiptDate};
   await action(()=>api('/inventory/receipts','POST',body),{
     apply:()=>{saved=true},
     onError:e=>{receiptError=e instanceof Error?e.message:String(e)},
     showError:false,
   });
   if(saved){
     if(view==='catalog')catalogNotice={id:body.foodId,text:'Zaprimljeno '+fmt(body.quantity.replace(',','.'),3)+' '+receiptUnit};
     receiptDialog.close();
   }
 }
 async function loadMealSource(){
   pendingQuantityFood=null;
   mealSourceController?.abort();
   mealSourceController=new AbortController();
   const {signal}=mealSourceController;
   const kind=logKind,revision=contextRevision,day=date;
   const current=()=>!signal.aborted&&revision===contextRevision&&active&&isDailyView&&day===date;
   mealSourcesLoading=true;
   catalogueFailed=false;
   logError='';
   try{
     if(kind==='food'){
       logStock=null;
       void api<RecentFood[]>(`/diary/recent-foods?date=${day}`,'GET',undefined,signal).then(result=>{
         if(!current())return;
         recentFoods=result;
         const food=pendingQuantityFood;
         pendingQuantityFood=null;
         if(food&&food.id===logSource&&!logQuantity&&!editingEntry&&mealDialog.open){
           logQuantity=suggestedFoodQuantity(food);
         }
       }).catch(()=>{ /* The catalogue remains searchable without recent suggestions. */ });
       void api<Lot[]>(`/inventory?asOf=${day}`,'GET',undefined,signal).then(lots=>{
         if(current())logStock=stockByFood(lots);
       }).catch(()=>{ /* The catalogue remains searchable when stock is unavailable. */ });
       const result=await api<Food[]>('/foods','GET',undefined,signal);
       if(current())foods=result;
     }else if(kind==='recipe'){
       const result=await api<RecipeChoice[]>('/recipes/choices','GET',undefined,signal);
       if(current())mealRecipes=result;
     }else{
       const result=await api<Lot[]>(`/prep/portions?asOf=${day}`,'GET',undefined,signal);
       if(current())mealPortions=result;
     }
   }catch(e){
     if(current()){
       if(kind==='food'){foods=[];catalogueFailed=true}else if(kind==='recipe')mealRecipes=[];else mealPortions=[];
       logError=e instanceof Error?e.message:String(e);
     }
   }finally{if(current())mealSourcesLoading=false}
 }
 async function openMeal({
   source,entry,meal='lunch',trigger,deleteEntry=false,resumeSearch=false,keyboardAdd=false,
 }: {keyboardAdd?:boolean;resumeSearch?:boolean;source?:{portionId?:string;recipe?:RecipeChoice;quantity?:number};entry?:Entry;meal?:string;trigger?:HTMLButtonElement;deleteEntry?:boolean}={}){
   previousMealsOpen=false;
   repeatConfirmation=null;
   mealDescription='';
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
   pickedFoodRevision=null;
   logSource=source?.recipe?.versionId??source?.portionId??'';
   logEntryUnit='piece';
   logQuantity=entry?.quantity??(source?String(source.quantity??1):'');
   if(entry?.unit==='piece' && entry.nutrients.quantityInputUnit==='g' && entry.nutrients.provenance?.gramsPerUnit){
      logQuantity=piecesToGramInput(entry.quantity,entry.nutrients.provenance.gramsPerUnit);
   }

   recentFoods=[];
   const searchToResume=interruptedSearch;
   interruptedSearch=null;
   logMeal=entry||enabledMeals.some(choice=>choice.key===meal)?meal:(enabledMeals[0]?.key??'lunch');
   if(resumeSearch && !entry && !source && searchToResume?.day===date && searchToResume.meal===logMeal){
     logQuery=searchToResume.text;
   }
   const revision=contextRevision;
   mealFormMounted=true;
   await tick();
   if(active&&isDailyView&&revision===contextRevision&&!mealDialog.open){
     // Some browsers do not focus a button when clicked. Establish the modal's return target.
     mealReturnFocus=trigger;
      keyboardMealReturn=trigger && (keyboardAdd || (entry && document.activeElement===trigger)) ? {button:trigger,day:date,hash:location.hash}:null;
      keyboardMealDismissed=false;
     if (!source) trigger?.focus({preventScroll:true});
     mealDialog.showModal();
     if(deleteEntry)cancelEntryDeleteButton?.focus({preventScroll:true});
     if(!entry){
       mealDialog.querySelector<HTMLButtonElement>('[role=tab][aria-selected=true]')?.focus({preventScroll:true});
       void loadMealSource();
     }
   }else if(!mealDialog.open)mealFormMounted=false;
 }
 function openLinkedMeal(source:{portionId?:string;recipe?:Recipe;quantity?:number},selectedMeal?:string){
   // The dashboard handles the anchor at document level before opening the form.
   const day=date;
   const category=source.recipe?.category;
   const meal=selectedMeal??(category==='dessert'?'snack':category??'lunch');
   requestAnimationFrame(()=>{if(isDailyView&&date===day)void openMeal({source,meal})});
 }
 function mealClosed(){
   if(mealDialog.open)return;
   mealFormMounted=false;
   mealSourceController?.abort();
   mealSourcesLoading=false;
   savePhotoDraft(null);
   previousMealsOpen=false;
   repeatConfirmation=null;
   logQuery='';
   logDraft=null;
   photoOpen=false;
   mealTextOpen=false;
   logScanning=false;
   logBarcode=null;
   if (active && isDailyView && document.activeElement===document.body) {
     const focusTarget=mealReturnFocus?.isConnected?mealReturnFocus:document.getElementById('nutrition-diary-heading');
     focusTarget?.focus({preventScroll:true});
   }
   editingEntry=null;
   confirmEntryDelete=false;
   returnToEntry=false;
     const back=keyboardMealReturn;
    if(keyboardMealDismissed && back && active && isDailyView && date===back.day && location.hash===back.hash &&
        back.button.isConnected && document.activeElement===back.button && back.button.matches(':focus-visible, .entry')){
      back.button.dispatchEvent(new CustomEvent('nutrition:keyboard-meal-return',{bubbles:true}));
    }
    keyboardMealReturn=null;
    keyboardMealDismissed=false;
  mealReturnFocus=undefined;
 }
 function askToDeleteEntry(){
   confirmEntryDelete=true;
   returnToEntry=true;
   logError='';
   void tick().then(()=>cancelEntryDeleteButton?.focus({preventScroll:true}));
 }
 function cancelEntryDelete(){
   if(!returnToEntry){keyboardMealDismissed=true;mealDialog.close();return}
   confirmEntryDelete=false;
   logError='';
   void tick().then(()=>entryDeleteTrigger?.focus({preventScroll:true}));
 }
 async function deleteDiaryEntry(){
   const entry=editingEntry;
   if(!entry||(!entry.operation_id&&!entry.plan)||busy||!confirmEntryDelete)return;
   logError='';
   const revision=contextRevision;
   let removed=false;
   await action(()=>{
     if(!entry.plan)return api(`/operations/${encodeURIComponent(entry.operation_id!)}/reverse`,'POST');
     if(entry.plan.linkedToShopping)return updatePlannedEntry(entry,entry.quantity,'skipped');
     return api(`/plan/entries/${entry.id}?expectedVersion=${entry.plan.version}`,'DELETE');
   }, {
     apply:()=>{removed=true},showError:false,
     onError:error=>{logError=error instanceof Error?error.message:String(error)},
   });
   if(removed&&revision===contextRevision&&mealDialog.open)mealDialog.close();
 }
 async function openMealText(){
   if(mealTextLoading)return;
   mealTextLoading=true;
   const revision=contextRevision;
   try{
     MealTextEditor??=(await import('./MealTextEditor.svelte')).default;
     if(revision===contextRevision&&mealDialog.open){
       photoOpen=false;
       mealTextOpen=true;
     }
   }catch{
     if(revision===contextRevision&&mealDialog.open)logError='AI obrazac nije dostupan. Nastavi ručnim unosom.';
   }finally{mealTextLoading=false}
 }
 function returnFromMealText(){
   savePhotoDraft(null);
   mealTextOpen=false;
   void tick().then(()=>logFoodSearch?.focus());
 }
 let initialMealPhoto=$state<File>();
 async function openMealPhoto(resume=false, file?:File){
   if(photoLoading)return;
   photoLoading=true;
   const revision=contextRevision;
   try{
     PhotoEditor??=(await import('./MealPhotoEditor.svelte')).default;
     if(revision===contextRevision&&mealDialog.open){
       if(!resume){
         const draft=readPhotoDraft();
         const previous=draft?.date===date&&draft.meal===logMeal?draft:null;
         savePhotoDraft({...previous,date,meal:logMeal,source:logSource,quantity:logQuantity,query:logQuery,
           description:mealDescription,analysisKey:previous?.description===mealDescription?previous?.analysisKey:crypto.randomUUID()});
       }
       mealTextOpen=false;
       initialMealPhoto=file;
       photoOpen=true;
     }
   }catch{
     if(revision===contextRevision&&mealDialog.open)logError='Obrazac za fotografiju nije dostupan. Nastavi ručnim unosom.';
   }finally{photoLoading=false}
 }
 function updateMealPhoto(day:string,meal:string,ids:string[],revision:number){
   if(diary?.date!==day||date!==day){changedNutrition('diary:'+day);if(date===day&&active&&isDailyView)void load();return}
   const raced=revision!==dailyRevision()||loading;
   const mealPhotos={...diary.mealPhotos},mealPhotoGallery={...diary.mealPhotoGallery};
   if(ids.length){mealPhotos[meal]=ids[0];mealPhotoGallery[meal]=ids}
   else{delete mealPhotos[meal];delete mealPhotoGallery[meal]}
   diary={...diary,mealPhotos,mealPhotoGallery};
   changedNutrition('diary:'+day,raced?undefined:diary);
   if(raced)void load();
 }
 async function clearMeal(meal:string,entries:Entry[]){
   const day=date;
   await api('/diary/'+day+'/'+meal+'/clear','POST',Object.fromEntries(entries.map(e=>[e.id,e.plan?.version??0])));
   changedNutrition('diary:'+day);
   if(date===day)await load();
 }
 async function quickMeal(kind:'barcode'|'ai',meal:string,trigger:HTMLButtonElement){
   const revision=contextRevision;
   await openMeal({meal,trigger});
   if(contextRevision!==revision||!mealDialog.open)return;
   if(kind==='barcode')logScanning=true;
   else await openMealText();
 }
 function returnFromPhoto(){
   savePhotoDraft(null);
   photoOpen=false;
   void tick().then(()=>logFoodSearch?.focus());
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
   }),{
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
 function updatePlannedEntry(entry:Entry,portions:string,status=entry.plan!.status){
   return api('/plan/entries/'+entry.id,'PATCH',{date,meal:entry.meal,recipeVersionId:entry.plan!.recipeVersionId,
     portions,status,expectedVersion:entry.plan!.version});
 }
 function saveMeal(realizePlan:boolean){
   if(editingEntry?.plan && realizePlan){
     return api('/plan/entries/'+editingEntry.id+'/consume','POST',{expectedVersion:editingEntry.plan.version,allowShortage:confirmShortage});
   }
   if(editingEntry?.plan)return updatePlannedEntry(editingEntry,logQuantity);
   if(editingEntry)return api(`/diary/entries/${editingEntry.id}/quantity`,'POST',{quantity:editCanonical,allowShortage:confirmShortage});
   if(logKind==='recipe' && date>receiptToday()){
     // Planned recipes also supply the shopping list. Store the recipe only once.
     return api('/plan/entries','POST',{date,meal:logMeal,recipeVersionId:logSource,portions:logQuantity});
   }
   return api('/diary/entries','POST',{...logBody,allowShortage:confirmShortage});
 }
 async function log(e:SubmitEvent){
   e.preventDefault();
   const form=e.currentTarget as HTMLFormElement;
   if(busy||confirmEntryDelete||(editingEntry?!editingEntry.quantityEditable:mealSourcesLoading))return;
   logError='';
   if (!editingEntry && !logSource) {
     logSourceError=logKind==='portion'?'Odaberi gotovu porciju.':logKind==='recipe'?'Odaberi recept.':'Odaberi namirnicu.';
     await tick();
     (logKind==='recipe'?logRecipeSearch:logSourceField??logFoodSearch)?.focus();
     return;
   }
   logSourceError='';
   if (!form.reportValidity()) return;
   if(editPieceMass && !editWeightConversion){
     logError='Provjeri izvaganu kolicinu.';
     logQuantityInput?.focus();
     return;
   }
   if(!editingEntry && logEntryUnit==='g' && logFood?.unit==='piece' && !logWeightConversion){
     logError=logPieceMass?'Provjeri izvaganu kolicinu.':'Za unos u gramima potrebna je potvrdena masa komada.';
     logQuantityInput?.focus();
     return;
   }
   const fingerprint=logFingerprint;
   const revision=contextRevision;
   const realizePlan=editingEntry?.plan!=null && e.submitter?.getAttribute('value')==='consume-plan';
   const addAnother=!editingEntry&&(confirmShortage?continueAfterShortage:e.submitter?.getAttribute('value')==='another');
   const submittedDay=date;
   let saved=false,committed=false;
   await action(
     async()=>{const result=await saveMeal(realizePlan);committed=true;return result},
     {apply:()=>{saved=true},showError:false,
      onError:e=>{
        const details=e instanceof DashboardApiError
          ? e.details as {code?:string;shortages?:typeof shortages}|undefined : undefined;
        if(details?.code==='food_selection_changed'){
          pickedFoodRevision=null;logSource='';logQuantity='';shortageFor='';
          const message=e instanceof Error?e.message:'Ponovno odaberi namirnicu.';
          void loadMealSource().then(()=>{if(revision===contextRevision && mealDialog.open && !logSource)logError=message});
        }else if(details?.code==='diary_stock_shortage'&&details.shortages){
          shortages=details.shortages;
          shortageFor=fingerprint;
          continueAfterShortage=addAnother;
        }else logError=e instanceof Error?e.message:String(e);
      }},
   );
   // Back discards the old form, not a confirmed server write. If the user
   // already returned to its day before the ACK, reconcile the visible diary.
   // Do not reopen the form, replay the write, or reload a different day.
   if(committed && revision!==contextRevision && active && isDailyView && date===submittedDay){
     await load();
     return;
   }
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
 async function archiveFood(food:Food){
   if(busy)return 'Promjena je u tijeku. Pokušaj ponovno.';
   let problem='Namirnicu nije moguće ukloniti.';
   await action(()=>api<{id:string;archived:boolean}>('/foods/'+encodeURIComponent(food.id),'DELETE',{expectedVersion:food.version}),{
     showError:false,
     isCurrent:()=>view==='catalog',
     apply:result=>{
       if(result.id!==food.id||!result.archived)throw new Error('Uklanjanje nije potvrđeno.');
       foods=foods.filter(item=>item.id!==food.id);
       catalogNotice={id:food.id,text:food.name+' je uklonjena iz kataloga.'};
       problem='';
     },
     onError:e=>{problem=e instanceof Error?e.message:'Namirnicu nije moguće ukloniti.'},
   });
   return problem;
 }
 async function lotAction(lot:Lot,data:FormData){
   const kind=String(data.get('kind'));
   let problem='';
   await action(()=>api(`/inventory/${kind}`,'POST',{
     lotId:lot.id,expectedVersion:lot.version,quantity:data.get('quantity'),
     reason:data.get('reason'),location:data.get('location'),
   }),{
     showError:false,
     onError:e=>{problem=e instanceof Error?e.message:'Promjena zalihe nije spremljena.'},
   });
   return problem;
 }
 async function previewPrep(e:SubmitEvent){
  e.preventDefault();
  const body={...prepBody,optionalIngredientPositions:[...prepBody.optionalIngredientPositions]};
  const fingerprint=JSON.stringify(body);
  prepPreview=null;preparedDate='';
  await action(()=>api<CookingPreview>('/prep/preview','POST',body),{
    reloadAfterSuccess:false,
    isCurrent:()=>fingerprint===JSON.stringify(prepBody),
    apply:result=>{prepPreview={...result,fingerprint}},
   });
 }
 $effect(()=>{if(prepPreview&&prepPreview.fingerprint!==JSON.stringify(prepBody))prepPreview=null});
 // A successful batch may finish after Back to the recipe chooser or stock catalog.
 // Refresh only that owner's inventory; preserve its draft, selection and filters.
 async function refreshReturnedPhysicalStock(day:string){
   const returnedView=view;
   if(!active||(returnedView!=='recipes'&&returnedView!=='catalog')||date!==day)return;
   const owner=contextRevision,ticket=++physicalStockRead,asOf=receiptToday();
   const current=()=>active&&view===returnedView&&date===day&&owner===contextRevision&&ticket===physicalStockRead&&asOf===receiptToday();
   physicalStockRetry=false;stockDate='';
   try{
     const fresh=await api<Lot[]>('/inventory');
     if(current()){lots=fresh;stockDate=asOf;}
   }catch{if(current())physicalStockRetry=true;}
 }
 async function commitPrep(){
  if(!prepPreview?.feasible||prepPreview.fingerprint!==JSON.stringify(prepBody))return;
  const fingerprint=prepPreview.fingerprint;
  const body={...prepBody,optionalIngredientPositions:[...prepBody.optionalIngredientPositions],previewToken:prepPreview.previewToken};
  const acceptedDay=date;
  await action(async()=>{
    const result=await api('/prep/batches','POST',body);
    void refreshReturnedPhysicalStock(acceptedDay);
    return result;
  },{
    isCurrent:()=>fingerprint===JSON.stringify(prepBody),
    apply:()=>{prepPreview=null;scheduleId=null;prepMass='';preparedDate=body.asOf},
    onError:e=>{if(e instanceof DashboardApiError&&(e.status===409||e.status===422))prepPreview=null},
   });
 }
 function resetAi(){aiRevision++;aiPreview=null;aiConfirmed=false;aiRetry=false;aiDrafts=[];aiUndo=null}
 function applyDraftSubstitution(draft:AiRecipeDraft,index:number,option:AiSubstitutionOption){
   const original=draft.recipe;
   aiUndo={id:draft.id,recipe:original};
   draft.recipe={...original,ingredients:[
     ...original.ingredients.slice(0,index),...option.replacements,...original.ingredients.slice(index+1),
   ],steps:substitutionSteps(original.steps,option),stepIngredients:undefined,
     stepMinutes:substitutionMinutes(original.steps,original.stepMinutes,option),review:option.review};
 }
 function undoDraftSubstitution(draft:AiRecipeDraft){
   if(aiUndo?.id!==draft.id)return;
   draft.recipe=aiUndo.recipe;
   aiUndo=null;
 }
 async function previewAi(event:SubmitEvent){
  event.preventDefault();
  if(busy||aiPreferenceConflict||aiHeatingConflict||(aiPortionMode==='mass'&&!aiMassResult))return;
  resetAi();
  const revision=aiRevision;
  const brief:AiRecipeBrief={...(aiPortionMode==='count'?{portions:aiPortions.trim()}:aiPortionMode==='mass'?{portionMode:'mass' as const,portions:aiMassResult!.count,cookedMassGrams:aiCookedMass.trim().replace(',','.'),portionMassGrams:aiServingMass.trim().replace(',','.') }:{portionMode:'ai' as const}),kcalPerPortion:aiCalories,maxMinutes:aiMinutes,
    method:aiMethod||undefined,category:aiMeal,
    notes:aiNotes.trim(),
    preferences:aiPreferences.length?aiPreferences:undefined,stockOnly:aiStockOnly?true:undefined};
  await action(()=>api<NonNullable<typeof aiPreview>>('/ai/preview','POST',brief),{
    status:'Pripremam naputke…',reloadAfterSuccess:false,isCurrent:()=>aiRevision===revision,
    apply:result=>{aiPreview=result},
   });
 }
 async function generateAi(){
  if(!aiPreview||!aiConfirmed)return;
  const previewId=aiPreview.previewId,revision=aiRevision;
  aiDrafts=[];
  await action(()=>api<{drafts:typeof aiDrafts}>('/ai/generate','POST',{previewId,confirmation:true}),{
    status:'AI sastavlja recept…',reloadAfterSuccess:false,isCurrent:()=>aiConfirmed&&aiPreview?.previewId===previewId&&aiRevision===revision,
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
    prepMass='';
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
   await action(()=>api('/prep/schedule','POST',body),{
     apply:()=>{
       if(scheduledRecipe===body.recipeVersionId&&scheduledQuantity===body.portions&&plannedPrepDate===body.plannedDate){
         scheduledRecipe='';scheduledQuantity='1';
       }
     },
   });
 }
 function sourceName(id:string){return foodsById.get(id)?.name??'Namirnica'}

</script>

{#snippet receiptIcon()}
 <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
   stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
   <path d="M3 8h18M5 8v12h14V8M3 8l2-4h14l2 4M12 11v6m-3-3h6"/>
 </svg>
{/snippet}

{#snippet nutritionActions(compact:boolean)}
 <div class="nutrition-toolbar-actions" role="group" aria-label={isDailyView ? "Postavke i osvježavanje prehrane" : "Osvježavanje prehrane"}>
   {#if active && isDailyView}<NutritionProfile ready={profileReady} compact {profile} {date} onchange={load} onprofilesaved={updated=>profile=updated} bind:this={profileEditor}
     {calendarPreference} oncalendarpreference={saveCalendarPreference}/>{/if}
   <button class="btn" class:refresh-icon={compact} type="button" onclick={refreshDashboard} disabled={loading}
     aria-label="Osvježi prehranu" title={compact?'Osvježi prehranu':undefined}>
     {#if compact}{@html toolIcon('refresh')}{:else}
       <span class="refresh-caption">
         <span class:concealed={loading}>Osvježi prehranu</span>
         <span class:concealed={!loading}>Učitavam…</span>
       </span>
     {/if}
   </button>
 </div>
{/snippet}

{#snippet dailyLoadNotice()}
 <div class="nutrition-notice error" role="alert">{error}
   {#if dayLoadFailed}<button type="button" class="btn" onclick={()=>void load()}>Pokušaj ponovno</button>{/if}
 </div>
{/snippet}

<div class="day-announcement" role="status" aria-atomic="true">{active && isDailyView && loading && dayFeedback!=='quiet' ? (dayFeedback==='slow'?slowDayMessage:'Pripremamo odabrani dan.') : ''}</div>
<div class="nutrition" onclickcapture={focusDialogOpener} class:daily-layout={isDailyView} data-day-saving={busy||savingRecipe?true:undefined} aria-busy={loading||busy}>
 {#if active && navigationGroup.secondary.length}
 <nav class="nutrition-subnav" aria-label={'Odjeljci · '+navigationGroup.label}>
   {#each navigationLinks as link (link.id)}
     <a href={'#'+link.id} aria-current={link.id===activeNavigationLink.id?'page':undefined}>{link.label}</a>
   {/each}
 </nav>
 {/if}
 <div class="nutrition-toolbar" class:daily-toolbar={isDailyView}>
   <div class="nutrition-heading">
     <h2>{titles[view]}</h2>
     {#if isDailyView && date}
       <div class="daily-calendar"><NutritionCalendar {date} today={calendarDay} onselect={selectDiaryDate} preference={calendarPreference}/></div>
     {:else if !['consumption','catalog','catalog-supplements'].includes(view)}
       <span class="badge"><time datetime={date}>{date?diaryDate.format(new Date(date)):'—'}</time></span>
     {/if}
   </div>
   {#if ['prep','portions','inventory-history'].includes(view)}
     <div class="nutrition-section-actions">
       {@render nutritionActions(false)}
     </div>
   {/if}
   {#if stockDescriptions[view]}
     <p class="catalog-description">{stockDescriptions[view]}</p>
   {/if}
 </div>
 {#if error && !isDailyView}<div class="nutrition-notice error" role="alert">{error}
   {#if view==='catalog'}<button type="button" class="btn" onclick={()=>void load()}>Pokušaj ponovno</button>{/if}
 </div>{/if}
 {#if busy&&['ai-recipes','recipes'].includes(view)}<RecipeProgress status={recipeAction}/>{/if}
 {#if active}
 {#if isDailyView}
 <div class="nutrition-day" class:day-arrived={dayArrived}>
   <section class="panel nutrition-nutrient-card" aria-label="Dnevni unos">
     <div class="nutrition-nutrient-tabs" role="tablist" aria-label="Dnevni unos hranjivih tvari">
       {#each nutrientTabs as tab (tab.id)}
         <button type="button" role="tab" id={'nutrition-nutrient-tab-'+tab.id}
           aria-controls={'nutrition-nutrient-panel-'+tab.id} aria-selected={nutrientTab===tab.id}
           tabindex={nutrientTab===tab.id?0:-1} onclick={()=>nutrientTab=tab.id} onkeydown={nutrientKey}>{tab.label}</button>
       {/each}
     </div>
     <div class="nutrition-nutrient-panels" bind:this={nutrientPanels} role="group" onpointerdown={beginNutrientSwipe} onpointerup={endNutrientSwipe}
       onpointercancel={()=>nutrientTouch=null}>
       <div role="tabpanel" id="nutrition-nutrient-panel-energy" aria-labelledby="nutrition-nutrient-tab-energy"
         tabindex="0" hidden={nutrientTab!=='energy'}>
         {#snippet actions()}{@render nutritionActions(true)}{/snippet}
         {#snippet unavailable()}
           {#if loading && nutrientTab==='energy'}
             <DaySkeleton kind="energy" visible={dayFeedback!=='quiet'} message={dayFeedback==='slow'?slowDayMessage:''}/>
           {/if}
         {/snippet}
         <DailyEnergyCard {diary} mealLabels={diaryMealLabels} {energy} energyPending={energy===null&&date<=calendarDay}
           busy={busy||loading||date>calendarDay} {actions} {unavailable} notice={error ? dailyLoadNotice : undefined}
           holdHeight={!diary && (loading || dayLoadFailed) ? panelHeight : undefined} {loading} oncomplete={confirmDiary}/>
       </div>
       <div role="tabpanel" id="nutrition-nutrient-panel-micros" aria-labelledby="nutrition-nutrient-tab-micros"
         tabindex="0" hidden={nutrientTab!=='micros'}>
         {#if error}{@render dailyLoadNotice()}{/if}
         {#if diary && (nutrientTab==='micros' || openedMicrosDate===diary.date)}{#key diary.date}
           {#await import('./DailyMicronutrients.svelte')}
             <PanelNotice/>
           {:then toolComponent}
             <toolComponent.default goals={diary.micronutrientGoals} labels={diaryMealLabels} items={diary.recorded?.micronutrients ?? diary.micronutrients} entries={diary.entries.filter(entry=>!entry.plan)}/>
           {:catch}<PanelNotice failed/>{/await}
         {/key}{:else if loading && nutrientTab==='micros'}
           <DaySkeleton kind="micros" height={panelHeight} visible={dayFeedback!=='quiet'} message={dayFeedback==='slow'?slowDayMessage:''}/>
         {/if}
       </div>
     </div>
   </section>
   {#if diary}<article class="panel nutrition-day-meals" bind:this={mealsPanel} id="nutrition-diary">
     <div class="nutrition-diary-heading">
       <h3 id="nutrition-diary-heading" tabindex="-1">Dnevnik prehrane</h3>
       {#key date}<MealSettingsDialog {profile} goal={calorieGoal} disabled={busy||!profileReady} onsaved={updated=>profile=updated}/>{/key}
     </div>
     {#if date<=calendarDay}<a class="nutrition-link meal-finder" style="display:inline-flex;align-items:center;min-height:44px" href="#nutrition-intelligence">Pronađi obrok prema ciljevima {@html toolIcon('arrow',16)}</a>{/if}
     {#if date>calendarDay}<p class="quiet">Unosi za budući datum spremaju se bez skidanja zaliha.</p>{/if}
     {#each dayMeals as meal (date+meal.key)}
       <DiaryMealCard {meal} {busy} {loading} hasSupplements={diary.supplements?.some(item=>item.meal===meal.key)} showStockShortages={!profile.ignoreDiaryStockShortages} photos={diary.mealPhotoGallery?.[meal.key]??(diary.mealPhotos?.[meal.key]?[diary.mealPhotos[meal.key]]:[])} limit={diary.mealPhotoLimit??1}
         onphoto={id=>{selectedPhoto=id;photoMeal=meal.key}} onquick={(kind,trigger)=>quickMeal(kind,meal.key,trigger)} onclear={entries=>clearMeal(meal.key,entries)}
         onadd={(trigger,keyboardAdd)=>openMeal({meal:meal.key,trigger,resumeSearch:true,keyboardAdd})}
         onentry={(entry,trigger)=>openMeal({entry,meal:meal.key,trigger})}
         onremove={(entry,trigger)=>openMeal({entry,meal:meal.key,trigger,deleteEntry:true})}>
         {#snippet supplements()}
           <SupplementMeal day={date} today={calendarDay} meal={meal.key} enabled={meal.enabled} meals={enabledMeals}
             items={(diary?.supplements??[]).filter(item=>item.meal===meal.key)} onsaved={()=>load()}/>
         {/snippet}
       </DiaryMealCard>
     {/each}
   </article>{:else if loading || (dayLoadFailed && mealsHeight)}
     <DaySkeleton kind="meals" height={mealsHeight} meals={enabledMeals.length} visible={loading && dayFeedback!=='quiet'}/>
   {/if}
 </div>
 {:else if view==='trends' && date}
 {#await import('./NutritionCharts.svelte')}
   <p role="status">Učitavam trendove…</p>
 {:then charts}
   <charts.default onFind={r=>{search=r.name;recipeFilter=''}} meals={Object.fromEntries(enabledMeals.map(m=>[m.key,m.label]))} onLog={(recipe,quantity,slot)=>openLinkedMeal({recipe,quantity},slot)} {date} today={calendarDay} {energy} {diary} onDate={selectDiaryDate} revision={trendsRevision} {sourceRefresh}/>
 {:catch}
   <p role="alert">Trendove trenutačno nije moguće učitati.</p>
 {/await}

 {:else if view==='ai-recipes'}
 <article class="panel">
   <h3>AI recepti</h3>
   <form class="nutrition-form" onsubmit={previewAi} oninput={resetAi}>
     <div class="nutrition-fields">
       <label>Način određivanja porcija<select bind:value={aiPortionMode}><option value="count">Zadani broj porcija</option><option value="mass">Prema masi gotovog jela</option><option value="ai">AI prijedlog</option></select></label>
       {#if aiPortionMode==='count'}<label>Broj porcija<input required inputmode="decimal" pattern={'[0-9]+([.,][0-9]{1,3})?'} bind:value={aiPortions}/></label>{:else if aiPortionMode==='mass'}<label>Masa gotovog jela (g)<input required inputmode="decimal" bind:value={aiCookedMass}/></label><label>Masa jedne porcije (g)<input required inputmode="decimal" bind:value={aiServingMass}/></label>{#if aiMassResult}<p>{aiMassResult.whole} punih porcija{#if aiMassResult.remainder} + {fmt(aiMassResult.remainder,3)} g ostatka{/if}</p>{/if}{:else}<p class="quiet">AI predlaže porcije prema sastojcima i vrsti jela. Nakon pripreme možeš ih izračunati iz stvarne mase.</p>{/if}
       <label>Cilj kcal po porciji<input type="number" min="1" max="10000" bind:value={aiCalories}/></label>
       <label>Najdulje vrijeme pripreme · min<input type="number" min="0" max="2880" bind:value={aiMinutes}/></label>
       <label>Način pripreme<select bind:value={aiMethod}><option value="">Svejedno</option>
         {#each Object.entries(recipeMethodLabels) as [key,label]}<option value={key}>{label}</option>{/each}</select></label>
       <label>Obrok<select bind:value={aiMeal}>
         {#each Object.entries(recipeCategories) as [key,label]}<option value={key}>{label}</option>{/each}</select></label>
     </div>
     {#await import('./AiRecipePreferences.svelte')}
     <PanelNotice/>
     {:then tool}<tool.default selected={aiPreferences} minutes={aiMinutes} stockOnly={aiStockOnly}
       onselect={values=>{aiPreferences=values;resetAi()}} ontime={value=>{aiMinutes=value;resetAi()}}
       onstock={value=>{aiStockOnly=value;resetAi()}}/>
     {:catch}<PanelNotice failed/>{/await}
     {#if aiPreferenceConflict}
       <p class="error" role="alert">Odaberi jedan naputak · {aiPreferenceConflict.map(aiPreferenceLabel).join(' ili ')}.</p>
     {:else if aiHeatingConflict}
       <p class="error" role="alert">Za pripremu bez kuhanja promijeni način pripreme ili ukloni naputak „Bez kuhanja”.</p>
     {/if}
     <label>Naputci za AI<textarea rows="3" maxlength="1500" bind:value={aiNotes}
       placeholder="Iskoristi baby mrkvu za ručak. Potroši najviše 10 EUR za cijeli recept."></textarea></label>
     <div class="nutrition-actions"><button class="btn" disabled={busy||Boolean(aiPreferenceConflict)||aiHeatingConflict||(aiPortionMode==='mass'&&!aiMassResult)}>{aiRetry?'Novi pregled za slanje':'Prikaži sadržaj za slanje'}</button></div>
   </form>
   {#if aiPreview}
     {@const brief=aiPreview.brief}
     <div class="nutrition-notice">
       <h4>OpenAI-ju se šalje</h4>
       <p>{mealLabels[brief.category]??brief.category} · {brief.portionMode==='ai'?'AI prijedlog porcija':fmt(brief.portions??'',3)+' porcija'}
         {#if brief.portionMode==='mass'} · {fmt(brief.cookedMassGrams??'',3)} g ukupno / {fmt(brief.portionMassGrams??'',3)} g po porciji{/if}
         {#if brief.kcalPerPortion!=null} · {fmt(brief.kcalPerPortion)} kcal po porciji{/if}
         {#if brief.maxMinutes!=null} · do {brief.maxMinutes} min{/if}
         {#if brief.method} · {recipeMethodLabels[brief.method]}{/if}</p>
       {#if aiPreview.quickInstructions?.length}
         <ul aria-label="Brzi naputci za slanje">{#each aiPreview.quickInstructions as instruction}<li>{instruction}</li>{/each}</ul>
       {/if}
       {#if brief.notes}<p>{brief.notes}</p>{/if}
       {#if aiPreview.stockItems}
         <details open>
           <summary>Samo iz mojih zaliha · {aiPreview.stockItems.length} namirnica za slanje</summary>
           <ul class="ai-stock-preview" aria-label="Zalihe za slanje">
             {#each aiPreview.stockItems as item (item.stockRef)}
               <li>{item.name} · {fmt(item.quantity,3)} {item.unit==='piece'?'kom':item.unit}
                 · {foodStateLabels[item.state]??item.state}</li>
             {/each}
           </ul>
         </details>
       {/if}
       <details><summary>Upute za generiranje</summary><p>{aiPreview.staticInstructions}</p></details>
       <label class="nutrition-check"><input type="checkbox" bind:checked={aiConfirmed}/>Potvrđujem slanje prikazanih podataka OpenAI-ju</label>
       <button class="btn nutrition-primary" disabled={busy||!aiConfirmed} onclick={generateAi}>Generiraj recept</button>
     </div>
   {/if}
   {#each aiDrafts as draft (draft.id)}
     <article class="nutrition-notice">
       <h4>{draft.recipe.name}</h4>
       <p class="quiet">AI prijedlog prema potvrđenim podacima za recept. Provjeri sastojke i deklaracije prije spremanja.</p>
       <p>{draft.recipe.portionMode==='ai'?'AI prijedlog: ':''}{fmt(draft.recipe.portions,3)} porcija</p>
       {#if draft.recipe.reviewWarning}<p class="error" role="status">AI provjera: {draft.recipe.reviewWarning}. Prvi valjani prijedlog je sačuvan.</p>{/if}
       {#if draft.recipe.constraintIssues?.length}<p class="error" role="status">Prijedlog ima odstupanja od naputaka. Otvori ga za ispravak bez novog AI poziva.</p>{/if}
       {#if draft.recipe.review}
         {@const review=draft.recipe.review}
         <p>{review.linkedCount} od {draft.recipe.ingredients.length} sastojaka povezano s deklaracijom.</p>
         {#if review.stock}
           {#if review.stock.issues.length}
             <div class="nutrition-notice">
               <strong>Neke količine nisu dostupne u zalihama</strong>
               <ul>{#each review.stock.issues as item}
                 <li>{item.name} · {item.kind==='unmatched'?'Nema povezane zalihe':'Nedostaje '+fmt(item.missing,3)+' '+(item.unit==='piece'?'kom':item.unit)}</li>
               {/each}</ul>
               <div class="nutrition-actions">
                 {#if review.stock.maxPortions}
                   <button type="button" class="btn" onclick={()=>{
                     aiPortionMode='count';aiPortions=review.stock?.maxPortions??aiPortions;resetAi();
                   }}>Pripremi novi upit za {fmt(review.stock.maxPortions,3)} porcija</button>
                 {/if}
                 <button type="button" class="btn" onclick={()=>{aiStockOnly=false;resetAi()}}>Ukloni ograničenje zaliha</button>
               </div>
             </div>
           {:else}<p>Sve količine dostupne na zalihi.</p>{/if}
         {/if}
         <p>{review.kcalPerPortion==null?'Kalorije još nisu dostupne.':
           (review.kcalPartial?'Najmanje ':'')+fmt(review.kcalPerPortion)+' kcal po porciji.'}
           {#if draft.recipe.targets.kcalPerPortion!=null} Cilj · {fmt(draft.recipe.targets.kcalPerPortion)} kcal po porciji.{/if}</p>
       {/if}
       {#if !adoptedDrafts[draft.id]&&draft.recipe.ingredients.length}
         <p class="quiet">Traženje zamjene šalje AI-ju sastojke, količine i upute ovog recepta.</p>
       {/if}
       <ul>{#each draft.recipe.ingredients as item,index (item)}
         <li class="ai-draft-ingredient">
           <span>{recipeIngredientName(item.searchName,item.name)} · {fmt(item.quantity,3)} {item.unit==='piece'?'kom':item.unit}
             {#if item.match==='ambiguous'} · Više mogućih deklaracija
             {:else if item.match==='restricted'} · Provjeri ograničenja iz profila
             {:else if item.match==='automatic'} · USDA deklaracija odabrana
             {:else if item.match==='unmatched'} · Odaberi deklaraciju{/if}
           </span>
         </li>
       {/each}</ul>
       {#if !adoptedDrafts[draft.id]}
         {#await import('./AiIngredientSubstitution.svelte')}
     <PanelNotice/>
     {:then tool}<tool.default source={{draftId:draft.id}} recipe={draft.recipe} onapply={(index,option)=>applyDraftSubstitution(draft,index,option)}/>
     {:catch}<PanelNotice failed/>{/await}
       {/if}
       {#if aiUndo?.id===draft.id&&!adoptedDrafts[draft.id]}
         <button type="button" class="btn" onclick={()=>undoDraftSubstitution(draft)}>Poništi zamjenu</button>
       {/if}
       <ol>{#each draft.recipe.steps as step,index}<li>{step}{#if draft.recipe.stepMinutes?.[index]} <small class="quiet">· {draft.recipe.stepMinutes[index]} min</small>{/if}</li>{/each}</ol>
       {#if adoptedDrafts[draft.id]}
         <a class="btn" href="#nutrition-recipes">Idi na spremljene recepte</a>
       {:else}
         <a class="btn nutrition-primary" href="#nutrition-recipes" onclick={()=>{recipeDraft=draft}}>Otvori kao novi recept</a>
       {/if}
     </article>
   {/each}
 </article>
 {:else if view==='catalog-supplements'}
 {#await import('./SupplementStock.svelte')}
   <p role="status">Učitavam dodatke…</p>
 {:then supplements}
   <supplements.default {sourceRefresh}/>
 {:catch}
   <p role="alert">Dodatke prehrani trenutačno nije moguće učitati.</p>
 {/await}
 {:else if view==='catalog'}
 {#if !error}
 {#await import('./FoodCatalog.svelte')}
 <p role="status">Učitavam katalog…</p>
 {:then catalog}
 <catalog.default {foods} onreference={()=>load()} {loading} {busy} lots={inventoryLots} stockKnown={stockDate===receiptToday()}
   save={lotAction} retry={()=>physicalStockRetry?void refreshReturnedPhysicalStock(date):void load()} notice={catalogNotice} onreceive={openReceipt}
   onarchive={archiveFood}
   onbarcode={()=>openStockFood('barcode')}
   onphoto={()=>openStockFood('photo')}
   onsearch={()=>openStockFood('search')}
   onedit={food=>openStockFood('edit',food)}/>
 {:catch}<p role="alert">Katalog nije dostupan. Ponovno učitaj stranicu.</p>{/await}
 {/if}
 {#if foodEdit||photoFood||stockBarcodeOpen||stockBarcode||stockSearchOpen||stockDraft}
   <SupplementDialog title={stockBarcodeOpen?'Skeniraj barkod':stockSearchOpen?'Pretraži bazu':foodEdit?'Uredi deklaraciju':'Nova namirnica'} busy={savingDeclaration} close={closeOwnedStockDialog}>
     {#if stockBarcodeOpen}
       <BarcodePicker {foods} onchoose={chooseStockBarcode} backLabel="Natrag na zalihe" onback={closeStockFood}
         oncreate={(code,product,scanLabel)=>{stockBarcode={code,product,scanLabel};stockBarcodeOpen=false}}/>
     {:else if stockSearchOpen}
       <StockFoodSearch {foods} onchoose={chooseStockBarcode} onpreview={draft=>{stockDraft=draft;stockSearchOpen=false}}/>
     {:else}
       <CatalogEditor mode="food" {foods} startPhoto={photoFood} allowLabelHint={!foodEdit} barcode={stockBarcode} initialDraft={stockDraft} food={foodEdit} onexisting={chooseStockBarcode} bind:saving={savingDeclaration} onrefresh={load}
         onchange={async saved=>{
           const newFood=!foodEdit,revision=contextRevision;
           closeStockFood();
           if(saved)catalogNotice={id:saved.id,text:'Deklaracija je spremljena.'};
           await load();
           if(saved&&newFood&&active&&revision===contextRevision&&view==='catalog')await openReceipt(saved);
         }}/>
     {/if}
   </SupplementDialog>
 {/if}
 {:else if view==='inventory-history'}
 <article class="panel">
  <h3>Promjene zaliha</h3>
  {#each historyGroups as group (group[0].operation_id)}
   {@const first=group[0]}
   <div class="nutrition-row stock-change">
    <div id={'stock-change-'+first.operation_id}>
     <time datetime={first.created_at}>{changeDate.format(new Date(first.created_at))}</time>
     {#each group as change (change.id)}
      <div>{changeLabel(change)} · {change.name} · <strong>{change.delta>0?'+':''}{fmt(change.delta/1000,3)} {change.unit==='piece'?'kom':change.unit==='portion'?'porcija':change.unit}</strong>
       · {locationLabels[change.location]??change.location}</div>
     {/each}
    </div>
    {#if first.reversed_by}
     <small>Poništeno</small>
    {:else if ['create-plan','consume-plan','photo_log','meal_text_log'].includes(first.operation_type)}
     <small>Uredi u dnevniku</small>
    {:else if first.operation_type!=='reverse' && first.operation_type!=='usda_food_create' && group.every(row=>row.event_date)}
     <button class="btn" aria-describedby={'stock-change-'+first.operation_id} disabled={busy||loading} onclick={()=>action(()=>api(`/operations/${first.operation_id}/reverse`,'POST'))}>Poništi operaciju</button>
    {/if}
   </div>
  {:else}
   {#if loading}<p role="status">Učitavam promjene…</p>
   {:else if !error}<p class="quiet">Nema zaprimanja ni promjena zaliha.</p>{/if}
  {/each}
 </article>
 {:else if view==='recipes'}
 <section class="recipe-library" aria-label="Moji recepti">
  {#if physicalStockRetry}
   <div class="nutrition-notice error" role="alert">Priprema je spremljena, ali zalihe nisu osvježene.
     <button class="btn" type="button" onclick={()=>void refreshReturnedPhysicalStock(date)}>Ponovno učitaj zalihe</button>
   </div>
  {/if}
 {#if !recipeOpen}<div class="nutrition-fields"><label>Pretraži recepte<input type="search" bind:value={search}/></label><label>Prehrambena oznaka<input bind:value={recipeFilter} placeholder="Prazno za sve"/></label></div>{/if}
 <details class="panel nutrition-details new-recipe" bind:this={newRecipeDetails} bind:open={recipeOpen}>
   <summary class="nutrition-create" aria-label={recipeOpen?'Natrag na recepte':'Novi recept'} onclick={askRecipeDiscard}>
     {#if recipeOpen}
       <span class="recipe-create-title">Novi recept</span><span class="recipe-return"><span aria-hidden="true">×</span> Natrag na recepte</span>
     {:else}<AddLabel label="Novi recept"/>{/if}
   </summary>
   {#if recipeOpen}
     {#key recipeDraft?.id}
       {@render recipeEditor(null,recipeDraft)}
     {/key}
   {/if}
 </details>
 {#if !recipeOpen}
 <div class="saved-recipes"><h3>Spremljeni recepti</h3><span>{shownRecipes.length}</span></div>
 <div class="nutrition-grid">{#each shownRecipes as r (r.id)}
   {@const energy=r.nutritionPerPortion?.nutrients.kcal??r.perPortion.kcal}
   <article class="panel">
   <h3 class="recipe-card-name"><img src={recipeIcon(r.iconId).src} alt="" width="32" height="32" loading="lazy"/><span>{r.name}</span></h3>
   {#if r.author||r.website}
     <p class="recipe-credit quiet">
       {#if r.author}<span>{r.author}</span>{/if}
       {#if r.website}<a href={r.website} target="_blank" rel="noopener noreferrer">Izvor recepta</a>{/if}
     </p>
   {/if}
   <p>{r.portions} porcija{r.minutes==null?'':' · '+r.minutes+' min'}</p>
   {#if energy!=null||r.costPerPortion!=null}
     <p class="recipe-card-summary">Po porciji ·
       {#if energy!=null}<strong>{r.nutritionPerPortion?.partial.kcal?'Najmanje ':''}{fmt(energy,0)} kcal</strong>{/if}
       {#if r.costPerPortion!=null}{energy!=null?' · ':''}{fmt(r.costPerPortion,2)} EUR{/if}
     </p>
   {/if}
   {#if !r.nutritionComplete}<p class="quiet">Nutritivni podaci nepotpuni</p>{/if}
   <details><summary>Sastojci, izvori cijena i priprema</summary>
   {#if r.nutritionPerPortion}{#await import('./SavedRecipeNutrition.svelte')}
     <PanelNotice/>
     {:then tool}<tool.default name={r.name} nutrition={r.nutritionPerPortion}/>
     {:catch}<PanelNotice failed/>{/await}{/if}
   <h4>Sastojci</h4>
   {#if r.cookingIngredients}
     {#each r.cookingIngredients as i}<p>{recipeIngredientName(i.nameEn,i.nameHr)||i.name} · {fmt(i.quantity,3)} {i.unit==='piece'?'kom':i.unit}</p>{/each}
   {:else}
     {#each r.ingredients as i}<p>{sourceName(i.foodId)} · {i.quantity} {foods.find(f=>f.id===i.foodId)?.unit}</p>{/each}
   {/if}
   {#each r.priceSources??[] as source}<p class="quiet">Nabavna cijena: {source.name} · {source.date}</p>{/each}
   {#if r.steps.length}
     <h4>Priprema</h4>
     {#await import('./RecipeCookingGuide.svelte')}
     <PanelNotice/>
     {:then tool}<tool.default recipe={r}/>
     {:catch}<PanelNotice failed/>{/await}
     <ol>{#each r.steps as instruction,index}<li>{instruction}{#if r.stepMinutes?.[index]} <small class="quiet">· {r.stepMinutes[index]} min</small>{/if}</li>{/each}</ol>
   {/if}
 </details><div class="nutrition-actions"><a class="btn nutrition-primary" href="#nutrition-diary" onclick={()=>openLinkedMeal({recipe:r})}>Evidentiraj porciju</a><button type="button" class="btn" aria-haspopup="dialog" disabled={savingRecipe} onclick={event=>void openRecipeEditor(r,event.currentTarget)}>Uredi</button><button class="btn" disabled={busy} onclick={()=>action(()=>api(`/recipes/${r.id}/duplicate`,'POST'))}>Dupliciraj</button></div>
 {#key r.versionId + ':' + date}{#await import('./RecipeScalePreview.svelte')}
     <PanelNotice/>
     {:then tool}<tool.default recipe={r} {date}/>
     {:catch}<PanelNotice failed/>{/await}{/key}</article>{:else}<article class="panel">Nema recepata za ovaj filtar.</article>{/each}</div>
 {/if}
 {#if confirmRecipeDiscard}
 <SupplementDialog title="Odustati od izrade recepta?" close={closeRecipeDiscard} showClose={false}>
   <p>Nespremljeni recept bit će izgubljen.</p>
   <div class="nutrition-actions"><button class="btn nutrition-primary" type="button" onclick={closeRecipeDiscard}>Ne</button><button class="btn" type="button" onclick={discardRecipe}>Da</button></div>
 </SupplementDialog>
 {/if}
 </section>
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
           onchange={()=>{scheduleSelection++;prepRecipeVersion=null;prepMass='';prepOptionalPositions=[];prepPreview=null;preparedDate=''}}>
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
       <p>{fmt(prepPreview.nutrients.kcal,0)} kcal
         {#each ['protein','carbs','fat'] as key}
           {@const k=key as 'protein'|'carbs'|'fat'}
           {@const amount=prepPreview.macroInfo?.[k]}
           · {k==='protein'?'proteini':k==='carbs'?'UH':'masti'} {amount?.partial?'≥ ':''}{amount?.estimated||amount?.reported?'≈ ':''}{fmt(amount?amount.value:prepPreview.nutrients[k])} g
         {/each}
       </p>
       <p>Trošak utrošenih zaliha {fmt(prepPreview.cost,2)} EUR · masa po porciji {fmt(prepPreview.massPerPortion,3)} g</p>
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
       <label>Planirani datum pripreme<input type="date" required min={calendarDay} bind:value={plannedPrepDate}/></label>
     </div>
     <button class="btn" disabled={busy}>Zakaži pripremu</button>
   </form>
   {#each schedule as item (item.id)}
     <div class="nutrition-row">
       <span>{item.planned_date} · {item.name} · {fmt(item.portions/1000,3)} porcija</span>
       <div class="nutrition-actions">
         <button class="btn" disabled={busy||scheduleId===item.id} onclick={()=>loadScheduledPrep(item)}>Odaberi za kuhanje</button>
         <button class="btn" disabled={busy} onclick={()=>action(()=>api(`/prep/schedule/${item.id}`,'DELETE'),
           {apply:()=>{scheduleSelection++;if(scheduleId===item.id){scheduleId=null;prepPreview=null}}})}>Otkaži plan</button>
       </div>
     </div>
   {:else}
     <p class="quiet">Nema zakazanih priprema.</p>
   {/each}
 </article>
 {:else if view==='portions'}
 <div class="nutrition-grid">
   {#each portionCards as portion (portion.id)}
     {@const available=portion.availableQuantity}
     <article class="panel">
       <h3>{portion.name}</h3>
       <strong class="nutrition-value">{fmt(available,3)} <small>raspoloživih porcija</small></strong>
       <p>{locationLabels[portion.location]}</p>
       <p class="quiet">Fizički na stanju sada {fmt(portion.quantity,3)} · priprema {portion.receivedOn??'datum nije dostupan'}</p>
       {#if Number(available)>0}
          {#if date<=calendarDay}
           <a class="btn nutrition-link" href="#nutrition-diary" onclick={()=>openLinkedMeal({portionId:portion.id})}>Zabilježi konzumaciju</a>
          {:else}
            <p class="quiet">Konzumaciju možeš zabilježiti od dana obroka.</p>
          {/if}
        {:else if available!=null}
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
 {:else if consumptionError}
   <div class="nutrition-notice error" role="alert">
     <p>Ne mogu učitati potrošnju zaliha. {consumptionError}</p>
     <button type="button" class="btn" disabled={busy} onclick={()=>load()}>Ponovno učitaj potrošnju</button>
   </div>
 {:else if consumption}
   {#await import('./NutritionConsumption.svelte')}
     <PanelNotice/>
     {:then tool}
       <tool.default report={consumption} {busy} oncreate={saveConsumptionShopping}/>
       {#if consumptionList}
         {#key consumptionList.id}
           {#await import('./ConsumptionShoppingList.svelte')}
             <PanelNotice/>
           {:then toolComponent}
             <toolComponent.default update={consumptionList} {busy} {calendarDay} onwrite={updateShopping}/>
           {:catch}<PanelNotice failed/>{/await}
         {/key}
       {/if}
     {:catch}<PanelNotice failed/>{/await}
 {/if}
 {/if}
 {/if}
 {#if photoMeal}
   {#key date+photoMeal}
     <MealPhotoDialog {date} meal={photoMeal} label={diaryMealLabels[photoMeal]??photoMeal}
       photos={diary?.mealPhotoGallery?.[photoMeal]??[]} limit={diary?.mealPhotoLimit??1} initial={selectedPhoto}
       onchange={updateMealPhoto} onclose={()=>photoMeal=null}/>
   {/key}
 {/if}
 {#if completionSummary}<DiaryCompletionDialog summary={completionSummary} onclose={closeCompletion}/>{/if}
 <dialog class="panel nutrition-dialog receipt-dialog" bind:this={receiptDialog}
   onclose={()=>{if(!receiptDialog.open)receiptFood=''}} oncancel={(e)=>{if(busy)e.preventDefault()}} aria-labelledby="nutrition-receipt-title">
   {#if receiptItem}
   <article>
     <header class="receipt-heading">
       <span class="receipt-icon">{@render receiptIcon()}</span>
       <h3 id="nutrition-receipt-title">Prijem namirnica</h3>
     </header>
     <form class="nutrition-form" onsubmit={saveReceipt}>
       <fieldset disabled={busy} class="nutrition-receipt-fields">
         <strong>{receiptItem.name}</strong>
         {#if view==='recipes'}
           <p class="quiet">Upiši stvarno primljenu količinu. Količinu sastojka za recept unosiš zasebno.</p>
         {/if}
         <div class="nutrition-fields">
           <label>Količina za prijem{receiptUnit?' · '+receiptUnit:''}<input bind:this={receiptAmount} required
             inputmode="decimal" bind:value={receiptQuantity}/></label>
           <label>Lokacija<select bind:value={receiptLocation}>{#each Object.entries(locationLabels) as [key,label]}
             <option value={key}>{label}</option>
           {/each}</select></label>
           <label>Datum stvarnog primitka<input type="date" required max={calendarDay} bind:value={receiptDate}/></label>

           <label>Nabavna cijena ukupno · EUR<input inputmode="decimal" bind:value={receiptCost} placeholder="Nepoznato"/></label>
         </div>
       </fieldset>
       {#if receiptError}<p class="error" role="alert">{receiptError}</p>{/if}
       <div class="nutrition-actions receipt-footer">
         <button class="btn nutrition-primary" disabled={busy}>Potvrdi prijem</button>
         <button class="btn" type="button" disabled={busy} onclick={()=>receiptDialog.close()}>Odustani</button>
       </div>
     </form>
   </article>
   {/if}
 </dialog>
 {#snippet recipeEditor(existing:Recipe|null,draft:AiRecipeDraft|null)}
   <CatalogEditor mode="recipe" bind:saving={savingRecipe} {foods} recipe={existing} recipeDraft={draft}
     categories={recipeCategories} onIngredientReceipt={openReceipt} stock={stockDate===receiptToday()?stockByFood(inventoryLots):null}
     onrefresh={async()=>{foods=await api<Food[]>('/foods')}} {onRecipeSaved} onIngredientPicker={pickRecipeIngredient} recipeLogDate={date}/>
 {/snippet}
 <dialog class="panel nutrition-dialog recipe-edit-dialog" bind:this={recipeDialog} aria-labelledby="recipe-editor-title"
   oncancel={event=>{if(savingRecipe)event.preventDefault()}} onclose={recipeEditorClosed}>
   {#if recipeEdit}
     <header class="meal-dialog-header recipe-edit-header">
       <h3 id="recipe-editor-title" bind:this={recipeDialogTitle} tabindex="-1">Uredi recept</h3>
       <button class="btn" type="button" disabled={savingRecipe} onclick={()=>recipeDialog?.close()}>Zatvori</button>
     </header>
     {#key recipeEdit.id}
       {@render recipeEditor(recipeEdit,null)}
     {/key}
   {/if}
 </dialog>
 <dialog class="panel nutrition-dialog" bind:this={ingredientDialog} aria-labelledby="recipe-ingredient-title"
   oncancel={event=>{if(savingIngredient)event.preventDefault()}}
   onclose={()=>{if(!ingredientDialog.open){ingredientPicker=null;ingredientBarcode=null;acceptIngredient=undefined}}}>
   <h3 id="recipe-ingredient-title">{ingredientPicker==='barcode'?'Skeniraj sastojak':'Nova namirnica za recept'}</h3>
   {#if ingredientPicker==='barcode'}
     <BarcodePicker {foods} onchoose={chooseRecipeIngredient} backLabel="Natrag na recept"
       oncreate={(code,product,scanLabel)=>{ingredientBarcode={code,product,scanLabel};ingredientPicker='catalog'}}
       onback={()=>ingredientDialog.close()}/>
   {:else if ingredientPicker==='catalog'}
     <CatalogEditor mode="food" {foods} initialDraft={ingredientDraft} barcode={ingredientBarcode}
       bind:saving={savingIngredient} onexisting={chooseRecipeIngredient} savedLabel="Spremi i odaberi"
       onchange={async food=>{if(food)chooseRecipeIngredient(food)}} onrefresh={load}/>
     <button type="button" class="btn" disabled={savingIngredient} onclick={()=>ingredientDialog.close()}>Natrag na recept</button>
   {/if}
 </dialog>
 {#snippet quantityInput(unit:string)}
   <label>Količina · {unit==='piece'?'kom':unit==='portion'?'porcija':unit}
     <input required inputmode="decimal" bind:this={logQuantityInput} bind:value={logQuantity}
       onfocus={frameQuantity} oninput={()=>{pendingQuantityFood=null;if(editingEntry)logError=''}}/>
   </label>
 {/snippet}
 <dialog class="panel nutrition-dialog" class:meal-camera-dialog={!editingEntry}
   class:entry-details-dialog={editingEntry!==null} class:compact-entry={compactEntry}
   style:--meal-viewport-height={mealViewport?mealViewport.height+'px':undefined}
   style:--meal-viewport-top={mealViewport?mealViewport.top+'px':undefined}
   bind:this={mealDialog} onclose={mealClosed}
   oncancel={(event)=>{
     if(busy||savingLogFood||photoSaving||mealTextSaving||repeatingMeal)event.preventDefault();
     else if(confirmEntryDelete){event.preventDefault();cancelEntryDelete()}
      else keyboardMealDismissed=event.isTrusted;
   }} aria-labelledby={mealFormMounted?'nutrition-meal-dialog-title':undefined}>
   {#if mealFormMounted}
   <div class="meal-dialog-top">
   <header class="meal-dialog-header">
     <div class="meal-dialog-title">
     <h3 id="nutrition-meal-dialog-title">{previousMealsOpen?'Prethodni obroci':(mealTextOpen||photoOpen)?'Unesi preko AI-ja':logScanning?'Skeniraj barkod':logAddingFood?(logDraft?'Pregled deklaracije':'Nova namirnica'):logReceiving?'Dodaj u zalihe':editingEntry?(confirmEntryDelete?'Obriši unos':'Detalji unosa'):'Dodaj obrok'}</h3>
     {#if compactEntry}<small class="quiet">Datum unosa · {date}</small>{/if}
     </div>
     <button type="button" class="btn" disabled={busy||savingLogFood||photoSaving||mealTextSaving||repeatingMeal}
       onclick={event=>{if(confirmEntryDelete)cancelEntryDelete();else{keyboardMealDismissed=event.isTrusted && event.detail===0;mealDialog.close()}}}>Zatvori</button>
   </header>
   {#if showMealTabs}
     <div class="meal-entry-tabs" role="tablist" aria-label="Odabir unosa">
       {#each mealTabs as tab,index (tab.id)}
         <button class="btn" type="button" role="tab" id={'meal-entry-tab-'+tab.id}
           aria-selected={mealTab===tab.id} aria-controls={mealTab===tab.id?'meal-entry-panel':undefined}
           tabindex={mealTab===tab.id?0:-1} disabled={mealDialogBusy}
           onclick={()=>switchMealTab(tab.id)} onkeydown={event=>mealTabKey(event,index)}>{tab.label}</button>
       {/each}
     </div>
   {/if}
   </div>
   <div class="meal-dialog-scroll" tabindex="-1" id={showMealTabs?'meal-entry-panel':undefined} role={showMealTabs?'tabpanel':undefined}
     aria-labelledby={showMealTabs?'meal-entry-tab-'+mealTab:undefined}>
   {#if (mealTextOpen||photoOpen)&&mealSourcesLoading}
     <p role="status">Učitavam spremljene namirnice…</p>
   {:else if (mealTextOpen||photoOpen)&&catalogueFailed}
     <p role="alert">Spremljene namirnice nisu dostupne. USDA pretragu možeš pokrenuti ručno.</p>
     <button type="button" class="btn" disabled={mealDialogBusy} onclick={()=>void loadMealSource()}>Ponovno učitaj namirnice</button>
   {/if}
   {#if editingEntry && confirmEntryDelete}
     <p>Obrisati unos <strong>{editingEntry.name}</strong> ({fmt(editingEntry.quantity,3)} {editingEntry.unit==='piece'?'kom':editingEntry.unit==='portion'?'porcija':editingEntry.unit})?</p>
     {#if editingEntry.plan?.linkedToShopping}<p class="quiet">Ovaj je obrok povezan s listom kupovine. Brisanjem se označava kao preskočen.</p>{/if}
     {#if logError}<p class="error" role="alert">{logError}</p>{/if}
     <div class="nutrition-actions">
       <button class="btn" type="button" bind:this={cancelEntryDeleteButton} disabled={busy} onclick={cancelEntryDelete}>Otkaži</button>
       <button class="btn nutrition-delete-entry" type="button" disabled={busy} onclick={deleteDiaryEntry}>Obriši</button>
     </div>
   {:else if previousMealsOpen}
     <PreviousMeals {date} meal={logMeal} {mealLabel} bind:saving={repeatingMeal} bind:confirmation={repeatConfirmation}
       onsaved={closeAfterMealSaved}/>
   {:else if mealTextOpen && MealTextEditor}
     <MealTextEditor {date} {foods} catalogueLoading={mealSourcesLoading} {catalogueFailed} meal={logMeal} mealLabel={diaryMealLabels[logMeal]} bind:saving={mealTextSaving}
       bind:description={mealDescription} onphoto={file=>void openMealPhoto(false,file)}
       onresumephoto={readPhotoDraft()?.image ? ()=>void openMealPhoto() : undefined}
       onback={returnFromMealText} onsaved={closeAfterMealSaved}/>
   {:else if photoOpen && PhotoEditor}
     <PhotoEditor initialPhoto={initialMealPhoto} catalogueLoading={mealSourcesLoading} {date} meal={logMeal} mealLabel={diaryMealLabels[logMeal]} {foods} bind:saving={photoSaving} bind:description={mealDescription}
       ontext={()=>void openMealText()} onback={returnFromPhoto}
       onfood={food=>{if(!foods.some(item=>item.id===food.id))foods=[...foods,food]}}
       onsaved={closeAfterMealSaved}/>
   {:else if logScanning}
     <BarcodePicker {foods} onchoose={chooseLogFood}
       oncreate={(code,product,scanLabel)=>{logBarcode={code,product,scanLabel};logScanning=false;logAddingFood=true}}
       onback={()=>{logScanning=false;void tick().then(()=>logFoodSearch?.focus())}}/>
   {:else if logAddingFood}
     <CatalogEditor mode="food" {foods} initialDraft={logDraft} initialName={logQuery.trim()} bind:saving={savingLogFood}
       barcode={logBarcode} showLookup={!logBarcode&&!logDraft} savedLabel="Spremi i odaberi" suggestSimilar={!logBarcode} stock={logStock} onexisting={chooseLogFood}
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
           <input name="receivedOn" type="date" value={calendarDay} max={calendarDay} required/>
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
   {#if !compactEntry}<p class="quiet">{editingEntry?'Datum unosa':mealLabel} · {date}</p>{/if}
   <form id="nutrition-log-form" class="nutrition-form" novalidate onsubmit={log}>
   <div class="nutrition-fields" class:entry-fields={editingEntry!==null}>
     {#if editingEntry}
       <h4>{editingEntry.name}</h4>
       {#if editingEntry.quantityEditable}
         {@render quantityInput(editPieceMass?'g':editingEntry.unit)}
         {#if editPieceMass}<PieceQuantityHint amount={logQuantity} mass={editPieceMass}/>{/if}
       {:else}
         <p>Količina · {fmt(editingEntry.quantity,3)} {editingEntry.unit==='piece'?'kom':editingEntry.unit==='portion'?'porcija':editingEntry.unit}</p>
       {/if}
       <DiaryEntryNutrients entry={editingEntry} quantity={editCanonical} compact={compactEntry}/>
     {:else}
     {#if logKind==='portion'}
       <p>Gotova porcija</p>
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
       {#if logKind==='food' && !logHasQuery && !logSource && recentChoices.length}
         <ul class="meal-search-results meal-recent-results" aria-label="Nedavne namirnice">
           {#each recentChoices as {food,recent} (food.id)}
             {@const calories=foodEnergyForQuantity(food,recent.quantity)}
             <li><button type="button" class="btn meal-choice" aria-label={'Ponovi '+food.name} onclick={()=>chooseLogFood(food,true)}>
               <span><strong>{food.name}</strong><small>{fmt(recent.quantity,3)} {food.unit==='piece'?'kom':food.unit}{#if calories!=null}{' · '}{fmt(calories)} kcal{/if}</small></span><b class="meal-choice-plus" aria-hidden="true">+</b>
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
         <FoodSearchPicker automatic name={logQuery} apply={draft=>{logDraft=draft;logAddingFood=true}}/>
       {:else if logKind==='recipe'}
         <label>Pretraži recepte
           <input type="search" bind:this={logRecipeSearch} bind:value={logQuery} maxlength="150"
             placeholder="Upiši naziv recepta"
             aria-invalid={logSourceError?'true':undefined}
             aria-describedby={logSourceError?'meal-source-error':undefined}
             oninput={()=>logSourceError=''}
             onkeydown={event=>{if(event.key==='Enter')event.preventDefault()}}/>
         </label>
         {#if mealSourcesLoading}<p role="status">Učitavam recepte…</p>
         {:else if visibleMealRecipes.length}
           <ul class="meal-search-results meal-recipe-results" aria-label="Spremljeni recepti">
             {#each visibleMealRecipes as recipe (recipe.versionId)}
               <li><button type="button" class="btn meal-choice" aria-pressed={logSource===recipe.versionId} data-recipe-version={recipe.versionId}
                 onclick={()=>chooseLogRecipe(recipe)}>
                 <span><strong>{recipe.name}</strong>{#if recipe.perPortion.kcal!=null}<small>{fmt(recipe.perPortion.kcal)} kcal po porciji</small>{/if}</span>
                 <b class="meal-choice-plus" aria-hidden="true">{logSource===recipe.versionId?'✓':'+'}</b>
               </button></li>
             {/each}
           </ul>
         {:else if sortedMealRecipes.length}<p class="quiet" role="status">Nema recepata koji odgovaraju pretrazi.</p>
         {:else if !logSource}<p class="quiet">Nema spremljenih recepata.</p>{/if}
         {#if !mealSourcesLoading&&logRecipe&&!visibleMealRecipes.some(recipe=>recipe.versionId===logRecipe?.versionId)}
           <p class="quiet">Odabrano · {logRecipe.name}</p>
         {/if}
       {:else if logKind==='portion' || logSource || !recentChoices.length}
       <label>Odaberi
         <select required disabled={mealSourcesLoading} bind:this={logSourceField} bind:value={logSource}
           aria-invalid={logSourceError?'true':undefined}
           aria-describedby={logSourceError?'meal-source-error':undefined}
           onchange={()=>{
             const food=foods.find(item=>item.id===logSource);
             if(logKind==='food')suggestLogQuantity(food);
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
     {#if logPieceMass}
       <label>Jedinica količine
         <select value={logEntryUnit} onchange={changeLogEntryUnit}><option value="g">g</option><option value="piece">kom</option></select>
       </label>
     {:else if logFood?.unit==='piece'}
       <small class="quiet">Za unos u gramima prvo potvrdi masu komada u Zalihe → Uredi deklaraciju.</small>
     {/if}
     {@render quantityInput(logByWeight?'g':options.find(o=>o.id===logSource)?.unit??'jedinica')}
     {#if logByWeight && logPieceMass}
       <PieceQuantityHint amount={logQuantity} mass={logPieceMass}/>
       {#if weighedMealCalories!=null}<p class="quiet">Odabrana količina: {fmt(weighedMealCalories,1)} kcal.</p>{/if}
     {/if}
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
 {#if editingEntry}
 <div class="nutrition-actions">
   {#if editingEntry?.quantityEditable}
   <button class="btn nutrition-primary" disabled={busy}>{confirmShortage&&!editingEntry.plan?'Spremi unatoč manjku':'Spremi količinu'}</button>
   {#if editingEntry.plan && date<=calendarDay}
     <button class="btn" type="submit" value="consume-plan" disabled={busy||Number(logQuantity.replace(',','.'))!==Number(editingEntry.quantity)}>
       {confirmShortage?'Evidentiraj unatoč manjku':'Evidentiraj kao pojedeno'}
     </button>
   {/if}
   {/if}
   {#if editingEntry?.operation_id || editingEntry?.plan}
     <button class="btn nutrition-delete-entry" type="button" bind:this={entryDeleteTrigger} disabled={busy} onclick={askToDeleteEntry}>Obriši unos</button>
   {/if}
   <button class="btn" type="button" disabled={busy} onclick={()=>mealDialog.close()}>Odustani</button>
 </div>
 {/if}
 </form>
 {/if}
   </div>
 {#if !editingEntry}
   <footer class="meal-floating-actions">
     {#if quickMealFlow}
       <button class="btn" type="button" disabled={mealDialogBusy} onclick={closeQuickMealFlow}>Zatvori brzi unos</button>
     {:else if previousMealsOpen}
       {#if repeatConfirmation}
         <button class="btn nutrition-primary meal-floating-confirm" type="submit" form="repeat-meal-form" disabled={mealDialogBusy}>
           <span aria-hidden="true">✓</span> {repeatConfirmation}
         </button>
       {/if}
     {:else}
       {#if !confirmShortage}
         <button class="btn" type="submit" form="nutrition-log-form" value="another" disabled={mealDialogBusy||mealSourcesLoading}>Spremi i dodaj još</button>
       {/if}
       <button class="btn nutrition-primary meal-floating-confirm" type="submit" form="nutrition-log-form" bind:this={logSubmit}
         disabled={mealDialogBusy||mealSourcesLoading}><span aria-hidden="true">✓</span> {confirmShortage?'Spremi unatoč manjku':'Potvrdi unos'}</button>
     {/if}
   </footer>
 {/if}
   {/if}
 </dialog>
</div>

<style>
 .nutrition-section-actions {display:flex;align-items:center;gap:.45rem;flex-wrap:wrap}
 .nutrition-toolbar:has(.catalog-description){row-gap:4px}
 .nutrition-toolbar:has(.catalog-description) .nutrition-heading{flex:1 1 auto}
 .catalog-description{flex-basis:100%;margin:0;color:var(--muted);font-size:var(--nutrition-text-detail,var(--text-detail));line-height:1.5}
 .stock-change{flex-wrap:wrap;gap:var(--nutrition-space-2,8px);overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
 .stock-change time,.stock-change small{color:var(--muted);font-size:var(--nutrition-text-detail,var(--text-detail))}
 .receipt-dialog {width:min(38rem,calc(100% - 1.5rem))}
 .receipt-heading {display:flex;align-items:center;gap:.55rem;padding-bottom:.65rem;border-bottom:1px solid var(--line)}
 .receipt-heading h3 {margin:0}
 .receipt-icon {display:grid;place-items:center;flex:none;width:36px;height:36px;border-radius:9px;color:var(--cyan);background:var(--surface-hi)}
 .receipt-footer {justify-content:flex-end;padding-top:.7rem;border-top:1px solid var(--line)}
 .refresh-caption {display:inline-grid}
 .refresh-caption > span {grid-area:1 / 1}
 .refresh-caption .concealed {visibility:hidden}
 .ai-stock-preview {max-height:14rem;overflow:auto}
 .ai-draft-ingredient {display:flex;align-items:center;justify-content:space-between;gap:.45rem;flex-wrap:wrap;margin:.35rem 0}
 .ai-draft-ingredient span {overflow-wrap:anywhere;min-width:0}
 .daily-toolbar {justify-content:center}
 .daily-toolbar .nutrition-heading {flex-basis:100%;text-align:center}
 .daily-calendar {margin-top:.35rem}
 @media (max-width:760px) {
   .daily-layout {gap:var(--nutrition-space-3,12px)}
   .daily-toolbar .nutrition-heading h2 {margin-bottom:6px}
   .daily-layout .nutrition-nutrient-tabs {margin-bottom:10px}
 }
 .nutrition-toolbar-actions {display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:.45rem}
 .btn.refresh-icon {width:44px;height:44px;display:grid;place-items:center;padding:0;border-radius:50%;font-size:1.55rem;line-height:1}
 .nutrition-dialog.entry-details-dialog {width:min(460px, calc(100% - 38px))}

 .nutrition-dialog.entry-details-dialog.compact-entry[open] {
   max-width:calc(100% - 16px);
   width:min(460px,calc(100% - 16px));
   padding:6px 12px 10px;
   inset-block:calc(var(--meal-viewport-top) + 6px) auto;
   margin-block:0;
   max-height:calc(var(--meal-viewport-height) - 12px);
   overscroll-behavior:contain;
   overflow-anchor:none;
 }
 .meal-dialog-title {display:contents}
 .compact-entry .meal-dialog-header h3 {font-size:1rem}
 .compact-entry .meal-dialog-title {display:block;line-height:1.2}
 .compact-entry .meal-dialog-title small.quiet {display:block;line-height:1.25;color:var(--muted)}
 .compact-entry .nutrition-form {margin-top:3px;gap:var(--nutrition-space-2,8px)}
 .compact-entry .nutrition-fields.entry-fields {gap:6px}
 .compact-entry .entry-fields > h4 {line-height:1.25;overflow-wrap:anywhere}
 .compact-entry .entry-fields label {grid-template-columns:minmax(0,1fr) minmax(0,1.3fr);align-items:center}
 .compact-entry .entry-fields input {font-size:max(16px,1rem);padding-block:6px;font-variant-numeric:tabular-nums}

 .recipe-library {display:grid;gap:var(--nutrition-space-4,16px);min-width:0}
 .recipe-library .new-recipe {padding:0;border:0;background:transparent;box-shadow:none}
 .new-recipe[open]>summary {margin-bottom:14px;gap:var(--nutrition-space-3,12px);flex-wrap:wrap;justify-content:space-between}
 .recipe-create-title{font-size:1.04rem;font-weight:650;line-height:1.3}
 .recipe-return{display:inline-flex;align-items:center;gap:6px;min-height:var(--nutrition-touch,44px);padding:0 12px;border:1px solid var(--line);border-radius:var(--nutrition-radius-control,10px);font-size:var(--nutrition-text-detail,var(--text-detail));margin-left:auto;max-width:100%;box-sizing:border-box}
 .recipe-return span{font-size:1.25rem;line-height:1}
 .saved-recipes {display:flex;align-items:center;gap:.6rem;border-top:1px solid var(--line);padding-top:16px}
 .saved-recipes h3 {margin:0}
 .saved-recipes span {color:var(--muted);font-variant-numeric:tabular-nums}
 .recipe-card-name, .recipe-credit {display:flex;align-items:center;gap:.55rem;overflow-wrap:anywhere}
 .recipe-card-name img {flex:none}
 .recipe-credit {flex-wrap:wrap}
 .recipe-edit-dialog {width:min(52rem,calc(100% - 1.5rem));max-height:calc(100dvh - 2rem);background:var(--surface)}
 .recipe-edit-header {position:sticky;top:0;z-index:1;background:var(--surface);padding-block:.25rem .65rem;margin-bottom:.55rem;border-bottom:1px solid var(--line)}
 .nutrition-fields.entry-fields {grid-template-columns:minmax(0,1fr);align-items:start;gap:.75rem}
 .entry-fields > h4 {margin:0}
 .nutrition-delete-entry {border-color:var(--ui-soft);color:var(--ui-rose)}
</style>
