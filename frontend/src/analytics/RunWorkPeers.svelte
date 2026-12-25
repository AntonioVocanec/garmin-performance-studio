<script lang="ts">
 import {onDestroy} from 'svelte';
 import {requestJson,DashboardApiError} from '../lib/api';
 import {numberText as fmt} from '../lib/analyticsApi';
 import {formatPace} from '../lib/runProgression';
 import {signed,issue} from '../lib/runVerdict';
 import type {Lap} from './RunRepeats.svelte';
 type Work={meters:number;seconds:number;pause:number};
 type Row=Work&{tier?:'A'|'B';exactReason?:string;comparison?:{here:number;there:number;limit:string;gap:number};day:string;reason?:string;inferred:boolean;number:number;point:number;start:number;end:number;rise:number;pace:number};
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
 const limits:Record<string,string>={phase:'položaj u seriji',duration:'trajanje rada',target:'ciljni tempo',pace:'ostvareni tempo',pause:'trajanje oporavka',easyPace:'tempo oporavka',mode:'vrsta oporavka'};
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
   <p role="status">A · Usporedivo · {data.rows.filter(r=>!r.reason&&r.tier!=='B').length} od {data.rows.length} pregledanih · ukupno {data.total} u 90 dana.</p>
   <small>B · sličan položaj u seriji, samo za kontekst ({data.rows.filter(r=>r.tier==='B'&&!r.reason).length}).</small>
   {#each data.rows.filter(r=>!r.reason) as r}
    <article>
     <strong>{r.tier==='B'?'B · Slična faza':'A · Izravna usporedba'}</strong>
     {#if r.tier==='B'&&r.comparison}
      <small>Položaj · {fmt(100*r.comparison.here,0)} % i {fmt(100*r.comparison.there,0)} %. Izvan A · {excluded[r.exactReason??'']}</small>
     {/if}
     <b>{r.day} · #{r.number} · {formatPace(r.pace)} min/km</b>
     <small>Prije rada · {fmt(r.meters,0)} m u {fmt(r.seconds,0)} s · oporavak {fmt(r.pause)} s{r.inferred?' · namjena iz naziva':''}</small>
     <p>Odabrano prema ranijem · početak {signed(r.start)} bpm, nakon {r.point} s {signed(r.end)} bpm. Razlika u promjeni {signed(r.rise)} bpm.</p>
    </article>
   {/each}
   {#each data.rows.filter(r=>r.reason) as r}
    <small>{r.day} · {excluded[r.reason!]??'Nema pouzdanog para.'}
     {#if r.comparison&&r.tier!=='B'}
      {@const k=r.comparison.limit}
      B · {limits[k]}{k==='mode'?' se razlikuje':' · razlika '+fmt(r.comparison.gap)+(k==='phase'?' postotnih bodova':k==='duration'?' %':k==='pause'?' s':' s/km')}.
     {/if}</small>
   {/each}
  {:else}<p>{excluded.selected} Odaberi kasniju radnu dionicu s ciljem.</p>{/if}
 {/if}
 {#if failed}<p role="alert">Usporedba nije dostupna. Prethodni rezultati ostaju vidljivi.</p>{/if}
 {#if !data||data.more}
  <button class="btn" disabled={disabled||loading} onclick={load}>{loading?'Uspoređujem…':failed?'Pokušaj ponovno':data?'Pregledaj još serija':'Usporedi dotadašnji rad'}</button>
 {/if}
 <small>B traži najmanje tri ponavljanja zadatka u obje serije, položaj unutar 20 postotnih bodova, trajanje unutar 20 %, ciljni i ostvareni tempo unutar 15 s/km te istu vrstu odmora unutar 30 s. Razlika tempa aktivnog oporavka smije biti do 20 s/km.</small>
 <small>A · isti tip oporavka, trajanje unutar 10 s, aktivni tempo unutar 10 s/km. Ukupni odmori i aktivni oporavci unutar 15 % ili 15 s. Učitavaju se do četiri treninga po zahtjevu. Odabir para ne ovisi o pulsu.</small>
</details>
<style>
 details{font-size:var(--studio-ui-text-detail,var(--text-detail));overflow-wrap:anywhere;border-block:1px solid var(--line);margin:.6rem 0;padding:.3rem 0}
 summary{color:var(--cyan);cursor:pointer;min-height:var(--studio-ui-touch,44px);align-content:center;font-weight:650}
 small{display:block;color:var(--muted);margin:.35rem 0}
 article strong,article b{display:block}
 article{padding:.6rem;border-left:2px solid var(--mint);background:var(--panel)}
</style>
