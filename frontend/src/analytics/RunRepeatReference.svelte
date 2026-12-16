<script module lang="ts">
 type Metric={actual:number|null;n:number;center:number|null;delta:number|null};
 export type Repeats={status:'missing'|'sensor'|'history'|'ok';n:number;dates:string[];
  first:number|null;direction:'higher'|'lower'|null;
  rows:{number:number;mode:'float'|'rest'|'none';seconds:30|60|null;pulse:Metric;recovery:Metric}[]};
 export function intervalText(r:Repeats){
  if(r.status==='sensor')return 'Provjeri zapis pulsa prije usporedbe intervala.';
  if(r.status==='missing')return 'Za usporedbu trebamo potvrđen raspored i mjerenja radnih dionica.';
  if(r.status==='history'&&r.rows.some(row=>row.pulse.actual==null&&row.pulse.n>=3))return 'Za usporediva ponavljanja nedostaje pouzdan zapis pulsa odabranog treninga.';
  if(r.status==='history')return 'Još nema tri usporediva datuma za isto ponavljanje. Broj ranijih treninga istog rasporeda · '+r.n+'.';
  if(r.first!=null)return 'Od ponavljanja br. '+r.first+' puls je na dva uzastopna ponavljanja bio '+(r.direction==='higher'?'viši':'niži')+' nego na svim usporedivim ranijim treninzima.';
  return 'Usporediva ponavljanja · '+r.rows.filter(row=>row.pulse.delta!=null).length+' od '+r.rows.length+'. Nema dva potvrđena uzastopna odstupanja u istom smjeru.';
 }
</script>
<script lang="ts">
 import {numberText as fmt} from '../lib/analyticsApi';
 import {dateText,diff} from '../lib/runPerformance';
 let {report:r}:{report:Repeats}=$props();
</script>
{#snippet metric(label:string,m:Metric)}
 <div class="line"><span>{label}</span>
  <b>{m.actual==null?'—':fmt(m.actual)+' bpm'}</b>
  <small>Uobičajeno {m.center==null?'—':fmt(m.center)+' bpm'} · datumi {m.n}{m.delta!=null?' · razlika '+diff(m.delta)+' bpm':''}</small>
 </div>
{/snippet}
<p>{intervalText(r)}</p>
{#if r.rows.length}
 <details>
  <summary>Pregled ponavljanja i oporavka · {r.rows.length}</summary>
  <small>Brojevi prate oznake sa sata. Lakše dionice između brzih ponavljanja pratimo kao oporavak. Uspoređujemo isti redni broj uz sličan tempo (±6 s/km) i isti raspored. Za medijan trebaju tri ranija datuma. Dva uzastopna rezultata izvan ranijeg raspona označavamo samo kad oba odstupaju u istom smjeru.</small>
  {#if r.dates.length}<p>Treninzi istog rasporeda · {r.dates.map(dateText).join(' · ')}</p>{/if}
  <p>Pad pulsa mjerimo nakon 60 s ili 30 s kod kraćeg odmora. Veći pad znači da se puls više smanjio. Crtica označava da nema dovoljno podataka.</p>
  <div class="reps">
   {#each r.rows as row}
    <article class:marked={row.number===r.first}>
     <strong>Ponavljanje {row.number}{row.number===r.first?' · prvo odstupanje u nizu':''}</strong>
     {@render metric('Puls',row.pulse)}
     {#if row.seconds!=null}
      {@render metric((row.mode==='float'?'Lakša dionica':'Odmor')+' · pad za '+row.seconds+' s',row.recovery)}
     {:else}<small>Nema usporedivog odmora.</small>{/if}
    </article>
   {/each}
  </div>
 </details>
{/if}
<style>
 .reps{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr));gap:.5rem}
 article{border:1px solid var(--line);border-radius:.7rem;padding:.65rem}
 .marked{border-color:var(--cyan)}
 .line{display:flex;flex-wrap:wrap;justify-content:space-between;gap:.12rem .5rem;margin:.5rem 0}
 small{display:block;color:var(--muted);flex-basis:100%}
 summary{min-height:44px;cursor:pointer;color:var(--cyan);padding:.6rem 0}
</style>
