<script lang="ts">
  import type { Series } from './model';
  import Report from './Report.svelte';
  import Personal from './Personal.svelte';
  let { personal, offline = false, note = '', showReadings = $bindable(false) }: {personal: Series | null; offline?: boolean; note?: string; showReadings?: boolean} = $props();
</script>

{#if personal?.analysis}
  <nav aria-label="Prikaz Pulse Ox">
    <button aria-pressed={!showReadings} onclick={()=>showReadings=false}>Osobna analiza</button>
    <button aria-pressed={showReadings} onclick={()=>showReadings=true}>Mjerenja</button>
  </nav>
  <div hidden={showReadings}><Personal series={personal}/></div>
{/if}
<!-- Both panels retain their local selections until the global date changes. -->
<div hidden={!!personal?.analysis && !showReadings}>
  <Report {personal} {offline} {note}/>
</div>

<style>
  [hidden] {display:none!important}
  nav {display:flex;gap:3px;padding:4px;margin:0 0 clamp(12px,1.4vw,22px);border-radius:var(--studio-ui-radius-card,14px);border:1px solid var(--ui-edge);background:var(--ui-panel);width:fit-content;max-width:100%;box-sizing:border-box}
  nav button {cursor:pointer;font:630 15px/1.28 var(--studio-font);min-height:var(--studio-ui-touch,44px);background:transparent;color:var(--ui-soft);border:none;border-radius:var(--studio-ui-radius-card,14px);padding:8px 16px}
  nav button:hover {background:var(--ui-raised);color:var(--ui-ink)}
  nav button[aria-pressed=true] {background:var(--ui-raised);color:var(--ui-teal)}
  nav button:focus-visible {outline:2px solid var(--ui-blue);outline-offset:1px}
  @media(max-width:500px){nav {width:auto} nav button {flex:1 1 auto;padding:6px 5px;font-size:14px}}
</style>
