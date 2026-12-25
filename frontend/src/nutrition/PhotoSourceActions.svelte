<script lang="ts">
 import {onDestroy,onMount,tick} from 'svelte';
 let {label,onpick,disabled=false}: {label:string;onpick:(file:File)=>void;disabled?:boolean}=$props();
 let gallery:HTMLInputElement;
 let dialog:HTMLDialogElement=$state()!, video:HTMLVideoElement=$state()!, frame:HTMLCanvasElement=$state()!;
 let mobile=$state(false), ready=$state(false), busy=$state(false), error=$state('');
 let frozen=$state(false), preview=$state(''), photo:File|undefined, stream:MediaStream|undefined, generation=0;

 onMount(()=>{
   const agent=navigator.userAgent;
   mobile=/Android|iPhone|iPad|iPod/i.test(agent)||(/Macintosh/i.test(agent)&&navigator.maxTouchPoints>1);
 });
 function stopStream(){
   stream?.getTracks().forEach(track=>track.stop());
   stream=undefined;
   if(video)video.srcObject=null;
   ready=false;
 }
 function reset(){
   generation++;
   stopStream();
   if(preview)URL.revokeObjectURL(preview);
   preview='';photo=undefined;frozen=false;busy=false;
 }
 onDestroy(reset);
 function pick(event:Event){
   const input=event.currentTarget as HTMLInputElement;
   const file=input.files?.[0];
   input.value='';
   if(file&&!disabled)onpick(file);
 }
 async function start(){
   reset();error='';
   if(!navigator.mediaDevices?.getUserMedia){
     error='Kamera u aplikaciji zahtijeva sigurnu HTTPS vezu. Možeš odabrati sliku iz galerije.';
     return;
   }
   if(!dialog.open)dialog.showModal();
   const attempt=generation;
   busy=true;
   try{
     const acquired=await navigator.mediaDevices.getUserMedia({
       audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1600},height:{ideal:1200}},
     });
     if(attempt!==generation||!dialog.open){
       acquired.getTracks().forEach(track=>track.stop());
       return;
     }
     stream=acquired;
     await tick();
     if(attempt!==generation)return;
     video.srcObject=acquired;
     await video.play();
   }catch{
     if(attempt!==generation)return;
     reset();dialog.close();
     error='Kamera se ne može otvoriti. Provjeri dopuštenje za kameru ili odaberi sliku iz galerije.';
   }finally{
     if(attempt===generation)busy=false;
   }
 }
 async function capture(){
   if(!ready||busy||!video.videoWidth)return;
   const attempt=generation;
   busy=true;
   try{
     const canvas=frame;
     if(!canvas)throw new Error();
     const scale=Math.min(1,1800/Math.max(video.videoWidth,video.videoHeight));
     canvas.width=Math.max(1,Math.round(video.videoWidth*scale));
     canvas.height=Math.max(1,Math.round(video.videoHeight*scale));
     const context=canvas.getContext('2d');
     if(!context)throw new Error();
     context.drawImage(video,0,0,canvas.width,canvas.height);
     // Show the actual captured frame before the device encodes the JPEG.
     frozen=true;
     stopStream();
     await tick();
     if(attempt!==generation||!dialog.open)return;
     await new Promise<void>(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
     if(attempt!==generation||!dialog.open)return;
     const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/jpeg',.9));
     if(attempt!==generation||!dialog.open)return;
     if(!blob)throw new Error();
     photo=new File([blob],'snimka.jpg',{type:'image/jpeg'});
     preview=URL.createObjectURL(photo);
   }catch{
     if(attempt===generation)error='Snimanje nije uspjelo. Pokušaj ponovno ili odaberi sliku iz galerije.';
   }finally{
     if(attempt===generation)busy=false;
   }
 }
 function confirm(){
   if(!photo||disabled)return;
   const file=photo;
   dialog.close();
   reset();
   onpick(file);
 }
</script>

<div class="photo-source-actions" role="group" aria-label={`Izvor fotografije · ${label}`}>
 <input hidden type="file" accept="image/*" aria-label={label} bind:this={gallery} onchange={pick}/>
 <button class="btn" type="button" {disabled} onclick={()=>gallery.click()}>Odaberi iz galerije</button>
 {#if mobile}
   <button class="btn" type="button" {disabled} onclick={start}>Fotografiraj</button>
   <dialog class="panel nutrition-dialog camera-preview" aria-label="Kamera" bind:this={dialog} onclose={reset}>
    <h3>Kamera</h3>
    {#if preview}<img src={preview} alt="Pregled snimke"/>
    {:else}
     <div class="camera-frame">
      <video bind:this={video} hidden={frozen} playsinline muted aria-label="Pregled kamere" onloadeddata={()=>{if(stream&&video.srcObject===stream)ready=true}}></video>
      <div class="captured-frame" hidden={!frozen} role="img" aria-label="Pregled snimke"><canvas bind:this={frame} data-camera-snapshot></canvas></div>
      {#if busy&&!ready&&!frozen}<p role="status">Pripremam kameru…</p>{/if}
     </div>
    {/if}
    {#if frozen&&busy}<p role="status">Pripremam fotografiju.</p>{/if}
    {#if error}<p role="alert">{error}</p>{/if}
    <div class="photo-source-actions">
     {#if preview||frozen}
       <button class="btn nutrition-primary" type="button" disabled={!preview||busy} onclick={confirm}>Koristi fotografiju</button>
       <button class="btn" type="button" onclick={start}>Snimi ponovno</button>
     {:else}
       <button class="btn nutrition-primary" type="button" disabled={!ready||busy} onclick={capture}>Snimi fotografiju</button>
     {/if}
     <button class="btn" type="button" onclick={()=>dialog.close()}>Odustani</button>
    </div>
   </dialog>
 {/if}
</div>
{#if error&&!dialog?.open}<p role="alert">{error}</p>{/if}

<style>
 .photo-source-actions{display:flex;flex-wrap:wrap;gap:6px;min-width:0}
 .photo-source-actions button{min-height:var(--nutrition-touch,44px)}
 .camera-preview{width:min(calc(100% - 24px),32rem)}
 .camera-frame{position:relative}
 .camera-frame p{position:absolute;inset:0;display:grid;place-items:center;margin:0}
 video{aspect-ratio:4/3}
 video,img,canvas{display:block;width:100%;max-height:55dvh;object-fit:contain;background:var(--bg);border-radius:var(--nutrition-radius-control,10px);margin-block:8px}
 video[hidden],.captured-frame[hidden]{display:none}
</style>
