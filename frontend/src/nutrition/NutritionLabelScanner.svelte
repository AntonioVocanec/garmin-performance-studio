<script lang="ts">
 import {onDestroy} from 'svelte';
 import {requestJson} from '../lib/api';
 import {prepareMealImage} from '../lib/mealImage';
 import type {ScannedNutritionLabel} from '../lib/nutritionApi';
 import RecipeProgress from './RecipeProgress.svelte';

 let {onread,onback}:{onread:(label:ScannedNutritionLabel)=>void;onback:()=>void}=$props();
 let image=$state<Blob|null>(null),preview=$state(''),consent=$state(false);
 let preparing=$state(false),loading=$state(false),error=$state('');
 let key='',revision=0,request:AbortController|undefined;
 function clearPreview(){
   if(preview)URL.revokeObjectURL(preview);
   image=null;
   preview='';
   consent=false;
 }
 onDestroy(()=>{revision++;request?.abort();clearPreview()});

 async function choose(event:Event){
   const input=event.currentTarget as HTMLInputElement;
   const file=input.files?.[0];
   input.value='';
   if(!file||loading)return;
   const selection=++revision;
   clearPreview();
   error='';
   preparing=false;
   if(file.size>20*1024*1024){error='Odaberi fotografiju manju od 20 MB.';return}
   preparing=true;
   try{
     const jpeg=await prepareMealImage(file);
     if(selection!==revision)return;
     image=jpeg;
     preview=URL.createObjectURL(jpeg);
     key=crypto.randomUUID();
   }catch{
     if(selection===revision)error='Fotografiju nije moguće pripremiti. Pokušaj s drugom slikom.';
   }finally{
     if(selection===revision)preparing=false;
   }
 }
 async function scan(){
   if(!image||!consent||loading)return;
   loading=true;
   error='';
   const controller=new AbortController();
   request=controller;
   try{
     const response=await requestJson<{ok:true;data:ScannedNutritionLabel}>('/api/nutrition/ai/nutrition-label',{
       method:'POST',body:image,signal:controller.signal,
       headers:{'Content-Type':'image/jpeg','Idempotency-Key':key,'X-Photo-Consent':'1'},
     });
     if(!controller.signal.aborted)onread(response.data);
   }catch(problem){
     if(!controller.signal.aborted)error=problem instanceof Error?problem.message:'Očitavanje deklaracije nije uspjelo.';
   }finally{
     if(!controller.signal.aborted)loading=false;
   }
 }
</script>

<section class="nutrition-form" aria-label="Skeniraj nutritivnu deklaraciju">
 <p>Fotografiraj nutritivnu tablicu izbliza. Obuhvati naslov stupca <strong>100 g</strong> ili <strong>100 ml</strong> i sve redove koje želiš očitati.</p>
 <div class="nutrition-fields">
   <label>Fotografiraj deklaraciju<input type="file" accept="image/*" capture="environment" disabled={loading} onchange={choose}/></label>
   <label>Odaberi fotografiju deklaracije<input type="file" accept="image/*" disabled={loading} onchange={choose}/></label>
 </div>
 {#if preview}
   <img src={preview} alt="Nutritivna deklaracija prije slanja"/>
   <label class="nutrition-check">
     <input type="checkbox" bind:checked={consent} disabled={loading}/>Potvrđujem slanje fotografije deklaracije OpenAI-ju
   </label>
   <button class="btn nutrition-primary" type="button" disabled={!consent||loading} onclick={scan}>Očitaj deklaraciju</button>
 {/if}
 {#if preparing||loading}<RecipeProgress status={preparing?'Pripremam fotografiju…':'Očitavam vrijednosti s deklaracije…'}/>{/if}
 {#if error}<p class="error" role="alert">{error}</p>{/if}
 <button class="btn" type="button" onclick={onback}>Nastavi ručno</button>
</section>
<style>
 img {display:block;max-width:100%;max-height:14rem;object-fit:contain}
</style>
