<script lang="ts">
 import {tick} from 'svelte';
 import {fmt, locationLabels, type Lot} from '../lib/nutritionApi';
 import SupplementDialog from './SupplementDialog.svelte';
 import {limitStockList} from './stockList';
 import FoodIcon from './FoodIcon.svelte';
 import './stock.css';

 let {lots, busy, save, focusAfterSave}:{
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
   const problem=await save(lot,new FormData(event.currentTarget as HTMLFormElement));
   if(problem){error=problem;return}
   selected=null;
   await tick();
   // A correction to zero or a full transfer may remove the original trigger.
   focusAfterSave(lot.id);
 }
</script>

{#if lots.length>6}<small class="count">Ukupno {lots.length} · Pomakni popis za ostale</small>{/if}
<ul class="stock-cards food-lots" use:limitStockList={6} class:limited={lots.length>6} aria-label="Namirnice na stanju">
 {#each lots as lot (lot.id)}
  <li>
   <div class="food-heading">
    <FoodIcon name={lot.name}/>
    <div class="stock-identity" id={'stock-lot-'+lot.id}>
     <strong title={lot.name}>{lot.name}</strong>
     <small>{locationLabels[lot.location]}</small>
     <span class="balance">{fmt(lot.quantity,3)} {unitLabel(lot.unit)}</span>
    </div>
   </div>
   {#if lot.availableQuantity==null || Number(lot.availableQuantity)!==Number(lot.quantity)}
    <small>Raspoloživo {fmt(lot.availableQuantity,3)}{lot.availableQuantity==null?'':' '+unitLabel(lot.unit)}</small>
   {/if}
   <small class="received">
    {#if lot.receivedOn}
     <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round">
      <rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18"/>
     </svg>
     <time datetime={lot.receivedOn} title="Datum primitka ili pripreme">{received(lot.receivedOn)}</time>
    {:else}Datum nije poznat{/if}
   </small>
   <button type="button" class="stock-actions" aria-haspopup="dialog" aria-describedby={'stock-lot-'+lot.id}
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
     <span>Primitak ili priprema · <time datetime={selected.receivedOn}>{received(selected.receivedOn)}</time></span>
    {:else}
     <span>Datum nije poznat pa zaliha nije uključena u raspoloživu količinu.</span>
    {/if}
   </div>
   <form class="nutrition-form" onsubmit={submit}>
    <label>Operacija
     <select name="kind" bind:value={kind} disabled={busy}>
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
 .food-heading{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:12px;--food-icon-size:44px}
 @media(max-width:600px){
  .food-heading{gap:6px;--food-icon-size:clamp(24px,7vw,34px)}
 }
 .count{color:var(--muted);font-size:.82rem;line-height:1.45}
 .stock-identity strong{display:-webkit-box;-webkit-line-clamp:2;line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
 .received{display:flex;align-items:center;gap:5px;font-variant-numeric:tabular-nums}
 .received svg{flex:none}
 .stock-actions{
  display:flex;align-items:center;gap:6px;min-height:44px;
  background:transparent;border-inline:0;border-bottom:0;padding:6px 0;text-align:left;
  color:var(--muted);font-family:inherit;font-weight:600;cursor:pointer;overflow-wrap:anywhere;
 }
 .stock-actions::before{
  content:'';flex:none;border-block:4px solid transparent;border-left:7px solid currentColor;
 }
 .stock-actions:hover{color:var(--cyan)}
 .stock-actions:focus-visible{outline-offset:0;border-radius:4px}
 .lot-summary{display:grid;gap:4px;overflow-wrap:anywhere;color:var(--muted);font-size:.9rem;line-height:1.45}
 .lot-summary time{display:inline-block}
 .lot-summary strong{font-size:1rem;color:var(--text)}
</style>
