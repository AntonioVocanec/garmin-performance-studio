<script lang="ts">
  import type { Series } from './model';
  import Report from './Report.svelte';
  import Personal from './Personal.svelte';
  let { personal, offline = false, note = '' }: {personal: Series | null; offline?: boolean; note?: string} = $props();
  let showReadings = $state(false);
</script>

  {#if personal?.analysis}
    <nav aria-label="Prikaz Pulse Ox">
      <button aria-pressed={!showReadings} onclick={()=>showReadings=false}>Osobna analiza</button>
      <button aria-pressed={showReadings} onclick={()=>showReadings=true}>Mjerenja · 28 dana</button>
    </nav>
    <div hidden={showReadings}><Personal series={personal}/></div>
  {/if}
  {#if !personal?.analysis || showReadings}<Report {personal} {offline} {note}/>{/if}

<style>
  nav {display:flex;gap:3px;padding:3px;margin:0 0 15px;border-radius:14px;border:1px solid #2a404e;background:#0b1621;width:fit-content}
  nav button {cursor:pointer;font:600 14px "Segoe UI",system-ui,sans-serif;min-height:44px;background:transparent;color:#a9bfce;border:none;border-radius:10px;padding:0 16px}
  nav button:hover {background:#1b3241;color:#fff}
  nav button[aria-pressed=true] {background:#183d40;color:#51e4c4}
  nav button:focus-visible {outline:2px solid #7ddfff}
  @media(max-width:480px){nav {width:auto} nav button {flex:1;padding:0 5px;font-size:13px}}
</style>
