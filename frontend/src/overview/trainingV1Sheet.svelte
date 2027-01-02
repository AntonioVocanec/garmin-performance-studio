<script lang="ts">
  import {onMount,type Snippet} from 'svelte';
  import Mark from './Mark.svelte';

  let {title,close,children}:{title:string;close:()=>void;children:Snippet}=$props();
  let dialog:HTMLDialogElement;
  onMount(()=>{
    dialog.showModal();
    return ()=>{if(dialog?.open)dialog.close()};
  });
  function background(e:PointerEvent){
    if (e.target!==dialog)return;
    const r=dialog.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();
  }
</script>

<dialog bind:this={dialog} onclose={close} onpointerdown={background} aria-label={title} class="training-dialog">
  <div class="summary">
    <h2>{title}</h2>
    <button type="button" class="dismiss" aria-label="Zatvori" onclick={()=>dialog.close()}><Mark name="close" size={20}/></button>
  </div>
  <div class="body">{@render children()}</div>
</dialog>

<style>
  dialog.training-dialog{
    margin:auto;position:fixed;inset:0;padding:0;max-width:none;width:min(670px,calc(100vw - 22px));max-height:90dvh;
    border-radius:var(--studio-ui-radius-dialog);border:1px solid var(--ui-edge);background:var(--ui-panel);color:var(--ui-ink);box-shadow:var(--ui-popup);
    overscroll-behavior:contain;overflow:auto;line-height:1.45;overflow-wrap:anywhere;letter-spacing:normal
  }
  dialog::backdrop{background:var(--ui-scrim);backdrop-filter:blur(4px)}
  .summary{display:flex;align-items:center;justify-content:space-between;gap:var(--studio-ui-space-panel,14px);border-bottom:1px solid var(--line);padding:12px 20px;position:sticky;top:0;background:var(--ui-panel);z-index:3}
  .summary h2{margin:0;font-size:var(--studio-section);line-height:1.2;font-weight:650;letter-spacing:-.03em}
  button.dismiss{width:42px;height:42px;flex-shrink:0;display:grid;place-items:center;padding:0;background:var(--ui-raised);border:0;border-radius:var(--studio-ui-radius-card,14px);color:var(--ui-blue)}
  .body{padding:20px}
  @media(max-width:600px){.summary{padding:10px 14px}.summary h2{font-size:var(--studio-section)}.body{padding:14px}}
</style>
