import {numberFormat} from './numberFormat';
import type {SupplementItem} from './supplements';
import { DashboardApiError, requestJson } from './api';
export type LabelNutrient = 'sugars'|'addedSugars'|'saturatedFat';
export type Nutrients = Record<'kcal'|'protein'|'carbs'|'fat'|'fiber', string|null> & Partial<Record<LabelNutrient,string|null>>;
export type MacroAmount = {value:string|null; partial?:boolean; estimated?:boolean; reported?:boolean};
export type MacroInfo = Partial<Record<keyof Nutrients,MacroAmount>>;
export function macroAmount(source:{macroInfo?:MacroInfo},key:string) {
  return source.macroInfo?.[key as keyof Nutrients];
}
export interface CookingPreview {
 macroInfo?:MacroInfo;
 portions:string;feasible:boolean;previewToken:string;nutrients:Nutrients;cost:string|null;massPerPortion:string|null;
 ingredients:{position:number;name:string;quantity:string;unit:string}[];
 ingredientAvailability?:{foodId:string;name:string;unit:string;required:string;available:string;missing:string}[];
 missing:{name:string;quantity:string;unit:string}[];
 issues:{code:string;message:string}[];warnings:string[];
}
export interface UsdaSource {catalogRelease?:string;catalogVersion?:string;brand?:string;marketCountry?:string;gtinUpc?:string;description:string;dataType:string;nutrients:Nutrients;carbDefinition:string;energyMethod:string}
export interface UsdaHit {
 sourceId:string;name:string;dataType?:string;brand?:string;gtinUpc?:string;
 macroCount?:number;micronutrientCount?:number;hasFiber?:boolean;kcalPer100g?:string|number|null;
}
export interface MatvaretabellenSource {description:string;foodId:string;release:string;url:string;nutrients:Nutrients;modified:boolean}
export interface FoodSearchHit extends UsdaHit {marketCountry?:string|null;provider?:'usda'|'matvaretabellen';release?:string}
export type CarbEvidence={kind:'survey'}|{kind:'us_label';gtin:string;serving:string;unit:'g'|'ml';total:string};
export interface UsdaDraft {microAliases?:Record<string,string>;carbEvidence?:CarbEvidence;declaredNutrients?:Nutrients;usdaReference?:Food['usdaReference'];sourceId:string;source:string;nutrients:Nutrients;micronutrients:Record<string,{value:string;unit:string}>;nutritionData:NutritionData & {usda:UsdaSource}}
export type FoodSearchDraft = Omit<UsdaDraft,'nutritionData'> & {name?:string;provider?:'usda'|'matvaretabellen';release?:string;nutritionData:NutritionData};
export const foodDraftName=(draft:FoodSearchDraft)=>draft.nutritionData.usda?.description??draft.nutritionData.matvaretabellen?.description??draft.name??'';
export interface ScannedNutritionLabel {
  productName?:string;labelIcon?:string;
  warnings?:Record<string,string>;
  addedSugarsLine?:string;
  basis:'100g'|'100ml';
  carbDefinition:'unknown'|'eu_available'|'total_including_fiber';
  column?:Record<string,number|null>;
  serving?:{quantity:number;unit:'g'|'ml'};
  nutrients:Partial<Record<keyof Nutrients,number|null>>;
  micronutrients:Record<string,{value:number;unit:string;aliases?:string[]}>;
  note:string|null;
}
export interface BarcodeProduct {name:string;brand:string;code:string;nutrients:Partial<Nutrients>;originalValues:NonNullable<NutritionData['originalValues']>}
export interface ReferenceMatch {
  fdcId:number; description:string; source:Record<string,string>; target:Record<string,string>;
  items:{name:string;value:string;unit:string}[]; checkedAt:string;
}
export interface NutritionData {
  matvaretabellen?:MatvaretabellenSource;
  preferredQuantityUnit?:'g'|'piece';
  labelIcon?:string;
  fieldOrigins?:Record<string,'manual'|'scan'|'retained'|'usda'>;
  acceptedReference?:ReferenceMatch;
  labelPhotoVersion?:string;usda?:UsdaSource;openFoodFacts?:{name:string;brand:string;code:string};schemaVersion?:number;basis?:string;carbDefinition?:string;energyMethod?:string;originalValues?:{nutrientId:string;value:string|null;unit:string;name?:string}[]}
