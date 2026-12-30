<script lang="ts">
 import {tick} from 'svelte';
 let ids=$state<string[]|null>(null),heading=$state<HTMLElement>();
 export async function focusRuns(keys:string[]){
  ids=keys.length?keys:null;all=false;open=true;await tick();
  heading?.focus({preventScroll:true});heading?.scrollIntoView({block:'start'});
 }
 import {analytics,numberText as fmt} from '../lib/analyticsApi';
 import {requestJson,DashboardApiError} from '../lib/api';
 import {purposes} from '../lib/runProgression';
 let {day,refresh,changed}:{day:string;refresh:number;changed:()=>void}=$props();
 type Row={id:string;day:string;name:string;title:string|null;distance:number|null;intent:string;manual:boolean;status?:string;suggestion?:string;evidence?:string;unavailable:boolean};
 let open=$state(false),all=$state(false),loading=$state(false),failed=$state(false),retry=$state(0);
 let rows=$state.raw<Row[]>([]),busy=$state(false),message=$state(''),draft=$state<Record<string,string>>({});
 const visible=$derived(rows.filter(r=>ids?ids.includes(r.id):all||r.manual||r.intent==='undecided'));
 $effect(()=>{
   refresh;retry;
   if(!open)return;
   const ctrl=new AbortController(),date=day;
   loading=true;failed=false;
   void analytics<{day:string;runs:Row[]}>('/run-purpose?day='+day,ctrl.signal).then(result=>{
     if(ctrl.signal.aborted)return;
     if(result.day!==date||!Array.isArray(result.runs)||result.runs.some(r=>r.day>=date))throw Error();
     rows=result.runs;
     draft=Object.fromEntries(rows.map(r=>[r.id,r.intent==='undecided'?r.suggestion??'':r.intent]));
   }).catch(()=>{if(!ctrl.signal.aborted)failed=true}).finally(()=>{if(!ctrl.signal.aborted)loading=false});
   return ()=>ctrl.abort();
 });
 async function save(r:Row,intent:string|null){
   if(busy)return;
   busy=true;message='';
   try{
     const body={activityId:r.id,day:r.day,intent,previous:r.manual?r.intent:null};
     const result=await requestJson<typeof body&{ok:boolean}>('/api/analytics/run-purpose',{
       method:'PUT',body:JSON.stringify(body),headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(15000)});
     if(!result.ok||result.activityId!==r.id||result.day!==r.day||result.intent!==intent)throw Error();
     message=r.day+' · '+(intent?purposes[intent]:'Vraćen automatski odabir')+'. Usporedbe se osvježavaju.';
     changed();
   }catch(e){
     message=e instanceof DashboardApiError&&e.status===409?'Namjena je u međuvremenu izmijenjena. Provjeri novi odabir.':'Promjena nije potvrđena. Provjeri stanje prije ponavljanja.';
     retry++;
   }finally{busy=false}
 }
</script>
<details bind:open class="prior-purpose">
 <summary bind:this={heading}>Namjena ranijih trčanja <span>90 dana</span></summary>
 {#if open}
  {#if ids}<p>Odabrani raspon · {ids.length} <button class="btn" onclick={()=>ids=null}>Vrati cijeli popis</button></p>
  {:else}<label><input type="checkbox" bind:checked={all}/> Prikaži i automatski prepoznate treninge</label>{/if}
  {#if message}<p role="status">{message}</p>{/if}
  {#if failed}<p role="alert">Popis nije dostupan. <button class="btn" onclick={()=>retry++}>Ponovi dohvat</button></p>
  {:else if loading}<p>Osvježavam ranija trčanja…</p>
  {:else}
   <small>Nepotvrđena namjena · {(ids?visible:rows).filter(r=>r.intent==='undecided').length} od {ids?visible.length:rows.length}. Potvrdi samo namjenu koju poznaješ. Raspored blokova ostaje nepromijenjen.</small>
   {#if rows.some(r=>r.status==='inferred'||r.suggestion)}
    <p>Prepoznato iz Garminova naziva · {rows.filter(r=>r.status==='inferred').length}. Prijedlozi za provjeru · {rows.filter(r=>r.suggestion).length}. Stroga usporedba izostavlja nepotvrđene procjene.</p>
   {/if}
   {#each visible as r (r.id)}
    <article>
     <div><b>{r.day} · {r.distance==null?'—':fmt(r.distance/1000,2)+' km'}</b>
      <small>{r.name||'Trčanje'}{r.manual?' · ručno potvrđeno':''}</small>
      {#if r.status==='inferred'}<small>Visoka podudarnost · {purposes[r.intent]} · {r.evidence==='schedule'?'naziv, tjedan i dan':'udaljenost i ranije potvrde'}</small>
      {:else if r.suggestion}<small>Prijedlog · {purposes[r.suggestion]} · {r.evidence==='conflict'?'provjeri neslaganje s planom ili odabirima':r.evidence==='distance'?'provjeri udaljenost':'samo naziv'}.</small>{/if}
      {#if r.title}<small>Plan · {r.title}</small>{/if}
     </div>
     {#if r.unavailable}<small>Postavke nisu dostupne.</small>
     {:else}
      <select aria-label={'Namjena za '+r.day+' · '+r.name} bind:value={draft[r.id]} disabled={busy}>
       <option value="">Odaberi namjenu</option>
       {#each Object.entries(purposes) as [key,title]}<option value={key}>{title}</option>{/each}
      </select>
      <button class="btn" disabled={busy||!draft[r.id]||r.manual&&r.intent===draft[r.id]} onclick={()=>save(r,draft[r.id])}>Potvrdi</button>
      {#if r.manual}<button class="btn" disabled={busy} onclick={()=>save(r,null)}>Vrati automatski</button>{/if}
     {/if}
    </article>
   {/each}
  {/if}
 {/if}
</details>
<style>
 details{border-top:1px solid var(--line);font-size:var(--studio-ui-text-detail,var(--text-detail))}
 summary,label,button,select{min-height:var(--studio-ui-touch,44px);align-content:center;cursor:pointer;max-width:100%}
 summary{font-weight:650}summary span{color:var(--muted);margin-left:.5rem;font-weight:400}
 small{display:block;color:var(--muted);overflow-wrap:anywhere}
 article,label{display:flex;flex-wrap:wrap;gap:.45rem;align-items:center}
 article{padding:.65rem 0;border-top:1px solid var(--line)}
 article div{flex:1 1 16rem;min-width:0}select{flex:1 1 10rem;min-width:0}
</style>
