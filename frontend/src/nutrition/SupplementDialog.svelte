<script lang="ts">
 import {onMount, type Snippet} from 'svelte';
 let {title, close, busy=false, showClose=true, children}: {title:string;close:()=>void;busy?:boolean;showClose?:boolean;children:Snippet} = $props();
 let dialog:HTMLDialogElement;
 onMount(()=>{
   const opener=document.activeElement instanceof HTMLElement ? document.activeElement : null;
   // A delayed native close from an unmounted dialog must not close a newer one.
   const nativeClose=()=>close(), element=dialog;
   element.addEventListener('close',nativeClose);
   element.showModal();
   return ()=>{element.removeEventListener('close',nativeClose);if(element.open)element.close();opener?.focus({preventScroll:true})};
 });
</script>

<dialog bind:this={dialog} class="panel nutrition-dialog" aria-label={title} oncancel={event=>{if(busy)event.preventDefault()}}>
 <header>
  <h3>{title}</h3>
  {#if showClose}<button class="btn" type="button" disabled={busy} onclick={close}>Zatvori</button>{/if}
 </header>
 <div class="content">
  {@render children()}
 </div>
</dialog>

<style>
 dialog{width:min(calc(100vw - 24px),42rem);max-height:calc(100dvh - 24px);padding:0;box-sizing:border-box;overflow:auto;overscroll-behavior:contain}
 header{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 16px;position:sticky;top:0;z-index:1;background:var(--surface);border-bottom:1px solid var(--line)}
 h3{margin:0;font-size:1.04rem;overflow-wrap:anywhere}
 button{min-height:44px}
 .content{padding:14px 16px}
</style>
