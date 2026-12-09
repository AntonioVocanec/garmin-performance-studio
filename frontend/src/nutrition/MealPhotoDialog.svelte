<script lang="ts">
  import {onMount,tick} from 'svelte';
  import MealPhotoPreview from './MealPhotoPreview.svelte';
  import {dailyRevision} from '../lib/dailyNutritionCache';
  import {requestJson} from '../lib/api';
  import {prepareMealImage} from '../lib/mealImage';
  let {date,meal,label,photos,limit,initial,onchange,onclose}:{
    date:string;meal:string;label:string;photos:string[];limit:number;initial:string|null;
    onchange:(day:string,meal:string,ids:string[],revision:number)=>void;onclose:()=>void;
  }=$props();
  let dialog:HTMLDialogElement,gallery=$state<HTMLInputElement>(),camera=$state<HTMLInputElement>();
  let selected=$state<string|null>(null), picking=$state(false), adding=$state(false), removing=$state(false);
  let progress=$state(''),error=$state(''),touch=$state(false), retryFile=$state<File|null>(null), jpeg:Blob|null=null, key='', target:string|null=null;
  let startX=0,startY=0;
  const deleteKeys=new Map<string,string>();
  const current=$derived(photos.includes(selected??'')?selected:photos[0]);
  const index=$derived(photos.indexOf(current??''));
  const api='/api/nutrition/meal-photos/';
  onMount(()=>{selected=initial;picking=initial===null;adding=picking;touch=navigator.maxTouchPoints>0||matchMedia('(any-pointer:coarse)').matches;dialog.showModal()});
  function move(step:number){
    if(progress||picking||!photos.length)return;
    selected=photos[(index+step+photos.length)%photos.length];removing=false;error='';
  }
  function choose(add:boolean){adding=add;picking=true;error='';removing=false;retryFile=null;jpeg=null}
  function pick(event:Event){
    const input=event.currentTarget as HTMLInputElement,file=input.files?.[0];input.value='';
    if(!file||progress)return;
    retryFile=file;jpeg=null;key=crypto.randomUUID();target=adding?null:current??null;void save();
  }
  async function save(){
    if(!retryFile||progress)return;
    const day=date, slot=meal, notify=onchange;
    error='';
    try{
      progress='Pripremam fotografiju…';
      if(retryFile.size>20*1024*1024)throw new Error('Odaberi sliku manju od 20 MB.');
      if(!jpeg)jpeg=await prepareMealImage(retryFile).catch(()=>{throw new Error('Slika se ne može pročitati. Odaberi JPEG ili PNG.')});
      progress='Spremam fotografiju…';
      const revision=dailyRevision();
      const {data}=await requestJson<{data:{photoId:string;photos:string[]}}>(api+day+'/'+slot+(target?'?replace='+encodeURIComponent(target):''),{
        method:'POST',signal:AbortSignal.timeout(45000),body:jpeg,headers:{'Content-Type':'image/jpeg','Idempotency-Key':key}});
      const thumb=new Image();thumb.src=api+data.photoId+'?thumb=true';await thumb.decode().catch(()=>{});
      notify(day,slot,data.photos,revision);
      selected=data.photoId;retryFile=null;jpeg=null;picking=false;
      await tick();if(initial===null&&dialog.isConnected)dialog.close();
    }catch(cause){error=cause instanceof Error?cause.message:'Fotografiju nije moguće spremiti.'}
    finally{progress=''}
  }
  async function remove(){
    if(!current||progress)return;
    const day=date, slot=meal, notify=onchange;
    error='';progress='Uklanjam fotografiju…';
    try{
      const revision=dailyRevision();
      const deleteKey=deleteKeys.get(current)??crypto.randomUUID();deleteKeys.set(current,deleteKey);
      const {data}=await requestJson<{data:{photos:string[]}}>(api+day+'/'+slot+'/'+current,{method:'DELETE',signal:AbortSignal.timeout(45000),headers:{'Idempotency-Key':deleteKey}});
      notify(day,slot,data.photos,revision);removing=false;selected=data.photos[Math.min(index,data.photos.length-1)]??null;
      if(!data.photos.length&&dialog.isConnected)dialog.close();
    }catch(cause){error=cause instanceof Error?cause.message:'Fotografiju nije moguće ukloniti.'}
    finally{progress=''}
  }
</script>

<dialog class="panel nutrition-dialog" bind:this={dialog} {onclose} aria-labelledby="meal-photo-title"
  onkeydown={e=>{if(e.key==='ArrowRight')move(1);if(e.key==='ArrowLeft')move(-1)}}>
  <div class="meal-dialog-header"><h3 id="meal-photo-title">Fotografije · {label}</h3>
    <button class="btn" type="button" onclick={()=>dialog.close()}>Zatvori</button></div>
  {#if picking}
    <p>{adding?'Dodaj fotografiju obroka':'Zamijeni fotografiju'} · {date}</p>
    <input aria-label="Datoteka iz galerije" hidden type="file" accept="image/*" bind:this={gallery} onchange={pick}/>
    <button class="btn" disabled={!!progress} onclick={()=>gallery?.click()}>Odaberi iz galerije</button>
    {#if touch}<input hidden type="file" accept="image/*" capture="environment" bind:this={camera} onchange={pick}/>
      <button class="btn" disabled={!!progress} onclick={()=>camera?.click()}>Fotografiraj</button>{/if}
    {#if initial&&photos.length}<button class="btn" disabled={!!progress} onclick={()=>{picking=false;error='';retryFile=null;jpeg=null}}>Natrag</button>{/if}
  {:else if current}
    <div role="group" aria-label="Pregled fotografije"
      ontouchstart={e=>{startX=e.touches[0].clientX;startY=e.touches[0].clientY}}
      ontouchend={e=>{const dx=e.changedTouches[0].clientX-startX;if(Math.abs(dx)>45&&Math.abs(dx)>Math.abs(e.changedTouches[0].clientY-startY))move(dx<0?1:-1)}}>
      {#key current}<MealPhotoPreview src={api+current} {label}/>{/key}
    </div>
    {#if photos.length>1}<div class="pager"><button class="btn" aria-label="Prethodna fotografija" onclick={()=>move(-1)}>‹</button>
      <span>{index+1} / {photos.length}</span><button class="btn" aria-label="Sljedeća fotografija" onclick={()=>move(1)}>›</button></div>{/if}
    {#if removing}<p>Ukloniti ovu fotografiju?</p><button class="btn" disabled={!!progress} onclick={remove}>Potvrdi uklanjanje</button>
      <button class="btn" disabled={!!progress} onclick={()=>removing=false}>Odustani</button>
    {:else}
      {#if photos.length<limit}<button class="btn" onclick={()=>choose(true)}>Dodaj fotografiju</button>{/if}
      <button class="btn" onclick={()=>choose(false)}>Zamijeni fotografiju</button><button class="btn" onclick={()=>removing=true}>Ukloni fotografiju</button>
    {/if}
  {/if}
  {#if progress}<p role="status">{progress}</p>{/if}
  {#if error}<p role="alert">{error}</p>{#if picking&&retryFile}<button class="btn" onclick={save}>Pokušaj ponovno</button>{/if}{/if}
</dialog>
<style>
  .pager{display:flex;align-items:center;justify-content:center;gap:12px}
  button{min-height:44px;min-width:44px}
</style>
