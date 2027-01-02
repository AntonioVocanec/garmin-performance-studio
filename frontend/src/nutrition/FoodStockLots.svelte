<script lang="ts">
 import {tick} from 'svelte';
 import {fmt, locationLabels, type Lot} from '../lib/nutritionApi';
 import SupplementDialog from './SupplementDialog.svelte';
 let {lots, busy, save, focusAfterSave, showNames=false}:{
   showNames?:boolean;
   lots:Lot[];
   busy:boolean;
   save:(lot:Lot, data:FormData)=>Promise<string>;
   focusAfterSave:(id:string)=>void;
 }=$props();

 const unitLabel=(unit:string)=>unit==='piece'?'kom':unit==='portion'?'porcija':unit;
 const dateFormat=new Intl.DateTimeFormat('hr-HR',{day:'numeric', month:'numeric', year:'numeric', timeZone:'UTC'});
 const received=(day:string)=>dateFormat.format(new Date(day+'T00:00:00Z'));
 let selected=$state<Lot|null>(null);
 let kind=$state('waste'), error=$state('');

 function open(lot:Lot){
   selected=lot;
   kind='waste';
   error='';
 }
 async function submit(event:SubmitEvent){
   event.preventDefault();
   if(!selected || busy)return;
   const lot=selected;
   error='';
   const data=new FormData(event.currentTarget as HTMLFormElement);
   if(kind==='adjustments' && Number(String(data.get('quantity')).replace(',','.'))>Number(lot.quantity)){
     error='Za povećanje zalihe odaberi „Dopuni” uz namirnicu.';
     return;
   }
   const problem=await save(lot,data);
   if(problem){error=problem;return}
   selected=null;
   await tick();
   // A correction to zero or a full transfer may remove the original trigger.
   focusAfterSave(lot.id);
 }
</script>

<ul class="food-lots" aria-label="Stanje po lokacijama">
 {#each lots as lot (lot.id)}
  <li>
   <div class="lot" id={'stock-lot-'+lot.id}>
    {#if showNames}<strong>{lot.name}</strong>{/if}
    <span>{locationLabels[lot.location]} · <b>{fmt(lot.quantity,3)} {unitLabel(lot.unit)}</b></span>
    {#if lot.availableQuantity==null || Number(lot.availableQuantity)!==Number(lot.quantity)}
     <small>Raspoloživo {fmt(lot.availableQuantity,3)}{lot.availableQuantity==null?'':' '+unitLabel(lot.unit)}</small>
    {/if}
    <small>
     {#if lot.receivedOn}
      <span>Na zalihi od</span>
      <time datetime={lot.receivedOn} title="Datum početka zalihe na ovoj lokaciji">{received(lot.receivedOn)}</time>
     {:else}Datum nije poznat{/if}
    </small>
   </div>
   <button type="button" class="btn stock-actions" aria-haspopup="dialog" aria-describedby={'stock-lot-'+lot.id}
     onclick={()=>open(lot)}>Detalji i radnje</button>
  </li>
 {/each}
</ul>

{#if selected}
 <SupplementDialog title="Detalji zalihe" {busy} close={()=>selected=null}>
   <div class="lot-summary">
    <strong>{selected.name}</strong>
    <span>{locationLabels[selected.location]} · Na stanju {fmt(selected.quantity,3)} {unitLabel(selected.unit)}</span>
    <span>Raspoloživo {fmt(selected.availableQuantity,3)}{selected.availableQuantity==null?'':' '+unitLabel(selected.unit)}</span>
    {#if selected.receivedOn}
     <span>Na zalihi od · <time datetime={selected.receivedOn}>{received(selected.receivedOn)}</time></span>
    {:else}
     <span>Datum nije poznat pa zaliha nije uključena u raspoloživu količinu.</span>
    {/if}
   </div>
   <form class="nutrition-form" onsubmit={submit}>
    <label>Operacija
     <select name="kind" bind:value={kind} onchange={()=>error=''} disabled={busy}>
      <option value="waste">Otpad</option>
      <option value="transfers">Premjesti količinu</option>
      <option value="adjustments">Postavi ispravno stanje</option>
     </select>
    </label>
    <label>{kind==='adjustments'?'Ispravno stanje':'Količina'} · {unitLabel(selected.unit)}
     <input name="quantity" required inputmode="decimal" disabled={busy}/>
    </label>
    {#if kind==='transfers'}
     <label>Lokacija
      <select name="location" required disabled={busy}>
       <option value="">Odaberi odredište</option>
       {#each Object.entries(locationLabels) as [key,label]}
        {#if key!==selected.location}<option value={key}>{label}</option>{/if}
       {/each}
      </select>
     </label>
    {/if}
    <label>Razlog<input name="reason" required maxlength="300" disabled={busy}/></label>
    {#if error}<p role="alert" class="error">{error}</p>{/if}
    <button class="btn nutrition-primary" disabled={busy}>Potvrdi promjenu</button>
   </form>
 </SupplementDialog>
{/if}

<style>
 .food-lots{list-style:none;padding:0;margin:0 0 14px}
 .food-lots li{display:flex;align-items:center;justify-content:space-between;gap:6px 12px;
  flex-wrap:wrap;padding:10px 0;border-bottom:1px solid var(--line)}
 .food-lots li:first-child{padding-top:0}
 .lot{display:grid;min-width:0;gap:2px;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
 .lot b{color:var(--cyan)}
 .lot small{color:var(--muted);font-size:var(--nutrition-text-detail,var(--text-detail))}
 .stock-actions{font-size:var(--nutrition-text-detail,var(--text-detail));min-height:var(--nutrition-touch,44px)}
 .lot-summary{display:grid;gap:4px;overflow-wrap:anywhere;color:var(--muted);font-size:.9rem;line-height:1.45}
 .lot-summary time{display:inline-block}
 .lot-summary strong{font-size:var(--studio-control);color:var(--text)}
</style>
