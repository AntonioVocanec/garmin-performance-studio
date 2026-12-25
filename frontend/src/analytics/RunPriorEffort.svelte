<script lang="ts">
 import type {Lap} from './RunRepeats.svelte';
 import type {Link} from './RunTransitions.svelte';
 import {previousWork} from '../lib/runPositions';
 import {formatPace} from '../lib/runProgression';
 import {numberText as fmt} from '../lib/analyticsApi';
 let {work,links,number,title}:{work:Lap[];links:Link[];number:number;title:string}=$props();
 const prior=$derived(previousWork(work,links,number));
 function duration(seconds:number){
   const n=Math.round(seconds);
   return Math.floor(n/60)+':'+String(n%60).padStart(2,'0');
 }
</script>

<div class="effort">
 <strong>{title} · prije #{number}</strong>
 {#if prior.count}
  <div class="grid">
   <span>Radne dionice <b>{prior.count} · {fmt(prior.meters,0)} m</b></span>
   <span>Vrijeme rada <b>{duration(prior.seconds)}</b></span>
   <span>Tempo rada <b>{prior.pace==null?'—':formatPace(prior.pace)+' min/km'}</b></span>
   <span>Medijan pulsa <b>{prior.pulse==null?'—':fmt(prior.pulse)+' bpm'}</b></span>
   <span>Aktivni oporavak <b>{duration(prior.active)}</b></span>
   <span>Odmori <b>{duration(prior.rest)}</b></span>
  </div>
  <details>
   <summary>Prethodne dionice · {prior.entries.length}</summary>
   {#each prior.entries as entry}
    {@const r=entry.lap}
    <p>#{r.number} · {entry.easy?'lakša':'radna'} · {fmt(r.meters,0)} m · {duration(r.seconds)} · {formatPace(r.pace)} min/km · {r.pulse==null?'puls —':fmt(r.pulse)+' bpm'}{r.rest!=null?' · odmor '+duration(r.rest):''}</p>
   {/each}
  </details>
 {:else}<p>Prvo ponavljanje nema prethodnih radnih dionica.</p>{/if}
</div>

<style>
 .effort{border-top:1px solid var(--line);padding:.6rem 0;font-size:var(--studio-ui-text-detail,var(--text-detail));min-width:0}
 strong{color:var(--mint)}
 .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(126px,100%),1fr));gap:.6rem;margin:.5rem 0;color:var(--muted)}
 b{display:block;color:var(--text);font-variant-numeric:tabular-nums}
 summary{min-height:var(--studio-ui-touch,44px);align-content:center;color:var(--cyan);cursor:pointer}
 p{margin:.4rem 0}
</style>
