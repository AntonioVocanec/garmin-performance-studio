<script lang="ts">
  let {failed = false, retry}: {failed?: boolean; retry?: () => void} = $props();
</script>

{#if retry}
  <p role="status">Odjeljak se nije učitao.</p>
  <button type="button" class="btn" onclick={retry}>Pokušaj ponovno</button>
{:else if failed}
  <p role="alert">Ovaj alat trenutačno nije dostupan. Ponovno učitaj stranicu.</p>
{:else}
  <p class="quiet" role="status">Učitavam…</p>
{/if}
