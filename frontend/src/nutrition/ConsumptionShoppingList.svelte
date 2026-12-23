<script lang="ts">
  import {tick} from 'svelte';
  import {fmt, locationLabels, nutritionApi as api, type Shopping, type ShoppingItem} from '../lib/nutritionApi';

  let {update, busy, calendarDay, onwrite}: {
    update:{id:string;focus:boolean};
    busy:boolean;
    calendarDay:string;
    onwrite:(work:()=>Promise<unknown>)=>Promise<void>;
  } = $props();

  const unitLabel=(unit:string)=>unit==='piece'?'kom':unit==='portion'?'porcija':unit;
  let list=$state<Shopping>();
  let heading=$state<HTMLHeadingElement>();
  let failureNotice=$state<HTMLDivElement>();
  let loading=$state(true);
  let failed=$state(false);
  let retry=$state(0);

  type ItemDraft={quantity:string;packageSize:string;checked:boolean};
  let drafts=$state<Record<string,Partial<ItemDraft>>>({});
  let shownId='';
  const acknowledged=new Map<string,{version:number;sent:ItemDraft}>();
  function editFields(data:FormData):ItemDraft{
    return {quantity:String(data.get('quantity')??''),packageSize:String(data.get('packageSize')??''),checked:data.has('checked')};
  }
  function rememberDraft(event:Event,id:string){
    const field=event.target;
    if(!(field instanceof HTMLInputElement))return;
    drafts[id]??={};
    const draft=drafts[id];
    if(field.name==='quantity'||field.name==='packageSize')draft[field.name]=field.value;
    else if(field.name==='checked')draft.checked=field.checked;
  }

  $effect(()=>{
    const {id,focus}=update;
    if(id!==shownId){shownId=id;drafts={};acknowledged.clear();}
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
      for(const row of match.items){
        const ack=acknowledged.get(row.id);
        if(!ack||row.version<=ack.version)continue;
        const draft=drafts[row.id];
        if(draft){
          for(const k of ['quantity','packageSize','checked'] as const){
            if(draft[k]===ack.sent[k])delete draft[k];
          }
          if(!Object.keys(draft).length)delete drafts[row.id];
        }
        acknowledged.delete(row.id);
      }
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
    const sent=editFields(data),listId=shownId;
    return onwrite(async()=>{
      const result=await api(`/shopping/items/${item.id}`,'PATCH',{
        ...sent,packageSize:sent.packageSize||null,expectedVersion:item.version,
      });
      if(shownId===listId)acknowledged.set(item.id,{version:item.version,sent});
      return result;
    });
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
        <summary>{item.name} · {fmt(item.quantity,3)} {unitLabel(item.unit)} · {item.received?'zaprimljeno':item.checked?'kupljeno':'za kupnju'}</summary>
        {#if !item.received}
          <form class="nutrition-form" oninput={event=>rememberDraft(event,item.id)} onsubmit={event=>edit(event,item)}>
            <label>Potrebna količina<input name="quantity" value={drafts[item.id]?.quantity??item.quantity} required inputmode="decimal"/></label>
            <label>Veličina pakiranja<input name="packageSize" value={drafts[item.id]?.packageSize??item.packageSize??''} inputmode="decimal"/></label>
            {#if item.packageSize}<p>Pakiranja: {fmt(Math.ceil(Math.round(Number(item.quantity)*1000)/Math.round(Number(item.packageSize)*1000)),0)}</p>{/if}
            <label class="nutrition-check"><input type="checkbox" name="checked" checked={drafts[item.id]?.checked??item.checked}/>Kupljeno (još ne mijenja inventar)</label>
            <button class="btn" disabled={busy||loading}>Spremi stavku</button>
          </form>
          <details>
            <summary>Zaprimi kupljeno u inventar</summary>
            {#if item.archived}<p class="quiet">Primitak vraća namirnicu u aktivni katalog.</p>{/if}
            <form class="nutrition-form" onsubmit={event=>receive(event,item)}>
              <label>Datum stvarnog primitka<input type="date" name="receivedOn" value={calendarDay} required/></label>
              <label>Stvarno primljena količina · {unitLabel(item.unit)}<input name="quantity" value={item.quantity} required inputmode="decimal"/></label>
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
