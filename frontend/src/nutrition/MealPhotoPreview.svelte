<script lang="ts">
  let {src, label}: {src: string; label: string} = $props();
  let ready = $state(false);
  let failed = $state(false);
  let attempt = $state(0);

  async function reveal(event: Event) {
    const image = event.currentTarget as HTMLImageElement;
    try {
      await image.decode();
      if (image.isConnected) ready = true;
    } catch {
      if (image.isConnected) failed = true;
    }
  }

  function retry() {
    failed = false;
    attempt += 1;
  }
</script>

<div class="frame">
  {#if !ready}<img src={src + '?thumb=true'} alt="" aria-hidden="true"/>{/if}
  {#key attempt}
    <img {src} alt={'Fotografija obroka ' + label} class="original" class:ready
      onload={reveal} onerror={() => failed = true}/>
  {/key}
  {#if failed}
    <div class="failure">
      <span role="status">Fotografiju nije moguće učitati.</span>
      <button class="btn" type="button" onclick={retry}>Pokušaj ponovno</button>
    </div>
  {/if}
</div>

<style>
  .frame { position: relative; width: 100%; height: min(55dvh, 32rem); margin: .75rem auto; touch-action: pan-y; }
  img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
  .original { opacity: 0; }
  .ready { opacity: 1; }
  .failure { position: absolute; inset: auto 0 0; display: flex; align-items: center; justify-content: center;
    flex-wrap: wrap; gap: .5rem; padding: .5rem; background: var(--panel, var(--ui-panel)); }
  button { min-height: var(--nutrition-touch,44px); }
</style>
