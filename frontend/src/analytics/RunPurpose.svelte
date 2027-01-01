<script lang="ts">
 import {tick} from 'svelte';
 import {analytics,numberText as fmt} from '../lib/analyticsApi';
 import {requestJson,DashboardApiError} from '../lib/api';
 import {roles,purposes,description,extent,formatPace,type Block,type Plan} from '../lib/runProgression';
 let {id,day,plan,total,refresh,inspect,showPlan,changed}:{
  id:string;day:string;plan:Plan;total:number;refresh:number;
  inspect:(offset:number,length:number)=>void;showPlan:()=>void;changed:()=>void;
 }=$props();
 type Structure={day:string;activityId:string;source:string|null;reason:string|null;blocks:Block[]};
 let open=$state(false),loading=$state(false),failed=$state(false),retry=$state(0);
 let info=$state.raw<Structure|null>(null);
 let intent=$state(''),saving=$state(false),message=$state(''),problem=$state(false);
 const status:Record<string,string>={timed:'Plan ima vremenske korake. Granice tih dijelova u metrima nisu poznate.',
    distance:'Zbroj planiranih dionica odstupa od izmjerene udaljenosti za više od 10 %.',
    ambiguous:'Redoslijed koraka nije jednoznačan.',unknownRole:'Nedostaje oznaka za jedan ili više dijelova treninga.'};
 $effect(()=>{intent=plan.intent==='undecided'?plan.suggestion??'':plan.intent});
 $effect(()=>{
   refresh;retry;
   if(!open)return;
   const ctrl=new AbortController(),dayKey=day,runId=id;
   info=null;loading=true;failed=false;
   void analytics<Structure>('/run-structure?'+new URLSearchParams({day:dayKey,activityId:runId}),ctrl.signal).then(result=>{
     if(ctrl.signal.aborted)return;
     if(result.activityId!==runId||result.day!==dayKey||!Array.isArray(result.blocks))throw Error();
     info=result;
   }).catch(()=>{if(!ctrl.signal.aborted)failed=true}).finally(()=>{if(!ctrl.signal.aborted)loading=false});
   return ()=>ctrl.abort();
 });
 async function save(next:string|null){
   if(saving)return;
   saving=true;problem=false;message='';
   try{
    const body={day,activityId:id,intent:next,previous:plan.manual?plan.intent:null};
    const result=await requestJson<typeof body&{ok:boolean}>('/api/analytics/run-purpose',{
     method:'PUT',body:JSON.stringify(body),headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(15000)});
    if(!result.ok||result.activityId!==id||result.day!==day||result.intent!==next)throw Error();
    message=next?'Namjena je spremljena u aplikaciji OTKOR.':'Vraćen je automatski odabir.';
    changed();
   }catch(e){
     problem=true;
     message=e instanceof DashboardApiError&&e.status===409?'Namjena je već promijenjena. Osvježi prikaz.':'Spremanje namjene nije uspjelo.';
   }finally{saving=false;await tick()}
 }
