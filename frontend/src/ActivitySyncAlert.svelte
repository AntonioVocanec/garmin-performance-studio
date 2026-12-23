<script lang="ts">
  import {onMount} from 'svelte';
  import {activityAlert,openActivitySettings,watchActivityStatus} from './lib/activityWorkerStatus';
  onMount(watchActivityStatus);
  let popup:HTMLDialogElement, trigger=$state<HTMLButtonElement>(), overlay=$state(false);
  function openSync(){
    if(document.querySelector<HTMLElement>('main.shell')?.dataset.activeView==='overview'){
      openActivitySettings.set(true);
    }else{
      // The exact same setting opens above the current tool. Switching shell tabs can discard unsaved forms.
      overlay=true;popup.showModal();
    }
  }
  function restore(){
    overlay=false;
    (trigger?.isConnected?trigger:document.querySelector<HTMLElement>('[role=tab][aria-selected=true]'))?.focus({preventScroll:true});
  }
</script>
<div class="sync-notice" aria-live="polite">
  {#if $activityAlert}<button type="button" bind:this={trigger} aria-label={$activityAlert==='storage'?'Otvori postavke za provjeru spremljenog stanja sinkronizacije':$activityAlert==='auth'?'Provjeri Garmin prijavu u postavkama sinkronizacije aktivnosti':'Otvori postavke zaustavljene sinkronizacije aktivnosti'} onclick={openSync}>
    <span aria-hidden="true">!</span>{$activityAlert==='storage'?'Provjeri stanje dopune':$activityAlert==='auth'?'Provjeri Garmin prijavu':'Sinkronizacija je stala'}
  </button>{/if}
</div>
<dialog bind:this={popup} id="gps-activity-sync-dialog" aria-labelledby="sync-pref-title" onclose={restore}>
  {#if overlay}
    <header><h2 id="sync-pref-title">Postavke Pregleda · Garmin</h2><button type="button" aria-label="Zatvori postavke" onclick={()=>popup.close()}>Zatvori</button></header>
    {#await import('./overview/ActivitySyncSettings.svelte')}<p role="status">Učitavam postavke.</p>
    {:then module}<module.default/>
    {:catch}<p role="status">Postavke se nisu učitale. Zatvori ovaj prozor i pokušaj ponovno.</p>{/await}
  {/if}
</dialog>
<style>
  .sync-notice:empty{display:none}
  .sync-notice{display:flex;justify-content:center;max-width:100%;padding:0 6px}
  .sync-notice button{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:4px 12px;color:#ffe0a2;background:#2c2313;border:1px solid #867142;border-radius:10px;font:inherit;cursor:pointer}
  .sync-notice span{font-weight:bold}button:focus-visible{outline:2px solid currentColor;outline-offset:1px}
  dialog{width:min(580px,calc(100% - 24px));max-width:100%;max-height:90dvh;overflow:auto;overscroll-behavior:contain;margin:auto;padding:16px;background:var(--panel,#11242d);color:#eff9fc;border:1px solid #395362;border-radius:14px;text-align:start}
  dialog::backdrop{background:#0009}header{display:flex;align-items:center;justify-content:space-between;gap:12px}
  h2{margin:0;font-size:1.15rem}header button{min-height:44px;color:inherit;font:inherit;cursor:pointer}
</style>