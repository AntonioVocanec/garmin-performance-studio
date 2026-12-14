<script lang="ts">
 import {onDestroy} from 'svelte';
 import {requestJson,DashboardApiError} from '../lib/api';
 import {numberText as fmt} from '../lib/analyticsApi';
 import {formatPace} from '../lib/runProgression';
 import {signed,issue} from '../lib/runVerdict';
 import type {Lap} from './RunRepeats.svelte';
 type Work={meters:number;seconds:number;pause:number};
 type Row=Work&{day:string;reason?:string;inferred:boolean;number:number;point:number;start:number;end:number;rise:number;pace:number};
 type Result={number:number;selected:Work|null;rows:Row[];more:boolean;total:number};
 let {day,id,snapshot,lap,disabled,expire}:{day:string;id:string;snapshot:string;lap:Lap;disabled:boolean;expire:()=>void}=$props();
 let summary=$state<HTMLElement>();
 export function reveal(){
   const details=summary?.closest('details');
   if(details)details.open=true;
   summary?.focus({preventScroll:true});summary?.scrollIntoView({block:'center'});
 }
 let data=$state.raw<Result|null>(null),loading=$state(false),failed=$state(false),batch=0;
 let controller:AbortController|undefined;
 const excluded:Record<string,string>={...issue,selected:'Nema prethodnog rada ili cilja.',task:'Drugi zadatak ili tempo.',
  work:'Različit dotadašnji rad.',recovery:'Drugačiji odmor ili aktivni oporavak.',pulse:'Nema zajedničkih mjerenja pulsa.',
  none:'Nema zabilježenih prijelaza.',plan:'Nije potvrđen redoslijed koraka.'};
 async function load(){
   if(disabled||loading)return;
   loading=true;failed=false;
   const ctrl=controller=new AbortController();
   try{
    const params=new URLSearchParams({day,activityId:id,history:String(batch),workNumber:String(lap.number)});
    const result=await requestJson<{ok:boolean;activityId:string;day:string;peers:Result}>('/api/analytics/run-review?'+params,
      {signal:ctrl.signal,headers:{'X-Run-Snapshot':snapshot}});
    if(ctrl.signal.aborted)return;
    const next=result.peers;
    if(!result.ok||result.activityId!==id||result.day!==day||next.number!==lap.number||!Array.isArray(next.rows)||
      next.rows.some(r=>r.day>=day||(!r.reason&&![r.start,r.end,r.rise,r.pace].every(Number.isFinite))))throw Error();
    data={...next,rows:[...(data?.rows??[]),...next.rows]};
    batch++;
   }catch(e){
    if(!ctrl.signal.aborted){
     if(e instanceof DashboardApiError&&e.status===409)expire();
     else failed=true;
    }
   }finally{if(!ctrl.signal.aborted)loading=false}
 }
 onDestroy(()=>controller?.abort());
</script>
<details class="peers">
 <summary bind:this={summary}>Sličan rad prije #{lap.number} · različite serije</summary>
 <p>Tražimo istu zadanu duljinu ili trajanje, ciljni i ostvareni tempo unutar 5 s/km te dotadašnji rad unutar 10 % vremena i udaljenosti. Broj ponavljanja može biti drukčiji.</p>
 {#if data}
  {#if data.selected}
   {@const now=data.selected}
   <b>Prije #{lap.number} · {fmt(now.meters,0)} m rada u {fmt(now.seconds,0)} s · oporavak {fmt(now.pause)} s</b>
   <p role="status">Usporedivo · {data.rows.filter(r=>!r.reason).length} od {data.rows.length} pregledanih · ukupno {data.total} u 90 dana.</p>
   {#each data.rows.filter(r=>!r.reason) as r}
    <article>
     <b>{r.day} · #{r.number} · {formatPace(r.pace)} min/km</b>
     <small>Prije rada · {fmt(r.meters,0)} m u {fmt(r.seconds,0)} s · oporavak {fmt(r.pause)} s{r.inferred?' · namjena iz naziva':''}</small>
     <p>Odabrano prema ranijem · početak {signed(r.start)} bpm, nakon {r.point} s {signed(r.end)} bpm. Razlika u promjeni {signed(r.rise)} bpm.</p>
    </article>
   {/each}
   {#each data.rows.filter(r=>r.reason) as r}
    <small>{r.day} · {excluded[r.reason!]??'Nema pouzdanog para.'}</small>
   {/each}
  {:else}<p>{excluded.selected} Odaberi kasniju radnu dionicu s ciljem.</p>{/if}
 {/if}
 {#if failed}<p role="alert">Usporedba nije dostupna. Prethodni rezultati ostaju vidljivi.</p>{/if}
 {#if !data||data.more}
  <button class="btn" disabled={disabled||loading} onclick={load}>{loading?'Uspoređujem…':failed?'Pokušaj ponovno':data?'Pregledaj još serija':'Usporedi dotadašnji rad'}</button>
 {/if}
 <small>Isti tip oporavka, trajanje unutar 10 s, aktivni tempo unutar 10 s/km. Ukupni odmori i aktivni oporavci unutar 15 % ili 15 s. Učitavaju se do četiri treninga po zahtjevu. Odabir para ne ovisi o pulsu.</small>
</details>
<style>
 details{font-size:var(--text-detail);overflow-wrap:anywhere;border-block:1px solid var(--line);margin:.6rem 0;padding:.3rem 0}
 summary{color:var(--cyan);cursor:pointer;min-height:44px;align-content:center;font-weight:650}
 small{display:block;color:var(--muted);margin:.35rem 0}
 article{padding:.6rem;border-left:2px solid var(--mint);background:var(--panel)}
</style>
