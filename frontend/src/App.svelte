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
    Nema mrežne veze. Namjeru treninga i osjećaj možeš spremiti na ovom uređaju.
  </div>
{/if}

<style>
  .connectivity {
    max-width: min(1444px, calc(100% - 28px));
    margin: 12px auto 0;
    padding: 10px 14px;
    border: 1px solid #7d6130;
    border-radius: 10px;
    background: #2a2111;
    color: #f2ca71;
    font-size: var(--text-detail);
  }
</style>
