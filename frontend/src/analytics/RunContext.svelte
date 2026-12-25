<script module lang="ts">
 import {purposes,type Plan} from '../lib/runProgression';
 export type RunDetails = {
   plan?:Plan;
   review?:{rpe:number|null;feel:number|null;rpeSource:string|null;feelSource:string|null};
 };
 const source=(value:string|null)=>value==='manual'?'ručno':value;
</script>
<script lang="ts">
 import {watchFeelNames} from './WatchRating.svelte';
 let {run,compact=false,header=false}:{run:RunDetails;compact?:boolean;header?:boolean}=$props();
 const plan=$derived(run.plan);
 const review=$derived(run.review);
</script>
{#if plan || review}
 <div class="run-details" class:compact>
  {#if plan?.status==='inferred'}
   <span>Garmin · prepoznato iz naziva · <b>{purposes[plan.intent]}</b></span>
  {:else if plan?.status==='matched'}
   <span title={plan.title??''}>{plan.manual?'Ručno':'Runna'} · <b>{purposes[plan.intent]}</b></span>
  {:else if plan && !compact}
   <span>{plan.status==='missing'?'Nema Runna plana za ovaj datum.':plan.status==='unclassified'?'Runna · vrsta treninga nije prepoznata.':'Runna plan nije jednoznačno povezan s trčanjem.'}</span>
  {/if}
  {#if !header&&review?.rpe!=null}<span>Napor <b>{review.rpe}/10</b> · {source(review.rpeSource)}</span>{/if}
  {#if review?.feel!=null}<span>Osjećaj <b>{watchFeelNames[review.feel]}</b> · {source(review.feelSource)}</span>{/if}
  {#if !compact && review?.rpe==null && review?.feel==null}<span>Osvrt nije evidentiran.</span>{/if}
 </div>
{/if}
<style>
 .run-details{display:flex;flex-wrap:wrap;gap:.2rem 1rem;margin:.5rem 0;color:var(--muted);font-size:var(--studio-ui-text-detail,var(--text-detail))}
 b{color:var(--text);font-weight:600}
 .compact{margin:.15rem 0}
</style>
