<script lang="ts">
 let {label,onpick,disabled=false}: {label:string;onpick:(file:File)=>void;disabled?:boolean}=$props();
 let gallery:HTMLInputElement, camera:HTMLInputElement;
 function pick(event:Event){
   const input=event.currentTarget as HTMLInputElement;
   const file=input.files?.[0];
   input.value='';
   if(file&&!disabled)onpick(file);
 }
</script>

<div class="photo-source-actions" role="group" aria-label={`Izvor fotografije · ${label}`}>
 <input hidden type="file" accept="image/*" aria-label={label} bind:this={gallery} onchange={pick}/>
 <input hidden type="file" accept="image/*" capture="environment" aria-label={'Kamera · '+label} bind:this={camera} onchange={pick}/>
 <button class="btn" type="button" {disabled} onclick={()=>gallery.click()}>Odaberi iz galerije</button>
 <button class="btn" type="button" {disabled} onclick={()=>camera.click()}>Fotografiraj</button>
</div>

<style>
 .photo-source-actions{display:flex;flex-wrap:wrap;gap:6px;min-width:0}
 .photo-source-actions button{min-height:44px}
</style>
