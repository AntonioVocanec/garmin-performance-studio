<script lang="ts">
 import {numberText as fmt} from '../lib/analyticsApi';
 import type {Run} from '../lib/trainingFuel';
 import {clock} from './insights/studio/data';
 let {run,tempo,pulse}:{run:Run & {durationSeconds?:number|null};tempo:string;pulse:string}=$props();
 const distance=(meters:number|null|undefined)=>meters==null?'—':(meters>0&&meters<5?'<0,01':fmt(meters/1000,2))+' km';
</script>
<header class="workout ra-card" data-run-id={run.id}>
 <dl aria-label="Mjerenja treninga">
  <div><dt>Udaljenost</dt><dd>{distance(run.distanceMeters)}</dd></div>
  <div><dt>Trajanje</dt><dd>{run.durationSeconds!=null?clock(run.durationSeconds):'—'}</dd></div>
  <div><dt>Tempo</dt><dd>{tempo}</dd></div>
  <div><dt>Prosječni puls</dt><dd>{pulse}</dd></div>
 </dl>
</header>
<style>
 dl{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin:0}
 dt{font-size:13px;color:var(--muted)}
 dd{font-weight:650;font-size:clamp(var(--studio-control),2vw,var(--studio-number))}
 @media(max-width:620px){dl{grid-template-columns:repeat(2,minmax(0,1fr))}}
</style>
