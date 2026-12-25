<script lang="ts">
 import RecipeProgress from './RecipeProgress.svelte';
 import {onDestroy,onMount} from 'svelte';
 import {nutritionApi,type Food,type BarcodeProduct} from '../lib/nutritionApi';
 import {matchingFoods} from '../lib/foodSearch';
 import {DashboardApiError} from '../lib/api';

 let {foods,onchoose,oncreate,onback,oncode,backLabel='Natrag na obrok'}:{foods:Food[];onchoose:(food:Food)=>void;
   oncreate:(code:string,product:BarcodeProduct|null,scanLabel?:boolean)=>void;onback:()=>void;oncode?:(code:string)=>void;backLabel?:string}=$props();
 let code=$state(''), error=$state(''), cameraError=$state(''), busy=$state(false), scanning=$state(false);
 let lookedUp=$state(''), product=$state<BarcodeProduct|null>(null), localQuery=$state(''), linking=$state(false);
 let input:HTMLInputElement, video:HTMLVideoElement;
 let stream:MediaStream|undefined, stopReader:(()=>void)|undefined, cameraAttempt=0;
 let lookupRequest:AbortController|undefined, destroyed=false;
 const matches=$derived(localQuery.trim()?matchingFoods(foods,localQuery,null).slice(0,6):[]);

 onMount(()=>input.focus());
 onDestroy(()=>{destroyed=true;lookupRequest?.abort();stopCamera()});

 function stopCamera(){
   cameraAttempt++;
   scanning=false;
   stopReader?.();
   stopReader=undefined;
   stream?.getTracks().forEach(track=>track.stop());
   stream=undefined;
   if(video)video.srcObject=null;
 }

 async function startCamera(){
   cameraError='';
   if(!navigator.mediaDevices?.getUserMedia){
     cameraError='Kamera nije dostupna na ovoj adresi. Upiši znamenke ispod barkoda.';
     return;
   }
   const attempt=++cameraAttempt;
   scanning=true;
   try{
     const media=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
     if(attempt!==cameraAttempt){media.getTracks().forEach(track=>track.stop());return}
     stream=media;
     // Request permission during the user's gesture. A refused camera needs no decoder.
     // Keep the stream owned by stopCamera while the optional module is loading.
     const {BrowserMultiFormatOneDReader,BarcodeFormat}=await import('@zxing/browser');
     if(attempt!==cameraAttempt)return;
     const reader=new BrowserMultiFormatOneDReader();
     const formats=[BarcodeFormat.EAN_8,BarcodeFormat.EAN_13,BarcodeFormat.UPC_A];
     const controls=await reader.decodeFromStream(media,video,result=>{
       if(attempt!==cameraAttempt||!result||!formats.includes(result.getBarcodeFormat()))return;
       code=result.getText();
       void search();
     });
     if(attempt!==cameraAttempt){controls.stop();return}
     stopReader=()=>controls.stop();
   }catch{
     if(attempt!==cameraAttempt)return;
     stopCamera();
     cameraError='Kameru nije moguće pokrenuti. Provjeri dozvolu ili upiši kod ručno.';
   }
 }

 function resetLookup(){
   lookupRequest?.abort();
   lookupRequest=undefined;
   busy=false;
   product=null;
   lookedUp='';
   localQuery='';
   error='';
 }

 async function search(event?:SubmitEvent){
   event?.preventDefault();
   if(busy)return;
   stopCamera();
   resetLookup();
   const query=code.trim();
   if(!/^(?:[0-9]{8}|[0-9]{12,14})$/.test(query)){
     error='Upiši 8, 12, 13 ili 14 znamenki barkoda.';
     input.focus();
     return;
   }
   if(oncode){oncode(query);return}
   const request=new AbortController();
   lookupRequest=request;
   busy=true;
   try{
     const result=await nutritionApi<{food:Food|null;product:BarcodeProduct|null}>(`/barcodes/${query}`,'GET',undefined,request.signal);
     if(request.signal.aborted)return;
     if(result.food){onchoose(result.food);return}
     product=result.product;
     lookedUp=query;
   }catch(e){
     if(!request.signal.aborted){
       error=e instanceof Error?e.message:String(e);
       if(e instanceof DashboardApiError && (e.status===429||e.status===503))lookedUp=query;
     }
   }finally{if(lookupRequest===request)busy=false}
 }

 async function link(food:Food){
   if(busy)return;
   busy=true;
   linking=true;
   error='';
   try{
     const linked=await nutritionApi<Food>(`/barcodes/${lookedUp}`,'POST',{foodId:food.id});
     if(!destroyed)onchoose(linked);
   }catch(e){
     if(!destroyed)error=e instanceof Error?e.message:String(e);
   }finally{busy=false;linking=false}
 }
