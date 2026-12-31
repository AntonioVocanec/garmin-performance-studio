<script lang="ts">
 import {fiberText} from '../lib/fiber';
 import PhotoSourceActions from "./PhotoSourceActions.svelte";
 import {onDestroy,onMount} from 'svelte';
 import {DashboardApiError,requestJson} from '../lib/api';
 import {exactPhotoFood,foodStateLabels,matchingFoods,shorterPhotoFoodQuery} from '../lib/foodSearch';
 import {fmt,fmtMicronutrient,mealLabels,nutritionApi,type Food,type MicronutrientTotal,type Nutrients} from '../lib/nutritionApi';
 import {prepareMealImage} from '../lib/mealImage';
 import {photoDataUrl,readPhotoDraft,savePhotoDraft} from '../lib/mealPhotoDraft';
 import CatalogEditor from './CatalogEditor.svelte';

 const macroLabels={protein:'Proteini',carbs:'Ugljikohidrati',fat:'Masti',fiber:'Vlakna'} as const;
 type MacroKey=keyof typeof macroLabels;
 type EstimateKey=MacroKey|'kcal';
 type Reference={grams:number;value:number};
 type Suggestion={name:string;grams:number|null;kcal:number|null;micronutrients?:{name:string;unit:'mg'|'ug';value:number}[]}
   & Partial<Record<MacroKey,number|null>>;
 type EstimateMicro={name:string;unit:'mg'|'ug';value:string;reference:Reference|null};
 const macroKeys=Object.keys(macroLabels) as MacroKey[];
 type Draft={items:Suggestion[];question:string|null};
 type Row={id:number;name:string;query:string;food?:Food;grams:number|null;aiKcal:number|null;amount:string;
   estimates:Record<EstimateKey,string>; references:Partial<Record<EstimateKey,Reference>>;
   micros:EstimateMicro[];estimate:boolean;consume:boolean};
 type Preview={nutrients:Nutrients;comparableNutrients:Nutrients;micronutrients:MicronutrientTotal[]};
 type Shortage={name:string;unit:string;quantity:string};
 let {date,meal,mealLabel=mealLabels[meal],foods,catalogueLoading,onfood,onback,onsaved,ontext,initialPhoto,description=$bindable(''),saving=$bindable(false)}:{
   date:string;meal:string;mealLabel?:string;foods:Food[];catalogueLoading:boolean;onfood:(food:Food)=>void;onback:()=>void;onsaved:()=>void;ontext:()=>void;initialPhoto?:File;description?:string;saving?:boolean;
 }=$props();
 let jpeg=$state<Blob|null>(null), preview=$state(''), consent=$state(false);
 let preparing=$state(false), analyzing=$state(false), error=$state(''), question=$state<string|null>(null);
 let reviewed=$state(false), items=$state<Row[]>([]), addingFood=$state<number|null>(null), savingFood=$state(false);
 let shortages=$state<Shortage[]>([]), shortageFor=$state('');
 let analysisKey='', analysis:AbortController|undefined, selection=0, nextId=0, destroyed=false;
 let previewResult=$state<{key:string;rows:Record<number,Preview>}|null>(null);
 let previewError=$state(''), previewRetry=$state(0);
 onMount(()=>{
   if(initialPhoto){void selectPhoto(initialPhoto);return;}
   const draft=readPhotoDraft();
   if(draft?.date===date&&draft.meal===meal&&draft.image&&draft.analysisKey){
     const current=selection;
     void fetch(draft.image).then(response=>response.blob()).then(blob=>{
       if(destroyed||current!==selection||blob.type!=='image/jpeg')return;
       jpeg=blob;
       preview=URL.createObjectURL(blob);
       analysisKey=draft.analysisKey!;
     }).catch(()=>{});
   }
 });
 onDestroy(()=>{
   destroyed=true;
   analysis?.abort();
   if(preview)URL.revokeObjectURL(preview);
 });

 const unitLabel=(unit:string)=>unit==='piece'?'kom':unit;
 const decimal=(value:string)=>/^\d+(?:[.,]\d{1,3})?$/.test(value.trim())?Number(value.replace(',','.')):NaN;
 const validQuantity=(value:string)=>decimal(value)>0&&decimal(value)<1e9;
 function declarationLabel(food:Food){
   const basis=food.nutritionData?.basis==='100ml'?'100 ml':'100 g';
   const state=foodStateLabels[food.state]??'stanje nepoznato';
   const energy=food.nutrients.kcal==null?'energija nepoznata':`${fmt(food.nutrients.kcal)} kcal / ${basis}`;
   return `${state} · ${energy}`;
 }
 function clearPhoto(){
   if(preview)URL.revokeObjectURL(preview);
   jpeg=null;
   preview='';
   consent=false;
 }
 const estimateText=(value:number|null|undefined)=>value==null?'':String(Number(value.toFixed(3)));
 function addRow(item:Suggestion={name:'',grams:null,kcal:null}){
   const estimates = {kcal:estimateText(item.kcal),protein:estimateText(item.protein),
     carbs:estimateText(item.carbs),fat:estimateText(item.fat),fiber:estimateText(item.fiber)};
   const references:Row['references']={};
   if(item.grams!=null){
     for(const key of ['kcal', ...macroKeys] as const){
       if(estimates[key]!=='')references[key]={grams:item.grams,value:Number(estimates[key])};
     }
   }
   const micros=(item.micronutrients??[]).map(micro=>({...micro,value:estimateText(micro.value),
     reference:item.grams==null?null:{grams:item.grams,value:Number(estimateText(micro.value))}}));
   const food=exactPhotoFood(foods,item.name);
   items=[...items,{id:++nextId,name:item.name,query:item.name,food,grams:item.grams,aiKcal:item.kcal,
     amount:item.grams?.toString()??'',estimates,references,micros,estimate:false,consume:false}];
 }
 async function selectPhoto(file:File){
   if(saving)return;
   const current=++selection;
   analysis?.abort();
   analyzing=false;
   preparing=false;
   error='';
   // An explicit replacement supersedes the old attachment even if decoding fails.
   // Cancelling the native picker never calls selectPhoto.
   clearPhoto();
   analysisKey='';
   const previousDraft=readPhotoDraft();
   if(previousDraft?.date===date&&previousDraft.meal===meal&&previousDraft.image){
     savePhotoDraft({...previousDraft,image:undefined,analysisKey:undefined});
   }
   if(file.size>20*1024*1024){error='Odaberi sliku manju od 20 MB.';return;}
   preparing=true;
   try{
     const blob=await prepareMealImage(file);
     if(destroyed||current!==selection)return;
     reviewed=false;
     items=[];
     question=null;
     shortages=[];
     shortageFor='';
     jpeg=blob;
     preview=URL.createObjectURL(blob);
     analysisKey=crypto.randomUUID();
     const image=await photoDataUrl(blob).catch(()=>null);
     const draft=readPhotoDraft();
     if(image&&!destroyed&&current===selection&&draft?.date===date&&draft.meal===meal)
       savePhotoDraft({...draft,image,analysisKey});
   }catch{
     if(!destroyed&&current===selection)error='Sliku nije moguće učitati. Odaberi drugu fotografiju u JPEG ili PNG formatu.';
   }finally{
     if(!destroyed&&current===selection)preparing=false;
   }
 }

 async function analyze(){
   if(catalogueLoading||!jpeg||!consent||analyzing||preparing)return;
   analyzing=true;
   error='';
   const controller=new AbortController();
   analysis=controller;
   try{
     const image=(await photoDataUrl(jpeg)).split(',',2)[1];
     const response=await requestJson<{ok:true;data:Draft}>('/api/nutrition/ai/meal',{
       method:'POST',body:JSON.stringify({image,text:description.trim(),photoConsent:true}),signal:controller.signal,
       headers:{'Content-Type':'application/json','Idempotency-Key':analysisKey},
     });
     if(controller.signal.aborted||destroyed)return;
     items=[];
     for(const item of response.data.items)addRow(item);
     question=response.data.question;
     reviewed=true;
     clearPhoto();
   }catch(e){
     if(!controller.signal.aborted&&!destroyed){
       const detail=e instanceof Error?e.message:String(e);
       error=detail+' Fotografija je još odabrana. Možeš pokušati ponovno ili nastaviti ručno.';
     }
   }finally{
     if(analysis===controller)analyzing=false;
   }
 }

 function chooseFood(item:Row,food:Food){
   item.food=food;
   item.estimate=false;
   item.amount=food.unit==='g' ? item.grams?.toString()??'' : '';
   item.consume=false;
 }
 function estimateReference(amount:string,value:string):Reference|null {
   return validQuantity(amount)&&decimal(value)>=0?{grams:decimal(amount),value:decimal(value)}:null;
 }
 function setEstimateValue(item:Row,key:EstimateKey,value:string) {
   item.estimates[key]=value;
   item.references[key]=estimateReference(item.amount,value)??undefined;
 }
 function scaleEstimate(amount:string,reference:Reference) {
   return validQuantity(amount)?estimateText(reference.value*decimal(amount)/reference.grams):'';
 }
 function setEstimateAmount(item:Row,value:string){
   item.amount=value;
   for(const key of ['kcal', ...macroKeys] as const){
     const reference=item.references[key];
     if(reference)item.estimates[key]=scaleEstimate(value,reference);
     else item.references[key]=estimateReference(value,item.estimates[key])??undefined;
   }
   for(const micro of item.micros){
     if(micro.reference)micro.value=scaleEstimate(value,micro.reference);
     else micro.reference=estimateReference(value,micro.value);
   }
 }
 const previewInputs=$derived(items.flatMap(item=>item.food&&validQuantity(item.amount)
   ?[{id:item.id,kind:'food',foodId:item.food.id,unit:item.food.unit,quantity:String(decimal(item.amount)),
      expectedVersion:item.food.version}]:[]));
 const previewKey=$derived(JSON.stringify(previewInputs));
 $effect(()=>{
   const selected=previewInputs;
   void previewRetry;
   const key=previewKey;
   previewError='';
   if(!selected.length)return;
   const controller=new AbortController();
   const timer=setTimeout(async()=>{
     try{
       const result=await requestJson<{data:Preview[]}>('/api/nutrition/diary/photo-preview',{
         method:'POST',headers:{'Content-Type':'application/json'},signal:controller.signal,
         body:JSON.stringify(selected.map(({id,...entry})=>entry)),
       });
       if(!controller.signal.aborted)previewResult={key,rows:Object.fromEntries(selected.map(({id},index)=>[id,result.data[index]]))};
     }catch(error){
       if(!controller.signal.aborted)previewError=error instanceof Error?error.message:String(error);
     }
   },180);
   return ()=>{clearTimeout(timer);controller.abort();};
 });
 const currentPreview=$derived(previewResult?.key===previewKey?previewResult.rows:{});
 const previewReady=$derived(!previewInputs.length||previewResult?.key===previewKey);
 const energyValues=$derived(items.map(item=>item.food
   ?currentPreview[item.id]?.nutrients.kcal??null
   :item.estimate&&Number.isFinite(decimal(item.estimates.kcal))?decimal(item.estimates.kcal):null));
 function selectCreatedFood(food:Food){
   const target=items.find(item=>item.id===addingFood);
   onfood(food);
   if(target)chooseFood(target,food);
   addingFood=null;
 }
 const entries=$derived(items.map(item=>item.food?
   {kind:'food',foodId:item.food.id,unit:item.food.unit,quantity:item.amount.trim(),expectedVersion:item.food.version,consumeInventory:item.consume}:
   {kind:'estimate',name:item.name.trim(),quantity:item.amount.trim(),kcal:item.estimates.kcal.trim(),
     ...Object.fromEntries(macroKeys.map(key=>[key,item.estimates[key].trim()||null])),
     micronutrients:item.micros.filter(micro=>micro.value.trim()).map(({name,unit,value})=>({name,unit,value:value.trim()}))}));
 const fingerprint=$derived(JSON.stringify({date,meal,entries}));
 const confirmShortage=$derived(fingerprint===shortageFor);
 const valid=$derived(items.length>0&&items.every(item=>validQuantity(item.amount)&&
   (item.food||item.estimate&&item.name.trim()&&decimal(item.estimates.kcal)>=0&&decimal(item.estimates.kcal)<=10000&&
     macroKeys.every(key=>!item.estimates[key].trim()||decimal(item.estimates[key])<=Math.min(decimal(item.amount),5000))&&
     item.micros.every(micro=>!micro.value.trim()||decimal(micro.value)<=Math.min(100000,
       decimal(item.amount)*(micro.unit==='mg'?1000:1000000))))));

 async function save(){
   if(!valid||!previewReady||saving)return;
   saving=true;
   error='';
   const sent=fingerprint;
   try{
     await nutritionApi('/diary/photo-entries','POST',{date,meal,entries,allowShortage:confirmShortage});
     if(!destroyed)onsaved();
   }catch(e){
     if(destroyed)return;
     const details=e instanceof DashboardApiError?e.details as {code?:string;shortages?:Shortage[]}|undefined:undefined;
     if(details?.code==='diary_stock_shortage'&&details.shortages){
       shortages=details.shortages;
       shortageFor=sent;
     }else error=e instanceof Error?e.message:String(e);
   }finally{saving=false}
 }
