<script lang="ts">
 import {fiberText} from '../lib/fiber';
 import RecipeProgress from './RecipeProgress.svelte';

 import {fmt,fmtMicronutrient,nutritionApi,type Nutrients,type Recipe,type RecipeNutrition} from '../lib/nutritionApi';

 let {ingredients=[],portions='1',incomplete=false,draftId}:{ingredients?:(Recipe['ingredients'][number]&{expectedFoodVersion?:number})[];portions?:string;incomplete?:boolean;draftId?:string}=$props();
 let preview=$state<RecipeNutrition|null>(null),notice=$state(''),calculating=$state(false);
 const labels:Record<keyof Nutrients,string>={kcal:'Energija',protein:'Proteini',carbs:'Ugljikohidrati',fat:'Masti',fiber:'Vlakna',
   sugars:'Ukupni šećeri',addedSugars:'Dodani šećeri',saturatedFat:'Zasićene masti'};
 const valid=(value:string)=>{
   const amount=Number(value.replace(',','.'));
   return /^\d+(?:[.,]\d{1,3})?$/.test(value.trim())&&amount>0&&amount<1e9;
 };
 const micronutrientGroups=$derived([
   {key:'vitamins',label:'Vitamini'}, {key:'minerals',label:'Minerali'}, {key:'other',label:'Ostali mikronutrijenti'},
 ].map(group=>({...group,items:preview?.micronutrients.filter(item=>item.group===group.key)??[]}))
   .filter(group=>group.items.length));
 $effect(()=>{
   const items=ingredients.map(({foodId,quantity,optional,expectedFoodVersion})=>({foodId,quantity:quantity.trim(),optional,
     ...(expectedFoodVersion!==undefined?{expectedFoodVersion}:{})}));
   const yieldValue=portions.trim();
   preview=null;
   calculating=false;
   if(!valid(yieldValue)||!items.every(item=>valid(item.quantity))){
     notice='Provjeri količine sastojaka i broj porcija.';
     return;
   }
   if(!items.length){
     notice=incomplete?'Poveži deklaracije za izračun nutritivnih vrijednosti.':'Dodaj sastojke za izračun nutritivnih vrijednosti.';
     return;
   }
   const controller=new AbortController();
   notice='';
   calculating=true;
   const timer=setTimeout(async()=>{
     try{
       const result=await nutritionApi<RecipeNutrition>('/recipes/nutrition-preview','POST',{ingredients:items,portions:yieldValue,draftId},controller.signal);
       if(!controller.signal.aborted){preview=result;notice=''}
     }catch(error){
       if(!controller.signal.aborted)notice=error instanceof Error?error.message:'Izračun trenutačno nije dostupan.';
     }finally{if(!controller.signal.aborted)calculating=false}
   },180);
   return ()=>{clearTimeout(timer);controller.abort()};
 });
</script>

<section aria-label="Vrijednosti po porciji">
 {#if calculating}<RecipeProgress status="Računam vrijednosti po porciji…"/>{:else if notice}<p role="status">{notice}</p>{/if}
 {#if preview}
   <h4>Vrijednosti po porciji</h4>
   <dl>
     {#each Object.entries(preview.nutrients) as [key,value]}
       {@const nutrient=key as keyof Nutrients}
       {@const info=preview.macroInfo?.[nutrient]}
       {@const shown=info?info.value:value}
       <div><dt>{labels[nutrient]}{#if key==='carbs' && preview.carbComparison!=='exact'} <small>{info?.estimated||preview.carbComparison==='estimated'?'· procjena':'· prema deklaracijama'}</small>{/if}</dt>
         <dd>{key==='fiber'?fiberText(preview.fiberInfo?.withReferences??value,(preview.partial.fiber&&preview.fiberInfo?.withReferences==null)||incomplete,preview.fiberInfo?.withReferences!=null):shown===null?'Nema podatka':(preview.partial[nutrient]||incomplete?'Najmanje ':'')+fmt(shown)+(key==='kcal'?' kcal':' g')}{#if key==='fiber' && preview.fiberInfo?.withReferences!=null}<small> · USDA procjena</small>{:else if key==='fiber' && preview.fiberInfo?.partial}<small> · {preview.fiberInfo.covered}/{preview.fiberInfo.total} sastojaka</small>{/if}</dd></div>
     {/each}
   </dl>
   {#each micronutrientGroups as group (group.key)}
     <h4>{group.label}</h4>
     <dl>{#each group.items as item}
       <div><dt>{item.name}</dt><dd>{item.partial||incomplete?'Najmanje ':''}{fmtMicronutrient(item.value)} {item.unit==='ug'?'µg':item.unit}{item.estimated?' · procjena':''}</dd></div>
     {/each}</dl>
   {:else}<p class="quiet">Sastojci nemaju podatke o vitaminima i mineralima.</p>{/each}
 {/if}
</section>

<style>
 dl {margin:.5rem 0}
 dl div {display:flex;flex-wrap:wrap;justify-content:space-between;gap:.25rem 1rem;padding:.35rem 0}
 dt {overflow-wrap:anywhere}
 dd {margin:0;font-variant-numeric:tabular-nums}
</style>
