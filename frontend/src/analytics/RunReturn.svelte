<script lang="ts">
 import {useNotes} from '../lib/runNotes.svelte';
 const notes=useNotes();
 async function go(){
  await notes.activate?.('similar');
  const target=document.querySelector<HTMLElement>('#run-analysis-panel [aria-label="Zaključak o trčanju"]');
  target?.focus({preventScroll:true});
  target?.scrollIntoView({block:'start'});
 }
</script>
<button class="back" onclick={go}>↑ Natrag na zaključak</button>
<style>
 .back{border:none;background:none;cursor:pointer;color:var(--cyan);font:inherit;font-size:.88rem;min-height:var(--studio-ui-touch,44px);padding:0;text-align:left}
</style>