</script>

<div class="nutrition-form">
 <p class="quiet">{mealLabel} · {date}</p>
 {#if addingFood!==null}
   <CatalogEditor mode="food" {foods} showLookup initialName={items.find(item=>item.id===addingFood)?.query??''}
     bind:saving={savingFood} onexisting={selectCreatedFood} savedLabel="Spremi i odaberi"
     onchange={async food=>{if(food)selectCreatedFood(food)}}/>
   <button class="btn" type="button" disabled={savingFood} onclick={()=>addingFood=null}>Natrag na procjenu</button>
 {:else if !reviewed}
   <label>Opis obroka (opcionalno)
     <textarea bind:value={description} maxlength="1500" rows="2" readonly={analyzing}
       oninput={event=>{
         analysisKey=crypto.randomUUID();
         const draft=readPhotoDraft();
         if(draft?.date===date&&draft.meal===meal)savePhotoDraft({...draft,description:event.currentTarget.value,analysisKey});
       }}></textarea></label>
   <button type="button" class="btn" disabled={analyzing||preparing} onclick={ontext}>Uredi ili diktiraj opis</button>
   <PhotoSourceActions label="Odaberi fotografiju" disabled={analyzing||preparing} onpick={selectPhoto}/>
   {#if preparing}<p role="status">Pripremam fotografiju…</p>{/if}
   {#if jpeg}
     <img src={preview} alt="Fotografija obroka za pregled prije slanja" />
     <p class="quiet">OpenAI-ju se šalju umanjena fotografija, upute za analizu i opis ako si ga upisao. Obrada troši jedan poziv i rezervira 4.000 tokena iz dnevnog AI budžeta.</p>
     <a class="quiet" href="https://developers.openai.com/api/docs/guides/your-data" target="_blank" rel="noreferrer">Kako OpenAI obrađuje podatke</a>
     <label class="nutrition-check"><input type="checkbox" bind:checked={consent} disabled={analyzing}/>Potvrđujem slanje fotografije OpenAI-ju</label>
     <div class="nutrition-actions">
       <button class="btn nutrition-primary" type="button" disabled={catalogueLoading||!consent||analyzing||preparing} onclick={analyze}>{analyzing?'Analiziram…':error?'Ponovno dohvati rezultat':'Analiziraj fotografiju'}</button>
       {#if error&&!analyzing}<button class="btn" type="button" onclick={()=>{
         analysisKey=crypto.randomUUID();consent=false;error='';
         const draft=readPhotoDraft();
         if(draft?.date===date&&draft.meal===meal)savePhotoDraft({...draft,analysisKey});
       }}>Pripremi novi AI poziv</button>{/if}
     </div>
   {/if}
 {:else}
   <p class="quiet">AI procjena temelji se na fotografiji obroka i priloženom opisu, ako postoji.</p>
   {#if question}<p class="nutrition-notice">{question} Po potrebi ispravi količinu ili dodaj sastojak.</p>{/if}
   {#each items as item,index (item.id)}
     {@const calculated=currentPreview[item.id]}
     <fieldset disabled={saving}>
       <legend>{item.food?.name||item.name||'Novi sastojak'}</legend>
       {#if item.name && (item.grams!=null || item.aiKcal!=null)}
         <p class="quiet">AI procjena · {item.name} · {fmt(item.grams)} g · {fmt(item.aiKcal)} kcal</p>
       {/if}
       {#if item.food}
         <p class="quiet">{declarationLabel(item.food)}</p>
         <label>Količina · {unitLabel(item.food.unit)}<input inputmode="decimal" bind:value={item.amount}/></label>
         <label class="nutrition-check"><input type="checkbox" bind:checked={item.consume}/>Skini s raspoložive zalihe</label>
         <button class="btn" type="button" onclick={()=>{item.food=undefined;item.amount=item.grams?.toString()??''}}>Promijeni namirnicu</button>
       {:else if item.estimate}
         <label>Naziv procjene<input maxlength="150" bind:value={item.name}/></label>
         <label>Količina · g<input inputmode="decimal" value={item.amount}
           oninput={event=>setEstimateAmount(item,event.currentTarget.value)}/></label>
         <label>Procjena energije za ovu količinu · kcal<input inputmode="decimal" value={item.estimates.kcal}
           oninput={event=>setEstimateValue(item,'kcal',event.currentTarget.value)}/></label>
         <p class="quiet">Procijenjeni nutrijenti za ovu količinu. Prazno polje znači da podatak nedostaje.</p>
         {#each macroKeys as key (key)}
           <label>{macroLabels[key]} · g<input inputmode="decimal" value={item.estimates[key]}
             oninput={event=>setEstimateValue(item,key,event.currentTarget.value)}/></label>
         {/each}
         <details>
           <summary>Procijenjeni vitamini i minerali</summary>
           {#each item.micros as micro}
             <label>{micro.name} · {micro.unit==='ug'?'µg':micro.unit}<input inputmode="decimal" bind:value={micro.value}
               oninput={event=>micro.reference=estimateReference(item.amount,event.currentTarget.value)}/></label>
           {:else}<p class="quiet">Nema procjene vitamina i minerala.</p>{/each}
         </details>
         <button class="btn" type="button" onclick={()=>item.estimate=false}>Pronađi deklaraciju</button>
       {:else}
         {@const matches=item.query.trim()?matchingFoods(foods,item.query).slice(0,5):[]}
         <label>Pronađi namirnicu<input type="search" bind:value={item.query} maxlength="150"/></label>
         {#if item.grams!=null}<p class="quiet">Sa slike procijenjeno {fmt(item.grams)} g</p>{/if}
         {#if matches.length}
           <ul class="meal-search-results" aria-label="Pronađene namirnice za sastojak">
             {#each matches as food (food.id)}
               <li><button type="button" class="btn photo-food-result" onclick={()=>chooseFood(item,food)}>
                 <span>{food.name}</span><small>{declarationLabel(food)} · unos u {unitLabel(food.unit)}</small>
               </button></li>
             {/each}
           </ul>
         {:else if item.query.trim()}
           {@const shorter=shorterPhotoFoodQuery(foods,item.query)}
           <p class="quiet" role="status">Nema podudaranja u katalogu.{#if !shorter} Pokušaj s kraćim nazivom.{/if}</p>
           {#if shorter}
             <button type="button" class="btn" onclick={event=>{
               item.query=shorter;
               event.currentTarget.closest('fieldset')?.querySelector<HTMLInputElement>('input[type="search"]')?.focus();
             }}>Pretraži kraći upit: {shorter}</button>
           {/if}
         {/if}
         <div class="nutrition-actions">
           <button class="btn" type="button" onclick={()=>addingFood=item.id}>Nova namirnica ili USDA</button>
           <button class="btn" type="button" onclick={()=>{item.estimate=true;setEstimateAmount(item,item.amount)}}>Zabilježi kao procjenu</button>
         </div>
       {/if}
       {#if calculated}
         <p>Prema deklaraciji · {fmt(calculated.nutrients.kcal)} kcal</p>
         <p class="quiet">
           {#each Object.entries(macroLabels) as [key,label],i}
             {i?' · ':''}{label} {#if key==='fiber'}{fiberText(calculated.nutrients.fiber)}{:else}{fmt(calculated.comparableNutrients[key as MacroKey]??calculated.nutrients[key as MacroKey])} g{/if}
           {/each}
         </p>
         <details>
           <summary>Vitamini i minerali</summary>
           {#if calculated.micronutrients.length}
             <ul>
               {#each calculated.micronutrients as micro (micro.key)}
                 <li>{micro.name} · {fmtMicronutrient(micro.value)} {micro.unit==='ug'?'µg':micro.unit}{micro.estimated?' · procjena':''}</li>
               {/each}
             </ul>
           {:else}<p class="quiet">Deklaracija nema podatke o mikronutrijentima.</p>{/if}
         </details>
       {:else if item.estimate}
         <p class="quiet">Procjena energije · {fmt(energyValues[index])} kcal</p>
       {:else if item.food && validQuantity(item.amount) && !previewError}
         <p class="quiet" role="status">Izračunavam nutritivne vrijednosti…</p>
       {/if}
       <button class="btn" type="button" aria-label={'Ukloni stavku '+(index+1)} onclick={()=>items=items.filter(row=>row.id!==item.id)}>Ukloni stavku</button>
     </fieldset>
   {/each}
   <div class="nutrition-actions">
     <button class="btn" type="button" disabled={saving||items.length>=20} onclick={()=>addRow()}>Dodaj sastojak</button>
   </div>
   {#if items.length&&!valid}<p class="quiet">Provjeri količine i za svaki sastojak potvrdi deklaraciju ili procjenu energije.</p>{/if}
   {#if confirmShortage}
     <div class="nutrition-notice" role="alert">
       <strong>Zalihe su preniske.</strong>
       <ul>{#each shortages as item}<li>{item.name} · nedostaje {fmt(item.quantity,3)} {unitLabel(item.unit)}</li>{/each}</ul>
     </div>
   {/if}
   {#if previewError}
     <p class="quiet" role="status">Nutritivni pregled nije dostupan. {previewError}</p>
     <button class="btn" type="button" onclick={()=>previewRetry++}>Ponovi nutritivni pregled</button>
   {/if}
   {#if energyValues.some(value=>value!==null)}
     <p><strong>{energyValues.some(value=>value===null)?'Energija poznatih stavki':'Ukupna energija obroka'} ·
       {fmt(energyValues.reduce<number>((sum,value)=>sum+Number(value??0),0))} kcal</strong></p>
   {/if}
   <button class="btn nutrition-primary" type="button" disabled={!valid||!previewReady||saving} onclick={save}>{confirmShortage?'Spremi unatoč manjku':'Spremi obrok'}</button>
 {/if}
 {#if error}<p class="error" role="alert">{error}</p>{/if}
 <button class="btn" type="button" disabled={saving||savingFood} onclick={onback}>Natrag na ručni unos</button>
</div>

<style>
 img{display:block;max-width:100%;max-height:16rem;object-fit:contain;border-radius:var(--nutrition-radius-control,10px)}
 fieldset{display:grid;gap:.5rem;border:1px solid var(--line);border-radius:var(--nutrition-radius-control,10px);min-width:0;margin:0}
 legend{max-width:100%;overflow-wrap:anywhere;font-weight:650}
 .meal-search-results .photo-food-result{display:grid;gap:.2rem;justify-content:stretch}
 .photo-food-result small{overflow-wrap:anywhere}
</style>
