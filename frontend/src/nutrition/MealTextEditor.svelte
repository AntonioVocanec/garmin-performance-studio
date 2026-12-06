<script lang="ts">
 import {onDestroy,onMount} from 'svelte';
 import {fmt,nutritionApi,type UsdaDraft,type UsdaHit} from '../lib/nutritionApi';
 import RecipeProgress from './RecipeProgress.svelte';

 type Item={name:string;searchName:string;grams:number|null;note:string|null};
 type Row=Item&{id:number;query:string;amount:string;hits:UsdaHit[];sourceId:string;draft:UsdaDraft|null;checked:boolean;status:string;error:string};
 type SpeechResult={isFinal:boolean;0:{transcript:string}};
 type Recognition={
   lang:string;interimResults:boolean;continuous:boolean;
   onresult:((event:{resultIndex:number;results:ArrayLike<SpeechResult>})=>void)|null;
   onerror:((event:{error:string})=>void)|null;
   onend:(()=>void)|null;
   start:()=>void;stop:()=>void;abort:()=>void;
 };
 type SpeechWindow=Window&{SpeechRecognition?:new()=>Recognition;webkitSpeechRecognition?:new()=>Recognition};

 let {date,meal,mealLabel,onback,onsaved,saving=$bindable(false)}:{
   date:string;meal:string;mealLabel:string;onback:()=>void;onsaved:()=>void;saving?:boolean;
 }=$props();
 let description=$state(''),interim=$state(''),listening=$state(false),speechAvailable=$state(false);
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
 const valid=$derived(selected.length>0&&selected.every(row=>row.draft&&row.sourceId&&validAmount(row.amount)&&!row.status));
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
 function startLookup(row:Row,status:string){
   requests.get(row.id)?.abort();
   const controller=new AbortController();
   requests.set(row.id,controller);
   row.status=status;
   row.error='';
   row.checked=false;
   row.draft=null;
   row.sourceId='';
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
     const exact=row.hits.filter(hit=>normal(hit.name)===normal(row.query)&&!hit.brand);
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
   if(description.trim().length<2||listening||processing)return;
   reset();
   processing='AI prepoznaje namirnice i količine…';
   const controller=new AbortController();
   analysis=controller;
   try{
     const result=await nutritionApi<{items:Item[]}>('/ai/meal-text','POST',{text:description.trim()},controller.signal);
     if(controller.signal.aborted)return;
     rows=result.items.map((item,id)=>({...item,id,query:item.searchName,amount:item.grams?.toString()??'',hits:[],
       sourceId:'',draft:null,checked:false,status:'',error:''}));
     if(!rows.length){error='U opisu nije prepoznata hrana. Dopuni opis i pokušaj ponovno.';return}
     processing='Tražim USDA deklaracije…';
     for(let offset=0;offset<rows.length&&!controller.signal.aborted;offset+=4){
       await Promise.all(rows.slice(offset,offset+4).map(search));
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
     await nutritionApi('/diary/ai-meal-entries','POST',{date,meal,entries:selected.map(row=>({
       sourceId:Number(row.sourceId),quantity:String(grams(row.amount)),
     }))});
     if(!destroyed)onsaved();
   }catch(problem){if(!destroyed)error=problem instanceof Error?problem.message:'Obrok nije spremljen.'}
   finally{saving=false}
 }
 function scaled(value:string|number|null,amount:string,digits=1){
   return value==null||!validAmount(amount)?'—':fmt(Number(value)*grams(amount)/100,digits);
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
   <p class="quiet">Diktiranje koristi govornu uslugu preglednika. „Obradi opis” šalje prikazani tekst OpenAI-ju.</p>
   <button class="btn nutrition-primary" type="button" disabled={listening||Boolean(processing)||description.trim().length<2}
     onclick={process}>Obradi opis</button>
 {:else}
   <p>Provjeri USDA deklaraciju i gramažu. Označi stavke koje želiš upisati.</p>
   {#each rows as row (row.id)}
     <fieldset disabled={saving||Boolean(processing)}>
       <legend>{row.name}</legend>
       {#if row.grams!==null}<small class="quiet">AI procjena · {fmt(row.grams)} g</small>{/if}
       {#if row.note}<p class="quiet">{row.note}</p>{/if}
       <form class="nutrition-actions" onsubmit={event=>{event.preventDefault();void search(row)}}>
         <label>USDA upit<input type="search" bind:value={row.query} minlength="2" maxlength="100" required/></label>
         <button type="submit" class="btn" disabled={Boolean(row.status)}>Pretraži USDA</button>
       </form>
       {#if row.hits.length}
         <label>USDA deklaracija
           <select value={row.sourceId} onchange={event=>void select(row,event.currentTarget.value)}>
             <option value="">Odaberi deklaraciju</option>
             {#each row.hits.slice(0,15) as hit (hit.sourceId)}
               <option value={hit.sourceId}>{hit.name}{hit.brand?' · '+hit.brand:''}</option>
             {/each}
           </select>
         </label>
       {/if}
       {#if row.status}<RecipeProgress status={row.status}/>{/if}
       {#if row.error}<p role="status">{row.error}</p>{/if}
       <label>Količina · g<input inputmode="decimal" bind:value={row.amount}/></label>
       {#if row.draft}
         <p><strong>{scaled(row.draft.nutrients.kcal,row.amount,0)} kcal</strong> · USDA FoodData Central</p>
         <details>
           <summary>Nutritivne vrijednosti za ovu količinu</summary>
           <dl>
             {#each Object.entries(row.draft.nutrients) as [key,value]}
               {#if value!=null}<div class="nutrition-row"><dt>{labels[key as keyof typeof labels]}</dt><dd>{scaled(value,row.amount)} {key==='kcal'?'kcal':'g'}</dd></div>{/if}
             {/each}
             {#each Object.entries(row.draft.micronutrients??{}) as [name,micro]}
               <div class="nutrition-row"><dt>{name}</dt><dd>{scaled(micro.value,row.amount,3)} {micro.unit==='ug'?'µg':micro.unit}</dd></div>
             {/each}
           </dl>
         </details>
       {/if}
       <label class="nutrition-check">
         <input type="checkbox" bind:checked={row.checked} disabled={!row.draft||Boolean(row.status)}/>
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
 fieldset {min-width:0;margin:0;padding:.75rem;border:1px solid var(--line);border-radius:.5rem}
 fieldset label:not(.nutrition-check) {display:grid;gap:.25rem;margin-block:.5rem}
 fieldset select,fieldset input:not([type=checkbox]) {max-width:100%;min-width:0}
 textarea {resize:vertical}
 .nutrition-row dd {margin:0;text-align:right}
</style>
