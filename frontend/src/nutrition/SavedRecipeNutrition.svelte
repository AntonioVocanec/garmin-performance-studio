<script lang="ts">
 import {fiberText} from '../lib/fiber';
 import {tick} from 'svelte';
 import {fmt,fmtMicronutrient,type Nutrients,type RecipeDetailNutrient,type RecipeNutrition} from '../lib/nutritionApi';

 let {name,nutrition}:{name:string;nutrition:RecipeNutrition}=$props();
 const titleId=$props.id();
 let dialog=$state<HTMLDialogElement>();
 let trigger=$state<HTMLButtonElement>();
 let heading=$state<HTMLHeadingElement>();
 const fats=[
   ['monounsaturatedFat','Jednostruko nezasićene masti'],
   ['polyunsaturatedFat','Višestruko nezasićene masti'],
   ['transFat','Trans masti'],
 ] as const;
 const groups=$derived([
   {key:'vitamins',name:'Vitamini'},
   {key:'minerals',name:'Minerali'},
   {key:'other',name:'Ostali mikronutrijenti'},
 ].map(group=>({...group,items:nutrition.micronutrients
   .filter(item=>item.group===group.key&&item.name.toLocaleLowerCase('hr')!=='natrij')
   .sort((a,b)=>a.name.localeCompare(b.name,'hr',{numeric:true}))}))
   .filter(group=>group.key!=='other'||group.items.length));
 const sodiumMicro=$derived(nutrition.micronutrients.find(item=>item.name.toLocaleLowerCase('hr')==='natrij'&&item.unit==='mg'));
 const sodium=$derived(nutrition.additional?.sodium ?? sodiumMicro);
 const energy=$derived(nutrition.nutrients.kcal);

 function amount(value:string|null|undefined,unit:string,partial=false,format=fmt){
   return value==null?'Nema podatka':(partial?'Najmanje ':'')+format(value)+' '+unit;
 }
 async function show(){
   dialog?.showModal();
   await tick();
   if(dialog?.open)heading?.focus();
 }
</script>

