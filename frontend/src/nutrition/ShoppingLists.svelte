<script lang="ts">
  import {tick} from 'svelte';
  import {fmt, locationLabels, nutritionApi as api, type Food, type Shopping, type ShoppingItem} from '../lib/nutritionApi';

  let {update, busy, calendarDay, onwrite}: {
    update:{focusId?:string};
    busy:boolean;
    calendarDay:string;
    onwrite:(work:()=>Promise<unknown>)=>Promise<void>;
  } = $props();

  let lists=$state<Shopping[]>([]);
  let loading=$state(true);
  let failed=$state(false);
  let failureNotice=$state<HTMLDivElement>();
  let retry=$state(0);
  let manualList=$state('');
  let foods=$state<Food[]>();
  let foodError=$state(false);

  $effect(()=>{
    const {focusId}=update;
    const controller=new AbortController();
    const {signal}=controller;
    // Retry only the read, even if the previous create request already succeeded.
    retry;
    loading=true;
    failed=false;
    api<Shopping[]>('/shopping/lists','GET',undefined,signal).then(async data=>{
      if(signal.aborted)return;
      lists=data;
      loading=false;
      if(focusId){
        await tick();
        if(!signal.aborted)document.getElementById('shopping-list-'+focusId)?.focus();
      }
    }).catch(async()=>{
      if(signal.aborted)return;
      failed=true;
      loading=false;
      await tick();
      if(focusId&&!signal.aborted)failureNotice?.focus();
    });
    return ()=>controller.abort();
  });

  // Only a manual addition needs the full catalogue. Share it across the lists.
  $effect(()=>{
    if(!manualList||foods)return;
    const controller=new AbortController();
    const {signal}=controller;
    foodError=false;
    api<Food[]>('/foods','GET',undefined,signal).then(data=>{
      if(!signal.aborted)foods=data;
    }).catch(()=>{if(!signal.aborted)foodError=true});
    return ()=>controller.abort();
  });

  function formData(event:SubmitEvent){
    event.preventDefault();
    return new FormData(event.currentTarget as HTMLFormElement);
  }
  function add(event:SubmitEvent,list:Shopping){
    const data=formData(event);
    return onwrite(()=>api(`/shopping/lists/${list.id}/items`,'POST',{
      foodId:data.get('foodId'),quantity:data.get('quantity'),packageSize:data.get('packageSize')||null,
    }));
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
    {update.focusId?'Popis je spremljen. ':''}Ne mogu učitati popise za kupovinu.
    <button type="button" class="btn" onclick={()=>retry++}>Pokušaj ponovno</button>
  </div>
{:else if loading && !lists.length}
  <p class="quiet" role="status">Učitavam popise…</p>
{:else}
  {#each lists as list (list.id)}
    <article class="panel" aria-busy={loading}>
      <h3 id={'shopping-list-'+list.id} tabindex="-1">{list.name}</h3>
      <details name="manual-shopping" ontoggle={event=>{
        if(event.currentTarget.open)manualList=list.id;
        else if(manualList===list.id)manualList='';
      }}>
        <summary>Ručno dodaj namirnicu</summary>
        {#if manualList===list.id}
          {#if foodError}
            <p role="alert">Katalog nije dostupan. Ponovno otvori ručni unos za novi pokušaj.</p>
          {:else if foods}
            <form class="nutrition-form" onsubmit={event=>add(event,list)}>
              <label>Namirnica<select name="foodId" required>
                <option value="">Odaberi</option>
                {#each foods as food}<option value={food.id}>{food.name} · {food.unit}</option>{/each}
              </select></label>
              <label>Količina<input name="quantity" required inputmode="decimal"/></label>
              <label>Veličina pakiranja<input name="packageSize" inputmode="decimal"/></label>
              <button class="btn" disabled={busy||loading}>Dodaj na listu</button>
            </form>
          {:else}
            <p class="quiet" role="status">Učitavam namirnice…</p>
          {/if}
        {/if}
      </details>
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
    <p class="quiet">Nema spremljenih popisa za kupovinu.</p>
  {/each}
{/if}

<style>
  h3 {scroll-margin-block:6rem 9rem;overflow-wrap:anywhere}
  article > details + details {margin-top:.5rem}
  article > details.nutrition-notice {padding:.25rem .85rem}
  form {padding-block:.5rem;grid-template-columns:minmax(0,1fr)}
</style>
