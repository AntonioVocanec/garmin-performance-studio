<script lang="ts">
 import type {Snippet} from 'svelte';

 let {count, actions, children}:{
  count:number|null;
  actions:Snippet;
  children:Snippet;
 }=$props();
</script>

<section class="panel stock-panel supplement-stock" aria-labelledby="supplement-stock-title">
 <header>
  <div class="stock-title">
   <h3 id="supplement-stock-title" tabindex="-1">Dodaci prehrani</h3>
   {#if count!==null}<span class="stock-count">{count}</span>{/if}
  </div>
  <div class="stock-tools">{@render actions()}</div>
 </header>
 {@render children()}
</section>

<style>
 .panel.stock-panel{
  display:grid;align-content:start;gap:12px;min-width:0;
  padding:14px 0 0;border:0;border-top:1px solid var(--line);border-radius:0;
  background:transparent;box-shadow:none;container:stock / inline-size;
 }
 header,.stock-title,.stock-tools{display:flex;align-items:center;min-width:0;gap:8px}
 header{justify-content:space-between;flex-wrap:wrap}
 .stock-title h3{margin:0;letter-spacing:-.02em;line-height:1.3}
 .stock-count{
  display:grid;place-items:center;min-width:24px;padding:2px 6px;border-radius:8px;background:var(--surface-hi);
  color:#bcd1d7;font-size:var(--text-caption);font-weight:600;line-height:1.5;font-variant-numeric:tabular-nums;
 }
 .stock-tools{flex-wrap:wrap}
 .stock-panel :global(.stock-empty){
  margin:0;padding:16px;border:1px dashed var(--line);border-radius:14px;text-align:center;color:var(--muted);
 }
 @container stock (max-width:34rem){
  .stock-title h3{font-size:1.063rem}
  .stock-tools{gap:6px}
  .stock-tools :global(.nutrition-create){padding-inline:10px;font-size:var(--text-detail);gap:5px}
  .stock-tools :global(.stock-camera){min-width:44px}
  .stock-tools :global(.stock-camera span){display:none}
 }
 @container stock (max-width:22rem){
  .stock-tools{width:100%}
  .stock-tools :global(.nutrition-create){flex:1;padding-inline:5px}
  .stock-tools :global(.stock-camera span){display:inline}
 }
</style>
