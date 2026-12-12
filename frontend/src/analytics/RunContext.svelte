<script module lang="ts">
 export type RunDetails = {
   plan?:{intent:string;status:string;title:string|null};
   review?:{rpe:number|null;feel:number|null;rpeSource:string|null;feelSource:string|null};
 };
 const purposes:Record<string,string>={easy:'Lagano trčanje',long:'Dužina',tempo:'Tempo trening',intervals:'Intervali',recovery:'Oporavak'};
 const source=(value:string|null)=>value==='manual'?'ručno':value;
</script>
<script lang="ts">
 import {watchFeelNames} from './WatchRating.svelte';
 let {run,compact=false}:{run:RunDetails;compact?:boolean}=$props();
 const plan=$derived(run.plan);
 const review=$derived(run.review);
</script>
{#if plan || review}
 <div class="run-details" class:compact>
  {#if plan?.status==='matched'}
   <span title={plan.title??''}>Runna · <b>{purposes[plan.intent]}</b></span>
  {:else if plan && !compact}
   <span>{plan.status==='missing'?'Nema Runna plana za ovaj datum.':plan.status==='unclassified'?'Runna · vrsta treninga nije prepoznata.':'Runna plan nije jednoznačno povezan s trčanjem.'}</span>
  {/if}
  {#if review?.rpe!=null}<span>Napor <b>{review.rpe}/10</b> · {source(review.rpeSource)}</span>{/if}
  {#if review?.feel!=null}<span>Osjećaj <b>{watchFeelNames[review.feel]}</b> · {source(review.feelSource)}</span>{/if}
  {#if !compact && review?.rpe==null && review?.feel==null}<span>Osvrt nije evidentiran.</span>{/if}
 </div>
{/if}
<style>
 .run-details{display:flex;flex-wrap:wrap;gap:.2rem 1rem;margin:.5rem 0;color:var(--muted);font-size:var(--text-detail)}
 b{color:var(--text);font-weight:600}
 .compact{margin:.15rem 0}
</style>
