<script lang="ts">
 import {onDestroy,onMount} from "svelte";
 import {openCamera,finishCamera} from "./cameraReturn";
 let {label,onpick,disabled=false}: {label:string;onpick:(file:File)=>void;disabled?:boolean}=$props();
 let gallery:HTMLInputElement, camera=$state<HTMLInputElement>();
 let reading=$state(false), error=$state('');
 let destroyed=false;
 onDestroy(()=>{destroyed=true});
 let mobileCamera=$state(false);
 onMount(()=>{
   const agent=navigator.userAgent;
   mobileCamera=/Android|iPhone|iPad|iPod/i.test(agent)
     || (/Macintosh/i.test(agent)&&navigator.maxTouchPoints>1);
 });
 async function pick(event:Event){
   const input=event.currentTarget as HTMLInputElement;
   const file=input.files?.[0];
   if(!file||disabled||reading)return;
   error='';
   if(input!==camera){
     input.value='';
     onpick(file);
     return;
   }
   reading=true;
   try{
     if(file.size>20*1024*1024)throw new Error('Odaberi sliku manju od 20 MB.');
     // Read Android's temporary camera URI before clearing the native input.
     // A confirmed capture does not trigger a history traversal.
     const bytes=await file.arrayBuffer();
     if(!bytes.byteLength)throw new Error('Kamera nije vratila fotografiju. Pokušaj ponovno ili odaberi sliku iz galerije.');
     if(!destroyed)onpick(new File([bytes],file.name,{type:file.type,lastModified:file.lastModified}));
   }catch(cause){
     if(!destroyed)error=cause instanceof Error && cause.message.startsWith('Odaberi sliku') ? cause.message
       : 'Snimljenu fotografiju nije moguće učitati. Pokušaj ponovno ili odaberi sliku iz galerije.';
   }finally{
     input.value='';
     reading=false;
   }
 }
</script>

<div class="photo-source-actions" role="group" aria-label={`Izvor fotografije · ${label}`}>
 <input hidden type="file" accept="image/*" aria-label={label} bind:this={gallery} onchange={pick}/>
 {#if mobileCamera}<input hidden type="file" accept="image/*" capture="environment" aria-label={'Kamera · '+label} bind:this={camera} onchange={pick} oncancel={finishCamera}/>{/if}
 <button class="btn" type="button" disabled={disabled||reading} onclick={()=>gallery.click()}>Odaberi iz galerije</button>
 {#if mobileCamera}<button class="btn" type="button" disabled={disabled||reading} onclick={()=>{if(camera)openCamera(camera)}}>Fotografiraj</button>{/if}
</div>
{#if reading}<p role="status">Učitavam snimljenu fotografiju…</p>{/if}
{#if error}<p role="alert">{error}</p>{/if}

<style>
 .photo-source-actions{display:flex;flex-wrap:wrap;gap:6px;min-width:0}
 .photo-source-actions button{min-height:44px}
</style>
