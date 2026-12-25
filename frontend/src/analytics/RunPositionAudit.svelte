<script lang="ts">
 import type {Earlier,Series} from './RunRepeats.svelte';
 import type {Link} from './RunTransitions.svelte';
 import {comparePositions,previousWork,type Point} from '../lib/runPositions';
 import {signed} from '../lib/runVerdict';
 import {formatPace} from '../lib/runProgression';
 import {numberText as fmt} from '../lib/analyticsApi';
 import RunPriorEffort from './RunPriorEffort.svelte';

 let {links,history,day,series,point,choose}:{links:Link[];history:Earlier[];day:string;series:Series;point:Point;choose:(n:number)=>void}=$props();
 let opened=$state(false);
 let selected=$state<number|null>(null);
 const result=$derived(comparePositions(links,history,day,series.work,point));
 const half=$derived(point===60?comparePositions(links,history,day,series.work,30):null);
 const extra=$derived(half?half.positions.reduce((sum,p,i)=>sum+p.pairs.length-result.positions[i].pairs.length,0):0);
 const unique=$derived(new Set(history.map(r=>r.id)).size);
 const counts=$derived.by(()=>{
  const map=new Map<string,number>();
  for(const p of result.positions)for(const row of p.records)for(const reason of row.issues)map.set(reason,(map.get(reason)??0)+1);
  return [...map.entries()];
 });
</script>

{#snippet transition(x:Link)}
 <p>Lakši dio {formatPace(x.easyGoal+x.off)} · brzi dio {formatPace(x.nextPace)} min/km · puls {fmt(x.nextStart)} → {fmt(x.hr30)} → {fmt(x.hr60)} bpm</p>
{/snippet}
{#if result.delta!=null}
 <details class="paired">
  <summary>Isto mjesto kroz treninge · {result.matched.length}/{links.length} prijelaza</summary>
  <small>Brže odrađen oporavak u odnosu na ciljani. Obje brze dionice moraju biti u cilju i unutar 5 s/km jedna od druge. Svaki datum ulazi jednom po mjestu.</small>
  {#each result.matched as p}
   <strong>#{p.x.easy} → #{p.x.fast} · {signed(p.difference)} bpm na {point} s · broj parova {p.pairs.length}</strong>
   {#each p.pairs as row}
    <small>{row.day} · tempo {signed(row.pace)} s/km · puls na početku {signed(row.start)}, 30 s {signed(row.half)}{point===60?', 60 s '+signed(row.delta):''} bpm</small>
   {/each}
  {/each}
 </details>
 <p>Nakon bržeg oporavka na istom mjestu razlika pulsa na {point} s iznosi <b>{signed(result.delta)} bpm</b>. Broj različitih ranijih treninga · {result.ids}. Medijan po mjestu ne utvrđuje uzrok.</p>
{:else}
 <small>Nema para na istom mjestu s različitim oporavkom, sličnim brzim tempom i potpunim pulsom.</small>
{/if}
{#if extra>0}<small>Za usporedbu na 30 s dostupno je još {extra} parova. Odaberi 30 s ispod zaključka.</small>{/if}
<details class="audit" bind:open={opened}>
 <summary>Provjeri prijelaze · {point} s · raniji treninzi {unique}</summary>
 {#if !history.length}<p>Nema ranijih serija u pregledanom razdoblju.</p>{/if}
 {#if counts.length}<small>Razlozi po parovima · {counts.map(([k,n])=>k+' ('+n+')').join(' · ')}. Jedan par može imati više razloga.</small>{/if}
 <small>Puls se prikazuje na početku, na 30 i na 60 s. Vrijeme je u minutama i sekundama. Rad uključuje prethodne radne dionice bez zagrijavanja i prepoznatih lakših prijelaza. Tempo je izračunan iz ukupnog vremena i udaljenosti rada.</small>
 {#if opened}
 {#each result.positions as p}
  <details class="item" open={selected===p.x.fast} ontoggle={e=>{if(e.currentTarget.open)selected=p.x.fast;else if(selected===p.x.fast)selected=null}}>
   <summary>#{p.x.easy} → #{p.x.fast} · usporedivo {p.pairs.length}/{p.records.length}</summary>
   {#if selected===p.x.fast}
   {@const now=previousWork(series.work,series.links??[],p.x.fast)}
   {@render transition(p.x)}
   <RunPriorEffort work={series.work} links={series.links??[]} number={p.x.fast} title="Odabrani trening"/>
   <button class="btn" onclick={()=>choose(p.x.fast)}>Prikaži #{p.x.fast} na grafu</button>
   {#each p.records as row}
    {#if row.y&&row.r.work[p.x.fast-1]}
     {@const before=previousWork(row.r.work,row.r.links??[],p.x.fast)}
     <details>
      <summary>{row.r.day} · {row.issues.join(' · ')||'usporedivo'} · otvori prijelaz</summary>
      {@render transition(row.y)}
      <p>Sada prema ranijem treningu · rad {signed(now.seconds-before.seconds,1)} s · aktivni oporavak {signed(now.active-before.active,1)} s · odmor {signed(now.rest-before.rest,1)} s
       {#if before.pulse!=null&&now.pulse!=null} · medijan pulsa {signed(now.pulse-before.pulse)} bpm{/if}</p>
      <RunPriorEffort work={row.r.work} links={row.r.links??[]} number={p.x.fast} title={row.r.day}/>
     </details>
    {:else}<p>{row.r.day} · {row.issues.join(' · ')}</p>{/if}
   {/each}
   {/if}
  </details>
 {/each}
 {/if}
</details>
<style>
 .audit,.paired{margin:.5rem 0;font-size:var(--studio-ui-text-detail,var(--text-detail))}
 .item{border-top:1px solid var(--line)}
 summary{min-height:var(--studio-ui-touch,44px);align-content:center;color:var(--cyan);cursor:pointer;font-weight:650}
 strong,b{display:block;color:var(--mint);margin:.45rem 0}
 small,p{display:block;color:var(--muted);margin:.45rem 0;line-height:1.55}
</style>