{#snippet macro(key:keyof Nutrients, label:string, sub=false, detail=false)}
 {@const info=nutrition.macroInfo?.[key]}
 <div class:sub class="nutrient-row">
   <dt>{label}</dt>
   <dd>
     {#if !detail && (key==='fiber' && nutrition.fiberInfo?.withReferences==null || key==='sugars') && nutrition.partial[key] && nutrition.nutrients[key]!=null}
       <span aria-label="Najmanje">≥ </span>
     {/if}
     {#if key==='fiber'}
       {fiberText(nutrition.fiberInfo?.withReferences??nutrition.nutrients.fiber,detail && nutrition.partial.fiber && nutrition.fiberInfo?.withReferences==null,nutrition.fiberInfo?.withReferences!=null)}
     {:else}
       {amount(info?info.value:nutrition.nutrients[key],key==='kcal'?'kcal':'g',(detail || key!=='sugars') && nutrition.partial[key])}
     {/if}
     {#if key==='carbs' && (info?.estimated||info?.reported||nutrition.carbComparison==='estimated')}
       <small>{info?.reported?'Prema deklaraciji':'Procjena'}</small>
     {:else if detail && key==='fiber' && nutrition.fiberInfo?.withReferences!=null}
       <small>USDA procjena · {nutrition.fiberInfo.references?.length} usporednih zapisa</small>
       {#each nutrition.fiberInfo.references??[] as ref}
         <small><a href={'https://fdc.nal.usda.gov/food-details/'+ref.fdcId+'/nutrients'} target="_blank" rel="noreferrer">{ref.name} · {fiberText(ref.fiber)} ↗</a></small>
       {/each}
     {:else if detail && key==='fiber' && nutrition.fiberInfo?.partial}
       <small>{nutrition.fiberInfo.covered}/{nutrition.fiberInfo.total} sastojaka</small>
     {/if}
   </dd>
 </div>
{/snippet}

{#snippet extra(key:RecipeDetailNutrient,label:string,sub=false)}
 {@const reading=key==='sodium'?sodium:nutrition.additional?.[key]}
 <div class:sub class="nutrient-row">
   <dt>{label}</dt><dd>{amount(reading?.value,key==='sodium'?'mg':'g',reading?.partial)}{key==='sodium'&&sodiumMicro?.estimated?' · procjena':''}</dd>
 </div>
{/snippet}

<section class="portion-summary" aria-label="Vrijednosti po porciji">
 <h4>Vrijednosti po porciji</h4>
 <div class="summary-grid">
   <div class="energy">
     <span>Energija</span>
     {#if energy!=null}
       {#if nutrition.partial.kcal}<small>Najmanje</small>{/if}
       <strong>{fmt(energy)}</strong>
       <span>kcal</span>
     {:else}
       <span class="quiet">Nema podatka</span>
     {/if}
   </div>
   <dl class="summary-nutrients">
     {@render macro('fat','Ukupne masti')}
     {@render macro('saturatedFat','Zasićene masti',true)}
     {@render macro('carbs','Ugljikohidrati')}
     {@render macro('fiber','Vlakna',true)}
     {@render macro('sugars','Ukupni šećeri',true)}
     {@render macro('protein','Proteini')}
     {#if sodium}{@render extra('sodium','Natrij')}{/if}
   </dl>
 </div>
 <button bind:this={trigger} class="btn" type="button" aria-haspopup="dialog" onclick={show}>
   Pogledaj sve nutrijente
 </button>
</section>

<dialog bind:this={dialog} class="panel nutrition-dialog nutrient-dialog" aria-labelledby={titleId} onclose={()=>trigger?.focus()}>
 <header>
   <div>
     <h3 id={titleId} bind:this={heading} tabindex="-1">Nutritivne vrijednosti po porciji</h3>
     <p class="quiet">{name}</p>
   </div>
   <button class="btn" type="button" onclick={()=>dialog?.close()}>Zatvori</button>
 </header>
 <dl class="detail-nutrients">
   {@render macro('kcal','Energija')}
   {@render macro('fat','Ukupne masti')}
   {@render macro('saturatedFat','Zasićene masti',true)}
   {#each fats as [key,label] (key)}
     {#if nutrition.additional?.[key]}{@render extra(key,label,true)}{/if}
   {/each}
   {@render extra('sodium','Natrij')}
   {@render macro('carbs','Ugljikohidrati')}
   {@render macro('fiber','Vlakna',true,true)}
   {@render macro('sugars','Ukupni šećeri',true,true)}
   {#if nutrition.nutrients.addedSugars!=null}{@render macro('addedSugars','Dodani šećeri',true)}{/if}
   {@render macro('protein','Proteini')}
 </dl>
 {#each groups as group (group.key)}
   <section class="micro-group" aria-labelledby={titleId+'-'+group.key}>
     <h4 id={titleId+'-'+group.key}>{group.name}</h4>
     {#if group.items.length}
       <dl>
         {#each group.items as item (item.key??item.name+':'+item.unit)}
           <div class="nutrient-row"><dt>{item.name}</dt>
             <dd>{amount(item.value,item.unit==='ug'?'µg':item.unit,item.partial,fmtMicronutrient)}{item.estimated?' · procjena':''}</dd></div>
         {/each}
       </dl>
     {:else if group.key==='minerals'&&sodium}
       <p class="quiet">Natrij je prikazan iznad.</p>
     {:else}
       <p class="quiet">Nema dostupnih podataka.</p>
     {/if}
   </section>
 {/each}
</dialog>

<style>
 .portion-summary {container-type:inline-size;display:grid;gap:.65rem;margin:.75rem 0 1rem}
 h3,h4,p,dl,dd {margin:0}
 .portion-summary > button {justify-self:start}
 .summary-grid {display:grid;grid-template-columns:minmax(0,.7fr) minmax(0,1.3fr);border:1px solid var(--line);border-radius:.7rem;overflow:hidden}
 .energy {display:flex;flex-direction:column;justify-content:center;align-items:flex-start;gap:.18rem;padding:clamp(.65rem,2vw,1.05rem);border-inline-end:1px solid var(--line);background:var(--surface);min-width:0}
 .energy strong {font-size:clamp(var(--studio-figure),5vw,var(--studio-score));line-height:1.04;color:var(--cyan);overflow-wrap:anywhere;letter-spacing:-.035em;font-variant-numeric:tabular-nums}
 .energy small,.energy span:last-child,.summary-nutrients .sub {color:var(--muted)}
 .summary-nutrients {padding:.55rem .65rem}
 .nutrient-row {display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:.15rem .65rem;padding:.25rem 0}
 .sub {padding-inline-start:.55rem;font-size:.92em}
 .nutrient-row dt,.nutrient-row dd {min-width:0;overflow-wrap:anywhere}
 dd small {display:block;color:var(--muted);font-weight:400}
 .summary-nutrients dd {margin-inline-start:auto}
 @container (max-width: 24rem) {
   .summary-grid {grid-template-columns:1fr}
   .energy {flex-direction:row;align-items:baseline;justify-content:flex-start;flex-wrap:wrap;gap:.45rem;border:0;border-bottom:1px solid var(--line)}
   .energy strong {margin-left:auto;font-size:var(--studio-number)}
 }
 dd {font-variant-numeric:tabular-nums;font-weight:600}
 .nutrient-dialog {width:min(35rem,calc(100% - 1.5rem));max-height:calc(100dvh - 2rem);background:var(--surface);color:var(--text);overflow:auto}
 .nutrient-dialog header {display:flex;justify-content:space-between;align-items:flex-start;gap:.6rem;flex-wrap:wrap}
 .nutrient-dialog header p {margin-top:.25rem}
 .detail-nutrients {margin-top:.85rem}
 .nutrient-dialog .nutrient-row {border-bottom:1px solid var(--line);padding-block:.45rem}
 .micro-group {margin-top:1rem}
 .micro-group h4 {margin-bottom:.4rem}
 .micro-group dl,.micro-group p {padding-inline-start:.7rem}
</style>
