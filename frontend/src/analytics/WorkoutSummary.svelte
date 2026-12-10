<script lang="ts">
 import type { Snippet } from 'svelte';
 let {name, date, tempo, pulse, effort, action}: {
   name: string; date: string; tempo: string | null; pulse: string | null;
   effort: string | null; action?: Snippet;
 } = $props();
 const formatter = new Intl.DateTimeFormat('hr-HR', {day:'numeric', month:'long', year:'numeric', timeZone:'UTC'});
</script>

<header class="workout">
 <div class="heading">
  <time datetime={date}>{formatter.format(new Date(date+'T12:00:00Z'))}</time>
  <h4>{name}</h4>
  {#if action}{@render action()}{/if}
 </div>
 <dl aria-label="Mjerenja treninga">
  {#if tempo !== null}<div><dt>Tempo</dt><dd>{tempo}</dd></div>{/if}
  {#if pulse !== null}<div><dt>Puls</dt><dd>{pulse}</dd></div>{/if}
  {#if effort !== null}<div><dt>Napor</dt><dd>{effort} <small>RPE</small></dd></div>{/if}
 </dl>
</header>

<style>
 .workout {display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:1rem 2rem;
   padding:clamp(1rem,2.4vw,1.8rem);margin:.75rem 0 1.25rem;border-radius:1rem;
   background:linear-gradient(115deg,color-mix(in srgb,var(--mint) 12%,var(--surface)),var(--surface) 75%);
   border:1px solid color-mix(in srgb,var(--mint) 24%,var(--line))}
 .heading {flex:1 1 19rem;min-width:0}
 time {color:var(--mint);font-size:.875rem}
 .heading h4 {font-size:clamp(1.15rem,2.2vw,1.65rem);line-height:1.22;margin:.35rem 0;letter-spacing:-.025em}
 .heading :global(a) {display:inline-flex;align-items:center;min-height:44px}
 dl {display:flex;flex-wrap:wrap;gap:.8rem 1.25rem;margin:0}
 dl div {display:grid;align-content:start;gap:.15rem}
 dt,small {font-size:.8rem;color:var(--muted)}
 dd {font-size:1.1rem;font-weight:650;margin:0;white-space:nowrap}
</style>
