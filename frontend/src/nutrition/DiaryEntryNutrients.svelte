<script lang="ts">
  import {dailyFiber, fiberText} from '../lib/fiber';
  import {fmt, fmtMicronutrient, type Entry, type Nutrients} from '../lib/nutritionApi';

  let {entry,quantity,compact=false}:{entry:Entry;quantity:string;compact?:boolean}=$props();
  const original=$derived(Number(entry.quantity));
  // Match the existing decimal input and positive, three-place quantity contract.
  function readQuantity(input:string){
    const text=input.trim();
    const decimal=/^\d+,\d+$/.test(text)?text.replace(',','.'):text;
    if(!/^\+?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(decimal))return null;
    const value=Number(decimal);
    return value>0 && value<1e9 && Number(value.toFixed(3))===value ? value : null;
  }
  const amount=$derived(entry.quantityEditable?readQuantity(quantity):original);
  const preview=$derived(amount!==original);
  const unit=$derived(entry.unit==='piece'?'kom':entry.unit==='portion'?'porcija':entry.unit);

  // Always scale the recorded snapshot, never a rounded or previously previewed value.
  function scaled(value:string|null|undefined){
    if(value==null||amount==null)return null;
    if(!preview)return value;
    return original>0 ? String(Number((Number(value)*amount/original).toPrecision(15))) : null;
  }
  const nutrients=$derived(entry.nutrients);
  const fiber=$derived(dailyFiber(entry.fiberInfo,nutrients.fiber));
  const fiberGrams=$derived(scaled(fiber.grams==null?null:String(fiber.grams)));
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

<section class:compact aria-label={preview?'Pregled nutritivnih vrijednosti':'Zabilježene nutritivne vrijednosti'}>
  <h4>Energija i makronutrijenti</h4>
  {#if entry.quantityEditable}
    <p class="quiet basis" role="status">
      {#if amount==null}
        Unesi valjanu pozitivnu količinu s najviše tri decimale.
      {:else if preview}
        Pregled za {fmt(amount,3)} {unit} · nije spremljeno
      {:else}
        Za zabilježenu količinu · {fmt(original,3)} {unit}
      {/if}
    </p>
  {/if}
  {#if nutrients.photoEstimate}<p class="quiet">{nutrients.sourceKind==='estimate'?'Procjena sa slike':'Količina procijenjena sa slike'}</p>{/if}
  <dl>
    {#each macros as item (item.label)}
      {#if item.value!=null||!item.optional}
        {@const value=scaled(item.value)}
        <div><dt>{item.label}</dt><dd aria-live={item.unit==='kcal'?'polite':undefined}>
          {#if item.label==='Vlakna'}
            {fiberText(fiberGrams,fiber.partial && Number(fiberGrams)>0,fiber.estimated)}
          {:else}
            {value==null?'—':(item.partial?'≥ ':'')+(item.estimated?'≈ ':'')+fmt(value)+' '+item.unit}
          {/if}
        </dd></div>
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
              {@const value=scaled(item.value)}
              <div><dt>{item.name}</dt><dd>
                {#if value==null}—{:else}
                  {item.partial?'najmanje ':''}<span class="amount">{fmtMicronutrient(value)} {item.unit==='ug'?'µg':item.unit}</span>{item.estimated?' · procjena':''}
                {/if}
              </dd></div>
            {/each}
          </dl>
        </section>
      {/each}
    </details>
  {/if}
</section>

<style>
 h4 {margin:0}
 .compact h4 {position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
 .compact p.quiet {margin:0;line-height:1.35}
 .compact > dl {grid-template-columns:repeat(auto-fit,minmax(min(100%,max(7.25rem,44%)),1fr));column-gap:var(--nutrition-space-3,12px);margin-top:4px}
 .compact > dl div {display:grid;align-content:start;gap:1px;padding:3px 0;line-height:1.15;min-width:0}
 .compact > dl dt {font-size:var(--nutrition-text-detail,var(--text-detail));color:var(--muted)}
 .compact > dl dd {text-align:left;overflow-wrap:anywhere}
 .compact > dl div:first-child dd {color:var(--cyan)}
 .basis {margin-top:.25rem}
 dl {display:grid;grid-template-columns:minmax(0,1fr);margin:.35rem 0 0}
 dl div {display:flex;justify-content:space-between;align-items:baseline;gap:.65rem;padding:.28rem 0;border-bottom:1px solid var(--line)}
 dt {overflow-wrap:anywhere;min-width:0}
 dd {margin:0;text-align:right;font-weight:650;font-variant-numeric:tabular-nums}
 .amount {white-space:nowrap}
 .micronutrient-group + .micronutrient-group {margin-top:.9rem}
 h5 {margin:0;color:var(--text);font-size:var(--nutrition-text-detail,var(--text-detail))}
</style>
