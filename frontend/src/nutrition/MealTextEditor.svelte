<script lang="ts">
 import PhotoSourceActions from "./PhotoSourceActions.svelte";
 import {onDestroy,onMount} from 'svelte';
 import {foodNutritionFactor,foodStateLabels,matchingFoods,shorterPhotoFoodQuery} from '../lib/foodSearch';
 import {fmt,fmtMicronutrient,nutritionApi,type Food,type UsdaDraft,type UsdaHit} from '../lib/nutritionApi';
 import RecipeProgress from './RecipeProgress.svelte';
 import FoodSearchResults from './FoodSearchResults.svelte';

 type Item={name:string;searchName:string;grams:number|null;note:string|null};
 type Row=Item&{id:number;query:string;amount:string;hits:UsdaHit[];sourceId:string;draft:UsdaDraft|null;local:Food|null;checked:boolean;status:string;error:string};
 type SpeechResult={isFinal:boolean;0:{transcript:string}};
 type Recognition={
   lang:string;interimResults:boolean;continuous:boolean;
   onresult:((event:{resultIndex:number;results:ArrayLike<SpeechResult>})=>void)|null;
   onerror:((event:{error:string})=>void)|null;
   onend:(()=>void)|null;
   start:()=>void;stop:()=>void;abort:()=>void;
 };
 type SpeechWindow=Window&{SpeechRecognition?:new()=>Recognition;webkitSpeechRecognition?:new()=>Recognition};

 let photoActions=$state(false);
 let {date,meal,mealLabel,foods,catalogueLoading,catalogueFailed,onback,onsaved,onphoto,onresumephoto,description=$bindable(''),saving=$bindable(false)}:{
   date:string;meal:string;mealLabel:string;foods:Food[];catalogueLoading:boolean;catalogueFailed:boolean;onback:()=>void;onsaved:()=>void;onphoto:(file:File)=>void;onresumephoto?:()=>void;description?:string;saving?:boolean;
 }=$props();
 let interim=$state(''),listening=$state(false),speechAvailable=$state(false);
 let rows=$state<Row[]>([]),processing=$state(''),error=$state(''),speechError=$state('');
 let textArea=$state<HTMLTextAreaElement>();
 let recognition:Recognition|undefined;
 let analysis:AbortController|undefined;
 let destroyed=false;
 const requests=new Map<number,AbortController>();
 const normal=(text:string)=>text.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim().split(/\s+/).sort().join(' ');
 const grams=(text:string)=>/^\d+(?:[.,]\d{1,3})?$/.test(text.trim())?Number(text.replace(',','.')):NaN;
 const validAmount=(text:string)=>grams(text)>0&&grams(text)<=10000;
 const selected=$derived(rows.filter(row=>row.checked));
 const valid=$derived(selected.length>0&&selected.every(row=>(row.local||row.draft&&row.sourceId)&&validAmount(row.amount)&&!row.status));
 const labels={kcal:'Energija',protein:'Proteini',carbs:'Ugljikohidrati',fat:'Masti',fiber:'Vlakna',
   sugars:'Ukupni šećeri',addedSugars:'Dodani šećeri',saturatedFat:'Zasićene masti'};
 const speechConstructor=()=>{const browser=window as SpeechWindow;return browser.SpeechRecognition??browser.webkitSpeechRecognition};
 onMount(()=>{speechAvailable=Boolean(speechConstructor());textArea?.focus({preventScroll:true})});
 onDestroy(()=>{
   destroyed=true;
   if(recognition){recognition.onend=null;recognition.abort()}
   analysis?.abort();
   requests.forEach(request=>request.abort());
 });
 const append=(base:string,extra:string)=>[base.trim(),extra.trim()].filter(Boolean).join(' ').slice(0,1500);
 function microphone(){
   if(listening){recognition?.stop();return}
   const Speech=speechConstructor();
   if(!Speech)return;
   speechError='';
   const instance=new Speech();
   recognition=instance;
   const base=description;
   instance.lang='hr-HR';
   instance.continuous=true;
   instance.interimResults=true;
   instance.onresult=event=>{
     if(destroyed||recognition!==instance)return;
     const results=Array.from(event.results);
     description=append(base,results.filter(item=>item.isFinal).map(item=>item[0].transcript).join(' '));
     interim=results.filter(item=>!item.isFinal).map(item=>item[0].transcript).join(' ');
   };
   instance.onerror=event=>{
     if(destroyed||recognition!==instance)return;
     if(event.error!=='aborted')speechError='Diktiranje trenutno nije dostupno. Upiši opis ili koristi mikrofon na tipkovnici.';
   };
   instance.onend=()=>{
     if(destroyed||recognition!==instance)return;
     if(!speechError&&interim)description=append(description,interim);
     interim='';
     listening=false;
     recognition=undefined;
   };
   try{instance.start();listening=true}
   catch{recognition=undefined;speechError='Mikrofon nije dostupan. Možeš upisati opis obroka.'}
 }
 function reset(){
   requests.forEach(request=>request.abort());
   requests.clear();
   rows=[];
   error='';
 }
 function localMatches(row:Row){
   const full=[...matchingFoods(foods,row.name),...matchingFoods(foods,row.searchName)];
   const shorter=full.length?undefined:shorterPhotoFoodQuery(foods,row.name);
   const matches=shorter?matchingFoods(foods,shorter):full;
   return [...new Map(matches.map(food=>[food.id,food])).values()].slice(0,5);
 }
 const unitLabel=(unit:string)=>unit==='piece'?'kom':unit;
 function selectLocal(row:Row,food:Food){
   requests.get(row.id)?.abort();
   const previous=row.local;
   const currentUnit=previous?.unit??'g';
   const conversion=food.unit==='g'?1:Number(food.gramsPerUnit);
   // Pieces (and grams per millilitre) belong to the declaration, not just its unit label.
   const basisChanged=previous && food.unit!=='g' &&
     (conversion!==Number(previous.gramsPerUnit) || (food.unit==='piece' && previous.id!==food.id && !conversion));
   if(food.unit!==currentUnit||basisChanged){
     row.amount=row.grams!=null&&conversion>0?String(Number((row.grams/conversion).toFixed(3))):'';
   }
   row.local=food;
   row.draft=null;
   row.sourceId='';
   row.checked=false;
   row.status='';
   row.error='';
 }
 function startLookup(row:Row,status:string){
   requests.get(row.id)?.abort();
   const controller=new AbortController();
   requests.set(row.id,controller);
   row.status=status;
   row.error='';
   row.checked=false;
   row.draft=null;
   row.sourceId='';
   if(row.local?.unit&&row.local.unit!=='g')row.amount=row.grams?.toString()??'';
   row.local=null;
   return controller;
 }
 async function loadDeclaration(row:Row,sourceId:string,controller:AbortController){
   row.status='Učitavam USDA deklaraciju…';
   const draft=await nutritionApi<UsdaDraft>(`/food-imports/${encodeURIComponent(sourceId)}/preview`,'GET',undefined,controller.signal);
   if(controller.signal.aborted)return;
   if(draft.nutrients.kcal==null)throw new Error('Ova deklaracija nema kalorije. Odaberi drugi USDA zapis.');
   row.sourceId=sourceId;
   row.draft=draft;
 }
 async function search(row:Row){
   const controller=startLookup(row,'Pretražujem USDA…');
   row.hits=[];
   try{
     const hits=await nutritionApi<UsdaHit[]>(`/food-search?q=${encodeURIComponent(row.query.trim())}`,'GET',undefined,controller.signal);
     if(controller.signal.aborted)return;
     row.hits=[...new Map(hits.map(hit=>[hit.sourceId,hit])).values()];
     const exact=row.hits.filter(hit=>normal(hit.name)===normal(row.query)&&!hit.brand&&!hit.gtinUpc&&hit.dataType!=='Branded');
     if(exact.length===1)await loadDeclaration(row,exact[0].sourceId,controller);
     if(!hits.length)row.error='Nema podudaranja. Promijeni USDA upit i pokušaj ponovno.';
   }catch(problem){
     if(!controller.signal.aborted)row.error=problem instanceof Error?problem.message:'USDA deklaracija nije dostupna.';
   }finally{if(!controller.signal.aborted)row.status=''}
 }
 async function select(row:Row,sourceId:string){
   const controller=startLookup(row,sourceId?'Učitavam USDA deklaraciju…':'');
   try{if(sourceId)await loadDeclaration(row,sourceId,controller)}
   catch(problem){if(!controller.signal.aborted)row.error=problem instanceof Error?problem.message:'USDA deklaracija nije dostupna.'}
   finally{if(!controller.signal.aborted)row.status=''}
 }
 async function process(){
   if(catalogueLoading||description.trim().length<2||listening||processing)return;
   reset();
   processing='AI prepoznaje namirnice i količine…';
   const controller=new AbortController();
   analysis=controller;
   try{
     const result=await nutritionApi<{items:Item[]}>('/ai/meal','POST',{text:description.trim()},controller.signal);
     if(controller.signal.aborted)return;
     rows=result.items.map((item,id)=>({...item,id,query:item.searchName,amount:item.grams?.toString()??'',hits:[],
       sourceId:'',draft:null,local:null,checked:false,status:'',error:''}));
     if(!rows.length){error='U opisu nije prepoznata hrana. Dopuni opis i pokušaj ponovno.';return}
     // A failed catalogue read does not prove that these foods are missing.
     if(catalogueLoading||catalogueFailed)return;
     processing='Tražim USDA deklaracije…';
     const unmatched=rows.filter(row=>!localMatches(row).length);
     for(let offset=0;offset<unmatched.length&&!controller.signal.aborted;offset+=4){
       await Promise.all(unmatched.slice(offset,offset+4).map(search));
     }
   }catch(problem){
     if(!controller.signal.aborted)error=problem instanceof Error?problem.message:'Obrada opisa nije uspjela.';
   }finally{if(!controller.signal.aborted)processing=''}
 }
 async function accept(){
   if(!valid||saving)return;
   saving=true;
   error='';
   try{
     await nutritionApi('/diary/ai-meal-entries','POST',{date,meal,entries:selected.map(row=>row.local
       ?{kind:'food',foodId:row.local.id,expectedVersion:row.local.version,unit:row.local.unit,quantity:String(grams(row.amount))}
       :{sourceId:Number(row.sourceId),quantity:String(grams(row.amount))})});
     if(!destroyed)onsaved();
   }catch(problem){if(!destroyed)error=problem instanceof Error?problem.message:'Obrok nije spremljen.'}
   finally{saving=false}
 }
 function scaled(value:string|number|null,row:Row,format=fmt){
   const factor=row.local?foodNutritionFactor(row.local,row.amount):grams(row.amount)/100;
   return value==null||factor==null||!validAmount(row.amount)?'—':format(Number(value)*factor);
 }
