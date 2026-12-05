<script lang="ts">
 import catalog from '../../../nutrition/ai-recipe-preferences.json';

 let {selected,minutes,stockOnly,onselect,ontime,onstock}:{
   selected:string[];
   minutes:number|undefined;
   stockOnly:boolean;
   onstock:(enabled:boolean)=>void;
   onselect:(values:string[])=>void;
   ontime:(value:number|undefined)=>void;
 }=$props();

 const choices=catalog.groups.flatMap(group=>group.items);
 const active=$derived(choices.filter(item=>selected.includes(item.id)));
 const cuisine=$derived(catalog.cuisines.find(id=>selected.includes(id))??'');
 function toggle(id:string){
   onselect(selected.includes(id)?selected.filter(value=>value!==id):[...selected,id]);
 }
 function changeCuisine(value:string){
   onselect([...selected.filter(id=>!catalog.cuisines.includes(id)),...(value?[value]:[])]);
 }
</script>

<details class="nutrition-notice quick-preferences">
 <summary>Dodaj brze naputke</summary>
 {#each catalog.groups as group (group.id)}
   <details>
     <summary>{group.label}</summary>
     {#if group.id==='preparation'}
       <div class="nutrition-actions" role="group" aria-label="Najdulje vrijeme pripreme">
         {#each [10,20,30] as limit}
           <button type="button" class="btn" aria-pressed={minutes===limit} onclick={()=>ontime(minutes===limit?undefined:limit)}>Do {limit} min</button>
         {/each}
       </div>
     {/if}
     <div class="nutrition-fields">
       {#each group.items.filter(item=>!catalog.cuisines.includes(item.id)) as option (option.id)}
         <label class="nutrition-check">
           <input type="checkbox" checked={selected.includes(option.id)} onchange={()=>toggle(option.id)}/>
           {option.label}
         </label>
       {/each}
       {#if group.id==='budget'}
         <label class="nutrition-check">
           <input type="checkbox" checked={stockOnly} onchange={event=>onstock(event.currentTarget.checked)}/>
           Samo iz mojih zaliha
         </label>
       {/if}
       {#if group.id==='flavor'}
         <label><span>Kuhinja</span>
           <select aria-label="Kuhinja" value={cuisine} onchange={event=>changeCuisine(event.currentTarget.value)}>
             <option value="">Svejedno</option>
             {#each group.items.filter(item=>catalog.cuisines.includes(item.id)) as item (item.id)}
               <option value={item.id}>{item.label}</option>
             {/each}
           </select>
         </label>
       {/if}
     </div>
   </details>
 {/each}
</details>
{#if active.length||stockOnly}
  <div class="nutrition-actions" role="group" aria-label="Odabrani brzi naputci">
    {#if stockOnly}
      <button type="button" class="btn" aria-label="Ukloni naputak Samo iz mojih zaliha" onclick={()=>onstock(false)}>Samo iz mojih zaliha · ×</button>
    {/if}
    {#each active as item (item.id)}
      <button type="button" class="btn" aria-label={'Ukloni naputak '+item.label} onclick={()=>toggle(item.id)}>{item.label} · ×</button>
    {/each}
  </div>
{/if}

<style>
 .quick-preferences details { border-top:1px solid var(--line); }
 .quick-preferences details .nutrition-fields { padding-bottom:.5rem; }
 .quick-preferences button[aria-pressed=true] { border-color:var(--cyan); }
</style>
