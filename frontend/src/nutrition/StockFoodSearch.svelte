<script lang="ts">
 import {matchingFoods} from '../lib/foodSearch';
 import {fmt,type Food,type FoodSearchDraft} from '../lib/nutritionApi';
 import FoodSearchPicker from './UsdaFoodPicker.svelte';
 let {foods,onchoose,onpreview}:{foods:Food[];onchoose:(food:Food)=>void;onpreview:(draft:FoodSearchDraft)=>void}=$props();
 let query=$state('');
 const matches=$derived(query.trim().length>=2?matchingFoods(foods,query).slice(0,20):[]);
</script>
<div class="nutrition-form">
 <label>Pretraži lokalnu bazu<input type="search" maxlength="100" placeholder="Naziv namirnice" bind:value={query}/></label>
 {#if matches.length}
   <section aria-label="Moj katalog" class="nutrition-notice">
     <h4>Moj katalog</h4>
     <div class="local-results">
       {#each matches as food (food.id)}
         <button type="button" class="btn" onclick={()=>onchoose(food)}>
           <strong>{food.name}</strong>
           <small>{food.nutrients?.kcal==null?'Energija nije dostupna':fmt(food.nutrients.kcal,1)+' kcal / '+(food.nutritionData?.basis==='100ml'?'100 ml':'100 g')}</small>
           <span>Dopuni zalihu</span>
         </button>
       {/each}
     </div>
   </section>
 {/if}
 <FoodSearchPicker name={query} automatic apply={onpreview}/>
</div>
<style>
 h4{margin:0 0 8px}
 .local-results{display:grid;gap:6px}
 .local-results button{display:grid;text-align:left;gap:4px;min-height:var(--nutrition-touch,44px);white-space:normal;overflow-wrap:anywhere}
 small{color:var(--muted)}
 span{color:var(--cyan)}
</style>
