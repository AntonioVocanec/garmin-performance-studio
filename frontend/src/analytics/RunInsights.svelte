<script lang="ts">
 import {useNotes} from '../lib/runNotes.svelte';
 const notes=useNotes();
 const labels={route:'Usporedba trase',pattern:'Osobno pitanje',model:'Puls i oporavak'};
 const actions={route:'Usporedi rutu',pattern:'Provjeri obrazac',model:'Očekivani puls'};
 const keys=Object.keys(labels) as (keyof typeof labels)[];
</script>
{#if notes.route||notes.pattern||notes.model}
 <div class="insights" aria-live="polite">
  {#each keys as key}
   {#if notes[key]}
    <div>
     <button onclick={()=>notes.reveal(key)}>{labels[key]} <span aria-hidden="true">↗</span></button>
     <p>{notes[key]}</p>
    </div>
   {/if}
  {/each}
 </div>
{/if}
{#if keys.some(key=>!notes[key])}
 <div class="shortcuts">
  {#each keys as key}
   {#if !notes[key]}<button onclick={()=>notes.reveal(key)}>{actions[key]} <span aria-hidden="true">↓</span></button>{/if}
  {/each}
 </div>
{/if}
<style>
 .shortcuts{display:flex;flex-wrap:wrap;gap:0 1rem;font-size:.88rem}
 .insights{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,19rem),1fr));gap:.8rem;margin:.5rem 0}
 .insights>div{border-top:1px solid var(--line);min-width:0;overflow-wrap:anywhere}
 p{margin:0;font-size:.95rem;line-height:1.55;text-wrap:pretty}
 button{background:transparent;color:var(--cyan);font:inherit;font-weight:650;min-height:44px;padding:0;border:none;text-align:left;cursor:pointer}
 button:hover{text-decoration:underline}
</style>
