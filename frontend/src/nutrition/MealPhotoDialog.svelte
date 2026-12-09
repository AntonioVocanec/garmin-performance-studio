<script lang="ts">
  import {onMount} from 'svelte';
  import {changedNutrition} from '../lib/dailyNutritionCache';
  import {requestJson} from '../lib/api';
  import {prepareMealImage} from '../lib/mealImage';
  import {nutritionApi} from '../lib/nutritionApi';

  let {date,meal,label,photoId,onchange,onclose}:{
    date:string;meal:string;label:string;photoId:string|null;onchange:(day:string,meal:string,id:string|null)=>void;onclose:()=>void;
  }=$props();
  let dialog:HTMLDialogElement;
  let busy=$state(false),error=$state(''),removing=$state(false);
  const endpoint=$derived('/meal-photos/'+date+'/'+meal);
  onMount(()=>{dialog.showModal()});

  async function save(event:Event){
    const input=event.currentTarget as HTMLInputElement;
    const file=input.files?.[0];
    input.value='';
    if(!file||busy)return;
    busy=true;
    error='';
    try{
      if(file.size>20*1024*1024)throw new Error('Odaberi sliku manju od 20 MB.');
      const jpeg=await prepareMealImage(file).catch(()=>{throw new Error('Slika se ne može pročitati. Odaberi JPEG ili PNG.')});
      const result=await requestJson<{data:{photoId:string}}>('/api/nutrition'+endpoint,{
        method:'PUT',body:jpeg,headers:{'Content-Type':'image/jpeg'},
      });
      changedNutrition('diary:'+date);
      onchange(date,meal,result.data.photoId);
      removing=false;
    }catch(cause){error=cause instanceof Error?cause.message:'Fotografiju nije moguće spremiti.'}
    finally{busy=false}
  }
  async function remove(){
    busy=true;
    error='';
    try{
      await nutritionApi(endpoint,'DELETE');
      onchange(date,meal,null);
      removing=false;
    }catch(cause){error=cause instanceof Error?cause.message:'Fotografiju nije moguće ukloniti.'}
    finally{busy=false}
  }
</script>

<dialog class="panel nutrition-dialog" bind:this={dialog} {onclose} oncancel={event=>{if(busy)event.preventDefault()}}
  aria-labelledby="meal-photo-title">
  <div class="meal-dialog-header">
    <h3 id="meal-photo-title">Fotografija obroka · {label}</h3>
    <button class="btn" type="button" disabled={busy} onclick={()=>dialog.close()}>Zatvori</button>
  </div>
  {#if photoId}<img src={'/api/nutrition/meal-photos/'+photoId} alt={'Fotografija obroka '+label}/>{/if}
  <p class="quiet">Fotografija se sprema u dnevnik za {date} bez AI analize.</p>
  <label>{photoId?'Zamijeni fotografiju':'Odaberi fotografiju'}
    <input type="file" accept="image/*" disabled={busy} onchange={save}/>
  </label>
  {#if photoId}
    {#if removing}
      <p>Ukloniti fotografiju s ovog obroka?</p>
      <button class="btn" type="button" disabled={busy} onclick={remove}>Potvrdi uklanjanje</button>
      <button class="btn" type="button" disabled={busy} onclick={()=>removing=false}>Odustani</button>
    {:else}
      <button class="btn" type="button" disabled={busy} onclick={()=>removing=true}>Ukloni fotografiju</button>
    {/if}
  {/if}
  {#if busy}<p role="status">Obrađujem fotografiju…</p>{/if}
  {#if error}<p role="alert">{error}</p>{/if}
</dialog>

<style>
  img{display:block;width:auto;max-width:100%;max-height:65dvh;object-fit:contain;margin:.75rem auto}
  label{margin-block:.75rem}
</style>