export interface NutritionComparison {comparableNutrients?:Nutrients;carbComparison?:string}
export const comparisonNutrients=(value:{nutrients:Nutrients}&NutritionComparison):Nutrients=>value.comparableNutrients??{...value.nutrients,carbs:null};
export const carbExplanation=(status?:string):string=>status==='exact'?'UH prema potvrđenoj EU definiciji':status==='estimated'?'UH su procjena nakon oduzimanja potvrđenih vlakana; mogu odstupati od EU deklaracije.':'Usporedba UH s ciljem nije dostupna jer definicija ili podaci nisu potvrđeni.';
export interface Food extends NutritionComparison {
  fiberReference?:{fdcId:number;per100g:string};
  barcodeLinked?:boolean;
  carbEvidence?:CarbEvidence;
  declaredNutrients?:Nutrients;
  usdaReference?:{fdcId:number;items:{name:string;value:string;unit:string}[]};
  nutritionData?:NutritionData;id:string;name:string;state:string;unit:string;version:number;gramsPerUnit:string|null;minimumQuantity:string;nutrients:Nutrients;source:string;sourceId:string|null;retrievedAt?:string|null;allergens:string[];allergensKnown:boolean;dietaryTags:string[];micronutrients?:Record<string,{value:string;unit:string}>}
