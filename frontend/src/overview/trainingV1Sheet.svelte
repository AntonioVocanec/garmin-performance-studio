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
    border-radius:18px;border:1px solid #34515d;background:#101f28;color:#ecf6fb;box-shadow:0 20px 70px #0009;
    overscroll-behavior:contain;overflow:auto;line-height:1.45;overflow-wrap:anywhere;letter-spacing:normal
  }
  dialog::backdrop{background:#030b0ed9;backdrop-filter:blur(4px)}
  .summary{display:flex;align-items:center;justify-content:space-between;gap:var(--studio-ui-space-panel,14px);border-bottom:1px solid var(--line);padding:12px 20px;position:sticky;top:0;background:#13252e;z-index:3}
  .summary h2{margin:0;font-size:21px;line-height:1.2;font-weight:680;letter-spacing:-.03em}
  button.dismiss{width:42px;height:42px;flex-shrink:0;display:grid;place-items:center;padding:0;background:#21343f;border:0;border-radius:var(--studio-ui-radius-card,14px);color:#c5dbe6}
  .body{padding:20px}
  @media(max-width:600px){.summary{padding:10px 14px}.summary h2{font-size:19px}.body{padding:14px}}
</style>
