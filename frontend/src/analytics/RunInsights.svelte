<script lang="ts">
 import {useNotes} from '../lib/runNotes.svelte';
 let {detailed=true}:{detailed?:boolean}=$props();
 const notes=useNotes();
 const labels={duel:'Provjera razlike',route:'Usporedba trase',pattern:'Osobno pitanje',model:'Puls i oporavak'};
 const actions={duel:'Razlika pulsa',route:'Usporedi rutu',pattern:'Provjeri obrazac',model:'Očekivani puls'};
 const keys=Object.keys(labels) as (keyof typeof labels)[];
</script>
{#if keys.some(key=>notes[key])}
 <div class="insights" aria-live="polite">
  {#each keys as key}
   {#if notes[key]}
    <div>
     <button onclick={()=>notes.reveal(key)}>{labels[key]} <span aria-hidden="true">↗</span></button>
     <p class:compact={!detailed}>{notes[key]}</p>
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
 .compact{font-size:.9rem;line-height:1.45}
 .shortcuts{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,8.6rem),1fr));column-gap:.45rem;margin-top:.4rem;font-size:.88rem}
 .shortcuts button{border-top:1px solid var(--line);padding:.25rem 0}
 .insights{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,19rem),1fr));gap:.8rem;margin:.5rem 0}
 .insights>div{border-top:1px solid var(--line);min-width:0;overflow-wrap:anywhere}
 p{margin:0;font-size:.95rem;line-height:1.55;text-wrap:pretty}
 button{min-width:0;white-space:normal;overflow-wrap:anywhere;background:transparent;color:var(--cyan);font:inherit;font-weight:650;min-height:44px;padding:0;border:none;text-align:left;cursor:pointer}
 button:hover{text-decoration:underline}
</style>
