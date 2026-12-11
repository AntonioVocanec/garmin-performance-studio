<script lang="ts">
 import {onMount} from "svelte";
 import {openCamera,finishCamera} from "./cameraReturn";
 let {label,onpick,disabled=false}: {label:string;onpick:(file:File)=>void;disabled?:boolean}=$props();
 let gallery:HTMLInputElement, camera:HTMLInputElement;
 let mobileCamera=$state(false);
 onMount(()=>{
   const agent=navigator.userAgent;
   mobileCamera=/Android|iPhone|iPad|iPod/i.test(agent)
     || (/Macintosh/i.test(agent)&&navigator.maxTouchPoints>1);
 });
 function pick(event:Event){
   const input=event.currentTarget as HTMLInputElement;
   const file=input.files?.[0];
   input.value='';
   if(input===camera)finishCamera();
   if(file&&!disabled)onpick(file);
 }
</script>

<div class="photo-source-actions" role="group" aria-label={`Izvor fotografije · ${label}`}>
 <input hidden type="file" accept="image/*" aria-label={label} bind:this={gallery} onchange={pick}/>
 {#if mobileCamera}<input hidden type="file" accept="image/*" capture="environment" aria-label={'Kamera · '+label} bind:this={camera} onchange={pick} oncancel={finishCamera}/>{/if}
 <button class="btn" type="button" {disabled} onclick={()=>gallery.click()}>Odaberi iz galerije</button>
 {#if mobileCamera}<button class="btn" type="button" {disabled} onclick={()=>openCamera(camera)}>Fotografiraj</button>{/if}
</div>

<style>
 .photo-source-actions{display:flex;flex-wrap:wrap;gap:6px;min-width:0}
 .photo-source-actions button{min-height:44px}
</style>
