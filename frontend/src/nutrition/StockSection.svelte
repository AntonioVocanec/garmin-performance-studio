<script lang="ts">
 import type {Snippet} from 'svelte';

 let {count, children}:{
  count:number|null;
  children:Snippet;
 }=$props();
</script>

<section class="panel stock-panel supplement-stock" aria-labelledby="supplement-stock-title">
 <header>
  <div class="stock-title">
   <h3 id="supplement-stock-title" tabindex="-1">Katalog dodataka</h3>
   {#if count!==null}<span aria-hidden="true">·</span><span class="stock-count">{count}</span>{/if}
  </div>
 </header>
 {@render children()}
</section>

<style>
 .panel.stock-panel{
  display:grid;align-content:start;gap:var(--nutrition-space-3,12px);min-width:0;
  container:stock / inline-size;
 }
 .stock-title{display:flex;align-items:center;min-width:0;gap:var(--nutrition-space-2,8px)}
 .stock-title h3{margin:0;font-size:var(--studio-control);font-weight:650;line-height:1.3}
 .stock-count{
  color:var(--text);font-size:var(--nutrition-text-detail,var(--text-detail));font-weight:650;line-height:1.5;font-variant-numeric:tabular-nums;
 }
 .stock-panel :global(.stock-empty){
  margin:0;padding:16px;border:1px dashed var(--line);border-radius:var(--nutrition-radius-card,14px);text-align:center;color:var(--muted);
 }

</style>
