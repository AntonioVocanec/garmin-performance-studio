<script lang="ts">
 import {onDestroy,onMount} from 'svelte';
 import {DashboardApiError,requestJson} from '../lib/api';
 import {foodStateLabels,matchingFoods,shorterPhotoFoodQuery} from '../lib/foodSearch';
 import {fmt,mealLabels,nutritionApi,type Food} from '../lib/nutritionApi';
 import CatalogEditor from './CatalogEditor.svelte';

 type Suggestion={name:string;grams:number|null;kcal:number|null};
 type Draft={items:Suggestion[];question:string|null};
 type EnergyReference={grams:number;kcal:number};
 type Row={id:number;name:string;query:string;food?:Food;grams:number|null;amount:string;kcal:string;
   energyReference:EnergyReference|null;estimate:boolean;consume:boolean};
 type Shortage={name:string;unit:string;quantity:string};
 let {date,meal,foods,onfood,onback,onsaved,saving=$bindable(false)}:{
   date:string;meal:string;foods:Food[];onfood:(food:Food)=>void;onback:()=>void;onsaved:()=>void;saving?:boolean;
 }=$props();
 let jpeg=$state<Blob|null>(null), preview=$state(''), consent=$state(false);
 let preparing=$state(false), analyzing=$state(false), error=$state(''), question=$state<string|null>(null);
 let reviewed=$state(false), items=$state<Row[]>([]), addingFood=$state<number|null>(null), savingFood=$state(false);
 let shortages=$state<Shortage[]>([]), shortageFor=$state('');
 let analysisKey='', analysis:AbortController|undefined, selection=0, nextId=0, destroyed=false;
 let photoPicker=$state<HTMLInputElement>();
 onMount(()=>photoPicker?.focus());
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
   const energy=food.nutrients.kcal==null?'energija nepoznata':`${fmt(food.nutrients.kcal,3)} kcal / ${basis}`;
   return `${state} · ${energy}`;
 }
 function clearPhoto(){
   if(preview)URL.revokeObjectURL(preview);
   jpeg=null;
   preview='';
   consent=false;
 }
 function addRow(item:Suggestion={name:'',grams:null,kcal:null}){
   const energyReference=item.grams!=null&&item.kcal!=null?{grams:item.grams,kcal:item.kcal}:null;
   items=[...items,{id:++nextId,name:item.name,query:item.name,grams:item.grams,
     amount:item.grams?.toString()??'',kcal:item.kcal?.toString()??'',energyReference,estimate:false,consume:false}];
 }
 async function selectPhoto(event:Event){
   const input=event.currentTarget as HTMLInputElement;
   const file=input.files?.[0];
   input.value='';
   if(!file||saving)return;
   const current=++selection;
   analysis?.abort();
   analyzing=false;
   clearPhoto();
   reviewed=false;
   items=[];
   question=null;
   shortages=[];
   shortageFor='';
   error='';
   if(file.size>20*1024*1024){error='Odaberi sliku manju od 20 MB.';return;}
   preparing=true;
   try{
     const image=await createImageBitmap(file);
     const canvas=document.createElement('canvas');
     try{
       const factor=Math.min(1,1024/Math.max(image.width,image.height));
       canvas.width=Math.max(1,Math.round(image.width*factor));
       canvas.height=Math.max(1,Math.round(image.height*factor));
       const context=canvas.getContext('2d');
       if(!context)throw new Error();
       context.fillStyle='white';
       context.fillRect(0,0,canvas.width,canvas.height);
       context.drawImage(image,0,0,canvas.width,canvas.height);
     }finally{image.close()}
     const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/jpeg',0.82));
     if(destroyed||current!==selection)return;
     if(!blob||blob.size>1024*1024)throw new Error();
     jpeg=blob;
     preview=URL.createObjectURL(blob);
     analysisKey=crypto.randomUUID();
   }catch{
     if(!destroyed&&current===selection)error='Sliku nije moguće učitati. Odaberi drugu fotografiju u JPEG ili PNG formatu.';
   }finally{
     if(!destroyed&&current===selection)preparing=false;
   }
 }

 async function analyze(){
   if(!jpeg||!consent||analyzing)return;
   analyzing=true;
   error='';
   const controller=new AbortController();
   analysis=controller;
   try{
     const response=await requestJson<{ok:true;data:Draft}>('/api/nutrition/ai/photo',{
       method:'POST',body:jpeg,signal:controller.signal,
       headers:{'Content-Type':'image/jpeg','Idempotency-Key':analysisKey,'X-Photo-Consent':'1'},
     });
     if(controller.signal.aborted||destroyed)return;
     items=[];
     for(const item of response.data.items)addRow(item);
     question=response.data.question;
     reviewed=true;
     clearPhoto();
   }catch(e){
     if(!controller.signal.aborted&&!destroyed)error=e instanceof Error?e.message:String(e);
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
 function setEstimateEnergy(item:Row,value:string){
   item.kcal=value;
   const kcal=decimal(value);
   item.energyReference=validQuantity(item.amount)&&kcal>=0&&kcal<=10000
     ?{grams:decimal(item.amount),kcal}:null;
 }
 function setEstimateAmount(item:Row,value:string){
   item.amount=value;
   const reference=item.energyReference;
   if(!reference){
     setEstimateEnergy(item,item.kcal);
     return;
   }
   // Scale from the original or last manually confirmed pair, without compounding rounding.
   item.kcal=validQuantity(value)?String(Number((reference.kcal*decimal(value)/reference.grams).toFixed(3))):'';
 }
 function estimateEnergy(item:Row){
   if(item.estimate)return Number.isFinite(decimal(item.kcal))?decimal(item.kcal):null;
   const food=item.food;
   if(!food||!validQuantity(item.amount)||food.nutrients.kcal==null)return null;
   const conversion=food.nutritionData?.basis==='100ml'||food.unit==='g'?1:food.gramsPerUnit;
   return conversion==null?null:Number(food.nutrients.kcal)*decimal(item.amount)*Number(conversion)/100;
 }
 function selectCreatedFood(food:Food){
   const target=items.find(item=>item.id===addingFood);
   onfood(food);
   if(target)chooseFood(target,food);
   addingFood=null;
 }
 const entries=$derived(items.map(item=>item.food?
   {kind:'food',foodId:item.food.id,unit:item.food.unit,quantity:item.amount.trim(),expectedVersion:item.food.version,consumeInventory:item.consume}:
   {kind:'estimate',name:item.name.trim(),quantity:item.amount.trim(),kcal:item.kcal.trim()}));
 const fingerprint=$derived(JSON.stringify({date,meal,entries}));
 const confirmShortage=$derived(fingerprint===shortageFor);
 const valid=$derived(items.length>0&&items.every(item=>validQuantity(item.amount)&&
   (item.food||item.estimate&&item.name.trim()&&decimal(item.kcal)>=0&&decimal(item.kcal)<=10000)));

 async function save(){
   if(!valid||saving)return;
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
 <p class="quiet">{mealLabels[meal]} · {date}</p>
 {#if addingFood!==null}
   <CatalogEditor mode="food" {foods} showLookup initialName={items.find(item=>item.id===addingFood)?.query??''}
     bind:saving={savingFood} onexisting={selectCreatedFood} savedLabel="Spremi i odaberi"
     onchange={async food=>{if(food)selectCreatedFood(food)}}/>
   <button class="btn" type="button" disabled={savingFood} onclick={()=>addingFood=null}>Natrag na procjenu</button>
 {:else if !reviewed}
   <div class="nutrition-fields">
     <label>Snimi fotografiju<input type="file" accept="image/*" capture="environment" onchange={selectPhoto}/></label>
     <label>Odaberi fotografiju<input bind:this={photoPicker} type="file" accept="image/*" onchange={selectPhoto}/></label>
   </div>
   {#if preparing}<p role="status">Pripremam fotografiju…</p>{/if}
   {#if jpeg}
     <img src={preview} alt="Fotografija obroka za pregled prije slanja" />
     <p class="quiet">OpenAI-ju se šalje samo umanjena fotografija i upute za analizu. Obrada troši jedan poziv i rezervira 4.000 tokena iz dnevnog AI budžeta.</p>
     <a class="quiet" href="https://developers.openai.com/api/docs/guides/your-data" target="_blank" rel="noreferrer">Kako OpenAI obrađuje podatke</a>
     <label class="nutrition-check"><input type="checkbox" bind:checked={consent} disabled={analyzing}/>Potvrđujem slanje fotografije OpenAI-ju</label>
     <div class="nutrition-actions">
       <button class="btn nutrition-primary" type="button" disabled={!consent||analyzing} onclick={analyze}>{analyzing?'Analiziram…':error?'Ponovno dohvati rezultat':'Analiziraj fotografiju'}</button>
       {#if error&&!analyzing}<button class="btn" type="button" onclick={()=>{analysisKey=crypto.randomUUID();consent=false;error=''}}>Pripremi novi AI poziv</button>{/if}
     </div>
   {/if}
 {:else}
   {#if question}<p class="nutrition-notice">{question} Po potrebi ispravi količinu ili dodaj sastojak.</p>{/if}
   {#each items as item,index (item.id)}
     <fieldset disabled={saving}>
       <legend>{item.food?.name||item.name||'Novi sastojak'}</legend>
       {#if item.food}
         <p class="quiet">{declarationLabel(item.food)}</p>
         <label>Količina · {unitLabel(item.food.unit)}<input inputmode="decimal" bind:value={item.amount}/></label>
         <label class="nutrition-check"><input type="checkbox" bind:checked={item.consume}/>Skini s raspoložive zalihe</label>
         <button class="btn" type="button" onclick={()=>{item.food=undefined;item.amount=item.grams?.toString()??''}}>Promijeni namirnicu</button>
       {:else if item.estimate}
         <label>Naziv procjene<input maxlength="150" bind:value={item.name}/></label>
         <label>Količina · g<input inputmode="decimal" value={item.amount}
           oninput={event=>setEstimateAmount(item,event.currentTarget.value)}/></label>
         <label>Procjena energije za ovu količinu · kcal<input inputmode="decimal" value={item.kcal}
           oninput={event=>setEstimateEnergy(item,event.currentTarget.value)}/></label>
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
       {#if item.food||item.estimate}<p class="quiet">{item.estimate?'Procjena energije':'Prema deklaraciji'} · {fmt(estimateEnergy(item))} kcal</p>{/if}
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
   <button class="btn nutrition-primary" type="button" disabled={!valid||saving} onclick={save}>{confirmShortage?'Spremi unatoč manjku':'Spremi obrok'}</button>
 {/if}
 {#if error}<p class="error" role="alert">{error}</p>{/if}
 <button class="btn" type="button" disabled={saving||savingFood} onclick={onback}>Natrag na ručni unos</button>
</div>

<style>
 img{display:block;max-width:100%;max-height:16rem;object-fit:contain;border-radius:10px}
 fieldset{display:grid;gap:.5rem;border:1px solid var(--line);border-radius:10px;min-width:0;margin:0}
 legend{max-width:100%;overflow-wrap:anywhere;font-weight:700}
 .meal-search-results .photo-food-result{display:grid;gap:.2rem;justify-content:stretch}
 .photo-food-result small{overflow-wrap:anywhere}
</style>