</script>

<div class="nutrition-form">
 <p class="quiet">{mealLabel} · {date}</p>
 {#if !rows.length}
   <label>Što si pojeo ili popio?
     <textarea bind:this={textArea} bind:value={description} rows="4" maxlength="1500" readonly={listening||Boolean(processing)}
       placeholder="Npr. jedna velika banana, jedan Monster i pet medenjaka"></textarea>
   </label>
   {#if speechAvailable}
     <button type="button" class="btn" disabled={Boolean(processing)} aria-pressed={listening} onclick={microphone}>
       {listening?'Završi diktiranje':'Uključi mikrofon'}
     </button>
     {#if listening}<p role="status">{interim||'Slušam…'}</p>{/if}
   {:else}
     <p class="quiet">Upiši opis ili diktiraj mikrofonom na tipkovnici mobitela.</p>
   {/if}
   {#if speechError}<p role="status">{speechError}</p>{/if}
   <button type="button" class="btn" disabled={listening||Boolean(processing)} aria-expanded={photoActions} onclick={()=>photoActions=!photoActions}>Priloži fotografiju</button>
   {#if onresumephoto}<button type="button" class="btn" disabled={listening||Boolean(processing)} onclick={onresumephoto}>Nastavi s priloženom fotografijom</button>{/if}
   {#if photoActions}<PhotoSourceActions label="Odaberi fotografiju" disabled={listening||Boolean(processing)} onpick={onphoto}/>{/if}
   <p class="quiet">Diktiranje koristi govornu uslugu preglednika. „Obradi opis” šalje prikazani tekst OpenAI-ju.</p>
   <button class="btn nutrition-primary" type="button" disabled={catalogueLoading||listening||Boolean(processing)||description.trim().length<2}
     onclick={process}>Obradi opis</button>
 {:else}
   <p class="quiet">AI je predložio namirnice i količine prema tvojem opisu obroka.</p>
   <p>Provjeri deklaraciju i količinu. Označi stavke koje želiš upisati.</p>
   {#each rows as row (row.id)}
     {@const matches=localMatches(row)}
     {@const declaration=row.local??row.draft}
     <fieldset disabled={saving||Boolean(processing)}>
       <legend>{row.name}</legend>
       {#if row.grams!==null}<small class="quiet">AI procjena · {fmt(row.grams)} g</small>{/if}
       {#if row.note}<p class="quiet">{row.note}</p>{/if}
       {#if matches.length}
         <p><strong>Spremljene namirnice</strong></p>
         <ul class="meal-search-results" aria-label="Spremljene namirnice">
           {#each matches as food (food.id)}
             <li><button type="button" class="btn" aria-pressed={row.local?.id===food.id}
               onclick={()=>selectLocal(row,food)}>{food.name}
               <small> · {foodStateLabels[food.state]??food.state} · {unitLabel(food.unit)}</small>
             </button></li>
           {/each}
         </ul>
       {/if}
       <form class="nutrition-actions" onsubmit={event=>{event.preventDefault();void search(row)}}>
         <label>USDA upit<input type="search" bind:value={row.query} minlength="2" maxlength="100" required/></label>
         <button type="submit" class="btn" disabled={Boolean(row.status)}>Pretraži USDA</button>
       </form>
       {#if row.hits.length}
         <section class="nutrition-notice usda-picker" aria-label="Rezultati pretrage">
           <h4 class="result-title">Rezultati pretrage</h4>
           <p>Odaberi zapis za pregled.</p>
           <FoodSearchResults results={row.hits.slice(0,15)} selectedId={row.sourceId} disabled={Boolean(row.status)} onselect={hit=>void select(row,hit.sourceId)}/>
         </section>
       {/if}
       {#if row.status}<RecipeProgress status={row.status}/>{/if}
       {#if row.error}<p role="status">{row.error}</p>{/if}
       <label>Količina · {unitLabel(row.local?.unit??'g')}<input inputmode="decimal" bind:value={row.amount}/></label>
       {#if declaration}
         <p><strong>{scaled(declaration.nutrients.kcal,row)} kcal</strong> · {row.local?row.local.name:'USDA FoodData Central'}</p>
         <details>
           <summary>Nutritivne vrijednosti za ovu količinu</summary>
           <dl>
             {#each Object.entries(declaration.nutrients) as [key,value]}
               {#if value!=null}<div class="nutrition-row"><dt>{labels[key as keyof typeof labels]}</dt><dd>{scaled(value,row)} {key==='kcal'?'kcal':'g'}</dd></div>{/if}
             {/each}
             {#each Object.entries(declaration.micronutrients??{}) as [name,micro]}
               <div class="nutrition-row"><dt>{name}</dt><dd>{scaled(micro.value,row,fmtMicronutrient)} {micro.unit==='ug'?'µg':micro.unit}</dd></div>
             {/each}
           </dl>
         </details>
       {/if}
       <label class="nutrition-check">
         <input type="checkbox" bind:checked={row.checked} disabled={!declaration||Boolean(row.status)}/>
         Uključi {row.name}
       </label>
     </fieldset>
   {/each}
   <div class="nutrition-actions">
     <button type="button" class="btn nutrition-primary" disabled={!valid||saving} onclick={accept}>Prihvati{selected.length?' ('+selected.length+')':''}</button>
     <button type="button" class="btn" disabled={saving||Boolean(processing)} onclick={reset}>Uredi opis</button>
   </div>
 {/if}
 {#if saving||processing}<RecipeProgress status={saving?'Spremam odabrane stavke u dnevnik…':processing}/>{/if}
 {#if error}<p class="error" role="alert">{error}</p>{/if}
 <button type="button" class="btn" disabled={saving} onclick={onback}>Natrag na obrok</button>
</div>

<style>
 fieldset {min-width:0;margin:0;padding:.75rem;border:1px solid var(--line);border-radius:var(--studio-ui-radius-control)}
 fieldset label:not(.nutrition-check) {display:grid;gap:.25rem;margin-block:.5rem}
 fieldset input:not([type=checkbox]) {max-width:100%;min-width:0}
 .result-title {margin:0;font:inherit;font-weight:650}
 textarea {resize:vertical}
 .nutrition-row dd {margin:0;text-align:right}
</style>
