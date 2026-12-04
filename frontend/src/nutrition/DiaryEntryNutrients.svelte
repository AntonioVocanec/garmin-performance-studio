<script lang="ts">
  import {fmt, type Entry} from '../lib/nutritionApi';

  let {entry}:{entry:Entry}=$props();
  const nutrients=$derived(entry.nutrients);
  const carbs=$derived(nutrients.comparableNutrients?.carbs ?? nutrients.carbs);
  const macros=$derived([
    {label:'Energija',value:nutrients.kcal,unit:'kcal'},
    {label:'Proteini',value:nutrients.protein,unit:'g'},
    {label:nutrients.comparableNutrients?.carbs==null?'Ugljikohidrati prema zapisu':'Ugljikohidrati',
      value:carbs,unit:'g',estimated:nutrients.comparableNutrients?.carbs!=null&&nutrients.carbComparison==='estimated'},
    {label:'Masti',value:nutrients.fat,unit:'g'},
    {label:'Vlakna',value:nutrients.fiber,unit:'g'},
    {label:'Ukupni šećeri',value:nutrients.sugars,unit:'g',optional:true},
    {label:'Dodani šećeri',value:nutrients.addedSugars,unit:'g',optional:true},
    {label:'Zasićene masti',value:nutrients.saturatedFat,unit:'g',optional:true},
  ]);
</script>

<section aria-label="Zabilježene nutritivne vrijednosti">
  <h4>Zabilježene nutritivne vrijednosti</h4>
  {#if nutrients.photoEstimate}<p class="quiet">{nutrients.sourceKind==='estimate'?'Procjena sa slike':'Količina procijenjena sa slike'}</p>{/if}
  <dl>
    {#each macros as item (item.label)}
      {#if item.value!=null||!item.optional}
        <div><dt>{item.label}</dt><dd>{item.value==null?'—':(item.estimated?'≈ ':'')+fmt(item.value,1)+' '+item.unit}</dd></div>
      {/if}
    {/each}
  </dl>
  {#if entry.micronutrients?.length}
    <details>
      <summary>Vitamini i minerali</summary>
      <dl>
        {#each entry.micronutrients as item}
          <div><dt>{item.name}</dt><dd>{item.partial?'najmanje ':''}{fmt(item.value,3)} {item.unit==='ug'?'µg':item.unit}{item.estimated?' · procjena':''}</dd></div>
        {/each}
      </dl>
    </details>
  {/if}
</section>

<style>
 h4 {margin:0 0 .4rem}
 dl {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,12rem),1fr));gap:.35rem 1rem;margin:.5rem 0}
 dl div {display:flex;justify-content:space-between;align-items:baseline;gap:.45rem;padding:.3rem 0;border-bottom:1px solid var(--line)}
 dt {overflow-wrap:anywhere}
 dd {margin:0;text-align:end;font-weight:650;font-variant-numeric:tabular-nums}
</style>
