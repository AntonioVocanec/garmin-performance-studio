<script module lang="ts">
 import RunSession,{sessionText,type Session} from './RunSession.svelte';
 type Metric={actual:number|null;n:number;center:number|null;delta:number|null};
 type Row={number:number;mode:'float'|'rest'|'none';seconds:30|60|null;pulse:Metric;recovery:Metric};
 type Reference={n:number;dates:string[];first:number|null;direction:'higher'|'lower'|null};
 type Broader=Reference&{status:'history'|'ok';rows:(Row&{otherDates:string[];recoveryOtherDates:string[]})[]};
 export type Repeats=Reference&{status:'missing'|'sensor'|'history'|'ok';rows:Row[];broader?:Broader|null;session?:Session|null};
 function extraCount(b:Broader){
  return b.rows.filter(row=>row.otherDates.length&&row.pulse.delta!=null).length;
 }
 function broadSignal(b?:Broader|null){
  if(b?.status!=='ok'||b.first==null||!b.direction)return '';
  return 'U široj usporedbi od ponavljanja br. '+b.first+' puls je dva puta zaredom bio '+(b.direction==='higher'?'viši':'niži')+' nego na svim usporedivim ranijim treninzima.';
 }
 function historicalText(r:Repeats){
  if(r.status==='sensor')return 'Provjeri zapis pulsa prije usporedbe intervala.';
  if(r.status==='missing')return 'Za usporedbu trebamo potvrđen raspored i mjerenja radnih dionica.';
  const signal=broadSignal(r.broader);
  if(r.status==='history'&&signal)return 'Za isti raspored još nema dovoljno podataka. '+signal;
  if(r.status==='history'&&r.broader?.status==='ok'&&extraCount(r.broader)){
   return 'Za isti raspored još nema dovoljno podataka. Uključimo li slične treninge, možemo usporediti puls na '+extraCount(r.broader)+' od '+r.rows.length+' ponavljanja.';
  }
  if(r.status==='history'&&r.rows.some(row=>row.pulse.actual==null&&row.pulse.n>=3))return 'Za usporediva ponavljanja nedostaje pouzdan zapis pulsa odabranog treninga.';
  if(r.status==='history')return 'Još nema tri usporediva datuma za isto ponavljanje. Broj ranijih treninga istog rasporeda · '+r.n+'.';
  if(r.first!=null)return 'Od ponavljanja br. '+r.first+' puls je na dva uzastopna ponavljanja bio '+(r.direction==='higher'?'viši':'niži')+' nego na svim usporedivim ranijim treninzima istog rasporeda.';
  const count=r.rows.filter(row=>row.pulse.delta!=null).length;
  return 'Za isti raspored nema dva uzastopna odstupanja u istom smjeru.'+
    (signal?' '+signal:' Usporediva ponavljanja · '+count+' od '+r.rows.length+'.');
 }
 export function intervalText(r:Repeats){
  if((r.session?.status==='ok'||r.session?.status==='rest')&&(r.status==='ok'||r.status==='history')){
   const extra=r.first!=null||broadSignal(r.broader)?' '+historicalText(r):'';
   return sessionText(r.session)+extra;
  }
  return historicalText(r);
 }
</script>
<script lang="ts">
 import {numberText as fmt} from '../lib/analyticsApi';
 import {dateText,diff} from '../lib/runPerformance';
 let {report:r}:{report:Repeats}=$props();
 const broader=$derived(r.status==='ok'||r.status==='history'?r.broader:null);