</script>

<div class="nutrition-form">
 <div class="nutrition-actions">
   {#if scanning}
     <button type="button" class="btn" onclick={stopCamera}>Zaustavi kameru</button>
   {:else}
     <button type="button" class="btn" disabled={busy} onclick={startCamera}>Pokreni kameru</button>
   {/if}
   <button type="button" class="btn" disabled={linking} onclick={onback}>{backLabel}</button>
 </div>
 <video bind:this={video} hidden={!scanning} playsinline muted aria-label="Prikaz kamere za barkod"></video>
 {#if cameraError}<p role="status">{cameraError}</p>{/if}
 <form class="nutrition-form" onsubmit={search}>
   <label>Znamenke barkoda<input bind:this={input} bind:value={code} oninput={()=>{stopCamera();resetLookup()}} disabled={linking} inputmode="numeric" maxlength="14" required /></label>
   <div class="nutrition-actions">
     <button class="btn nutrition-primary" disabled={busy}>Pronađi proizvod</button>
   </div>
 </form>
 {#if busy}<RecipeProgress status={linking?'Povezujem barkod s namirnicom…':'Tražim proizvod prema barkodu…'}/>{/if}
 {#if error}<p class="error" role="alert">{error}</p>{/if}
 {#if lookedUp}
   {#if product}
     <p><strong>{product.name||'Proizvod bez naziva'}</strong>{product.brand?' · '+product.brand:''}</p>
     <p class="quiet">{product.code} · <a href={`https://world.openfoodfacts.org/product/${product.code}`} target="_blank" rel="noreferrer">Open Food Facts</a> · <a href="https://world.openfoodfacts.org/terms-of-use" target="_blank" rel="noreferrer">ODbL</a></p>
     <button type="button" class="btn nutrition-primary" disabled={busy} onclick={()=>oncreate(lookedUp,product)}>Pregledaj deklaraciju</button>
   {:else}
     {#if !error}<p role="status">Proizvod nije pronađen za ovaj barkod.</p>{/if}
     <button type="button" class="btn nutrition-primary" disabled={busy} onclick={()=>oncreate(lookedUp,null,true)}>Skeniraj nutritivnu deklaraciju</button>
     <button type="button" class="btn" disabled={busy} onclick={()=>oncreate(lookedUp,null)}>Unesi deklaraciju ručno</button>
   {/if}
   {#if foods.length}
     <label>Poveži s mojom namirnicom<input type="search" bind:value={localQuery} disabled={busy}/></label>
     {#if matches.length}
       <ul class="meal-search-results" aria-label="Namirnice za povezivanje">
         {#each matches as food (food.id)}
           <li><button type="button" class="btn" disabled={busy} onclick={()=>link(food)}>
             Poveži {food.name} · {food.unit==='piece'?'kom':food.unit}
           </button></li>
         {/each}
       </ul>
     {:else if localQuery.trim()}<p class="quiet">Nema podudaranja u katalogu.</p>{/if}
   {/if}
 {/if}
</div>

<style>
 video { width:100%; max-height:240px; object-fit:cover; border-radius:var(--nutrition-radius-control,10px); }
</style>
