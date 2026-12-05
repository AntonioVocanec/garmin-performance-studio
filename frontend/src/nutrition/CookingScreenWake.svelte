<script lang="ts">
 import {onDestroy} from 'svelte';

 const supported=typeof navigator!=='undefined'&&typeof navigator.wakeLock?.request==='function';
 let enabled=$state(false);
 let status=$state<'idle'|'pending'|'active'|'paused'|'unavailable'>('idle');
 let sentinel:WakeLockSentinel|undefined;
 let revision=0;

 function release(){
   revision++;
   const lock=sentinel;
   sentinel=undefined;
   if(lock&&!lock.released)void lock.release().catch(()=>{});
 }

 async function acquire(){
   if(!enabled||!supported||document.hidden||sentinel||status==='pending')return;
   const request=++revision;
   status='pending';
   try{
     const lock=await navigator.wakeLock.request('screen');
     if(request!==revision||!enabled||document.hidden){
       if(!lock.released)await lock.release();
       return;
     }
     if(lock.released){
       status='paused';
       return;
     }
     sentinel=lock;
     status='active';
     lock.addEventListener('release',()=>{
       if(sentinel!==lock)return;
       sentinel=undefined;
       status='paused';
     },{once:true});
   }catch{
     if(request===revision)status='unavailable';
   }
 }

 function visibilityChanged(){
   if(!enabled)return;
   if(document.hidden){
     release();
     status='paused';
   }else void acquire();
 }

 function toggle(event:Event){
   enabled=(event.currentTarget as HTMLInputElement).checked;
   if(enabled)void acquire();
   else{
     release();
     status='idle';
   }
 }

 onDestroy(release);
</script>

<svelte:document onvisibilitychange={visibilityChanged}/>
<div class="wake-setting">
 <label class="nutrition-check">
   <input type="checkbox" role="switch" checked={enabled} disabled={!supported} onchange={toggle}/>
   Zadrži zaslon uključenim
 </label>
 {#if !supported}
   <small class="quiet">Dostupno na podržanim preglednicima preko sigurne veze (HTTPS).</small>
 {:else if enabled}
   <small class="quiet" role="status">
     {#if status==='active'}Zaslon ostaje uključen dok je vodič otvoren.
     {:else if status==='pending'}Uključujem zadržavanje zaslona…
     {:else if status==='paused'}Zadržavanje zaslona je privremeno prekinuto.
     {:else if status==='unavailable'}Preglednik trenutačno ne može zadržati zaslon uključenim.
     {/if}
   </small>
 {/if}
</div>

<style>
 .wake-setting {display:grid;gap:.2rem}
 .wake-setting label {margin:0}
</style>
