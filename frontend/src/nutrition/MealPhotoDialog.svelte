<script lang="ts">
 import PhotoSourceActions from "./PhotoSourceActions.svelte";
  import {onMount,tick} from 'svelte';
  import MealPhotoPreview from './MealPhotoPreview.svelte';
  import {dailyRevision} from '../lib/dailyNutritionCache';
  import {requestJson} from '../lib/api';
  import {prepareMealImage} from '../lib/mealImage';
  let {date,meal,label,photos,limit,initial,onchange,onclose}:{
    date:string;meal:string;label:string;photos:string[];limit:number;initial:string|null;
    onchange:(day:string,meal:string,ids:string[],revision:number)=>void;onclose:()=>void;
  }=$props();
  let dialog:HTMLDialogElement;
  let selected=$state<string|null>(null), picking=$state(false), adding=$state(false);
  let progress=$state(''),error=$state(''), retryFile=$state<File|null>(null), jpeg:Blob|null=null, key='';
  type PhotoIntent={day:string;slot:string;id:string;action:'remove'|'replace'};
  let intent=$state<PhotoIntent|null>(null);
  let startX=0,startY=0;
  let scrollRoot:HTMLElement|null=null, openingScroll=0;
  const deleteKeys=new Map<string,string>();
  const current=$derived(photos.includes(selected??'')?selected:photos[0]);
  const index=$derived(photos.indexOf(current??''));
  const ownsIntent=$derived(!!intent&&intent.day===date&&intent.slot===meal&&intent.id===current);
  function own(action:PhotoIntent['action']){return current?{day:date,slot:meal,id:current,action}:null}
  $effect(()=>{if(intent&&!ownsIntent&&!progress){
    intent=null;picking=false;retryFile=null;jpeg=null;error='Fotografija je u međuvremenu uklonjena ili zamijenjena.';
  }});
  const api='/api/nutrition/meal-photos/';
  onMount(()=>{scrollRoot=document.getElementById('app-content');openingScroll=scrollRoot?.scrollTop??0;selected=initial;picking=initial===null;adding=picking;dialog.showModal()});
  function closeGallery(){
    onclose();
    void tick().then(()=>{if(scrollRoot?.isConnected)scrollRoot.scrollTop=openingScroll});
  }
  function move(step:number){
    if(progress||picking||!photos.length)return;
    selected=photos[(index+step+photos.length)%photos.length];intent=null;error='';
  }
  function choose(add:boolean){intent=add?null:own('replace');if(!add&&!intent)return;adding=add;picking=true;error='';retryFile=null;jpeg=null}
  function pick(file:File){
    if(progress||!picking||(!adding&&(!ownsIntent||intent?.action!=='replace')))return;
    retryFile=file;jpeg=null;key=crypto.randomUUID();void save();
  }
  async function save(){
    if(!retryFile||progress||(!adding&&(!ownsIntent||intent?.action!=='replace')))return;
    const day=date, slot=meal, notify=onchange, target=adding?null:intent!.id;
    error='';
    try{
      progress='Pripremam fotografiju…';
      if(retryFile.size>20*1024*1024)throw new Error('Odaberi sliku manju od 20 MB.');
      if(!jpeg)jpeg=await prepareMealImage(retryFile).catch(()=>{throw new Error('Slika se ne može pročitati. Odaberi JPEG ili PNG.')});
      if(target&&(!ownsIntent||intent?.id!==target))return;
      progress='Spremam fotografiju…';
      const revision=dailyRevision();
      const {data}=await requestJson<{data:{photoId:string;photos:string[]}}>(api+day+'/'+slot+(target?'?replace='+encodeURIComponent(target):''),{
        method:'POST',signal:AbortSignal.timeout(45000),body:jpeg,headers:{'Content-Type':'image/jpeg','Idempotency-Key':key}});
      const thumb=new Image();thumb.src=api+data.photoId+'?thumb=true';await thumb.decode().catch(()=>{});
      notify(day,slot,data.photos,revision);
      intent=null;selected=data.photoId;retryFile=null;jpeg=null;picking=false;
      await tick();if(initial===null&&dialog.isConnected)dialog.close();
    }catch(cause){error=cause instanceof Error?cause.message:'Fotografiju nije moguće spremiti.'}
    finally{progress=''}
  }
  async function remove(){
    if(!intent||intent.action!=='remove'||!ownsIntent||progress)return;
    const {day,slot,id}=intent, notify=onchange;
    error='';progress='Uklanjam fotografiju…';
    try{
      const revision=dailyRevision();
      const deleteKey=deleteKeys.get(id)??crypto.randomUUID();deleteKeys.set(id,deleteKey);
      const {data}=await requestJson<{data:{photos:string[]}}>(api+day+'/'+slot+'/'+id,{method:'DELETE',signal:AbortSignal.timeout(45000),headers:{'Idempotency-Key':deleteKey}});
      notify(day,slot,data.photos,revision);intent=null;selected=data.photos[Math.min(index,data.photos.length-1)]??null;
      if(!data.photos.length&&dialog.isConnected)dialog.close();
    }catch(cause){error=cause instanceof Error?cause.message:'Fotografiju nije moguće ukloniti.'}
    finally{progress=''}
  }
