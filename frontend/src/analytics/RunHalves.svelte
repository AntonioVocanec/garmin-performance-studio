<script lang="ts">
 import {onDestroy} from 'svelte';
 import {analytics,numberText as fmt} from '../lib/analyticsApi';
 import {difference,splitReasons,type SplitReason} from '../lib/runEconomy';

 type Pair={day:string;activityId:string;otherDay:string;otherId:string};
 type Row={endMeters:number;reason:SplitReason|null;delta:number|null};
 const unavailable={
   task:splitReasons.task,
   sensor:splitReasons.sensor,
   limited:'Garmin trenutačno ograničava dohvat. Pokušaj kasnije.',
   missing:'Nedostaje pouzdan zapis za usporedbu na 500 m.'
 };
 type Response=Pair&{ok:true;status:'ok'|keyof typeof unavailable;rows:Row[];matched:number;delta:number|null};
 let {query}:{query:Pair}=$props();
 let data=$state.raw<Response|null>(null),pending=$state(false),failed=$state(false);
 let request:AbortController|undefined;
 // Keyed by the parent result. Changing either run never reuses a previous request.
 onDestroy(()=>request?.abort());
 async function compare(){
  if(pending)return;
  const pair=query, ctrl=request=new AbortController();
  pending=true;failed=false;data=null;
  try{
   const result=await analytics<Response>('/run-halves?'+new URLSearchParams(pair),ctrl.signal);
   if(ctrl.signal.aborted)return;
   if(!result.ok||result.day!==pair.day||result.otherDay!==pair.otherDay||
      result.activityId!==pair.activityId||result.otherId!==pair.otherId)throw Error();
   if(result.status==='ok'){
    if(!Array.isArray(result.rows)||!result.rows.length||
      result.rows.some((r,i)=>r.endMeters!==(i+1)*500||
        (r.reason===null?!Number.isFinite(r.delta):!Object.hasOwn(splitReasons,r.reason)||r.delta!==null))||
      result.matched!==result.rows.filter(r=>r.reason===null).length||
      (result.matched<6?result.delta!==null:!Number.isFinite(result.delta)))throw Error();
   }else if(!Object.hasOwn(unavailable,result.status))throw Error();
   data=result;
  }catch{if(!ctrl.signal.aborted)failed=true}
  finally{if(!ctrl.signal.aborted)pending=false}
 }
</script>

<section class="halves" aria-label="Usporedba pulsa na 500 m">
 {#if data?.status!=='ok'}
  <button class="btn" disabled={pending} onclick={compare}>{pending?'Provjeravam…':failed||data?'Ponovi provjeru na 500 m':'Usporedi puls na svakih 500 m'}</button>
  <small>Na zahtjev čitamo Garminove zapise oba trčanja. Kraće dionice mogu otkriti razlike koje se ne vide na cijelom kilometru.</small>
 {/if}
 <div role="status">
  {#if failed}
   <p>Ne mogu potvrditi podatke za odabrana trčanja. Pokušaj ponovno.</p>
  {:else if data?.status==='ok'}
   <p><b>Usporedivo · {data.matched} od {data.rows.length} dionica</b></p>
   <p>{#if data.delta==null}
     Za medijan trebamo barem 6 usporedivih dionica.
    {:else if Math.abs(data.delta)<.05}
     Medijan razlika pulsa je 0 bpm.
    {:else}
     Puls na trčanju A bio je <b>{fmt(Math.abs(data.delta))} bpm {data.delta<0?'niži':'viši'}</b> nego na B (medijan razlika).
    {/if}</p>
  {:else if data}
   <p>{unavailable[data.status]}</p>
  {/if}
 </div>
 {#if data?.status==='ok'}
  <small>Uspoređujemo istu udaljenost od starta pri razlici tempa do 6 s/km. Rute se mogu razlikovati.</small>
  <details>
   <summary>Pregled dionica od 500 m</summary>
   <small>Minus znači niži puls na trčanju A, a plus viši. Za izostavljene dionice prikazan je razlog.</small>
   <table>
    <thead><tr><th scope="col">Dionica (km)</th><th scope="col">Puls A − B</th></tr></thead>
    <tbody>
     {#each data.rows as row}
      <tr>
       <th scope="row">{fmt((row.endMeters-500)/1000)} – {fmt(row.endMeters/1000)}</th>
       <td>{#if row.reason}<small>{splitReasons[row.reason]}</small>{:else}{difference('pulse',row.delta)}{/if}</td>
      </tr>
     {/each}
    </tbody>
   </table>
  </details>
 {/if}
</section>
<style>
 .halves{margin:.75rem 0;border-top:1px solid var(--line);padding-top:.75rem;min-width:0;overflow-wrap:anywhere}
 p{margin:.45rem 0}
 small{display:block;color:var(--muted);font-size:.86rem}
 button,summary{white-space:normal;max-width:100%;min-height:var(--studio-ui-touch,44px);margin-bottom:.3rem}
 summary{cursor:pointer;padding:.65rem 0;color:var(--cyan);font-weight:650}
 .halves table{min-width:0;width:100%;table-layout:fixed;border-collapse:collapse;font-variant-numeric:tabular-nums}
 th,td{font-size:.86rem;text-align:right;white-space:normal;padding:.5rem .15rem;border-bottom:1px solid var(--line);letter-spacing:normal;text-transform:none}
 th:first-child{text-align:left;width:42%}
</style>
