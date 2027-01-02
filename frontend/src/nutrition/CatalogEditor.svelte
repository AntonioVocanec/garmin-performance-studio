<script lang="ts">
 import PieceQuantityHint from './PieceQuantityHint.svelte';
 import {declarationBasisPreference,knownPieceMass,weighedPieceQuantity,piecesToGramInput} from '../lib/pieceQuantity';
 import MatvaretabellenCredit from './MatvaretabellenCredit.svelte';
 import PieceDeclarationInput from './PieceDeclarationInput.svelte';
 import {canCheckUsda,composition,duplicateIndex,missingFields,relations} from '../lib/foodQuality';
 import {captureOnBackground,takeCheckpoint,checkpointTab} from '../lib/tabResume';
 import { onMount, onDestroy, tick, untrack } from 'svelte';
 import {foodEnergyForQuantity, foodStockLabel, matchingFoods} from '../lib/foodSearch';
 import {foodIcon,foodOverrides} from './foodIcons';
 import FoodIcon from './FoodIcon.svelte';
 import FoodLabelImage from './FoodLabelImage.svelte';
 import NutritionLabelScanner from './NutritionLabelScanner.svelte';
 import RecipeProgress from './RecipeProgress.svelte';
 import AiIngredientSubstitution from './AiIngredientSubstitution.svelte';
 import RecipeIngredientPicker from './RecipeIngredientPicker.svelte';
 import RecipeIconPicker from './RecipeIconPicker.svelte';
 import RecipePortionSummary from './RecipePortionSummary.svelte';
 import {massPortions} from '../lib/recipePortions';
 import FoodSearchPicker from './UsdaFoodPicker.svelte';
 import {DashboardApiError} from '../lib/api';
 import {nutritionApi,fmt,mealLabels,type Food,type Recipe,type FoodSearchDraft,type UsdaDraft,foodDraftName,type BarcodeProduct,type ScannedNutritionLabel,type AiRecipeDraft,type AiRecipeIngredient,type AiSubstitutionRecipe,type AiSubstitutionOption,recipeMethodLabels,substitutionMinutes,substitutionSteps,recipeIngredientName} from '../lib/nutritionApi';
 let {mode,foods,onchange,startPhoto=false,allowLabelHint=false,recipe=null,recipeDraft=null,food=null,showLookup=false,initialName='',initialDraft=null,savedLabel='Spremi',suggestSimilar=false,stock=null,saving=$bindable(false),onexisting,onrefresh,barcode=null,onRecipeSaved,onIngredientPicker,onIngredientReceipt,recipeLogDate,categories=mealLabels}:{
   startPhoto?:boolean;allowLabelHint?:boolean;mode:'food'|'recipe';foods:Food[];onchange?:(savedFood?:Food)=>Promise<void>;recipe?:Recipe|null;recipeDraft?:AiRecipeDraft|null;food?:Food|null;
   showLookup?:boolean;initialName?:string;initialDraft?:FoodSearchDraft|null;savedLabel?:string;suggestSimilar?:boolean;stock?:Map<string,number>|null;
   saving?:boolean;onexisting?:(f:Food)=>void;onrefresh?:()=>Promise<void>;barcode?:{code:string;product:BarcodeProduct|null;scanLabel?:boolean}|null;
   onRecipeSaved?:(saved:Recipe,log:boolean)=>Promise<void>;
   onIngredientPicker?:(mode:'barcode'|'catalog',choose:(food:Food)=>void,draft?:FoodSearchDraft)=>void;
   onIngredientReceipt?:(food:Food)=>void;
   recipeLogDate?:string;categories?:Record<string,string>;
 }=$props();
 const editorId=$props.id();
 const reviewRecipe=$derived(mode==='recipe'&&!recipeDraft);
 type PendingReview = {code:'recipe_review_pending';draftId:string;steps:string[];stepMinutes:(number|null)[];stepIngredients:number[][];notes:string;
   checks:{quote:string;status:'fulfilled'|'unfulfilled'|'uncertain';stepRefs:number[];evidence:string;reason:string}[];issues:string[]};
 let pendingReview=$state<PendingReview|null>(null),reviewConfirmed=$state(false),reviewOriginalSteps=$state('');
 function pendingFrom(error:unknown):PendingReview|null {
   if(!(error instanceof DashboardApiError)||error.status!==409||!error.details||typeof error.details!=='object')return null;
   const d=error.details as PendingReview;
   return d.code==='recipe_review_pending'&&typeof d.draftId==='string'&&Array.isArray(d.steps)&&d.steps.every(x=>typeof x==='string')
     &&Array.isArray(d.stepMinutes)&&Array.isArray(d.stepIngredients)&&Array.isArray(d.checks)&&Array.isArray(d.issues)&&typeof d.notes==='string'?d:null;
 }
 function discardReview(){if(saving)return;steps=reviewOriginalSteps;replacementTiming=null;pendingReview=null;reviewConfirmed=false;error='';}
 let destroyed=false;
 onDestroy(()=>{destroyed=true});
 let name=$state(''),source=$state(''),foodState=$state('label'),unit=$state('g'),grams=$state(''),minimum=$state('0'),allergens=$state(''),tags=$state(''),known=$state(false);
 let micros=$state<{name:string;value:string;unit:string}[]>([]);
 const nutrientLabels:Record<string,string>={kcal:'Energija · kcal',protein:'Proteini · g',carbs:'Ugljikohidrati · g',fat:'Masti · g',fiber:'Vlakna · g',
   sugars:'Ukupni šećeri · g',addedSugars:'Dodani šećeri · g',saturatedFat:'Zasićene masti · g'};
 const labelFields=(source:Partial<Record<string,string|null>>={})=>Object.fromEntries(Object.keys(nutrientLabels).map(key=>[key,source[key]??'']));
 let nutrients=$state<Record<string,string>>(labelFields());
 let author=$state(''),website=$state(''),iconId=$state<string|null>(null),aiReviewNotes=$state('');
 let portions=$state('1'),minutes=$state(''),method=$state('other'),category=$state('lunch'),steps=$state('');
 type IngredientRow=Recipe['ingredients'][number]&{proposal?:AiRecipeIngredient;substituted?:boolean;gramsInput?:string;expectedFoodVersion?:number};
 let ingredients=$state<IngredientRow[]>([]);let error=$state('');
 const linkedIngredients=$derived(ingredients.filter(item=>item.foodId).map(({foodId,quantity,optional,nameEn,nameHr,proposal,quantityInputUnit,gramsInput,expectedFoodVersion})=>({
   ...(reviewRecipe && expectedFoodVersion!==undefined?{expectedFoodVersion}:{}),
   foodId,quantity:quantity.trim().replace(',','.'),optional,nameEn:proposal?.searchName??nameEn,nameHr:proposal?.name??nameHr,
   ...((quantityInputUnit==='g'||gramsInput!==undefined)?{quantityInputUnit:'g' as const}:{})
 })));
 const substitutionPositions=$derived(ingredients.flatMap((item,i)=>item.substituted?[i+1]:[]));
 const unresolved=$derived(ingredients.length-linkedIngredients.length);
 const invalidWeighed=$derived(ingredients.some(i=>i.gramsInput!==undefined&&!validAmount(i.quantity)));
 const numericQuantity=(value:string)=>value.trim()?Number(value.trim().replace(',','.')):NaN;
 let portionDialog=$state<HTMLDialogElement>();
 let portionInput=$state<HTMLInputElement>();
 let portionDialogOpen=$state(false),draftPortions=$state('1');
 type PortionMode='count'|'mass'|'ai';
 let portionMode=$state<PortionMode>('count'),draftMode=$state<PortionMode>('count');
 let cookedMass=$state(''),servingMass=$state(''),draftCookedMass=$state(''),draftServingMass=$state('');
 const massResult=$derived(massPortions(draftCookedMass,draftServingMass));
 const previewPortions=$derived(draftMode==='mass'?(massResult?.count??''):draftMode==='ai'?(recipeDraft?.recipe.portions??draftPortions):draftPortions);
 const constraintLabels={portions:'Broj porcija',category:'Obrok',minutes:'Vrijeme pripreme',method:'Način pripreme'};
 const constraintValue=(field:string,value:string)=>field==='category'?(mealLabels[value]??value):field==='method'?(recipeMethodLabels[value as keyof typeof recipeMethodLabels]??value):field==='minutes'?value+' min':value;
 const remainingConstraints=$derived((recipeDraft?.recipe.constraintIssues??[]).filter(issue=>issue.field==='portions'?numericQuantity(portions)!==Number(issue.expected):issue.field==='category'?category!==issue.expected:issue.field==='method'?method!==issue.expected:!minutes.trim()||Number(minutes)>Number(issue.expected)));
 let acceptConstraints=$state(false);

 const validAmount=(value:string)=>/^\d+(?:[.,]\d{1,3})?$/.test(value.trim())&&numericQuantity(value)>0&&numericQuantity(value)<1e9;
 async function openPortions(event:MouseEvent){
   // Let the native dialog remember its actual launcher, including on WebKit
   // where a primary click does not itself focus a button. No focus on close.
   if(event.currentTarget instanceof HTMLButtonElement)event.currentTarget.focus({preventScroll:true});
   draftPortions=portions;draftMode=portionMode;draftCookedMass=cookedMass;draftServingMass=servingMass;
   portionDialogOpen=true;
   portionDialog?.showModal();
   await tick();
   if(portionDialog?.open)portionInput?.focus();
 }
 function applyPortions(){
   if(!validAmount(previewPortions))return;
   portions=previewPortions.trim().replace(',','.');portionMode=draftMode;
   cookedMass=draftMode==='mass'?draftCookedMass.trim().replace(',','.'):'';
   servingMass=draftMode==='mass'?draftServingMass.trim().replace(',','.'):'';
   portionDialog?.close();
 }
 const ingredientEnergy=$derived(ingredients.map(item=>foodEnergyForQuantity((foods.find(food=>food.id===item.foodId)??item.proposal?.declaration),item.quantity)));
 const knownEnergy=$derived(ingredientEnergy.reduce<number>((sum,value)=>sum+(value??0),0));
 const hasEnergy=$derived(ingredientEnergy.some(value=>value!==null));
 const partialEnergy=$derived(ingredientEnergy.some(value=>value===null));
 const stepLines=(value:string)=>value.split('\n').map(step=>step.trim()).filter(Boolean);
 const substitutionSource=$derived(recipe ? {recipeId:recipe.id,expectedVersion:recipe.version}
   : recipeDraft ? {draftId:recipeDraft.id} : null);
 const substitutionWarning=$derived(!validAmount(portions)||ingredients.some(item=>!validAmount(item.quantity))
   ? 'Prije traženja zamjene provjeri broj porcija i količine sastojaka.'
   : ingredients.some(item=>!item.proposal&&!foods.some(food=>food.id===item.foodId))
     ? 'Prije traženja zamjene provjeri deklaracije sastojaka.' : '');
 const substitutionRecipe=$derived<AiSubstitutionRecipe>({
   name,portions:portions.trim().replace(',','.'),method,tags:tags.split(',').map(tag=>tag.trim()).filter(Boolean),
   steps:stepLines(steps),ingredients:ingredients.map(item=>{
     const food=foods.find(candidate=>candidate.id===item.foodId);
     const label=item.proposal?.name||item.nameHr?.trim()||food?.name||item.nameEn?.trim()||'Sastojak';
     const searchName=(item.proposal?.searchName||item.nameEn?.trim()||label).slice(0,100);
     return {name:label,searchName,quantity:item.quantity.trim().replace(',','.'),
       unit:food?.unit??item.proposal?.unit??'g',state:food?.state??item.proposal?.state??'label',
       foodId:item.foodId||null};
   }),
 });
 let replacementTiming=$state<{steps:string[];stepMinutes:(number|null)[]}|null>(null);
 function minutesFor(instructions:string[]){
   const source=replacementTiming??recipeDraft?.recipe??recipe;
   const sourceMinutes=source?.stepMinutes;
   return sourceMinutes&&source?instructions.map((line,index)=>line===source.steps[index]?sourceMinutes[index]??null:null):null;
 }
 let substitutionUndo=$state<{ingredients:IngredientRow[];steps:string;timing:typeof replacementTiming;after:string}|null>(null);
 const substitutionFingerprint=$derived(JSON.stringify([ingredients,steps]));
 function applySubstitution(index:number,option:AiSubstitutionOption){
   const original={ingredients:$state.snapshot(ingredients),steps,timing:replacementTiming};
   const oldSteps=stepLines(steps);
   const newSteps=substitutionSteps(oldSteps,option);
   replacementTiming={steps:newSteps,stepMinutes:substitutionMinutes(oldSteps,minutesFor(oldSteps),option)};
   const replacementRows=option.replacements.map(item=>({foodId:item.foodId??'',quantity:item.quantity,optional:ingredients[index].optional,proposal:item,substituted:true}));
   ingredients=[...ingredients.slice(0,index),...replacementRows,...ingredients.slice(index+1)];
   steps=newSteps.join('\n');
   substitutionUndo={...original,after:JSON.stringify([ingredients,steps])};
   error='';
 }
 function undoSubstitution(){
   if(!substitutionUndo||substitutionUndo.after!==substitutionFingerprint)return;
   ingredients=substitutionUndo.ingredients;
   steps=substitutionUndo.steps;
   replacementTiming=substitutionUndo.timing;
   substitutionUndo=null;
 }
 function resolveIngredient(index:number,food:Food,quantity:string,gramsInput?:string){
   const previous=ingredients[index];
   const keepUndo=previous.substituted&&substitutionUndo?.after===substitutionFingerprint;
   const names=recipe&&previous.substituted ? {} : {
     nameEn:previous.proposal?.searchName??previous.nameEn,nameHr:previous.proposal?.name??previous.nameHr
   };
   ingredients[index]={foodId:food.id,quantity,gramsInput,expectedFoodVersion:food.version,optional:previous.optional,substituted:previous.substituted,...names};
   if(keepUndo&&substitutionUndo)substitutionUndo.after=JSON.stringify([ingredients,steps]);
   error='';
 }
 function addIngredient(food:Food,quantity:string,gramsInput?:string){
   ingredients=[...ingredients,{foodId:food.id,quantity,gramsInput,expectedFoodVersion:food.version,optional:false}];
   error='';
 }
 let carbDefinition=$state('unknown'),energyMethod=$state('declared');
 let scanOpen=$state(untrack(()=>startPhoto||Boolean(barcode?.scanLabel)));
 let scannedLabel=$state<ScannedNutritionLabel|null>(null);
 let scannedName='', useScannedIcon=$state(true);
 const labelIcon=$derived(scannedLabel ? (useScannedIcon ? scannedLabel.labelIcon : undefined) : food?.nutritionData?.labelIcon);
 const previewIcon=$derived(foodIcon(name,$foodOverrides,labelIcon));
 let foodNameInput=$state<HTMLInputElement>();
 let displayBasis=$state<'100g'|'piece'>('100g'), confirmedMass=$state(''), massDraft=$state('');
 const pieceFood=$derived(food?.unit==='piece' && (food.nutritionData?.basis??'100g')==='100g');
 const pieceMass=$derived(String(food?.gramsPerUnit || confirmedMass || ''));
 const byPiece=$derived(pieceFood && !!pieceMass && displayBasis==='piece' && !scannedLabel);
 $effect(()=>{
  const id=food?.id;
  confirmedMass='';massDraft='';displayBasis='100g';
  if(id && food?.unit==='piece' && food.gramsPerUnit)displayBasis=declarationBasisPreference(food)??'piece';
 });
 function switchBasis(e:Event){
   const select=e.currentTarget as HTMLSelectElement;
   const bad=select.form?.querySelector<HTMLInputElement>('input[aria-invalid="true"]:invalid');
   if(bad){select.value=displayBasis;bad.reportValidity();return}
   displayBasis=select.value==='piece'?'piece':'100g';
 }

 function scannedValue(value:number|null|undefined){
   if(value==null)return '';
   const rounded=Number(value.toFixed(3));
   return value>0&&rounded===0?'':String(rounded);
 }
 let photo=$state(''),confirmed=$state(false),barcodeBasis=$state('');
 let review=$state<HTMLElement>();
 const basis=$derived(food?.nutritionData?.basis??scannedLabel?.basis??(barcode?barcodeBasis:'100g'));
 const captureLabel=()=>({nutrients:{...nutrients},micros:micros.map(m=>({...m})),source,foodState,unit,grams,carbDefinition,energyMethod,barcodeBasis});
 let beforeScan=$state<ReturnType<typeof captureLabel>|null>(null);
 function undoScan(){
   if(!beforeScan)return;
   ({nutrients,micros,source,foodState,unit,grams,carbDefinition,energyMethod,barcodeBasis}=beforeScan);
   if(scannedName && name===scannedName)name='';
   scannedName='';useScannedIcon=true;
   beforeScan=null;scannedLabel=null;photo='';confirmed=false;error='';
 }
 const scanCount=$derived(scannedLabel
   ? Object.values(scannedLabel.nutrients).filter(v=>v!=null).length+Object.keys(scannedLabel.micronutrients).length : 0);
 const scanWarnings=$derived(Object.entries(scannedLabel?.warnings??{}));
 // Recheck the merged form, including retained fields and any manual changes.
 const conflicts=$derived(scannedLabel?relations(nutrients,carbDefinition).map(({part,total})=>[part,total]):[]);
 function readingStatus(prior:string|undefined,value:number|null|undefined,different=''){
   if(!scannedValue(value))return '';
   if(!prior?.trim())return 'Novo';
   if(different)return different;
   return Number(prior.replace(',','.'))===Number(scannedValue(value))?'':'Promjena';
 }
 const microKey=(name:string)=>name.trim().toLocaleLowerCase('hr');
 const kept=$derived.by(()=>{
   if(!beforeScan||!scannedLabel)return [];
   const label=scannedLabel;
   const existing=Object.entries(beforeScan.nutrients).filter(([key,value])=>value!==''&&
     label.nutrients[key as keyof typeof label.nutrients]==null&&nutrients[key]===value)
     .map(([k])=>nutrientLabels[k].split(' · ')[0]);
   for(const prior of beforeScan.micros){
     if(prior.name&&micros.some(m=>m.name===prior.name&&m.unit===prior.unit&&m.value===prior.value)&&
       !Object.entries(label.micronutrients).some(([k,v])=>microKey(prior.name)===microKey(k)||v.aliases?.includes(microKey(prior.name))))existing.push(prior.name);
   }
   return existing;
 });
 async function applyScannedLabel(label:ScannedNutritionLabel,jpeg:string){
   if(beforeScan)undoScan();
   const prior=captureLabel();
   beforeScan=prior;
   photo=jpeg;confirmed=false;
   scannedLabel=label;
   if(!food && !name.trim() && label.productName){
     scannedName=label.productName;
     name=scannedName;
   }
   barcodeBasis=label.basis;
   if(!food && label.basis==='100ml'){unit='ml';grams=''}
   source='Fotografirana deklaracija proizvoda';
   if(!food)foodState='label';
   const next={...prior.nutrients};
   for(const [key,value] of Object.entries(label.nutrients)){
     const reading=scannedValue(value);
     if(reading!=='' && Object.hasOwn(next,key))next[key]=reading;
   }
   nutrients=next;
   const merged=prior.micros.map(m=>({...m}));
   for(const [name,item] of Object.entries(label.micronutrients)){
     const value=scannedValue(item.value);
     if(!value)continue;
     const existing=merged.find(m=>microKey(m.name)===microKey(name)||item.aliases?.includes(microKey(m.name)));
     if(existing)Object.assign(existing,{value,unit:item.unit});
     else merged.push({name,value,unit:item.unit});
   }
   micros=merged;
   if(label.nutrients.carbs!=null)carbDefinition=label.carbDefinition;
   else if((draft??food)?.carbEvidence)carbDefinition='total_including_fiber';
   if(label.nutrients.kcal!=null)energyMethod='declared';
   error='';
   scanOpen=false;
   await tick();
   if(food)review?.focus();else foodNameInput?.focus();
 }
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
 let draft=$state<FoodSearchDraft|null>(null),allowDuplicate=$state(false),selectingUsda=$state(false);
 const expected=$derived(food||scannedLabel ? basis : draft||(!barcode&&(micros.length||Object.values(nutrients).some(Boolean)))?'100g':barcodeBasis||'');
 let automaticName='';
 const verifiedCarbs=$derived.by(()=>{
   const item=draft??food;
   const source=item?.nutritionData?.usda?.nutrients;
   if(scannedLabel||!source || carbDefinition!=='unknown'||foodState!=='label')return null;
   for(const key of ['carbs','fiber'] as const){
     const raw=nutrients[key]?.trim();
     if(!raw ? source[key]!=null : source[key]==null||Number(raw.replace(',','.'))!==Number(source[key]))return null;
   }
   return item?.carbEvidence;
 });
 const provenance=$derived(scannedLabel?undefined:draft?.nutritionData ?? food?.nutritionData);
 const matches=$derived(draft && !scannedLabel ? foods.filter(f=>f.sourceId===draft?.sourceId && (draft?.nutritionData.matvaretabellen
   ? !!f.nutritionData?.matvaretabellen : !!f.nutritionData?.usda || f.source?.startsWith('USDA FoodData Central'))) : []);
 const similar=$derived.by(()=>{
   if(!suggestSimilar||food||name.trim().length<3)return [];
   const options=new Map<string,Food>();
   for(const candidate of matchingFoods(foods,name,stock))options.set(candidate.id,candidate);
   if(draft){
     if(initialName.length>=3){
       for(const candidate of matchingFoods(foods,initialName,stock))options.set(candidate.id,candidate);
     }
     for(const candidate of matchingFoods(foods,foodDraftName(draft),stock))options.set(candidate.id,candidate);
   }
   return [...options.values()].filter(candidate=>!matches.some(match=>match.id===candidate.id)).slice(0,5);
 });
 const findDuplicates=$derived(duplicateIndex(foods));
 const peers=$derived.by(()=>{
   if(mode!=='food')return [];
   const candidate={name,state:foodState,sourceId:scannedLabel?null:draft?.sourceId??food?.sourceId??null,
     nutritionData:{...provenance,basis,openFoodFacts:barcode?{name,brand:'',code:barcode.code}:provenance?.openFoodFacts}};
   return findDuplicates(candidate,food?.id).filter(p=>![...matches,...similar].some(item=>item.id===p.food.id));
 });
 let refreshed=$state<Record<string,string>>({});
 function fieldOrigins(){
   const tags:Record<string,string>={};
   for(const [key,value] of Object.entries(nutrients)){
     if(!value.trim())continue;
     const seen=scannedLabel?.nutrients[key as keyof typeof scannedLabel.nutrients];
     if(scannedLabel&&seen!=null&&value===scannedValue(seen))tags[key]='scan';
     else if(!scannedLabel&&refreshed[key]===value)tags[key]='usda';
     else if(!food&&provenance?.usda&&Number(value.replace(',','.'))!==Number(provenance.usda.nutrients[key as keyof typeof provenance.usda.nutrients]??NaN))tags[key]='manual';
   }
   for(const m of micros){
     const key='micro:'+m.name;
     const row=Object.entries(scannedLabel?.micronutrients??{}).find(([name,item])=>microKey(m.name)===microKey(name)||item.aliases?.includes(microKey(m.name)))?.[1];
     if(row&&row.unit===m.unit&&scannedValue(row.value)===m.value)tags[key]='scan';
     else if(!scannedLabel&&refreshed[key]===m.value+m.unit)tags[key]='usda';
     else if(!food&&draft&&(!draft.micronutrients[m.name]||draft.micronutrients[m.name].value!==m.value||draft.micronutrients[m.name].unit!==m.unit))tags[key]='manual';
   }
   return Object.keys(tags).length?{fieldOrigins:tags}:{};
 }
 let preview=$state<UsdaDraft|null>(null),checking=$state(false),lookupError=$state(''),applied=$state(false);
 let lookup:AbortController|undefined;
 onDestroy(()=>lookup?.abort());
 const eligible=$derived(food&&canCheckUsda(food)&&!scannedLabel&&source===food.source&&foodState===food.state&&name.trim()===food.name);
 async function checkUsda(){
   if(!food||!eligible||checking)return;
   checking=true;lookupError='';preview=null;
   lookup=new AbortController();
   try{
     const result=await nutritionApi<UsdaDraft>('/food-imports/'+food.sourceId+'/preview?quality=true','GET',undefined,lookup.signal);
     if(!destroyed&&eligible&&food?.sourceId===result.sourceId)preview=result;
     else if(!destroyed)lookupError='Izvor se promijenio. Ponovi provjeru.';
   }catch{
     if(!destroyed)lookupError='USDA trenutačno nije dostupan. Polja su ostala nepromijenjena.';
   }finally{checking=false}
 }
 const offer=$derived.by(()=>{
   if(!food||!preview||!eligible)return null;
   try{
     const additions=missingFields(food,preview,nutrients,micros.map(m=>m.name),carbDefinition);
     if(energyMethod!==food.nutritionData?.energyMethod)delete additions.macros.kcal;
     return {additions,error:''};
   }catch{
     return {additions:null,error:'USDA zapis se razlikuje po izvoru, opisu, osnovici ili definiciji. Dopuna nije primijenjena.'};
   }
 });
 function fillMissing(){
   if(!offer?.additions||saving)return;
   const {macros,micros:extra}=offer.additions;
   Object.assign(nutrients,macros);
   micros.push(...Object.entries(extra).map(([name,item])=>({name,...item})));
   refreshed=Object.fromEntries([...Object.entries(macros).map(([k,v])=>[k,String(v)]),
     ...Object.entries(extra).map(([k,m])=>['micro:'+k,m.value+m.unit])]);
   applied=true;preview=null;
 }
 function setUsdaName(value:string){
  automaticName=value;
  name=value;
 }
 // Compare the editable declaration as it was when the user requested a preview.
 // An intentional new selection may replace old fields, but never edits made while waiting.
 function draftRevision(){
   return JSON.stringify([name,source,foodState,unit,grams,minimum,allergens,tags,known,
     nutrients,micros,carbDefinition,energyMethod,allowDuplicate]);
 }
 function applyDraft(next:FoodSearchDraft){
  const previous=draft;
  if(!name.trim()||name===automaticName)setUsdaName(foodDraftName(next).slice(0,150));
  const switched=!!previous&&(previous.sourceId!==next.sourceId||!!previous.nutritionData.matvaretabellen!==!!next.nutritionData.matvaretabellen);
  if(switched){
    foodState='label'; grams=''; allergens=''; tags='';
  }
  draft=next; allowDuplicate=false; source=next.source; known=false;
  nutrients=labelFields(next.declaredNutrients??next.nutrients);
  micros=[...(!previous||switched?[]:micros.filter(m=>!Object.hasOwn(next.micronutrients,m.name) && !Object.hasOwn(previous?.micronutrients??{},m.name))),
         ...Object.entries(next.micronutrients).map(([name,m])=>({name,...m}))];
  carbDefinition=next.nutritionData.carbDefinition??'unknown';
  energyMethod=next.nutritionData.energyMethod??'unknown';
 }
 function nutrientEdited(key:string){
   if(key==='kcal' && (provenance?.matvaretabellen||provenance?.usda||barcode?.product||provenance?.openFoodFacts))energyMethod='unknown';
 }
 function nutritionData(){
  if(scannedLabel)return {basis,carbDefinition,energyMethod};
  if(provenance?.matvaretabellen) return {basis:'100g',matvaretabellen:provenance.matvaretabellen,originalValues:provenance.originalValues??[],carbDefinition,energyMethod};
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
 $effect(()=>{if(recipe){name=recipe.name;author=recipe.author??'';aiReviewNotes=recipe.aiReviewNotes??'';website=recipe.website??'';iconId=recipe.iconId??null;portions=recipe.portions;portionMode=recipe.portionMode??'count';cookedMass=recipe.cookedMassGrams??'';servingMass=recipe.portionMassGrams??'';minutes=recipe.minutes==null?'':String(recipe.minutes);method=recipe.method;category=recipe.category;steps=recipe.steps.join('\n');tags=recipe.tags.join(', ');ingredients=recipe.ingredients.map(i=>({...i}))}else if(recipeDraft){
   const proposal=recipeDraft.recipe;
   name=proposal.name;author=proposal.author;iconId=proposal.iconId;portions=proposal.portions;portionMode=proposal.portionMode??'count';cookedMass=proposal.cookedMassGrams??'';servingMass=proposal.portionMassGrams??'';if(proposal.portionMode==='mass'&&massPortions(proposal.cookedMassGrams??'',proposal.portionMassGrams??'')?.count!==String(Number(proposal.portions))){portionMode='count';}
   minutes=String(proposal.minutes);method=proposal.method;category=proposal.category;
   steps=proposal.steps.join('\n');tags=proposal.tags.join(', ');
   ingredients=proposal.ingredients.map(item=>({foodId:item.foodId??'',quantity:item.quantity,optional:false,proposal:item}));
 }else if(food){
   name=food.name;
   source=food.source;
   foodState=food.state;
   allergens=food.allergens.join(', ');
   tags=food.dietaryTags.join(', ');
   known=food.allergensKnown;
   micros=Object.entries(food.micronutrients??{}).map(([name,m])=>({name,value:m.value,unit:m.unit}));
   nutrients=labelFields(food.declaredNutrients??food.nutrients);
 }else if(mode==='food'&&!barcode){
   name=initialDraft?'':initialName;
   if(initialDraft){const seed=initialDraft;untrack(()=>applyDraft(seed))}
 }});
 const editorKey=$derived(recipe ? 'recipe-edit-'+recipe.id : recipeDraft ? 'recipe-draft-'+recipeDraft.id : 'recipe-new');
 onMount(()=>{
   if(mode!=='recipe')return;
   const key=editorKey;
   const capture=()=>saving ? null : ({name,author,website,iconId,aiReviewNotes,portions,minutes,method,category,
     steps,tags,ingredients,replacementTiming,substitutionUndo,portionDialogOpen,draftPortions,portionMode,cookedMass,servingMass,draftMode,draftCookedMass,draftServingMass,pendingReview,reviewOriginalSteps});
   const saved=takeCheckpoint<ReturnType<typeof capture>>(key);
   if(saved){
     ({name,author,website,iconId,aiReviewNotes,portions,minutes,method,category,steps,tags,ingredients,
       replacementTiming,substitutionUndo,draftPortions}=saved);
     pendingReview=saved.pendingReview??null;reviewOriginalSteps=saved.reviewOriginalSteps??'';reviewConfirmed=false;
     portionMode=saved.portionMode??'count';cookedMass=saved.cookedMass??'';servingMass=saved.servingMass??'';draftMode=saved.draftMode??portionMode;draftCookedMass=saved.draftCookedMass??cookedMass;draftServingMass=saved.draftServingMass??servingMass;
     if(saved.portionDialogOpen){
       portionDialogOpen=true;
       void tick().then(()=>{if(portionDialog?.isConnected && !portionDialog.open)portionDialog.showModal()});
     }
   }
   return captureOnBackground(key,capture);
 });
 async function save(e:SubmitEvent){e.preventDefault();if(conflicts.length||(scannedLabel&&food&&!confirmed)||saving || selectingUsda || (matches.length && !allowDuplicate))return;
 if(mode==='recipe'&&(!validAmount(portions)||(remainingConstraints.length&&!acceptConstraints))){error='Provjeri broj porcija i označena polja AI prijedloga prije spremanja.';return;}
 if(invalidWeighed){error='Provjeri kolicine izvaganih sastojaka prije spremanja.';return;}
 if(pendingReview&&!reviewConfirmed){error='Potvrdi da si provjerio i po potrebi ispravio naputak.';return;}
 if(mode==='recipe'&&(!ingredients.length||unresolved)){
   error=unresolved?'Poveži deklaracije za sve sastojke ili ukloni sastojke koje ne želiš.':'Dodaj barem jedan sastojak.';
   return;
 }
 error='';saving=true;try{
 let savedFood:Food|undefined;
 if(mode==='food'){
   const path=food?`/foods/${food.id}`:barcode?`/barcodes/${barcode.code}`:allowDuplicate?'/foods?allowDuplicate=true':'/foods';
   // The versioned food API expects inventory fields even for a declaration-only edit.
   const inventory=food
     ? {unit:food.unit,gramsPerUnit:food.gramsPerUnit || confirmedMass || null,minimumQuantity:food.minimumQuantity}
     : {unit:basis==='100ml'?'ml':unit,gramsPerUnit:grams||null,minimumQuantity:minimum};
   savedFood=await nutritionApi<Food>(path,food?'PATCH':'POST',{
     name,state:foodState,...inventory,
     allergens:allergens.split(',').map(x=>x.trim()).filter(Boolean),allergensKnown:known,
     dietaryTags:tags.split(',').map(x=>x.trim()).filter(Boolean),
     nutrients:Object.fromEntries(Object.entries(nutrients).map(([k,v])=>[k,v||null])),
     source:scannedLabel&&beforeScan&&kept.length?source+' · zadržana ranija polja':source,sourceId:scannedLabel?barcode?.code??null:draft?.sourceId??food?.sourceId??barcode?.product?.code??null,
     ...(photo?{labelPhoto:photo,labelIcon}:{}),
     nutritionData:{...nutritionData(),...(inventory.unit==='piece' && inventory.gramsPerUnit && basis==='100g' ?
       {preferredQuantityUnit: food && !scannedLabel ? (displayBasis==='piece'?'piece':'g') : food?.nutritionData?.preferredQuantityUnit??'piece'}:{})},...fieldOrigins(),
     micronutrients:Object.fromEntries(micros.filter(m=>m.name).map(m=>[m.name,{value:m.value,unit:m.unit}])),
     expectedVersion:food?.version??1,
   });
 }
 else {
   const selectedDate=recipeLogDate;
   const path=pendingReview?'/recipes/review-confirm':recipe?`/recipes/${recipe.id}/review-and-save`:recipeDraft?`/ai/drafts/${recipeDraft.id}/adopt`:'/recipes/review-and-save';
   const proposal=recipeDraft?.recipe;
   const sameSequence=proposal&&ingredients.length===proposal.ingredients.length&&ingredients.every((item,i)=>
     item.foodId===proposal.ingredients[i].foodId&&item.proposal?.searchName===proposal.ingredients[i].searchName);
   const instructions=stepLines(steps);
   const references=pendingReview&&pendingReview.steps.join('\n')===instructions.join('\n')&&!pendingReview.issues.length?pendingReview.stepIngredients:
     sameSequence&&proposal?.steps.join('\n')===instructions.join('\n')?proposal.stepIngredients:null;
   const body={

     name,author:author.trim()||null,website:website.trim()||null,iconId,portions,portionMode,cookedMassGrams:portionMode==='mass'?cookedMass:null,portionMassGrams:portionMode==='mass'?servingMass:null,minutes:minutes.trim()?Number(minutes):null,method,category,
     steps:instructions,stepMinutes:minutesFor(instructions),stepIngredients:references??null,ingredients:linkedIngredients,
     ...(reviewRecipe?{aiReviewNotes:aiReviewNotes.trim()||null}:{}),
     ...(recipe&&substitutionPositions.length?{substitutionPositions}:{}),
     tags:tags.split(',').map(tag=>tag.trim()).filter(Boolean),expectedVersion:recipe?.version??1,
     ...(pendingReview?{draftId:pendingReview.draftId,confirmed:true}:{})
   };
   let saved:Recipe;
   try{saved=await nutritionApi<Recipe>(path,'POST',body);}
   catch(e){
     const preview=pendingFrom(e);
     if(!preview||!reviewRecipe||destroyed)throw e;
     reviewOriginalSteps=steps;pendingReview=preview;reviewConfirmed=false;
     if(stepLines(steps).join('\n')===instructions.join('\n')){
       steps=preview.steps.join('\n');replacementTiming={steps:preview.steps,stepMinutes:preview.stepMinutes};
     }
     error='';return;
   }
   pendingReview=null;reviewConfirmed=false;
   if(!destroyed)await onRecipeSaved?.(saved,selectedDate===recipeLogDate&&e.submitter?.getAttribute('value')==='log');
 }
 if(destroyed)return;
 if(mode==='food')await onchange?.(savedFood);
 if(!recipe&&!food){name='';author='';aiReviewNotes='';website='';iconId=null;ingredients=[];steps='';portions='1';minutes='';method='other';category='lunch';tags=''}
 }catch(e){if(destroyed)return;error=e instanceof Error?e.message:String(e);if(e instanceof DashboardApiError && e.status===409 && (draft || (e.details as {code?:string}|undefined)?.code==='food_selection_changed')){try{await onrefresh?.()}catch{/* Keep the original actionable error and unsaved quantities. */}}}finally{saving=false}}
</script>

{#snippet foodDetails()}
 <label>Stanje namirnice za deklaraciju<select bind:value={foodState}><option value="label">Kako je deklarirano</option><option value="raw">Sirovo</option><option value="cooked">Kuhano</option><option value="dry">Suho</option></select></label>
 {#if !food}
 <label>Inventarna jedinica<select bind:value={unit} disabled={basis==='100ml'}><option value="g">g</option><option value="ml">ml</option><option value="piece">kom</option></select></label>
 {#if unit!=='g' && basis!=='100ml'}<label>Grama po {unit==='ml'?'ml':'komadu'}<input required={Boolean(provenance?.matvaretabellen||provenance?.usda)||(Boolean(barcode)&&basis==='100g')} inputmode="decimal" bind:value={grams}/></label>{/if}
 {/if}
 {#if food && provenance?.matvaretabellen}
   <MatvaretabellenCredit {...provenance.matvaretabellen}/>
 {:else if food && provenance?.usda}
   <p class="quiet">{food.source} · {provenance.usda.dataType} · FDC {food.sourceId}<br/>{provenance.usda.description}</p>
 {:else}
 <label>Izvor podataka<input required readonly={Boolean(provenance?.matvaretabellen||provenance?.usda||scannedLabel)} maxlength="300" bind:value={source} placeholder="Deklaracija proizvoda / provjereni izvor"/></label>
 {/if}
 <label>Definicija ugljikohidrata<select bind:value={carbDefinition}><option value="unknown">{verifiedCarbs?'USDA · ukupni UH s vlaknima':'Nije potvrđena'}</option><option value="eu_available">EU deklaracija · UH odvojeni od vlakana</option><option value="total_including_fiber">Ukupni UH uključuju vlakna · potvrđeno na izvoru</option></select></label>
 <label>Metoda energije<select bind:value={energyMethod}><option value="declared">Deklarirana energija</option><option value="unknown">Nepoznata metoda</option><option value="usda_1008">USDA 1008</option><option value="atwater_general">Atwater opći faktori</option><option value="atwater_specific">Atwater specifični faktori</option></select></label>
{/snippet}

{#snippet dietaryInfo()}
 <label>Alergeni (zarez)<input bind:value={allergens}/></label><label>Potvrđene prehrambene oznake<input bind:value={tags} placeholder="vegetarijansko, bez jaja"/></label>
 {#if !draft}
 <label class="nutrition-check"><input type="checkbox" bind:checked={known}/>Sastav i alergeni provjereni na izvoru</label>
 {/if}
{/snippet}

{#snippet micronutrientFields()}
 {#each micros as micro,i}
   <div class="nutrition-ingredient">
     <label>Naziv mikronutrijenta<input required bind:value={micro.name}/></label>
     <label>Vrijednost{#if byPiece}<PieceDeclarationInput base={micro.value} mass={pieceMass} label={'Vrijednost po komadu: '+micro.name} required change={v=>micro.value=v}/>{:else}<input required inputmode="decimal" bind:value={micro.value}/>{/if}</label>
     <label>Jedinica<select bind:value={micro.unit}><option>mg</option><option value="ug">{food?'µg':'ug'}</option><option>g</option><option>IU</option></select></label>
     <button type="button" class="btn" onclick={()=>micros=micros.filter((_,j)=>i!==j)}>Ukloni</button>
   </div>
 {/each}
 <button type="button" class="btn" onclick={()=>micros.push({name:'',value:'',unit:'mg'})}>Dodaj mikronutrijent</button>
{/snippet}

{#if scanOpen}
 <NutritionLabelScanner {expected} product={name} allowProductHint={allowLabelHint&&!food} onread={applyScannedLabel} onback={()=>scanOpen=false}/>
{:else}
<form class="nutrition-form" class:declaration={mode==='food' && !!food} onsubmit={save}>
 {#if mode==='food' && !food}<p class="quiet">Nutritivne vrijednosti unesi na {basisLabel}. Zalihu možeš dodati nakon spremanja namirnice.</p>{/if}
 {#if mode==='food'}
   {#if !provenance?.matvaretabellen}<div class="label-tools">
     <button class="btn" type="button" disabled={saving||selectingUsda} onclick={()=>scanOpen=true}>{scannedLabel?'Ponovno skeniraj deklaraciju':'Skeniraj nutritivnu deklaraciju'}</button>
     {#if scannedLabel}<button type="button" class="btn" disabled={saving} onclick={undoScan}>Poništi očitanje</button>{/if}
   </div>{/if}
   {#if peers.length}
     <div class="nutrition-wide nutrition-notice">
       <strong>Provjeri postoji li već isti proizvod</strong>
       {#each peers as peer}
         <p>{peer.reason} · {peer.food.name} · {peer.food.nutrients.kcal==null?'—':fmt(peer.food.nutrients.kcal,1)+' kcal'} · {peer.food.source}</p>
         {#if onexisting&&!food}<button class="btn" type="button" disabled={saving} onclick={()=>onexisting?.(peer.food)}>Koristi {peer.food.name}</button>{/if}
       {/each}
     </div>
   {/if}
   {#if eligible}
     <section class="quality-lookup" aria-label="Dopuna iz USDA">
       {#if applied}
         <p role="status">Provjeri dopune prije spremanja. Raniji unosi ostaju sačuvani.</p>
       {:else}
         <button class="btn" type="button" disabled={saving||checking} onclick={checkUsda}>{checking?'Provjeravam USDA…':'Provjeri dopune u USDA'}</button>
         <small>FDC {food?.sourceId} · samo prazna polja na 100 g</small>
         {#if lookupError||offer?.error}<p role="alert">{lookupError||offer?.error}</p>{/if}
         {#if offer?.additions}
           {@const additions=offer.additions}
           {#if Object.keys(additions.macros).length||Object.keys(additions.micros).length}
             <ul>
               {#each Object.entries(additions.macros) as [key,value]}<li>{nutrientLabels[key].split(' · ')[0]} · {fmt(value,3)} {key==='kcal'?'kcal':'g'}</li>{/each}
               {#each Object.entries(additions.micros) as [name,item]}<li>{name} · {fmt(item.value,3)} {item.unit==='ug'?'µg':item.unit}</li>{/each}
             </ul>
             <button class="btn" type="button" disabled={saving} onclick={fillMissing}>Primijeni dopune u obrascu</button>
           {:else}
             <p role="status">Nema vrijednosti za dopunu.</p>
           {/if}
         {/if}
       {/if}
     </section>
   {/if}
   {#if scannedLabel && beforeScan}
     <section class="label-review" aria-label="Pregled očitanja" tabindex="-1" bind:this={review}>
       <strong>Očitano na {basisLabel}</strong>
       {#if scannedLabel.labelIcon || scannedLabel.productName}
         <div class="scan-icon">
           <FoodIcon {name} {labelIcon}/>
           <div>{scannedLabel.productName??name}<p>Ikona · {previewIcon.label}</p></div>
           {#if scannedLabel.labelIcon && foodIcon(name,$foodOverrides).id!==foodIcon(name,$foodOverrides,scannedLabel.labelIcon).id}
             <button class="btn" type="button" disabled={saving} onclick={()=>useScannedIcon=!useScannedIcon}>{useScannedIcon?'Prema nazivu':'Prema deklaraciji'}</button>
           {/if}
         </div>
       {/if}
       <p class="scan-summary" role="status">Broj očitanih vrijednosti · {scanCount}
         {#if nutrients.carbs!==''}
           · {carbDefinition==='eu_available'?'UH bez vlakana · EU':carbDefinition==='total_including_fiber'?'Ukupni UH uključuju vlakna':'Provjeri definiciju UH u postavkama izvora.'}
         {/if}
       </p>
       {#if scanWarnings.length}
         <div class="scan-warning">
           <strong>Provjeri na ambalaži</strong>
           {#each scanWarnings as [key,message]}
             <p><b>{nutrientLabels[key]?.split(' · ')[0]??key.replace('micro:','')}</b> · {message}</p>
           {/each}
         </div>
       {/if}
       {#if scannedLabel.addedSugarsLine}
         <p>Na deklaraciji · {scannedLabel.addedSugarsLine}</p>
       {/if}
       {#if scannedLabel.serving}<p>Preračunato iz porcije od {fmt(scannedLabel.serving.quantity,3)} {scannedLabel.serving.unit}.</p>{/if}
       {#if scannedLabel.note}<p>{scannedLabel.note}</p>{/if}
       <FoodLabelImage src={'data:image/jpeg;base64,'+photo}/>
       <p>Provjeri vrijednosti prema ambalaži. Nečitljiva polja zadržavaju prethodni podatak ili ostaju prazna.</p>
       {#if kept.length}<p>Iz prethodnog unosa · {kept.join(', ')}</p>{/if}
       {#if food||draft||barcode?.product||scannedLabel.serving}
         <div class="comparison">
           <span>Vrijednost</span><span>Prije</span><span>{scannedLabel.serving?'Porcija → '+basisLabel:'Očitano'}</span>
           {#each Object.entries(nutrientLabels) as [key,title]}
             {@const amount=scannedLabel.nutrients[key as keyof typeof scannedLabel.nutrients]}
             {@const status=readingStatus(beforeScan.nutrients[key],amount,key==='carbs'&&beforeScan.carbDefinition!==scannedLabel.carbDefinition?'Druga definicija UH':'')}
             <span>{title}{#if status}<small class="reading">{status}</small>{/if}</span><span>{beforeScan.nutrients[key]?.replace('.',',')||'—'}</span><b>{#if scannedLabel.column?.[key]!=null}{fmt(scannedLabel.column[key],3)} → {/if}{amount==null?'—':fmt(amount,3)}</b>
           {/each}
           {#each Object.entries(scannedLabel.micronutrients) as [key,item]}
             {@const prior=beforeScan.micros.find(m=>microKey(m.name)===microKey(key)||item.aliases?.includes(microKey(m.name)))}
             {@const status=readingStatus(prior?.value,item.value,prior?.unit!==item.unit?'Druga jedinica':'')}
             <span>{key}{#if status}<small class="reading">{status}</small>{/if}</span><span>{prior?prior.value.replace('.',',')+' '+prior.unit:'—'}</span><b>{#if scannedLabel.column?.['micro:'+key]!=null}{fmt(scannedLabel.column['micro:'+key],3)} → {/if}{fmt(item.value,3)} {item.unit==='ug'?'µg':item.unit}</b>
           {/each}
         </div>
       {/if}
       {#if food}<p>Nova verzija vrijedi za buduće unose. Stari obroci, spremljeni recepti i zalihe ostaju sačuvani.</p>{/if}
     </section>
   {:else if food?.nutritionData?.labelPhotoVersion}
     <FoodLabelImage src={'/api/nutrition/food-labels/'+food.nutritionData.labelPhotoVersion+'/photo'}/>
   {/if}
 {/if}
 {#if barcode}
   <p>Barkod {barcode.code}{barcode.product?.brand?' · '+barcode.product.brand:''}</p>
   {#if barcode.product&&!scannedLabel}
     <p class="quiet">Provjeri vrijednosti i osnovicu na ambalaži. Izvor je <a href={`https://world.openfoodfacts.org/product/${barcode.product.code}`} target="_blank" rel="noreferrer">Open Food Facts</a>.</p>
   {/if}
   <label>Osnovica na ambalaži
     <select required disabled={!!scannedLabel} bind:value={barcodeBasis} onchange={()=>{unit=barcodeBasis==='100ml'?'ml':'g';grams=''}}>
       <option value="">Odaberi osnovicu</option><option value="100g">100 g</option><option value="100ml">100 ml</option>
     </select>
   </label>
 {/if}
 {#if mode==='food' && food}
   <div class="food-heading">
     <span class="food-badge"><FoodIcon name={food.name} {labelIcon}/></span>
     <label>Naziv<input required maxlength="150" bind:this={foodNameInput} bind:value={name}/></label>
   </div>
   {#if food.nutritionData?.acceptedReference}<p class="quiet">Promjenom izvora, naziva, osnovice ili makronutrijenata može prestati vrijediti prihvaćena usporedna dopuna. Provjeri je nakon spremanja.</p>{/if}
   <section aria-labelledby={editorId+'-values'}>
     {#if pieceFood && !scannedLabel}
       <label>Prikaz i unos deklaracije
        <select value={displayBasis} onchange={switchBasis}><option value="100g">Na 100 g</option><option value="piece" disabled={!pieceMass}>Po komadu</option></select>
       </label>
       {#if pieceMass}
        <p class="quiet">1 komad = {fmt(pieceMass,3)} g. Zaliha ostaje u komadima, a stari unosi ostaju isti.</p>
       {:else}
        <label>Masa jednog komada (g)<input inputmode="decimal" bind:value={massDraft}/></label>
        <button type="button" class="btn" disabled={!validAmount(massDraft)} onclick={()=>{confirmedMass=massDraft.trim().replace(',','.');displayBasis='piece'}}>Potvrdi masu za izračun</button>
       {/if}
     {/if}
     <div class="values-heading">
       <h4 id={editorId+'-values'}>Nutritivne vrijednosti</h4>
       <span>{byPiece?'Po komadu':'Na '+basisLabel}</span>
     </div>
     {#if !scannedLabel}
       {#each relations(nutrients,verifiedCarbs?'total_including_fiber':carbDefinition) as issue}
         <p class="scan-warning">{issue.message}</p>
       {/each}
     {/if}
     <div class="values">
       {#each Object.entries(nutrientLabels) as [key,title]}
         {@const [label,suffix]=title.split(' · ')}
         <label class="value" data-key={key}>
           <span>{label}</span>
           <span class="amount">
             {#if byPiece}
             <PieceDeclarationInput base={nutrients[key]} mass={pieceMass} label={title+' po komadu'} change={v=>{nutrients[key]=v;nutrientEdited(key)}}/>
             {:else}<input aria-label={title+' na '+basisLabel} aria-invalid={conflicts.some(([part])=>part===key)} inputmode="decimal" bind:value={nutrients[key]}
               oninput={()=>nutrientEdited(key)} placeholder="—"/>
             {/if}<span aria-hidden="true">{suffix}</span>
           </span>
         </label>
       {/each}
     </div>
   </section>
   <div class="secondary">
     <details>
       <summary>Mikronutrijenti{#if micros.length}<span>{micros.length}</span>{/if}</summary>
       <div class="extra micros">{@render micronutrientFields()}</div>
     </details>
     <details>
       <summary>Alergeni i oznake</summary>
       <div class="extra">{@render dietaryInfo()}</div>
     </details>
     <details>
       <summary>Izvor i način izračuna</summary>
       <div class="extra">
         {#if provenance?.openFoodFacts}
           <p class="quiet">{provenance.openFoodFacts.brand} · <a href={`https://world.openfoodfacts.org/product/${provenance.openFoodFacts.code}`} target="_blank" rel="noreferrer">Open Food Facts</a> · <a href="https://world.openfoodfacts.org/terms-of-use" target="_blank" rel="noreferrer">ODbL</a></p>
         {/if}
         {@render foodDetails()}
       </div>
     </details>
   </div>
 {:else if mode==='food'}
 <div class="nutrition-fields"><label>Naziv<input required maxlength="150" bind:this={foodNameInput} bind:value={name}/></label>
 {#if showLookup&&!scannedLabel}<FoodSearchPicker {name} {draftRevision} apply={applyDraft} rename={setUsdaName} bind:selecting={selectingUsda}/>{/if}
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
 {#if provenance?.matvaretabellen}
  {@const ref=provenance.matvaretabellen}
  <div class="nutrition-wide nutrition-notice">
    <strong>{ref.description}</strong>
    <MatvaretabellenCredit {...ref}/>
    {#if matches.length}
      <p>Ovaj zapis vec postoji u katalogu.</p>
      {#each matches as existing}<button type="button" class="btn" onclick={()=>onexisting?.(existing)}>Odaberi postojeci zapis: {existing.name}</button>{/each}
      <label class="nutrition-check"><input type="checkbox" bind:checked={allowDuplicate}/>Zelim spremiti zasebnu namirnicu s istim izvornim zapisom</label>
    {/if}
  </div>
 {:else if provenance?.usda}
 <div class="nutrition-wide nutrition-notice"> <b>{provenance.usda.description}</b><p>{provenance.usda.dataType} · FDC {draft?.sourceId??food?.sourceId} · USDA /100 g</p>
 {#if provenance.usda.catalogRelease}<p class="quiet">Lokalno izdanje: {provenance.usda.catalogRelease}{#if provenance.usda.brand} · {provenance.usda.brand}{/if}{#if provenance.usda.marketCountry} · {provenance.usda.marketCountry}{/if}{#if provenance.usda.gtinUpc} · Barkod {provenance.usda.gtinUpc}{/if}</p>{/if}
   <p class="quiet">Provjeri stanje i sastav na svojem proizvodu. Polja možeš ispraviti prije spremanja.</p>
 {#if matches.length}<p>Ovaj FDC zapis već postoji u katalogu.</p>
 {#each matches as existing}<button type="button" class="btn" onclick={()=>onexisting?.(existing)}>Odaberi postojeći zapis · {existing.name}{suggestSimilar?' · '+foodStockLabel(existing,stock):''}</button>{/each}
 <label class="nutrition-check"><input type="checkbox" bind:checked={allowDuplicate}/>Želim spremiti zasebnu namirnicu s istim FDC zapisom</label>{/if}</div>
 {/if}
 {@render foodDetails()}
 {#if name.trim() || provenance?.matvaretabellen || provenance?.usda}
   {@const check=composition(nutrients,verifiedCarbs?'total_including_fiber':carbDefinition,basis)}
   <div class="nutrition-wide nutrition-notice">
    <strong>Provjera sastava</strong> · Osnovni podaci {check.count}/4 · Vlakna {check.fiber?'poznata':'bez podatka'} · Mikronutrijenti {micros.filter(m=>m.name.trim()&&m.value.trim()).length}
    {#if verifiedCarbs?.kind==='us_label'}
      <div>Američka deklaracija · {fmt(verifiedCarbs.total,3)} g ukupnih UH na {fmt(verifiedCarbs.serving,3)} {verifiedCarbs.unit} · GTIN {verifiedCarbs.gtin}</div>
      {#if verifiedCarbs.unit==='ml'}<div>Provjeri masu porcije. Vrijednosti na 100 ml nisu potvrđene na 100 g.</div>{/if}
    {/if}
    {#each check.warnings as warning}<div>{warning}</div>{/each}
    {#if provenance?.usda?.dataType==='Branded'}<div>Usporedi s deklaracijom konkretnog proizvoda. Nepoznate vrijednosti ostavi prazne.</div>{/if}
    {#if (draft??food)?.usdaReference || (draft??food)?.declaredNutrients}<div>Dopune iz USDA izvora računaju se odvojeno od izvornih polja.</div>{/if}
   </div>
 {/if}
 {#each Object.keys(nutrients) as k}<label>{nutrientLabels[k]} na {basisLabel}<input inputmode="decimal" aria-invalid={conflicts.some(([part])=>part===k)} bind:value={nutrients[k]} oninput={()=>nutrientEdited(k)} placeholder="Nepoznato"/></label>{/each}
 {@render dietaryInfo()}
 </div>
 {:else}
 <section class="recipe-details" aria-label="Detalji recepta">
   <h4>Detalji recepta</h4>
   <div class="recipe-detail-fields">
     <label class="recipe-name-field">Naziv<input required maxlength="150" value={name}
        oninput={event=>{name=event.currentTarget.value;checkpointTab()}}/></label>
     <label>Vrijeme pripreme · min<input inputmode="numeric" pattern="[0-9]+" bind:value={minutes} aria-invalid={remainingConstraints.some(i=>i.field==='minutes')}/></label>
     <label>Način pripreme<select bind:value={method} aria-invalid={remainingConstraints.some(i=>i.field==='method')} >{#each Object.entries(recipeMethodLabels) as [key,label]}<option value={key}>{label}</option>{/each}</select></label>
     <label>Prehrambena oznaka<input bind:value={tags} placeholder="vegetarijansko, bez jaja"/></label>
     <label><span id={editorId+'-meal'}>Obrok</span><select aria-labelledby={editorId+'-meal'} bind:value={category} aria-invalid={remainingConstraints.some(i=>i.field==='category')}>{#each Object.entries(categories) as [key,label]}<option value={key}>{label}</option>{/each}</select></label>
     <label>Autor <input maxlength="150" bind:value={author}/></label>
     <label>Poveznica na recept <input type="url" maxlength="2083" bind:value={website} placeholder="https://…"/></label>
     <RecipeIconPicker resumeKey={editorKey} bind:iconId/>
     <div class="recipe-portion-field">
       <span>Broj porcija</span>
       <button type="button" class="btn" aria-haspopup="dialog" aria-describedby={remainingConstraints.some(i=>i.field==='portions')?editorId+'-constraint-issues':undefined} aria-label={`Broj porcija · ${fmt(numericQuantity(portions),3)}`} onclick={openPortions}>
         {fmt(numericQuantity(portions),3)} · Uredi porcije
       </button>
     </div>
   </div>
 </section>
 <dialog class="panel nutrition-dialog recipe-portion-dialog" bind:this={portionDialog}
   aria-labelledby={editorId+'-portion-title'} onclose={()=>{if(!portionDialog?.open)portionDialogOpen=false}}>
   {#if portionDialogOpen}
     <div class="meal-dialog-header">
       <h3 id={editorId+'-portion-title'}>Broj porcija</h3>
       <button type="button" class="btn" onclick={()=>portionDialog?.close()}>Odustani</button>
     </div>
     <label>Način određivanja porcija<select bind:value={draftMode}>
       <option value="count">Zadani broj porcija</option>
       <option value="mass">Prema masi gotovog jela</option>
       {#if recipeDraft || portionMode==='ai'}<option value="ai">AI prijedlog</option>{/if}
     </select></label>
     {#if draftMode==='mass'}
       <label>Masa gotovog jela (g)<input inputmode="decimal" bind:this={portionInput} bind:value={draftCookedMass}/></label>
       <label>Masa jedne porcije (g)<input inputmode="decimal" bind:value={draftServingMass}/></label>
       {#if massResult}<p>{massResult.whole} punih porcija{#if massResult.remainder} + {fmt(massResult.remainder,3)} g ostatka{/if}. Ukupno {massResult.approximate?'približno ':''}{fmt(massResult.count,3)} porcija.</p>
       {:else}<p class="quiet">Unesi stvarnu masu gotovog jela i pozitivnu masu porcije koja je manja ili jednaka ukupnoj.</p>{/if}
     {:else if draftMode==='ai'}
       <p>AI prijedlog: {fmt(previewPortions,3)} porcija. Za izmjenu odaberi zadani broj ili masu.</p>
     {:else}
     <label>Broj porcija<input inputmode="decimal" bind:this={portionInput} bind:value={draftPortions}
       aria-describedby={editorId+'-portion-hint'}
       onkeydown={event=>{if(event.key==='Enter'){event.preventDefault();applyPortions()}}}/></label>
     <p id={editorId+'-portion-hint'} class="quiet">Na koliko porcija dijeliš navedene količine sastojaka?</p>
     {/if}
     {#if hasEnergy}<p>Cijeli recept · {partialEnergy?'najmanje ':''}{fmt(knownEnergy)} kcal</p>{/if}
     <button type="button" class="btn nutrition-primary" disabled={!validAmount(previewPortions)} onclick={applyPortions}>Primijeni broj porcija</button>
     <!-- The live preview may grow during a pointer gesture. Keep actions above it. -->
     <RecipePortionSummary draftId={recipeDraft?.id} ingredients={linkedIngredients} portions={previewPortions} incomplete={unresolved>0}/>
   {/if}
 </dialog>
 {/if}
 {#if mode==='food' && !food}<details><summary>Postavke zaliha · opcionalno</summary>
 <label>Prag niske zalihe · {unit==='piece'?'kom':unit}<input inputmode="decimal" bind:value={minimum}/></label>
 <p class="quiet">Postavi količinu pri kojoj želiš upozorenje o niskoj zalihi. Vrijednost 0 isključuje upozorenje. Primjer za grame je prag od 200 g.</p>
 </details>{/if}
 {#if mode==='food' && !food}<details open={Boolean(scannedLabel&&micros.length)}><summary>Opcionalni mikronutrijenti · {basisLabel}</summary>{@render micronutrientFields()}</details>{/if}
 {#if mode==='recipe'}
   <h4>Sastojci</h4>
   {#if unresolved}<p class="quiet">Odaberi deklaracije za {unresolved} sastojaka prije spremanja.</p>{/if}
   {#each ingredients as item,i (item)}
     {@const ingredient=foods.find(food=>food.id===item.foodId)}
     <div class="nutrition-ingredient">
       {#if !item.foodId&&item.proposal}
         <strong class="recipe-ingredient-name">{recipeIngredientName(item.proposal.searchName,item.proposal.name)}
           <small>{fmt(item.quantity,3)} {item.proposal.unit==='piece'?'kom':item.proposal.unit} · Potrebna deklaracija</small>
         </strong>
         <RecipeIngredientPicker resumeKey={editorKey+'-ingredient-'+i} {foods} {stock} date={recipeLogDate} disabled={saving} proposal={item.proposal}
           onadd={(food,amount,gramsInput)=>resolveIngredient(i,food,amount,gramsInput)} onpick={onIngredientPicker}/>
       {:else}
         <strong class="recipe-ingredient-name">{recipeIngredientName(item.proposal?.searchName??item.nameEn,item.proposal?.name??item.nameHr)||ingredient?.name||'Spremljeni sastojak'} <small>{fmt(ingredientEnergy[i])} kcal</small></strong>
         {#if item.expectedFoodVersion!==undefined && ingredient && ingredient.version!==item.expectedFoodVersion}
           <p role="status">Deklaracija sastojka promijenjena je. Ponovno odaberi sastojak i potvrdi količinu.</p>
           <RecipeIngredientPicker resumeKey={editorKey+'-updated-'+i} {foods} {stock} date={recipeLogDate} disabled={saving}
             onadd={(food,amount,gramsInput)=>resolveIngredient(i,food,amount,gramsInput)} onpick={onIngredientPicker}/>
         {:else if item.proposal?.match==='automatic'}
           <p class="quiet">Automatski odabrana USDA deklaracija</p>
           <RecipeIngredientPicker resumeKey={editorKey+'-ingredient-'+i} {foods} {stock} date={recipeLogDate} disabled={saving} proposal={item.proposal}
             onadd={(food,amount,gramsInput)=>resolveIngredient(i,food,amount,gramsInput)} onpick={onIngredientPicker}/>
         {/if}
         {@const mass=knownPieceMass(ingredient)}
         {#if (item.gramsInput!==undefined || item.quantityInputUnit==='g') && mass}
           <label>Kolicina – g<input required inputmode="decimal" value={item.gramsInput??piecesToGramInput(item.quantity,mass)}
             oninput={event=>{
               item.gramsInput=event.currentTarget.value;
               item.quantity=weighedPieceQuantity(item.gramsInput,mass)?.quantity??'';
             }}/></label>
           {#if item.gramsInput!==undefined}<PieceQuantityHint amount={item.gramsInput} {mass}/>{/if}
         {:else}
         <label>Količina · {(ingredient?.unit??item.proposal?.unit)==='piece'?'kom':ingredient?.unit??item.proposal?.unit??'—'}<input required inputmode="decimal" bind:value={item.quantity}/></label>
         {/if}
       {/if}
       <div class="nutrition-actions recipe-ingredient-actions">
         <button type="button" class="btn" aria-label={'Ukloni sastojak '+(i+1)} onclick={()=>ingredients=ingredients.filter((_,j)=>j!==i)}>Ukloni</button>
       </div>
     </div>
   {/each}
   {#if substitutionSource&&ingredients.length&&substitutionWarning}
     <p class="quiet" role="status">{substitutionWarning}</p>
   {/if}
   <div class="nutrition-actions">
     {#if substitutionSource}
       <AiIngredientSubstitution source={substitutionSource} recipe={substitutionRecipe} disabled={saving||!!substitutionWarning} onapply={applySubstitution}/>
     {/if}
     {#if substitutionUndo?.after===substitutionFingerprint}
       <button type="button" class="btn" disabled={saving} onclick={undoSubstitution}>Poništi zamjenu</button>
     {/if}
     <RecipeIngredientPicker resumeKey={editorKey+'-add'} {foods} {stock} date={recipeLogDate} disabled={saving}
       onadd={addIngredient} onpick={onIngredientPicker} onreceipt={onIngredientReceipt}/>
   </div>
   {#if ingredients.length}
     <p class="quiet" aria-live="polite">
       {#if hasEnergy}
         {partialEnergy?'Najmanje ':''}{fmt(knownEnergy)} kcal ukupno
         {#if numericQuantity(portions)>0} · {partialEnergy?'najmanje ':''}{fmt(knownEnergy/numericQuantity(portions))} kcal po porciji{/if}
         {#if partialEnergy} · Djelomični podaci{/if}
       {:else}Energija sastojaka nije dostupna.{/if}
     </p>
   {/if}
   {#if recipeDraft?.recipe.reviewWarning}<p class="error" role="status">AI provjera: {recipeDraft.recipe.reviewWarning}. Uredi spremljeni prijedlog bez novog AI poziva.</p>{/if}
 {#if remainingConstraints.length}
   <div class="nutrition-notice" role="status" id={editorId+'-constraint-issues'}><h4>Provjeri AI prijedlog</h4>
     <ul>{#each remainingConstraints as issue}<li>{constraintLabels[issue.field]}: zadano {constraintValue(issue.field,issue.expected)}, prijedlog {constraintValue(issue.field,issue.actual)}.</li>{/each}</ul>
     <p>Ispravi označena polja u obrascu. Sastojci i upute ostaju sačuvani.</p>
     <label><input type="checkbox" bind:checked={acceptConstraints}/> Prihvaćam odstupanja u prijedlogu</label>
   </div>
 {/if}
 {#if recipeDraft?.recipe.targets.kcalPerPortion!=null}
     <p class="quiet">Cilj iz AI naputaka · {fmt(recipeDraft.recipe.targets.kcalPerPortion)} kcal po porciji</p>
   {/if}
   <label>Upute za pripremu · svaki korak u novom retku<textarea class="recipe-instructions" rows="7" bind:value={steps} oninput={()=>reviewConfirmed=false}></textarea></label>
 {/if}
 {#if reviewRecipe}
   <label>Naputak za AI <span class="quiet">(neobavezno)</span>
     <textarea rows="3" maxlength="1500" bind:value={aiReviewNotes} readonly={saving} oninput={()=>reviewConfirmed=false}
       placeholder="Npr. 70 ml ulja je procjena koliko upije svih 14 krafni. Za prženje koristi dovoljno ulja."></textarea>
   </label>
   <p class="quiet">Opiši namjenu sastojka ili količinu.</p>
   <p class="quiet">Naputak je obavezan. AI priprema nacrt za tvoju provjeru; mozes ga ispraviti i spremiti bez novog poziva.</p>
   {#if pendingReview}
     <section class="review-checks" aria-label="Provjera AI naputka">
       <h4>Provjeri naputak prije spremanja</h4>
       {#each pendingReview.issues as issue}<p class="error" role="alert">{issue}</p>{/each}
       {#each pendingReview.checks as item}
         <p><strong>{item.status==='fulfilled'?'AI navodi ispunjen zahtjev':item.status==='unfulfilled'?'Nije ispunjen':'Nije potvrden'}:</strong> {item.quote}</p>
         {#if item.evidence}<p class="quiet">Korak {item.stepRefs.join(', ')}: {item.evidence}</p>{/if}
         {#if item.reason}<p class="quiet">{item.reason}</p>{/if}
       {/each}
       <p>Uredi korake iznad ako AI nije izvrsio naputak. Potvrda ne pokrece novi AI poziv.</p>
       <label class="inline"><input type="checkbox" bind:checked={reviewConfirmed}/> Provjerio/la sam naputak i korake.</label>
       <button type="button" class="btn" disabled={saving} onclick={discardReview}>Odbaci nacrt</button>
     </section>
   {/if}

 {/if}
 {#if conflicts.length}
   <div class="scan-warning" role="alert">
     {#each conflicts as [part,total]}
       <p>Provjeri iznose prije spremanja. Polje „{nutrientLabels[part].split(' · ')[0]}” ima veću vrijednost od polja „{nutrientLabels[total].split(' · ')[0]}”.</p>
     {/each}
   </div>
 {/if}
 {#if food&&scannedLabel}
   <label class="nutrition-check"><input type="checkbox" required bind:checked={confirmed}/>Provjerio sam proizvod, osnovicu i vrijednosti nove deklaracije.</label>
 {/if}
 {#if error}<p class="error" role="alert">{error}</p>{/if}
 <div class="nutrition-actions">
   {#if saving}<RecipeProgress status={mode==='food'?'Spremam namirnicu…':recipeDraft?'Spremam AI recept.':pendingReview?'Spremam potvrdene korake.':'AI provjerava pripremu i naputak.'}/>{/if}
   <button class="btn nutrition-primary" disabled={saving || conflicts.length>0 || !!(food&&scannedLabel&&!confirmed) || selectingUsda || (matches.length>0 && !allowDuplicate) || !!(pendingReview&&!reviewConfirmed)}>{pendingReview?'Spremi bez AI-ja':food||recipe?'Spremi novu verziju':mode==='recipe'?'Spremi recept':savedLabel}</button>
   {#if mode==='recipe'&&!recipe}
     <button type="submit" value="log" class="btn" disabled={saving||!!(pendingReview&&!reviewConfirmed)}>{pendingReview?'Spremi i evidentiraj bez AI-ja':'Spremi i evidentiraj porciju'}</button>
   {/if}
 </div>
</form>
{/if}

<style>
 .reading{display:block;color:var(--cyan,var(--ui-blue));font-weight:600}
 .quality-lookup{display:flex;flex-wrap:wrap;align-items:center;gap:var(--nutrition-space-2,8px);grid-column:1/-1;overflow-wrap:anywhere}
 .quality-lookup small{color:var(--muted)}
 .quality-lookup ul{width:100%;margin:0;padding-left:1.3rem}
 .label-tools{display:flex;flex-wrap:wrap;gap:var(--nutrition-space-2,8px)}
 .label-tools button{min-height:var(--nutrition-touch,44px);white-space:normal}
 .scan-icon{display:flex;align-items:center;gap:var(--nutrition-space-2,8px);flex-wrap:wrap}
 .scan-icon div{flex:1 1 110px;min-width:0}
 .scan-icon p{color:var(--muted)}
 .label-review{display:grid;grid-template-columns:minmax(0,1fr);gap:var(--nutrition-space-2,8px);background:var(--surface-hi);border-radius:var(--nutrition-radius-card,14px);padding:12px;scroll-margin-block:6rem;overflow-wrap:anywhere}
 .label-review p,.comparison{margin:0;font-size:var(--text-caption)}
 .declaration input[aria-invalid=true]{border-color:var(--ui-yellow)}
 .scan-summary{color:var(--cyan);font-variant-numeric:tabular-nums}
 .scan-warning{border-inline-start:3px solid var(--ui-yellow);padding-inline-start:10px;font-size:var(--text-caption);overflow-wrap:anywhere}
 .scan-warning p{margin:4px 0}
 .comparison{display:grid;grid-template-columns:minmax(0,1.5fr) repeat(2,minmax(0,1fr));font-variant-numeric:tabular-nums}
 .comparison>*{padding-block:5px;border-bottom:1px solid var(--line);text-align:right}
 .comparison>:nth-child(3n+1){text-align:left}
 .comparison b{color:var(--cyan)}
 @media (max-width:760px) {
   :global(.nutrition dialog.panel.nutrition-dialog:has(form.declaration)) {padding:0}
 }
 .declaration {
   display:grid;grid-template-columns:minmax(0,1fr);gap:18px;margin:0;
   container-type:inline-size;overflow-wrap:anywhere;
 }
 .food-heading {display:grid;grid-template-columns:auto minmax(0,1fr);align-items:end;gap:var(--nutrition-space-3,12px)}
 .food-badge {display:grid;place-items:center;width:48px;height:48px;border-radius:var(--studio-ui-radius-card);
   background:var(--surface-hi);border:1px solid var(--line);--food-icon-size:32px}
 .declaration input,.declaration select {font-size:var(--studio-control);scroll-margin-block:6rem}
 .food-heading input {height:48px;font-weight:650}
 .values-heading {display:flex;align-items:center;justify-content:space-between;gap:var(--nutrition-space-2,8px);flex-wrap:wrap;margin-bottom:12px}
 .values-heading h4 {margin:0;font-size:var(--studio-control)}
 .values-heading span,.secondary summary span {
   padding:3px 9px;border-radius:var(--nutrition-radius-control,10px);font-size:var(--text-caption);font-weight:650;
   color:var(--cyan);background:color-mix(in srgb,var(--cyan) 11%,transparent);
 }
 .values {display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:var(--nutrition-space-3,12px);align-items:end}
 .value {--accent:var(--muted)}
 .value[data-key=kcal] {--accent:var(--text)}
 .value[data-key=protein] {--accent:var(--violet)}
 .value[data-key=carbs] {--accent:var(--cyan)}
 .value[data-key=fat] {--accent:var(--amber)}
 .value[data-key=fiber] {--accent:var(--mint)}
 .value>span:first-child {font-size:var(--text-caption)}
 .value>span:first-child::before {
   content:"";display:inline-block;width:7px;height:7px;margin-right:6px;vertical-align:.1em;
   border-radius:50%;background:var(--accent);
 }
 .amount {display:flex;align-items:center;position:relative;min-width:0}
 .amount input {padding:8px 26px 8px 11px;font-variant-numeric:tabular-nums;font-weight:600}
 .amount input:focus {border-color:var(--accent)}
 .amount span {position:absolute;right:11px;pointer-events:none;font-size:var(--text-caption)}
 [data-key=kcal] input {padding-right:42px}
 .secondary {border:1px solid var(--line);border-radius:var(--nutrition-radius-card,14px);padding:0 14px}
 .secondary details+details {border-top:1px solid var(--line)}
 .secondary summary {
   display:flex;align-items:center;gap:var(--nutrition-space-2,8px);min-height:48px;font-weight:600;
   font-size:var(--nutrition-text-detail,var(--text-detail));scroll-margin-block:6rem;list-style:none;
 }
 .secondary summary::-webkit-details-marker {display:none}
 .secondary summary::after {
   content:"";margin:0 4px 3px auto;flex:none;width:7px;height:7px;
   border:solid var(--cyan);border-width:0 1.5px 1.5px 0;transform:rotate(45deg);
 }
 .secondary details[open] summary::after {transform:rotate(225deg)}
 .secondary details[open] summary {color:var(--cyan)}
 .extra {display:grid;grid-template-columns:minmax(0,1fr);gap:var(--nutrition-space-3,12px);padding:5px 0 16px}
 .micros .nutrition-ingredient {grid-template-columns:minmax(0,2fr) minmax(0,1fr) 5rem auto;gap:var(--nutrition-space-2,8px)}
 .micros>button {justify-self:start}
 .declaration .nutrition-actions {justify-content:flex-end}
 .declaration .nutrition-primary {padding-inline:20px;min-height:46px}
 @container (max-width:33rem) {
   .values {grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--nutrition-space-3,12px)}
   .micros .nutrition-ingredient {grid-template-columns:repeat(2,minmax(0,1fr))}
   .micros .nutrition-ingredient label:first-child,.micros .nutrition-ingredient button {grid-column:1/-1}
   .declaration .nutrition-primary {width:100%}
 }
 @container (max-width:17rem) {
   .value>span:first-child::before {display:none}
   .secondary {padding-inline:10px}
   .values-heading h4 {font-size:.9rem}
 }

 .recipe-detail-fields { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:var(--nutrition-space-3,12px); align-items:start; max-width:52rem; }
 .recipe-name-field { grid-column:1/-1; }
 @media(max-width:760px){.recipe-detail-fields { grid-template-columns:minmax(0,1fr); }}
 .recipe-portion-field { display:grid; gap:6px; color:var(--muted); font-size:var(--nutrition-text-detail,var(--text-detail)); }
 .recipe-portion-field .btn { text-align:left; }
 .recipe-instructions {width:100%; min-height:10rem; resize:vertical}
 .review-checks {display:grid;gap:8px;padding:12px;border:1px solid var(--line);border-radius:var(--nutrition-radius-card,14px);overflow-wrap:anywhere}
 .review-checks p {margin:0}
 /* A live nutrient table must never recenter the action halfway through a press. */
 .recipe-portion-dialog {
   background:var(--surface);
   margin-block:clamp(16px, 7dvh, 56px) auto;
   max-height:calc(100dvh - clamp(16px, 7dvh, 56px) - 16px);
 }
 .recipe-portion-dialog label { margin-top:.75rem; }
 .recipe-ingredient-name small {display:block;font-weight:400}
 .recipe-ingredient-name {overflow-wrap:anywhere}
 .recipe-ingredient-actions {justify-content:flex-end}
 @media(max-width:760px){.recipe-ingredient-actions{justify-content:flex-start}}

 @media(max-width:760px){.recipe-ingredient-name{grid-column:1/-1}}
</style>