export const recipeMethodLabels = { other:'Ostalo',instant_pot:'Instant Pot',one_pot:'One-pot',oven:'Pećnica',air_fryer:'Air fryer' };
export interface AiRecipeBrief {
  portions?:string;
  portionMode?:'count'|'mass'|'ai';
  cookedMassGrams?:string;
  portionMassGrams?:string;
  kcalPerPortion?:number;
  maxMinutes?:number;
  budget?:string;
  method?:keyof typeof recipeMethodLabels;
  category:string;
  notes:string;
  preferences?:string[];
  stockOnly?:true;
}
export interface AiRecipeIngredient {
  baseId?:string;
  name:string;
  searchName:string;
  quantity:string;
  unit:'g'|'ml'|'piece';
  state:string;
  foodId:string|null;
  match:'matched'|'ambiguous'|'restricted'|'unmatched'|'automatic';
  declaration?:Pick<Food,'nutrients'|'nutritionData'|'unit'>;
}
export interface AiRecipeStock {
  issues:{name:string;unit:string;missing:string;kind:'shortage'|'unmatched'}[];
  maxPortions:string|null;
}
export interface AiSubstitutionIngredient {
  name:string;
  searchName:string;
  quantity:string;
  unit:string;
  state:string;
  foodId:string|null;
}
export interface AiSubstitutionRecipe {
  name:string;
  portions:string;
  method:string;
  tags:string[];
  ingredients:AiSubstitutionIngredient[];
  steps:string[];
}
export interface AiRecipeReview {
  linkedCount:number;
  kcalPerPortion:string|null;
  kcalPartial:boolean;
  pricedCount:number;
  cost:string|null;
  stock?:AiRecipeStock;
}
export interface AiSubstitutionOption {
  replacements:AiRecipeIngredient[];
  ratio:string|null;
  note:string;
  stepUpdates:{position:number;instruction:string;durationMinutes?:number|null}[];
  applicable:boolean;
  restricted:boolean;
  stockIssues:AiRecipeStock['issues'];
  review:AiRecipeReview;
}
export function substitutionSteps(steps:string[],option:AiSubstitutionOption):string[]{
  const updates=new Map(option.stepUpdates.map(step=>[step.position,step.instruction]));
  return steps.map((step,index)=>updates.get(index+1)??step);
}
export function substitutionMinutes(steps:string[],minutes:(number|null)[]|null|undefined,option:AiSubstitutionOption):(number|null)[]{
  const updates=new Map(option.stepUpdates.map(step=>[step.position,step.durationMinutes??null]));
  return steps.map((_,index)=>updates.has(index+1)?updates.get(index+1)??null:minutes?.[index]??null);
}
export interface AiRecipeDraft {
  id:string;
  saved?:boolean;
  recipe:{
    name:string;
    author:string;
    portions:string;
    portionMode?:'count'|'mass'|'ai';
    cookedMassGrams?:string|null;
    portionMassGrams?:string|null;
    reviewWarning?:string|null;
    constraintIssues?:{field:'portions'|'category'|'minutes'|'method';expected:string;actual:string}[];
    minutes:number;
    method:keyof typeof recipeMethodLabels;
    category:string;
    tags:string[];
    iconId:string|null;
    ingredients:AiRecipeIngredient[];
    stepIngredients?:number[][];
    stepMinutes?:(number|null)[]|null;
    review:AiRecipeReview;
    stockOnly?:boolean;
    steps:string[];
    targets:{kcalPerPortion:number|null;budget:string|null};
  };
}
export interface AiRecipeBases {use:string[];avoid:string[]}
export interface AiPreview {
  previewId:string;
  brief:AiRecipeBrief;
  staticInstructions:string;
  quickInstructions?:string[];
  stockItems?:{stockRef:number;name:string;quantity:string;unit:string;state:string}[];
  context?:{
    tastes?:string[];
    bases?:AiRecipeBases;
    previousRecipe?:{name:string;portions:string;ingredients:{name:string;quantity:string;unit:string}[];steps:string[]};
  };
}
export interface AiHistory {
  threads:{threadId:string;title:string;count:number;lastRequestId:string;updatedAt:string}[];
  tastes:{revision:number;items:string[]};
}
export interface AiTurn {
  requestId:string;
  createdAt:string;
  brief:AiRecipeBrief;
  bases?:AiRecipeBases;
  drafts:AiRecipeDraft[];
}
export interface RecentFood {foodId:string;quantity:string;unit:string;meals:Record<string,string>}
export type RecipeDetailNutrient='sodium'|'transFat'|'monounsaturatedFat'|'polyunsaturatedFat';
export interface RecipeNutrition {macroInfo?:MacroInfo;fiberInfo?:import('./fiber').FiberInfo;additional?:Partial<Record<RecipeDetailNutrient,{value:string;partial:boolean}>>;nutrients:Nutrients;partial:Record<keyof Nutrients,boolean>;carbComparison:string;micronutrients:MicronutrientTotal[]}
export interface CookingIngredient {name:string;nameEn?:string|null;nameHr?:string|null;quantity:string;unit:string;optional:boolean}
export function recipeIngredientName(english:string|null|undefined,croatian:string|null|undefined){
  if(english&&croatian&&english.toLowerCase()!==croatian.toLowerCase())return english+' ('+croatian+')';
  return croatian||english||'';
}
export interface Recipe extends NutritionComparison {portionMode?:'count'|'mass'|'ai'|null;cookedMassGrams?:string|null;portionMassGrams?:string|null;aiReviewNotes?:string|null;author?:string|null;website?:string|null;iconId?:string|null;perPortionComparable?:Nutrients;id:string;versionId:string;version:number;name:string;portions:string;minutes:number|null;method:string;category:string;ingredients:{foodId:string;quantity:string;quantityInputUnit?:'g';optional:boolean;nameEn?:string|null;nameHr?:string|null}[];steps:string[];stepIngredients?:number[][]|null;stepMinutes?:(number|null)[]|null;tags:string[];nutrients:Nutrients;perPortion:Nutrients;nutritionPerPortion?:RecipeNutrition; cookingIngredients?:CookingIngredient[];cost:string|null;costPerPortion:string|null;nutritionComplete:boolean;priceSources?:{foodId:string;name:string;date:string}[]}
export interface Lot {availableQuantity?:string;receivedOn?:string|null;dateKnown?:boolean;id:string;food_id:string|null;batch_id:string|null;name:string;quantity:string;unit:string;location:string;version:number}
export interface DiaryPlan {version:number;recipeVersionId:string;status:'planned'|'prepared'|'consumed'|'skipped';linkedToShopping:boolean}
export interface PlanHistoryItem {id:string;name:string;meal:string;quantity:string;plan:DiaryPlan}
export interface MicroGap {
  name:string; missing:string[]; fdcId?:string;
  referenceId?:number; estimates?:Record<string,string>;
}
export interface Entry {microGaps?:MicroGap[];macroInfo?:MacroInfo;fiberInfo?:import('./fiber').FiberInfo;id:string;plan?:DiaryPlan;micronutrients?:MicronutrientTotal[];quantityEditable?:boolean;name:string;quantity:string;unit:string;meal:string;nutrients:Nutrients & NutritionComparison & {sourceKind?:string;quantityInputUnit?:'g';provenance?:{nutritionData?:NutritionData;gramsPerUnit?:string};photoEstimate?:boolean;automaticPlan?:boolean;inventoryOnDate?:boolean;stockShortages?:{name:string;unit:string;quantity:string}[]};operation_id:string|null}
export interface MicronutrientTotal {usdaRefs?:number[];key?:string;name:string;group:'vitamins'|'minerals'|'other';unit:string;value:string;partial:boolean;estimated?:boolean}
export interface Diary extends NutritionComparison {
  supplementMeals?:Record<string,{kcal?:string;fat?:string}>;
  supplementsReopened?:number;
  supplementCompletion?:{token:string;count:number;manual:number};
  macroInfo?:MacroInfo; mealMacros?:Record<string,MacroInfo>;
  recorded?:Pick<Diary,'nutrients'|'comparableNutrients'|'carbComparison'|'fiberInfo'|'mealFiber'|'macroInfo'|'mealMacros'|'micronutrients'>;
  goalParts?:{restingCalories:number;activeCalories:number;daysUsed:number};
  fiberInfo?:import('./fiber').FiberInfo;mealFiber?:Record<string,import('./fiber').FiberInfo>;supplements?:SupplementItem[];planHistory?:PlanHistoryItem[];mealPhotos?:Record<string,string>;mealPhotoGallery?:Record<string,string[]>;mealPhotoLimit?:number;micronutrientGoals?:Record<string,string>;calorieGoalProvisional?:boolean;micronutrients?:MicronutrientTotal[];date:string;entries:Entry[];nutrients:Nutrients;complete:boolean;targets:Record<string,string|null>}
