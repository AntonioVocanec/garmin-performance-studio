<script lang="ts">
 import {nutritionApi,type Nutrients,type Recipe,type MicronutrientTotal} from '../lib/nutritionApi';

 let {ingredients,portions}:{ingredients:Recipe['ingredients'];portions:string}=$props();
 type Preview={nutrients:Nutrients;partial:Record<keyof Nutrients,boolean>;carbComparison:string;micronutrients:MicronutrientTotal[]};
 let preview=$state<Preview|null>(null),notice=$state('');
 const labels:Record<keyof Nutrients,string>={kcal:'Energija',protein:'Proteini',carbs:'Ugljikohidrati',fat:'Masti',fiber:'Vlakna',
   sugars:'Ukupni šećeri',addedSugars:'Dodani šećeri',saturatedFat:'Zasićene masti'};
 const precision=new Intl.NumberFormat('hr-HR',{maximumSignificantDigits:4});
 const valid=(value:string)=>/^\d+(?:[.,]\d{1,3})?$/.test(value.trim())&&Number(value.replace(',','.'))>0;
 $effect(()=>{
   const items=ingredients.map(({foodId,quantity,optional})=>({foodId,quantity:quantity.trim(),optional}));
   const yieldValue=portions.trim();
   preview=null;
   if(!valid(yieldValue)||!items.every(item=>valid(item.quantity))){
     notice='Provjeri količine sastojaka i broj porcija.';
     return;
   }
   const controller=new AbortController();
   notice='Računam vrijednosti po porciji…';
   const timer=setTimeout(async()=>{
     try{
       const result=await nutritionApi<Preview>('/recipes/nutrition-preview','POST',{ingredients:items,portions:yieldValue},controller.signal);
       if(!controller.signal.aborted){preview=result;notice=''}
     }catch(error){
       if(!controller.signal.aborted)notice=error instanceof Error?error.message:'Izračun trenutačno nije dostupan.';
     }
   },180);
   return ()=>{clearTimeout(timer);controller.abort()};
 });
</script>

<section aria-label="Vrijednosti po porciji">
 {#if notice}<p role="status">{notice}</p>{/if}
 {#if preview}
   <dl>
     {#each Object.entries(preview.nutrients).filter(([key,value])=>value!==null||!['sugars','addedSugars','saturatedFat'].includes(key)) as [key,value]}
       {@const nutrient=key as keyof Nutrients}
       <div><dt>{labels[nutrient]}{#if key==='carbs' && preview.carbComparison!=='exact'} <small>{preview.carbComparison==='estimated'?'· procjena':'· prema deklaracijama'}</small>{/if}</dt>
         <dd>{value===null?'Nema podatka':(preview.partial[nutrient]?'Najmanje ':'')+precision.format(Number(value))+(key==='kcal'?' kcal':' g')}</dd></div>
     {/each}
   </dl>
   <h4>Vitamini i minerali po porciji</h4>
   {#if preview.micronutrients.length}
     <dl>{#each preview.micronutrients as item}
       <div><dt>{item.name}</dt><dd>{item.partial?'Najmanje ':''}{precision.format(Number(item.value))} {item.unit==='ug'?'µg':item.unit}</dd></div>
     {/each}</dl>
   {:else}<p class="quiet">Sastojci nemaju podatke o vitaminima i mineralima.</p>{/if}
 {/if}
</section>

<style>
 dl {margin:.5rem 0}
 dl div {display:flex;flex-wrap:wrap;justify-content:space-between;gap:.25rem 1rem;padding:.35rem 0}
 dt {overflow-wrap:anywhere}
 dd {margin:0;font-variant-numeric:tabular-nums}
</style>
