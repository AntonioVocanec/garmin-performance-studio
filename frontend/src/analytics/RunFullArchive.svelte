<script lang="ts">
 import {onMount} from 'svelte';
 import {analytics} from '../lib/analyticsApi';

 type State={state:'idle'|'running'|'paused'|'complete'|'held'; range:[string,string]|null; total:number;
   complete:number; sourceStatus:Record<string,Record<string,number>>; ratingCoverage:{rpe:number;feel:number};
   expectedKm:number;exactCoverage:Record<string,number>;requestsToday:number;budget:number;waitSeconds:number;reason:string|null};
 let report=$state<State|null>(null),message=$state(''),working=$state(false),panel:HTMLDetailsElement;
 let request:AbortController|undefined;
 const labels={idle:'Nije pokrenuta',running:'U tijeku',paused:'Pauzirana',complete:'Provjera dovršena',held:'Zaustavljena zbog izvora'};
 const metrics={pace:'Tempo',pulse:'Puls',cadence:'Kadenca',strideLength:'Duljina koraka',ascent:'Uspon',power:'Snaga',groundContactTime:'Dodir s tlom'};
 const issues=['partial','confirmed-absent','unsupported','unverified'];
 const withGaps=$derived(issues.reduce((n,k)=>n+(report?.sourceStatus.track?.[k]??0),0));
 async function refresh(action?:'start'|'pause'|'resume'){
   if(working || !panel?.open || (action&&report?.reason==='storage'))return;
   working=true;message='';
   const c=request=new AbortController();
   try{
     const result=await analytics<State>('/run-history-full',c.signal,action?{action}:undefined);
     if(!c.signal.aborted)report=result;
   }catch{if(!c.signal.aborted)message='Stanje dopune nije dostupno.';}
   finally{if(request===c)working=false}
 }
 onMount(()=>{
   const timer=setInterval(()=>{if(!document.hidden && report?.state==='running')void refresh();},30_000);
   return ()=>{clearInterval(timer);request?.abort();};
 });
</script>

<details class="full" bind:this={panel} ontoggle={()=>{if(panel.open)void refresh();else{request?.abort();working=false}}}>
  <summary>Jednokratna dopuna svih trčanja</summary>
  <div>
    <p>Provjerava sva trčanja koja već postoje u privatnoj arhivi. Preuzima samo dostupna mjerenja koja nedostaju, uz ograničen broj Garminovih zahtjeva dnevno. Ne mijenja ručno unesene ocjene.</p>
    {#if report}
      <strong>{report.reason==='storage'?'Dopuna čeka provjeru spremljenog stanja.':labels[report.state]}{report.total?' · '+report.complete+'/'+report.total+' provjereno':''}</strong>
      {#if report.total}
        <progress aria-label="Provjerena trčanja" value={report.complete} max={report.total}></progress>
        <span>{withGaps} bez svih pouzdano potvrđenih kilometarskih zapisa. Garmin RPE: {report.ratingCoverage.rpe}/{report.total}; osjećaj: {report.ratingCoverage.feel}/{report.total}.</span>
        {#if report.exactCoverage && report.expectedKm}
          <details><summary>Pokrivenost točnih kilometara</summary>
            {#each Object.entries(metrics) as [key,label]}
              <div>{label}: {report.exactCoverage[key]??0}/{report.expectedKm} km</div>
            {/each}
          </details>
        {/if}
        <span>Garminovi zahtjevi danas: {report.requestsToday}/{report.budget}.</span>
      {/if}
      {#if report.reason==='storage'}<p>Ishod prethodnog zahtjeva nije poznat. Dopuna se ne može sigurno nastaviti dok se ne provjeri spremljeno stanje.</p>{/if}
      {#if report.reason==='authentication'}<p>Postojeća Garminova sesija nije dostupna. Dopuna sama ne pokreće prijavu.</p>{/if}
      {#if report.reason==='rate_limit'}<p>Garmin je ograničio dohvat. Nema ponovnih automatskih pokušaja. Nastavi nakon pauze.</p>{/if}
      {#if report.reason==='storage'}
        <button type="button" class="btn" disabled={working} onclick={()=>void refresh()}>Provjeri stanje</button>
      {:else if report.state==='idle'}
        <button type="button" class="btn" disabled={working} onclick={()=>void refresh('start')}>Pokreni cjelovitu dopunu</button>
      {:else if report.state==='running'}
        <button type="button" class="btn" disabled={working} onclick={()=>void refresh('pause')}>Pauziraj dopunu</button>
      {:else if report.state==='paused'||report.state==='held'}
        <button type="button" class="btn" disabled={working} onclick={()=>void refresh('resume')}>Nastavi dopunu</button>
      {/if}
    {/if}
    {#if message}<p role="status">{message}</p>{/if}
  </div>
</details>

<style>
 .full{margin:.8rem 0;border:1px solid var(--line);border-radius:var(--studio-ui-radius-card,14px);padding:12px}
 summary{cursor:pointer;font-weight:600}
 .full>div{display:grid;gap:var(--studio-ui-space-2,8px);margin-top:8px}
 progress{width:100%;accent-color:var(--mint)}
 p{margin:0}
 .btn{min-height:var(--studio-ui-touch,44px);justify-self:start}
</style>