export interface MealSetting {name:string;enabled:boolean}
export interface WeightGoal {
  id:string;startedOn:string;startMeasurementOn:string;startKg:string;targetKg:string;
  completedOn:string|null;completedKg:string|null;cancelledOn:string|null;
}
export interface MealTargets {mode:'percent'|'kcal';amounts:Record<string,number>}
export type CalorieGoalMode = 'manual'|'garmin';
export interface GarminCalorieGoal {
  date:string;
  status:'available'|'missingBase'|'missingActivity'|'unavailable';
  restingCalories:number|null;
  activeCalories:number|null;
  targetCalories:number|null;
  daysUsed:number;
  fetchedAt:string|null;
  provisional:boolean;
}
export type MacroKey='carbs'|'protein'|'fat';
export interface Profile extends Partial<Record<LabelNutrient,string|null>> {version:number;mealSettings?:Record<string,MealSetting>;mealTargets?:MealTargets|null;calorieGoalMode?:CalorieGoalMode;calorieAdjustment?:number;macroShares?:Record<MacroKey,string>|null;micronutrientGoals?:Record<string,string>;calories?:string|null;protein?:string|null;carbs?:string|null;fat?:string|null;fiber?:string|null;restrictions?:string[];allergens?:string[];excludedFoods?:string[];methods?:string[];preferFrozen?:boolean;ignoreDiaryStockShortages?:boolean;ignoreSupplementStockShortages?:boolean;mealsPerDay?:number|null;prepDays?:number|null;prepPortions?:number|null;sportsRules?:{trainingLabel:string;durationMinutes:number;extraCalories:string;extraCarbs:string}[];aiDailyRequests?:number;aiDailyTokens?:number}
export interface PlanEntry {linkedToShopping?:boolean;id:string;entry_date:string;meal:string;name:string;recipe_version_id:string;portions:string;status:string;version:number;nutrients:Nutrients}
export interface ShoppingItem {id:string;food_id:string;name:string;unit:string;quantity:string;required:string;packageSize:string|null;checked:boolean;received:boolean;version:number;archived?:boolean}
export interface Shopping {id:string;name:string;items:ShoppingItem[]}
export interface EnergyWorkout {isSauna?:boolean;name:string|null;type:string|null;activeCalories:number|null;calories:number|null}
export interface Energy {awaitingConfirmation?:boolean;continuation?:string|null;continuationDeferred?:boolean;availabilityReason?:'timeout'|'unavailable'|null;status:string;date:string;source:string;fetchedAt:string|null;activeCalories:number|null;restingCalories:number|null;totalCalories:number|null;localEstimate:number|null;provisional:boolean;workouts?:EnergyWorkout[];workoutStatus?:'available'|'partial'|'unavailable';history?:{date:string;totalCalories:number|null;activeCalories?:number|null;restingCalories?:number|null;provisional?:boolean}[];nextRun?:{title?:string;date?:string;distanceKm?:number;durationMinSeconds?:number}|null}
export interface Overview {diary:Diary;profile:Profile;meals:PlanEntry[];portions:Lot[];lowStock:Food[]}
import {changedNutrition, dailyRevision, dailyRead, onRemoteNutritionChange} from './dailyNutritionCache';
const pending = new Map<string,string>();
const decimalKeys=new Set(['quantity','servingSize','amount','kcal','protein','carbs','fat','fiber','sugars','addedSugars','saturatedFat','calories','portions','gramsPerUnit','minimumQuantity','cost','packageSize','cookedMass','extraCalories','extraCarbs','value','budget']);
function normalizeDecimals(value:unknown,key=''):unknown {if(typeof value==='string'&&decimalKeys.has(key)&&/^\d+,\d+$/.test(value.trim()))return value.trim().replace(',','.');if(Array.isArray(value))return value.map(v=>normalizeDecimals(v));if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,normalizeDecimals(v,k)]));return value}
export async function nutritionApi<T>(path:string,method='GET',body?:unknown,signal?:AbortSignal):Promise<T>{
  const revision = dailyRevision();
  body=normalizeDecimals(body);
  const fingerprint=method+path+JSON.stringify(body);
  const supplements = path.startsWith('/supplements/');
  const write = supplements ? method !== 'GET' : method==='POST' && path!=='/recipes/nutrition-preview' && !path.endsWith('/scale-preview');
  let key=pending.get(fingerprint);
  if(write&&!key){
    if(pending.size>=128)throw new Error('Previše je zahtjeva s nepotvrđenim ishodom. Ponovi raniji zahtjev ili provjeri spremljene unose.');
    key=crypto.randomUUID();
    pending.set(fingerprint,key);
  }
  const result=await requestJson<{ok:true;data:T}>(`/api/nutrition${path}`,{
    method,signal,priority:method==='GET' && (path.startsWith('/diary?') || path.startsWith('/energy?'))?'high':'auto',
    headers:{'Content-Type':'application/json',...(key?{'Idempotency-Key':key}:{})},
    ...(body===undefined?{}:{body:JSON.stringify(body)}),
  }).catch((error:unknown)=>{
    // A definite validation rejection can be corrected. A lost response must retry with the same key.
    if(error instanceof DashboardApiError && pending.get(fingerprint)===key){
      const inProgress=error.status===409 && (error.details as {code?:string}|undefined)?.code==='substitution_running';
      if(!inProgress && [400,401,403,404,409,413,415,422,429].includes(error.status??0))pending.delete(fingerprint);
    }
    throw error;
  });
  if (method !== 'GET') {
    if ((/^\/(?:foods|recipes|inventory)(?:\/|$)/.test(path) || path === '/shopping/receive') && !path.endsWith('-preview')) {
      // Only a revision signal crosses tabs. Keep the diary cache and open drafts intact.
      try { localStorage.setItem('gps:planner-catalogue', crypto.randomUUID()); } catch { /* manual refresh remains available */ }
    }
    const saved = result.data as (Partial<Diary> & {supplementStockChanged?:boolean}) | null;
    const day = saved?.date ?? (body as {date?:string}|undefined)?.date;
    if (path === '/profile' || path === '/profile/meal-settings' || path === '/profile/diary-stock' || path === '/profile/supplement-stock-preference' || path === '/adaptive/apply') changedNutrition('profile');
    else if (supplements && !path.includes('/ai/')) changedNutrition('diary:*');
    else if (saved?.supplementStockChanged) changedNutrition('diary:*');
    else if (/^\/diary\/(entries|ai-meal-entries|photo-entries|repeat-meal|days)(\/|$)/.test(path) || path.startsWith('/operations/')) {
      const full = revision === dailyRevision() && path.startsWith('/diary/days/') && Array.isArray(saved?.entries) && saved?.targets && saved?.nutrients;
      // A dose changes the available bottle stock on every cached day.
      const dosesChanged=path.startsWith('/diary/days/') && (saved?.supplementsReopened ||
        (saved as {completionSummary?:{supplementsTaken?:number}}|null)?.completionSummary?.supplementsTaken);
      changedNutrition('diary:' + (dosesChanged?'*':day || '*'), full ? saved : undefined);
    } else if (path.startsWith('/plan/entries')) {
      // An existing plan can also move to another date.
      changedNutrition(method==='POST' && day ? 'diary:'+day : 'diary:*');
    } else if (path.startsWith('/meal-photos/')) changedNutrition('diary:' + path.split('/')[2]);
  }
  if(pending.get(fingerprint)===key)pending.delete(fingerprint);
  return result.data;
}
export function readProfile(signal:AbortSignal, force=false) {
  return dailyRead('profile',signal,shared=>nutritionApi<Profile>('/profile','GET',undefined,shared),
    value=>typeof value?.version==='number',300_000,force);
}

