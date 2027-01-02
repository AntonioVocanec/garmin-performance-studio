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
 </div>
 <dl aria-label="Mjerenja treninga">
  {#if tempo !== null}<div><dt>Tempo</dt><dd>{tempo}</dd></div>{/if}
  {#if pulse !== null}<div><dt>Puls</dt><dd>{pulse}</dd></div>{/if}
  {#if effort !== null}<div><dt>Napor</dt><dd>{effort} <small>RPE</small></dd></div>{/if}
 </dl>
 {#if action}<div class="action">{@render action()}</div>{/if}
</header>

<style>
 .workout {display:grid;grid-template-columns:minmax(0,1fr) auto;gap:.45rem 1.4rem;align-items:center;
   margin:1rem 0;padding:.75rem 0;font-variant-numeric:tabular-nums}
 .heading {min-width:0;overflow-wrap:anywhere}
 time {color:var(--mint);font-size:var(--studio-ui-text-detail,var(--text-detail));font-weight:600}
 .heading h4 {font-size:clamp(var(--studio-lead),2vw,var(--studio-number));line-height:1.28;margin:.3rem 0 0;letter-spacing:-.02em}
 .action :global(a) {display:inline-flex;align-items:center;min-height:var(--studio-ui-touch,44px);color:var(--cyan);text-underline-offset:.2rem}
 dl {display:flex;flex-wrap:wrap;gap:.6rem 1rem;margin:0}
 dl div {display:grid;align-content:start;gap:.2rem;padding-left:.8rem;border-left:2px solid var(--line)}
 dt,small {font-size:var(--studio-ui-text-detail,var(--text-detail));color:var(--muted)}
 dd {white-space:nowrap;font-size:1.1rem;font-weight:650;margin:0}
 @media(max-width:850px) {
  .workout {grid-template-columns:minmax(0,1fr);margin:.5rem 0;padding:.6rem 0 .25rem;gap:.75rem}
  dl {gap:.6rem;justify-content:space-between}
  dl div {padding:0;border:0}
  dd {font-size:var(--studio-control)}
 }
</style>
