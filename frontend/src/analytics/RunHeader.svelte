<script lang="ts">
 import type {Snippet} from 'svelte';
 import {numberText as fmt} from '../lib/analyticsApi';
 import type {Run,Food} from '../lib/trainingFuel';
 import type {SourceStatus} from './RunConditions.svelte';
 import RunContext from './RunContext.svelte';
 let {run,food,tempo,pulse,sources,action}:{
   run:Run;food:Food;tempo:string;pulse:string;sources:SourceStatus|null;action:Snippet;
 }=$props();
 const stamp=new Intl.DateTimeFormat('hr-HR',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
 // Keep the existing km precision without turning a measured short distance into a true zero.
 const distance=(meters:number|null|undefined)=>meters==null?'—':(meters>0&&meters<5?'<0,01':fmt(meters/1000,2))+' km';
 const rpe=$derived(run.review?.rpe??run.rpe);
 const points=$derived(sources?.values.filter(v=>v.hr!=null&&Number.isFinite(v.hr))??[]);
 const low=$derived(Math.min(...points.map(p=>p.hr!)));
 const high=$derived(Math.max(...points.map(p=>p.hr!)));
 const diary=$derived(!food.entryCount?'Nema zapisa':!food.complete?'Nepotvrđeno':
   (food.metrics.carbs.recorded??food.metrics.carbs).value==null||food.metrics.kcal.value==null?'Djelomično':'Potvrđeno');
 const outdoor=$derived(['running','track_running','trail_running'].includes(run.type)&&/^[1-9][0-9]{0,19}$/.test(run.id));
 const status=$derived([['Dnevnik dan prije',diary],['Vremenski trag',sources?.trace],['Vrijeme',sources?.weather],['Vjetar',sources?.wind]]);
</script>
<header class="workout ra-card" data-run-id={run.id}>
 <div class="top">
  <div class="heading">
   <time datetime={run.startedAt||run.date}>{stamp.format(new Date(run.date+'T12:00:00Z'))}{run.startedAt?.match(/[T ](\d\d:\d\d)/)?.[1]?' · '+run.startedAt.slice(11,16):''}</time>
   <h4>{run.name||'Trčanje'}</h4>
   <RunContext {run} header/>
  </div>
  <div class="action">{@render action()}</div>
 </div>
 <div class="numbers">
  <dl aria-label="Mjerenja treninga">
   <div><dt>Udaljenost</dt><dd>{distance(run.distanceMeters)}</dd></div>
   <div><dt>Tempo</dt><dd>{tempo}</dd></div>
   <div><dt>Prosječni puls</dt><dd>{pulse}</dd></div>
   {#if rpe!=null}<div><dt>Napor · RPE</dt><dd>{fmt(rpe)}/10
     {#if run.review?.rpeSource}<small>{run.review.rpeSource==='manual'?'Ručno':run.review.rpeSource}</small>{/if}
    </dd>
   </div>{/if}
  </dl>
  {#if sources&&points.length>=3&&points.length===sources.values.length&&points.every((p,i)=>p.km===i+1)}
     {@const path=points.map((p,i)=>(i?'L':'M')+(4+232*i/(points.length-1))+' '+(high===low?22:39-34*(p.hr!-low)/(high-low))).join(' ')}
   <figure aria-label="Puls po kilometrima">
    <figcaption>Puls po km <span>{fmt(low,0)}–{fmt(high,0)} bpm</span></figcaption>
    <svg viewBox="0 0 240 44" role="img" aria-label={points.map(p=>p.km+'. km '+fmt(p.hr)+' bpm').join(', ')}>
     <defs><linearGradient id="ra-pulse-fill" x2="0" y2="1"><stop stop-color="#87e8cb" stop-opacity=".32"/><stop offset="1" stop-color="#87e8cb" stop-opacity="0"/></linearGradient></defs>
     <path d={path+' L236 44 H4 Z'} fill="url(#ra-pulse-fill)"/>
     <path d={path} fill="none" stroke="#87e8cb" stroke-width="2.25" stroke-linejoin="round"/>
     {#each points as p,i}
      <circle cx={4+232*i/(points.length-1)} cy={high===low?22:39-34*(p.hr!-low)/(high-low)} r={points.length>20?1:3} fill="#87e8cb"><title>{p.km}. km · {fmt(p.hr)} bpm</title></circle>
     {/each}
    </svg>
   </figure>
  {/if}
 </div>
 <ul aria-label="Dostupnost izvora">
  {#each status as [label,value]}
   <li class:ready={value==='Dostupno'||value==='Potvrđeno'}><span>{label}</span> <b>{value??(outdoor?'Provjeravam…':'Nije primjenjivo')}</b></li>
  {/each}
 </ul>
</header>
<style>
 .top,.numbers{display:flex;align-items:center;justify-content:space-between;gap:12px 24px;flex-wrap:wrap}
 .heading,.action{min-width:0}
 .action{display:flex;flex-wrap:wrap;gap:6px 12px}
 .action :global(a){font-size:14px;font-weight:650;display:inline-flex;align-items:center;min-height:var(--studio-ui-touch,44px)}
 time{font-weight:600;color:var(--mint);font-size:14px}
 .workout .heading h4{font-size:clamp(20px,3cqi,26px);margin:3px 0 0;letter-spacing:-.03em;line-height:1.24}
 .numbers{margin:12px 0 18px}
 dl{display:flex;flex-wrap:wrap;gap:12px 24px;flex:1 1 540px;margin:0}
 dl div{flex:1 0 auto}
 dt,figcaption,small{font-size:13px;color:var(--muted)}
 dd{font-size:clamp(18px,2.2cqi,23px);font-weight:670;letter-spacing:-.035em;margin:3px 0 0}
 dd small{display:inline-block;font-weight:450;letter-spacing:normal}
 figure{margin:0;flex:0 1 240px;min-width:0}
 figcaption{display:flex;justify-content:space-between;gap:6px}
 svg{width:100%;display:block}
 ul{list-style:none;padding:14px 0 0;border-top:1px solid var(--line);margin:0;display:flex;flex-wrap:wrap;gap:10px 24px}
 li{display:flex;gap:6px;align-items:center;flex-wrap:wrap;color:var(--muted);font-size:13px}
 li::before{content:'';width:7px;height:7px;background:#d7b889;border-radius:50%}
 li.ready::before{background:var(--mint)}
 li b{font-weight:550;color:var(--text)}
 @container (max-width:820px){
  dl{flex-basis:100%}figure{flex:1;max-width:360px}svg{max-height:62px}
  ul{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--studio-ui-space-tight,10px)}
  li{display:grid;grid-template-columns:7px 1fr;gap:1px 6px}
  li b{grid-column:2}
 }
 @container (max-width:550px){
  dl{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--studio-ui-space-tight,10px)}
  .top{gap:0} .numbers{margin-top:4px} figure{display:none}
  dd{font-size:clamp(15px,4.4cqi,18px)}
 }
</style>