export function readDiary(date:string, signal:AbortSignal, force=false) {
  return dailyRead('diary:'+date,signal,shared=>nutritionApi<Diary>('/diary?date='+date+(force?'&force=true':''),'GET',undefined,shared),
    value=>value.date===date && !(value.targets?.calorieGoalMode==='garmin' && value.targets.calories==null),60_000,force);
}

// Hand off the same promises even if an error or an incomplete goal arrives before mount.
export function prepareDiary(date:string, controller:AbortController) {
  const {signal}=controller;
  signal.throwIfAborted();
  const revision=dailyRevision();
  // Keep cross-tab invalidation active until NutritionShell subscribes.
  const stop=onRemoteNutritionChange(()=>{});
  signal.addEventListener('abort',stop,{once:true});
  const profile=readProfile(signal);
  const diary=readDiary(date,signal);
  void profile.catch(()=>{});
  void diary.catch(()=>{});
  return (selected:string)=>{
    signal.removeEventListener('abort',stop);
    stop();
    if(signal.aborted || selected!==date || revision!==dailyRevision()){
      controller.abort();
      return;
    }
    return {controller,profile,diary};
  };
}

export function fmt(value: unknown, digits = 0): string {
  if (value === null || value === undefined || value === '') return '—';
  return numberFormat(digits).format(Number(value));
}
// Compact diary labels only. Report whole logged carbohydrate grams without
// rounding up when sources use different definitions. Never round the data.
export function macroGrams(value: string | number | null | undefined, reportedCarbs = false): string {
  if (value == null || value === '' || !Number.isFinite(Number(value))) return '—';
  const grams = Number(value);
  const whole = reportedCarbs ? Math.trunc(grams) : Math.round(grams);
  return grams > 0 && whole === 0 ? '< 1' : fmt(whole);
}
export const fmtMicronutrient=(value:unknown):string=>Number(value)>0&&Number(value)<0.001?'< 0,001':fmt(value,3);
export const mealLabels:Record<string,string>={
  breakfast:'Doručak',morning_snack:'Prijepodnevni međuobrok',lunch:'Ručak',
  snack:'Međuobrok',dinner:'Večera',evening_snack:'Večernji snack',
};
export const defaultMealEnabled=(key:string)=>key!=='morning_snack'&&key!=='evening_snack';
export const locationLabels:Record<string,string>={pantry:'Smočnica',fridge:'Hladnjak',freezer:'Zamrzivač'};

export interface ConsumptionReport {
  start: string;
  end: string;
  items: { foodId: string; name: string; unit: string; quantity: string; lastUsed: string; labelIcon?:string }[];
}
