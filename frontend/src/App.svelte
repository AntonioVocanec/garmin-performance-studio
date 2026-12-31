<script lang="ts">
  import { onMount } from "svelte";

  let offline = $state(false);

  onMount(() => {
    const updateConnection = () => (offline = !navigator.onLine);
    updateConnection();
    window.addEventListener("online", updateConnection);
    window.addEventListener("offline", updateConnection);

    if ("serviceWorker" in navigator && window.isSecureContext) {
      void navigator.serviceWorker.register(import.meta.env.PROD ? import.meta.env.VITE_GPS_OFFLINE_WORKER : "/service-worker.js").catch(() => undefined);
    }

    return () => {
      window.removeEventListener("online", updateConnection);
      window.removeEventListener("offline", updateConnection);
    };
  });
</script>

{#if offline}
  <div class="connectivity" role="status" aria-live="polite">
    Nema mrežne veze. Za nove podatke ponovno se poveži.
  </div>
{/if}

<style>
  .connectivity {
    max-width: min(1444px, calc(100% - 28px));
    margin: 12px auto 0;
    padding: 10px 14px;
    border: 1px solid var(--ui-edge);
    border-radius: 10px;
    background: var(--ui-panel);
    color: var(--ui-yellow);
    font-size: var(--text-detail);
  }
</style>
