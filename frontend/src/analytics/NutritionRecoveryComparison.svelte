<script lang="ts">
 import {numberText as fmt} from '../lib/analyticsApi';
 import {BALANCE_MARGIN, MIN_GROUP_SIZE, compareRecovery, nutrients, similarRun,
   type ComparisonPoint, type EnergyPoint, type NutritionFactor, type Outcome, type RecoveryDay, type Work} from '../lib/nutritionRecovery';

 let {rows, selected, workout, balances, open=$bindable(false), outcome=$bindable<Outcome>('pace'), factor=$bindable<NutritionFactor>('balance')}: {
   rows:RecoveryDay[];selected:RecoveryDay;workout:Work|undefined;balances:Map<string,EnergyPoint>;open:boolean;outcome:Outcome;factor:NutritionFactor;
 }=$props();
 let chosen=$state(''), pointDate=$state('');
 const dateFormat=new Intl.DateTimeFormat('hr-HR',{dateStyle:'medium',timeZone:'UTC'});
 const labelDate=(day:string)=>dateFormat.format(new Date(day+'T12:00:00Z'));
 const references=$derived([...rows].reverse().flatMap(row=>row.workouts.filter(item=>similarRun(item,item))
   .map(item=>({row,item}))));
 const anchor=$derived(references.find(({item})=>item.id===chosen) ??
   references.find(({item})=>item.id===workout?.id) ?? references[0]);
 const groups=$derived(anchor?compareRecovery(rows,anchor.item,outcome,factor,balances):[]);
 const values=$derived(groups.flatMap(group=>group.points.map(point=>point.value)));
 const low=$derived(values.length?Math.min(...values):0);
 const high=$derived(values.length?Math.max(...values):0);
 const point=$derived(groups.flatMap(group=>group.points).find(item=>item.row.date===pointDate));
 const enough=$derived(groups.filter(group=>group.points.length>=MIN_GROUP_SIZE&&group.center!==null));
 const ranked=$derived([...enough].sort((a,b)=>(a.center??0)-(b.center??0)));
 const first=$derived(ranked[0]);
 const last=$derived(ranked.at(-1));
 const clear=$derived(first&&last&&first!==last&&first.max!==null&&last.min!==null&&first.max<last.min);
 const unit=$derived(outcome==='pace'?'s/km':'otk./min');
 const nutritionLabel=$derived(nutrients.find(item=>item.key===factor)?.label);
 const y=(value:number)=>high===low?50:90-(value-low)/(high-low)*80;
 const formatValue=(value:number)=> fmt(value)+' '+unit;
 function detail(item:ComparisonPoint) {
   return labelDate(item.row.date)+' · '+formatValue(item.value);
 }
</script>

<button class="btn compare" type="button" aria-expanded={open} aria-controls="nutrition-recovery-compare"
 onclick={()=>open=!open}>Usporedi slične treninge</button>
{#if open}
 <section id="nutrition-recovery-compare" aria-label="Usporedba sličnih treninga">
   {#if anchor}
     <div class="controls">
       <label>Referentno trčanje
         <select value={anchor.item.id} onchange={event=>{chosen=event.currentTarget.value;pointDate=''}}>
           {#each references as {row,item} (item.id)}
             <option value={item.id}>{labelDate(row.date)} · {item.name||'Trčanje'}</option>
           {/each}
         </select>
       </label>
       <label>Ishod
         <select bind:value={outcome} onchange={()=>pointDate=''}>
           <option value="pace">Prosječni tempo</option>
           <option value="pulse">Prosječni puls</option>
         </select>
       </label>
       <label>Prehrana prethodnog dana
         <select bind:value={factor} onchange={()=>pointDate=''}>
           <option value="balance">Energetska bilanca</option>
           {#each nutrients as item}<option value={item.key}>{item.label}</option>{/each}
         </select>
       </label>
     </div>
     <p class="quiet">Isti Garminov tip trčanja, udaljenost unutar 10 % i razlika uspona do 20 m.
       {#if outcome==='pace'}Za usporedbu tempa puls može odstupati do 5 otk./min.
       {:else}Za usporedbu pulsa tempo može odstupati do 10 s/km.{/if}
       {#if factor==='balance'}Ravnoteža uključuje procjene od −{BALANCE_MARGIN} do +{BALANCE_MARGIN} kcal.{/if}
     </p>
     <div class="groups">
       {#each groups as group (group.label)}
         <article>
           <h5>{group.label}</h5>
           <p>{group.points.length} trčanja{group.center===null?'':' · medijan '+formatValue(group.center)}</p>
           {#if group.points.length}
             <div class="plot" role="group" aria-label={group.label+' · pojedinačna mjerenja'}>
               {#each group.points as item (item.row.date)}
                 <div class="column">
                   <button style:top={y(item.value)+'%'} aria-label={detail(item)} title={detail(item)}
                     aria-pressed={pointDate===item.row.date} onclick={()=>pointDate=item.row.date}></button>
                 </div>
               {/each}
             </div>
             <small class="quiet">{formatValue(low)} – {formatValue(high)} na zajedničkoj ljestvici</small>
           {/if}
         </article>
       {/each}
     </div>
     {#if point}
       <div class="point-detail" aria-live="polite">
         <strong>{detail(point)}</strong> · {point.workout.name}
         <p>{#if factor==='balance'}
           Bilanca dana prije {point.nutrition>0?'+':''}{fmt(point.nutrition,0)} kcal
         {:else}
           {nutritionLabel} {fmt(point.nutrition)} / {fmt(point.target)} g{point.estimated?' · procjena':''}
         {/if}
         · Prehrana {labelDate(point.row.before.date)}</p>
       </div>
     {/if}
     {#if enough.length<2}
       <p>Za skupni sažetak potrebno je najmanje {MIN_GROUP_SIZE} valjanih mjerenja u svakoj od barem dvije skupine.</p>
     {:else if clear&&first?.center!=null&&last?.center!=null}
       <p>Medijani skupina „{first.label}” i „{last.label}” razlikuju se za {fmt(last.center-first.center)} {unit}
         ({first.points.length} i {last.points.length} mjerenja).
       </p>
     {:else}<p>U ovom razdoblju nema jasnog obrasca. Rezultati skupina se preklapaju.</p>{/if}
   {:else}
     <p>Nema trčanja s podacima o tempu, pulsu, udaljenosti i usponu u odabranom razdoblju oko {labelDate(selected.date)}.</p>
   {/if}
 </section>
{/if}

<style>
 .compare {margin-top:1rem}
 section {margin-top:1rem}
 .controls {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,13rem),1fr));gap:.6rem}
 label {display:grid;gap:.3rem;min-width:0}
 select {width:100%;min-width:0}
 .groups {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,12rem),1fr));gap:.6rem}
 article,.point-detail {border:1px solid var(--line);border-radius:.65rem;padding:.7rem;min-width:0}
 h5 {margin:0}
 article p,.point-detail p {margin:.3rem 0}
 .plot {display:flex;overflow-x:auto;min-height:8rem;background:linear-gradient(to bottom,transparent 49%,var(--line) 50%,transparent 51%)}
 .column {position:relative;flex:0 0 2.75rem;min-height:8rem}
 .column button {position:absolute;left:0;transform:translateY(-50%);width:2.75rem;height:2.75rem;border:0;background:transparent;cursor:pointer}
 .column button::after {content:'';position:absolute;inset:calc(50% - .28rem);border-radius:50%;background:var(--cyan)}
 .column button[aria-pressed=true]::after {box-shadow:0 0 0 3px var(--line),0 0 0 5px var(--cyan)}
 .point-detail {margin-top:.7rem}
</style>
