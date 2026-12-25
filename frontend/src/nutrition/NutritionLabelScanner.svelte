<script lang="ts">
 import PhotoSourceActions from './PhotoSourceActions.svelte';
 import {onDestroy} from 'svelte';
 import {requestJson} from '../lib/api';
 import {prepareMealImage} from '../lib/mealImage';
 import type {ScannedNutritionLabel} from '../lib/nutritionApi';
 import RecipeProgress from './RecipeProgress.svelte';

 let {onread,onback,expected='',product='',allowProductHint=false}:{onread:(label:ScannedNutritionLabel,jpeg:string)=>void;onback:()=>void;expected?:string;product?:string;allowProductHint?:boolean}=$props();
 let productHint=$state('');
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

 async function choose(file:File){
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
       method:'POST',body:await image.arrayBuffer(),signal:controller.signal,
       headers:{'Content-Type':'image/jpeg','Idempotency-Key':key,'X-Photo-Consent':'1',
         ...(productHint.trim()?{'X-Nutrition-Product-Hint':encodeURIComponent(productHint.trim())}:{})},
     });
     if(controller.signal.aborted)return;
     if(expected && expected!==response.data.basis){
       error='Na slici je '+(response.data.basis==='100ml'?'100 ml':'100 g')+', a postojeća namirnica koristi '+(expected==='100ml'?'100 ml':'100 g')+'. Odaberi istu osnovicu ili dodaj novu namirnicu. Izvorni podaci su sačuvani.';
       return;
     }
     const encoded=await new Promise<string>((resolve,reject)=>{
       const reader=new FileReader();
       reader.onload=()=>resolve(String(reader.result).split(',')[1]);
       reader.onerror=()=>reject(reader.error);
       reader.readAsDataURL(image!);
     });
     if(!controller.signal.aborted)onread(response.data,encoded);
   }catch(problem){
     if(!controller.signal.aborted)error=problem instanceof Error?problem.message:'Očitavanje deklaracije nije uspjelo.';
   }finally{
     if(!controller.signal.aborted)loading=false;
   }
 }
</script>

<section class="nutrition-form" aria-label="Skeniraj nutritivnu deklaraciju">
 {#if product}<strong>{product}</strong>{/if}
 <p>Snimi cijelu nutritivnu tablicu s oznakom <strong>100 g</strong>, <strong>100 ml</strong> ili veličinom porcije u gramima ili mililitrima. Za odabir ikone pića uključi i naziv ako tablica ostaje čitljiva.</p>
 {#if allowProductHint}
   <label>Kratki naziv proizvoda (opcionalno)
     <input type="text" maxlength="120" placeholder="Npr. grčki jogurt, naziv i marka" bind:value={productHint}
       disabled={loading} oninput={()=>{key=crypto.randomUUID();consent=false;error=''}}/>
   </label>
   <p class="quiet">AI koristi naziv samo za identifikaciju proizvoda, a nutritivne vrijednosti čita s fotografije.</p>
 {/if}
 <PhotoSourceActions label="Odaberi fotografiju deklaracije" onpick={choose} disabled={loading||preparing}/>
 {#if preview}
   <img src={preview} alt="Nutritivna deklaracija prije slanja"/>
   <p class="quiet">Fotografija se sprema lokalno tek kad spremiš namirnicu.</p>
   <label class="nutrition-check">
     <input type="checkbox" bind:checked={consent} disabled={loading}/>Potvrđujem slanje fotografije deklaracije OpenAI-ju{productHint.trim()?' uz uneseni naziv proizvoda':''}
   </label>
   <button class="btn nutrition-primary" type="button" disabled={!consent||loading} onclick={scan}>Očitaj deklaraciju</button>
 {/if}
 {#if preparing||loading}<RecipeProgress status={preparing?'Pripremam fotografiju…':'Očitavam vrijednosti s deklaracije…'}/>{/if}
 {#if error}<p class="error" role="alert">{error}</p>{/if}
 <button class="btn" type="button" onclick={onback}>Nastavi ručno</button>
</section>
<style>
 img {display:block;width:100%;max-height:36dvh;object-fit:contain;border-radius:var(--nutrition-radius-control,10px);background:var(--bg)}
 p{margin:0;overflow-wrap:anywhere}
</style>
