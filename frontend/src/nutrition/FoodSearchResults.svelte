<script lang="ts">
 import {fmt,type FoodSearchHit} from '../lib/nutritionApi';
 let {results,selectedId,selectedProvider,onselect,disabled=false}:{results:FoodSearchHit[];selectedId?:string;selectedProvider?:FoodSearchHit['provider'];onselect:(hit:FoodSearchHit)=>void;disabled?:boolean}=$props();
 function energyLabel(value:FoodSearchHit['kcalPer100g']){
   if(value==null||value===''||!Number.isFinite(Number(value))||Number(value)<0)return 'kcal / 100 g — nije dostupno';
   return `${Number(value)>0&&Number(value)<0.05?'< 0,1':fmt(value,1)} kcal / 100 g`;
 }
</script>
 {#if results.length>1}<p class="quiet">Za isti oblik namirnice biraj potpuniji sastav. Za konkretan proizvod provjeri brend i barkod.</p>{/if}
 {#each results as hit ((hit.provider??'usda')+':'+hit.sourceId)}
   <div class="nutrition-row"><span>{hit.name}
     {#if hit.provider==='matvaretabellen'}<small class="quiet"> · Matvaretabellen</small>
     {:else if hit.dataType || hit.brand}
       <small class="quiet"> · {[hit.dataType,hit.brand,hit.marketCountry].filter(Boolean).join(' · ')}</small>
     {/if}
     <br/><strong class="search-energy">{energyLabel(hit.kcalPer100g)}</strong>
     {#if hit.gtinUpc}<br/><small>Barkod {hit.gtinUpc}</small>{/if}
     {#if hit.micronutrientCount!=null}
       <br/><small class="quiet">Mikronutrijenti u pretrazi · {hit.micronutrientCount}{hit.hasFiber?' · Vlakna':''}{#if hit.macroCount!=null} · Osnovni podaci {hit.macroCount}/4{/if}</small>
     {/if}
   </span>
     <button type="button" class="btn" aria-label={'Pregledaj '+hit.name} aria-pressed={selectedId===hit.sourceId && (selectedProvider??'usda')===(hit.provider??'usda')} {disabled} onclick={()=>onselect(hit)}>Pregledaj</button></div>
 {/each}

<style>
 .nutrition-row > span { min-width:0; overflow-wrap:anywhere; }
 .search-energy{font-weight:700;display:inline-block;margin-top:.2rem}
</style>
