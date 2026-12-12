<script lang="ts">
  import {tick} from 'svelte';
  import {fmt, locationLabels, nutritionApi as api, type Shopping, type ShoppingItem} from '../lib/nutritionApi';

  let {update, busy, calendarDay, onwrite}: {
    update:{id:string;focus:boolean};
    busy:boolean;
    calendarDay:string;
    onwrite:(work:()=>Promise<unknown>)=>Promise<void>;
  } = $props();

  let list=$state<Shopping>();
  let heading=$state<HTMLHeadingElement>();
  let failureNotice=$state<HTMLDivElement>();
  let loading=$state(true);
  let failed=$state(false);
  let retry=$state(0);

  $effect(()=>{
    const {id,focus}=update;
    const controller=new AbortController();
    const {signal}=controller;
    // A retry only reads the result and never repeats list creation.
    retry;
    loading=true;
    failed=false;
    api<Shopping[]>('/shopping/lists','GET',undefined,signal).then(async data=>{
      if(signal.aborted)return;
      const match=data.find(row=>row.id===id);
      if(!match||!Array.isArray(match.items)||!match.items.length||match.items.some(item=>
        !item?.id||!item.name?.trim()||!item.unit?.trim()||
        typeof item.quantity!=='string'||!/^\d+(?:\.\d+)?$/.test(item.quantity)||!Number.isFinite(Number(item.quantity))
      ))throw new Error('Popis nije dostupan.');
      list=match;
      loading=false;
      await tick();
      if(focus&&!signal.aborted)heading?.focus();
    }).catch(async()=>{
      if(signal.aborted)return;
      failed=true;
      loading=false;
      await tick();
      if(focus&&!signal.aborted)failureNotice?.focus();
    });
    return ()=>controller.abort();
  });

  function formData(event:SubmitEvent){
    event.preventDefault();
    return new FormData(event.currentTarget as HTMLFormElement);
  }
  function edit(event:SubmitEvent,item:ShoppingItem){
    const data=formData(event);
    return onwrite(()=>api(`/shopping/items/${item.id}`,'PATCH',{
      quantity:data.get('quantity'),packageSize:data.get('packageSize')||null,
      checked:data.get('checked')==='on',expectedVersion:item.version,
    }));
  }
  function receive(event:SubmitEvent,item:ShoppingItem){
    const data=formData(event);
    return onwrite(()=>api('/shopping/receive','POST',{
      itemId:item.id,quantity:data.get('quantity'),location:data.get('location'),
      cost:data.get('cost')||null,expectedVersion:item.version,receivedOn:data.get('receivedOn')||null,
    }));
  }
</script>

{#if failed}
  <div class="nutrition-notice" role="alert" bind:this={failureNotice} tabindex="-1">
    {update.focus?'Popis je spremljen. ':''}Ne mogu učitati popis za kupovinu.
    <button type="button" class="btn" onclick={()=>retry++}>Pokušaj ponovno</button>
  </div>
{:else if list}
  <article class="panel" aria-busy={loading}>
    <h3 bind:this={heading} tabindex="-1">{list.name}</h3>
    {#each list.items as item (item.id)}
      <details class="nutrition-notice">
        <summary>{item.name} · {fmt(item.quantity,3)} {item.unit} · {item.received?'zaprimljeno':item.checked?'kupljeno':'za kupnju'}</summary>
        {#if !item.received}
          <form class="nutrition-form" onsubmit={event=>edit(event,item)}>
            <label>Potrebna količina<input name="quantity" value={item.quantity} required inputmode="decimal"/></label>
            <label>Veličina pakiranja<input name="packageSize" value={item.packageSize??''} inputmode="decimal"/></label>
            {#if item.packageSize}<p>Pakiranja: {fmt(Math.ceil(Number(item.quantity)/Number(item.packageSize)),0)}</p>{/if}
            <label class="nutrition-check"><input type="checkbox" name="checked" checked={item.checked}/>Kupljeno (još ne mijenja inventar)</label>
            <button class="btn" disabled={busy||loading}>Spremi stavku</button>
          </form>
          <details>
            <summary>Zaprimi kupljeno u inventar</summary>
            {#if item.archived}<p class="quiet">Primitak vraća namirnicu u aktivni katalog.</p>{/if}
            <form class="nutrition-form" onsubmit={event=>receive(event,item)}>
              <label>Datum stvarnog primitka<input type="date" name="receivedOn" value={calendarDay} required/></label>
              <label>Stvarno primljena količina · {item.unit==='piece'?'kom':item.unit==='portion'?'porcija':item.unit}<input name="quantity" value={item.quantity} required inputmode="decimal"/></label>
              <label>Lokacija<select name="location">
                {#each Object.entries(locationLabels) as [key,label]}<option value={key}>{label}</option>{/each}
              </select></label>
              <label>Ukupna cijena · EUR<input name="cost" inputmode="decimal"/></label>
              <button class="btn" disabled={busy||loading}>Potvrdi prijem u inventar</button>
            </form>
          </details>
        {/if}
      </details>
    {/each}
  </article>
{:else}
  <p class="quiet" role="status">Učitavam popis…</p>
{/if}

<style>
  article {width:100%;max-width:52rem;min-width:0}
  h3 {scroll-margin-block:6rem 9rem;overflow-wrap:anywhere}
  article > details + details {margin-top:.5rem}
  article > details.nutrition-notice {padding:.25rem .85rem}
  form {padding-block:.5rem;grid-template-columns:minmax(0,1fr)}
</style>