</script>
{#snippet metric(label:string,m:Metric,expanded?:Metric,dates?:string[],shared=false)}
 <div class="line"><span>{label}</span>
  <b>{m.actual==null?'—':fmt(m.actual)+' bpm'}</b>
  <small>Isti raspored · {m.center==null?'—':fmt(m.center)+' bpm'} · datumi {m.n}{m.delta!=null?' · razlika '+diff(m.delta)+' bpm':''}</small>
  {#if expanded&&dates?.length}
   <small class="broader">Sa sličnim treninzima · {expanded.center==null?'—':fmt(expanded.center)+' bpm'} · datumi {expanded.n}{expanded.delta!=null?' · razlika '+diff(expanded.delta)+' bpm':''}</small>
   {#if !shared}<small>Dodatni datumi · {dates.map(dateText).join(' · ')}</small>{/if}
  {/if}
 </div>
{/snippet}
{#if r.session&&(r.status==='ok'||r.status==='history')}
 <RunSession session={r.session}/>
{/if}
{#if r.status==='history'||r.status==='ok'}
 <strong>Usporedba s ranijim treninzima</strong>
 <small>U prethodnih 180 dana prvo tražimo isti raspored, zatim usporediva početna ponavljanja drugih treninga.</small>
{/if}
<p>{historicalText(r)}</p>
{#if r.rows.length}
 <details>
  <summary>Pregled ponavljanja i oporavka · {r.rows.length}</summary>
  <small>Brojevi prate oznake sa sata. Lakše dionice između brzih ponavljanja pratimo kao oporavak. Uspoređujemo isti redni broj uz sličan tempo (±6 s/km) i isti raspored. Za medijan trebaju tri ranija datuma. Dva uzastopna rezultata izvan ranijeg raspona označavamo samo kad oba odstupaju u istom smjeru.</small>
  {#if r.dates.length}<p>Treninzi istog rasporeda · {r.dates.map(dateText).join(' · ')}</p>{/if}
  {#if broader}
   <p><strong>Slični treninzi</strong> · Dodajemo samo početna ponavljanja do prve razlike u zadatku, tempu ili odmoru. Svaki datum brojimo jednom. Ova šira usporedba manje je precizna.</p>
   {#if r.first!=null&&broadSignal(broader)}
    <p>{broadSignal(broader)}</p>
   {:else if broader.status==='history'}
    <p>Ni uz slične treninge još nema dovoljno podataka za dodatnu usporedbu pulsa.</p>
   {/if}
  {/if}
  <p>Pad pulsa mjerimo nakon 60 s ili 30 s kod kraćeg odmora. Veći pad znači da se puls više smanjio. Crtica označava da nema dovoljno podataka.</p>
  <div class="reps">
   {#each r.rows as row}
    {@const extra=broader?.rows.find(item=>item.number===row.number)}
    {@const shared=!!extra?.otherDates.length&&extra.otherDates.join()===extra.recoveryOtherDates.join()}
    {@const wider=row.number===broader?.first}
    <article class:marked={row.number===r.first||wider}>
     <strong>Ponavljanje {row.number}{row.number===r.first?' · prvo odstupanje u nizu':wider?' · prvo odstupanje u široj usporedbi':''}</strong>
     {@render metric('Puls',row.pulse,extra?.pulse,extra?.otherDates,shared)}
     {#if row.seconds!=null}
      {@render metric((row.mode==='float'?'Lakša dionica':'Odmor')+' · pad za '+row.seconds+' s',row.recovery,extra?.recovery,extra?.recoveryOtherDates,shared)}
     {:else}<small>Nema usporedivog odmora.</small>{/if}
     {#if shared&&extra}<small>Dodatni datumi za puls i oporavak · {extra.otherDates.map(dateText).join(' · ')}</small>{/if}
    </article>
   {/each}
  </div>
 </details>
{/if}
<style>
 .reps{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr));gap:.5rem}
 article{border:1px solid var(--line);border-radius:.7rem;padding:.65rem}
 .broader{color:var(--cyan)}
 .marked{border-color:var(--cyan)}
 .line{display:flex;flex-wrap:wrap;justify-content:space-between;gap:.12rem .5rem;margin:.5rem 0}
 small{display:block;color:var(--muted);flex-basis:100%}
 summary{min-height:var(--studio-ui-touch,44px);cursor:pointer;color:var(--cyan);padding:.6rem 0}
</style>