</script>

<dialog class="panel nutrition-dialog" bind:this={dialog} onclose={closeGallery} aria-labelledby="meal-photo-title"
  onkeydown={e=>{if(e.key==='ArrowRight')move(1);if(e.key==='ArrowLeft')move(-1)}}>
  <div class="meal-dialog-header"><h3 id="meal-photo-title">Fotografije · {label}</h3>
    <button class="btn" type="button" onclick={()=>dialog.close()}>Zatvori</button></div>
  {#if picking}
    <p>{adding?'Dodaj fotografiju obroka':'Zamijeni fotografiju'} · {date}</p>
    <PhotoSourceActions label="Datoteka iz galerije" disabled={!!progress} onpick={pick}/>
    {#if initial&&photos.length}<button class="btn" disabled={!!progress} onclick={()=>{intent=null;picking=false;error='';retryFile=null;jpeg=null}}>Natrag</button>{/if}
  {:else if current}
    <div role="group" aria-label="Pregled fotografije"
      ontouchstart={e=>{startX=e.touches[0].clientX;startY=e.touches[0].clientY}}
      ontouchend={e=>{const dx=e.changedTouches[0].clientX-startX;if(Math.abs(dx)>45&&Math.abs(dx)>Math.abs(e.changedTouches[0].clientY-startY))move(dx<0?1:-1)}}>
      {#key current}<MealPhotoPreview src={api+current} {label}/>{/key}
    </div>
    {#if photos.length>1}<div class="pager"><button class="btn" aria-label="Prethodna fotografija" onclick={()=>move(-1)}>‹</button>
      <span>{index+1} / {photos.length}</span><button class="btn" aria-label="Sljedeća fotografija" onclick={()=>move(1)}>›</button></div>{/if}
    {#if intent?.action==='remove'&&ownsIntent}<p>Ukloniti ovu fotografiju?</p><button class="btn" disabled={!!progress} onclick={remove}>Potvrdi uklanjanje</button>
      <button class="btn" disabled={!!progress} onclick={()=>intent=null}>Odustani</button>
    {:else}
      {#if photos.length<limit}<button class="btn" onclick={()=>choose(true)}>Dodaj fotografiju</button>{/if}
      <button class="btn" onclick={()=>choose(false)}>Zamijeni fotografiju</button><button class="btn" onclick={()=>{intent=own('remove');error=''}}>Ukloni fotografiju</button>
    {/if}
  {/if}
  {#if progress}<p role="status">{progress}</p>{/if}
  {#if error}<p role="alert">{error}</p>{#if picking&&retryFile}<button class="btn" onclick={save}>Pokušaj ponovno</button>{/if}{/if}
</dialog>
<style>
  .pager{display:flex;align-items:center;justify-content:center;gap:var(--nutrition-space-3,12px)}
  button{min-height:var(--nutrition-touch,44px);min-width:var(--nutrition-touch,44px)}
</style>