</script>
<details class="purpose" bind:open>
 <summary>Namjena i plan treninga <span>{plan.manual?'Ručno potvrđeno':plan.intent==='undecided'?'Provjeri namjenu':plan.distanceKm?fmt(plan.distanceKm,2)+' km':'Upute'}</span></summary>
 {#if open}
  <div class="content">
   {#if plan.manual}
    <p>Ručni odabir · <b>{purposes[plan.intent]}</b>. Automatski odabir · {purposes[plan.automaticIntent??'']??'nepotvrđeno'}.</p>
   {:else if plan.status==='inferred'}
    <p>Prepoznato iz Garminova naziva · <b>{purposes[plan.intent]}</b>. {plan.evidence==='schedule'?'Oznaka tjedna i dan odgovaraju zapisu.':'Podudaraju se udaljenost i prethodni ručni odabiri.'} Za strogu usporedbu potvrdi namjenu.</p>
   {:else if plan.intent==='undecided'}
    {#if plan.suggestion}<small>Prijedlog iz naziva · {purposes[plan.suggestion]}. Nije primijenjen.</small>{/if}
    <p>{description(plan)} Provjeri namjenu prije usporedbe ili praćenja.</p>
   {:else}
    <p>{plan.source==='title'?'Ukupna udaljenost pročitana je iz naslova Runna plana.':plan.source==='description'?'Namjena je prepoznata iz opisa Runna plana.':'Trčanje je povezano s jedinim planom tog datuma.'}
     {#if plan.distanceKm} Planirano <b>{fmt(plan.distanceKm,2)} km</b> · ostvareno <b>{fmt(total/1000,2)} km</b>.{/if}</p>
   {/if}
   {#if plan.title}<small>{plan.title}</small>{/if}
   {#if plan.settingsUnavailable}
    <p role="alert">Ručne postavke trenutačno nisu dostupne. Prikazan je automatski odabir.</p>
   {:else}
    <div class="actions">
     <label>Namjena trčanja
      <select bind:value={intent} disabled={saving}><option value="">Odaberi namjenu</option>
       {#each Object.entries(purposes) as [key,title]}<option value={key}>{title}</option>{/each}
      </select>
     </label>
     <button class="btn" disabled={saving||!intent||(plan.manual&&plan.intent===intent)} onclick={()=>save(intent)}>Potvrdi namjenu</button>
     {#if plan.manual}<button class="btn" disabled={saving} onclick={()=>save(null)}>Vrati automatski</button>{/if}
    </div>
    <small>Vrijedi samo za ovo trčanje u aplikaciji OTKOR. Izvorni plan i Garminovi podaci ostaju sačuvani.</small>
    {#if message}<p role="status">{message}</p>{/if}
    {#if problem}<button class="btn" onclick={()=>{problem=false;message='';changed()}}>Osvježi namjenu</button>{/if}
   {/if}
   {#if loading}<p role="status">Učitavam planirane dionice…</p>
   {:else if failed}
    <p role="alert">Upute za trening nisu dostupne.</p>
    <button class="btn" onclick={()=>retry++}>Ponovi dohvat plana</button>
   {:else if info?.blocks.length}
    <h4>Blokovi plana · {info.source==='runna'?'Runna':'Garmin'}</h4>
    <small>Granice su planirane od starta. Stvarni prijelazi na satu mogu odstupati.</small>
    {#each info.blocks as block}
     {@const length=Math.floor(Math.min(total,block.endMeters)-block.startMeters)}
     <div class="block">
      <div><b>{roles[block.kind]}</b> · {extent(block)}
       {#if block.targetPace}<small>Ciljani tempo {formatPace(block.targetPace)} min/km</small>{/if}
      </div>
      {#if length>=1000 && total>=1000}
       <button class="btn" aria-label={'Istraži blok '+extent(block)} onclick={()=>inspect(block.startMeters,length)}>Istraži</button>
      {/if}
     </div>
    {/each}
    {#if total>=1000}<button class="btn" onclick={showPlan}>Usporedi blokove plana</button>{/if}
   {:else}
    <p>{status[info?.reason??'']??'Nema pouzdanih uputa po udaljenosti.'} Možeš usporediti izmjerene dionice na otvorenom.</p>
   {/if}
  </div>
 {/if}
</details>
<style>
 .purpose{font-size:var(--studio-ui-text-detail,var(--text-detail));border-top:1px solid var(--line);margin:.5rem 0}
 summary{cursor:pointer;min-height:var(--studio-ui-touch,44px);align-content:center;color:var(--text);font-weight:650}
 summary span{color:var(--cyan);font-size:var(--text-caption);margin-left:.5rem}
 .content{display:grid;grid-template-columns:minmax(0,1fr);justify-items:start;gap:.45rem;padding:.15rem 0 .85rem}
 p,h4{margin:.12rem 0}b{color:var(--mint)}small{display:block;color:var(--muted);font-size:var(--text-caption)}
 .actions,.block{display:flex;align-items:end;gap:.4rem;flex-wrap:wrap;width:100%}
 .block{border-top:1px solid var(--line);justify-content:space-between;align-items:center;padding-top:.45rem}
 label{display:grid;min-width:0;gap:.15rem;flex:1}
 button{min-height:var(--studio-ui-touch,44px);max-width:100%;white-space:normal}
 .actions label{min-width:min(100%,11rem)}
</style>
