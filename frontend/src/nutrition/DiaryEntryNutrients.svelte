<script lang="ts">
 import {fiberReading} from '../lib/fiber';
  import {fmt, fmtMicronutrient, type Entry, type Nutrients} from '../lib/nutritionApi';

  let {entry}:{entry:Entry}=$props();
  const nutrients=$derived(entry.nutrients);
  const micronutrientGroups=$derived([
    {key:'vitamins',label:'Vitamini'},
    {key:'minerals',label:'Minerali'},
    {key:'other',label:'Ostale vrijednosti'},
  ].map(group=>({...group,items:entry.micronutrients?.filter(item=>item.group===group.key)??[]}))
    .filter(group=>group.items.length));
  function macro(label:string,key:keyof Nutrients,optional=false){
    const row=entry.macroInfo?.[key];
    const comparable=key==='carbs'?nutrients.comparableNutrients?.carbs:null;
    return {label,value:row?row.value:comparable??nutrients[key],unit:key==='kcal'?'kcal':'g',optional,
      partial:row?.partial,estimated:row?row.estimated||row.reported:comparable!=null&&nutrients.carbComparison==='estimated'};
  }
  const macros=$derived([
    macro('Energija','kcal'),
    macro('Proteini','protein'),
    macro('Ugljikohidrati','carbs'),
    macro('Masti','fat'),
    macro('Vlakna','fiber'),
    macro('Ukupni šećeri','sugars',true),
    macro('Dodani šećeri','addedSugars',true),
    macro('Zasićene masti','saturatedFat',true),
  ]);
</script>

<section aria-label="Zabilježene nutritivne vrijednosti">
  <h4>Energija i makronutrijenti</h4>
  {#if entry.quantityEditable}
    <p class="quiet basis">Za zabilježenu količinu · {fmt(entry.quantity,3)} {entry.unit==='piece'?'kom':entry.unit==='portion'?'porcija':entry.unit}</p>
  {/if}
  {#if nutrients.photoEstimate}<p class="quiet">{nutrients.sourceKind==='estimate'?'Procjena sa slike':'Količina procijenjena sa slike'}</p>{/if}
  <dl>
    {#each macros as item (item.label)}
      {#if item.value!=null||!item.optional}
        <div><dt>{item.label}</dt><dd>{#if item.label==='Vlakna'}{fiberReading(entry.fiberInfo,nutrients.fiber)}{:else}{item.value==null?'—':(item.partial?'≥ ':'')+(item.estimated?'≈ ':'')+fmt(item.value)+' '+item.unit}{/if}</dd></div>
      {/if}
    {/each}
  </dl>
  {#if micronutrientGroups.length}
    <details>
      <summary>Vitamini i minerali</summary>
      {#each micronutrientGroups as group (group.key)}
        <section class="micronutrient-group" aria-labelledby={'entry-nutrients-'+group.key}>
          <h5 id={'entry-nutrients-'+group.key}>{group.label}</h5>
          <dl>
            {#each group.items as item}
              <div><dt>{item.name}</dt><dd>{item.partial?'najmanje ':''}<span class="amount">{fmtMicronutrient(item.value)} {item.unit==='ug'?'µg':item.unit}</span>{item.estimated?' · procjena':''}</dd></div>
            {/each}
          </dl>
        </section>
      {/each}
    </details>
  {/if}
</section>

<style>
 h4 {margin:0}
 .basis {margin-top:.25rem}
 dl {display:grid;grid-template-columns:minmax(0,1fr);margin:.35rem 0 0}
 dl div {display:flex;justify-content:space-between;align-items:baseline;gap:.65rem;padding:.28rem 0;border-bottom:1px solid var(--line)}
 dt {overflow-wrap:anywhere;min-width:0}
 dd {margin:0;text-align:right;font-weight:650;font-variant-numeric:tabular-nums}
 .amount {white-space:nowrap}
 .micronutrient-group + .micronutrient-group {margin-top:.9rem}
 h5 {margin:0;color:var(--text);font-size:var(--text-detail)}
</style>
