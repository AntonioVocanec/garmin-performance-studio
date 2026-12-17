<script lang="ts">
 import {windText} from '../lib/runWind';
 import {useNotes} from '../lib/runNotes.svelte';
 import {zagrebToday} from '../lib/api';
 import {analytics,numberText as fmt} from '../lib/analyticsApi';
 import {dateText,names,pace,type N,type PerformanceData} from '../lib/runPerformance';

 import {difference,measures,splitReasons,type SplitReason,type Economy,type Measure as Key} from '../lib/runEconomy';
 import RunDifference from './RunDifference.svelte';
 import RunEconomy from './RunEconomy.svelte';
 import RunHalves from './RunHalves.svelte';
 import RunRouteMatch from './RunRouteMatch.svelte';
 type Split=Record<Key,N>;
 type Side={
   temperature?:N;longHours?:N;longAbsent?:boolean;previousLoad?:N;
   day:string;activityId:string;intent:string;km:N;pace:N;pulse:N;change:Split|null;
   food:{day:string;carbs:N;kcal:N}[];
   sensor:{status?:string;warnings:string[];measured:number;expected:number};
 };
 type Duel={
   ok:true;first:Side;second:Side;matched:number;lower:number;higher:number;warnings:string[];economy?:Economy;
   km:{km:number;first:Split|null;second:Split|null;comparable:boolean;reason?:SplitReason|null}[];
 };
 let {day,activityId,name='',refresh=0}:{day:string;activityId:string;name?:string;refresh?:number}=$props();
 let open=$state(false),end=$state(''),otherId=$state(''),retry=$state(0),relist=$state(0);
 let loading=$state(false),loadError=$state(false),pending=$state(false),error=$state(false);
 let all=$state.raw<PerformanceData['runs']>([]),result=$state.raw<Duel|null>(null);
 let metric=$state<Key>('pulse'),slot=$state(0),width=$state(0);
 const notes=useNotes();
 let visited=$state(false);
 let suggested:typeof notes.suggestedPeer;
 let missingPeer=$state(false);
 // Suggest once, on first opening. A later refresh must not replace a manual choice.
 $effect(()=>{
   if(!open||visited)return;
   const peer=notes.suggestedPeer;
   if(peer?.anchor===activityId&&peer.day<day){
     suggested=peer;
     if(Date.parse(day)-Date.parse(peer.day)>=90*86400000)end=peer.day;
   }
   visited=true;
 });
 const through=$derived(end||day);
 function applyDate(e:Event & {currentTarget:HTMLInputElement}){
   const input=e.currentTarget;
   if(input.value&&input.validity.valid&&input.value!==through){suggested=undefined;missingPeer=false;otherId='';end=input.value}
   else input.value=through;
 }
 const runs=$derived(all.filter(r=>r.id!==activityId));
 function runName(id:string,date:string,fallback:string){
   const same=all.filter(r=>r.date===date);
   const index=same.findIndex(r=>r.id===id);
   const label=same[index]?.name||fallback||'Trčanje';
   return same.length>1&&index>=0?'#'+(index+1)+' · '+label:label;
 }
 const other=$derived(runs.find(r=>r.id===otherId));
 const query=$derived(other?{day,activityId,otherDay:other.date,otherId:other.id}:null);
 let routeOpen=$state(false),routeIndex=$state(0);
 // A background refresh of the same pair must preserve the user's selected GPS section.
 $effect(()=>{query;routeOpen=false;routeIndex=0});
 const keys=Object.keys(measures) as Key[];
 const sides=['first','second'] as const;

 // Neither the list nor the comparison is needed until the runner opens the tool.
 $effect(()=>{
   if(!visited)return;
   relist;
   const last=through,first=activityId,ctrl=new AbortController();
   loading=true;loadError=false;all=[];
   void analytics<PerformanceData>('/run-performance?'+new URLSearchParams({day:last,days:'90',picker:'true'}),ctrl.signal)
    .then(data=>{
      if(ctrl.signal.aborted)return;
      if(data.day!==last||!Array.isArray(data.runs))throw Error();
      all=data.runs.filter(r=>/^\d+$/.test(r.id)&&r.date<=last);
      const list=all.filter(r=>r.id!==first);
      if(suggested){
        const peer=suggested;
        otherId=list.find(r=>r.id===peer.id&&r.date===peer.day)?.id??'';
        missingPeer=!otherId;
        suggested=undefined;
      }else if(!list.some(r=>r.id===otherId))otherId=list[0]?.id??'';
    })
    .catch(()=>{if(!ctrl.signal.aborted)loadError=true})
    .finally(()=>{if(!ctrl.signal.aborted)loading=false});
   return ()=>ctrl.abort();
 });
 $effect(()=>{
   const pair=query;
   result=null;error=false;pending=false;
   if(!visited||!pair)return;
   retry;refresh;
   const ctrl=new AbortController();
   pending=true;
   void analytics<Duel>('/run-duel?'+new URLSearchParams(pair),ctrl.signal)
    .then(data=>{
      if(ctrl.signal.aborted)return;
      if(!data.ok||data.first.day!==pair.day||data.first.activityId!==pair.activityId||
        data.second.day!==pair.otherDay||data.second.activityId!==pair.otherId||!Array.isArray(data.km))throw Error();
      slot=0;
      result=data;
    })
    .catch(()=>{if(!ctrl.signal.aborted)error=true})
    .finally(()=>{if(!ctrl.signal.aborted)pending=false});
   return ()=>ctrl.abort();
 });

 const rows=$derived(result?.km??[]);
 const selected=$derived(rows[slot]);
 const unit=$derived(measures[metric][1]);
 const digits=$derived(metric==='strideLength'?2:1);
 function value(n:N|undefined){
   if(n==null)return '—';
   if(metric==='pace')return pace(n);
   return fmt(Math.abs(n)<.5*10**-digits?0:n,digits);
 }
 const reading=(n:N|undefined)=>n==null?'—':metric==='head'?windText(n):value(n)+' '+unit;
 const change=(n:N|undefined)=>difference(metric,n);
 const a=$derived(selected?.first?.[metric]),b=$derived(selected?.second?.[metric]);
 const values=$derived(rows.flatMap(r=>[r.first?.[metric],r.second?.[metric]]).filter((n):n is number=>n!=null));
 const pad=$derived(metric==='strideLength' ? .01 : metric==='head' ? .1 : 1);
 const lo=$derived(Math.min(...values)-pad),hi=$derived(Math.max(...values)+pad);
 const x=(i:number)=>rows.length===1?width/2:8+(width-16)*i/(rows.length-1);
 const y=(n:number)=>14+106*(metric==='pace'?n-lo:hi-n)/(hi-lo);
 function path(side:'first'|'second'){
   let d='',prior=false;
   rows.forEach((row,i)=>{
     const n=row[side]?.[metric];
     if(n!=null)d+=(prior?' L':' M')+x(i)+' '+y(n);
     prior=n!=null;
   });
   return d;
 }
</script>

<details class="duel" bind:open>
 <summary>Usporedi dva trčanja</summary>
 {#if visited}
  <small>Trčanje A je ono koje analiziraš. Za drugo trčanje odaberi B ili promijeni razdoblje.</small>
  <div class="controls">
   <label>Usporedi s trčanjem B
    <select aria-label="Usporedi s trčanjem B" bind:value={otherId} disabled={!runs.length}>
     {#if !runs.length}<option value="">{loading?'Učitavam…':'Nema trčanja'}</option>
     {:else if missingPeer}<option disabled value="">Odaberi trčanje</option>{/if}
     {#each runs as run (run.id)}
      <option value={run.id}>{dateText(run.date)} · {run.km>0?fmt(run.km,2)+' km':'—'} · {runName(run.id,run.date,names[run.intent])}</option>
     {/each}
    </select>
   </label>
   <label>Prikaži 90 dana do
    <input type="date" aria-label="Prikaži 90 dana do" max={zagrebToday()} value={through}
     onchange={applyDate} onblur={applyDate}/>
   </label>
  </div>
  {#if loadError}
   <p role="alert">Popis trčanja nije dostupan. <button class="btn" onclick={()=>relist++}>Ponovi dohvat</button></p>
  {:else if loading||pending}
   <p role="status">Učitavam {loading?'trčanja iz arhive':'usporedbu'}…</p>
  {:else if !other&&missingPeer}
   <p role="alert">Trčanje iz zaključka nije na popisu. Odaberi drugo trčanje ili promijeni razdoblje.</p>
  {:else if !other}
   <p>U ovom razdoblju nema drugog trčanja na otvorenom. Promijeni završni datum.</p>
  {:else if error||!result}
   <p role="alert">Usporedba nije dostupna. <button class="btn" onclick={()=>retry++}>Ponovi usporedbu</button></p>
  {:else}
   <div class="pair">
    {#each sides as side,i}
     {@const r=result[side]}
     <div>
      <b class:second={i===1}>{i?'B':'A'} · {dateText(r.day)}</b>
      <span>{runName(r.activityId,r.day,i?other.name:name)}</span>
      <span>{names[r.intent]??'Trčanje'} · {r.km==null?'—':fmt(r.km,2)+' km'}</span>
      <strong>{r.pulse==null?'—':fmt(r.pulse)+' bpm'}</strong>
      <span>{r.pace==null?'—':pace(r.pace)+' min/km'}</span>
     </div>
    {/each}
   </div>
   {#if result.matched}
    {@const shared=Math.min(result.first.sensor.expected,result.second.sensor.expected)}
    <small>Kilometre uspoređujemo po rednom broju. Rute se mogu razlikovati. Zajednički puni kilometri · {shared}. Kriterije usporedbe pulsa zadovoljava {result.matched}.</small>
    {@const ranks=[
      {label:'niži',count:result.lower},
      {label:'viši',count:result.higher},
      {label:'jednak',count:result.matched-result.lower-result.higher}
    ].filter(r=>r.count>0).sort((a,b)=>b.count-a.count)}
    <p>Pri sličnom tempu puls na trčanju A bio je {ranks[0].label} na <b>{ranks[0].count} od {result.matched}</b> usporedivih kilometara{#each ranks.slice(1) as r}, {r.label} na {r.count}{/each}.</p>
   {:else}
    <p>Nema pouzdano usporedivih kilometara za puls pri sličnom tempu.</p>
   {/if}
   {#each result.warnings as text}<small>{text}</small>{/each}
   {#each sides as side,i}
    {#each result[side].sensor.warnings as text}<small>{i?'B':'A'} · {text}</small>{/each}
   {/each}

   {#if result.economy?.stages?.length}
    <RunDifference first={result.first} second={result.second} economy={result.economy} steps={result.economy.stages}/>
   {/if}
   {#if result.economy}<RunEconomy economy={result.economy}/>{/if}
   {#if query}
    {#key result}<RunRouteMatch {query} bind:open={routeOpen} bind:index={routeIndex}/>{/key}
   {/if}

   {#if rows.some(r=>r.first||r.second)}
    <label>Pokazatelj
     <select aria-label="Pokazatelj za oba trčanja" bind:value={metric}>
      {#each keys as key}<option value={key}>{measures[key][0]} · {measures[key][1]}</option>{/each}
     </select>
    </label>
    {#if values.length}
     <div class="legend"><span>A · {dateText(day)}</span><span class="second">B · {dateText(other.date)}</span></div>
     {#if metric==='pulse'&&result.matched}<small class="ticks">Kilometri uključeni u usporedbu pulsa</small>{/if}
     <div class="graph">
      <div class="axis" aria-hidden="true">
       {#each [lo,(hi+lo)/2,hi] as n}<span style:top={y(n)+'px'}>{value(n)}</span>{/each}
       <small>km</small>
      </div>
      <div class="plot" bind:clientWidth={width}>
       {#if width}
        <svg aria-hidden="true" width={width} height="150">
         {#each [lo,(hi+lo)/2,hi] as n}<line x1="0" x2={width} y1={y(n)} y2={y(n)} stroke="var(--line)"/>{/each}
         <line x1={x(slot)} x2={x(slot)} y1="3" y2="126" stroke="var(--muted)" stroke-dasharray="2 3"/>
         {#each sides as side,i}
          {@const color=i?'#c3abff':'var(--cyan)'}
          <path d={path(side)} stroke={color} fill="none" stroke-width="2" stroke-dasharray={i?'5 4':undefined}/>
          {#each rows as row,index}
           {@const n=row[side]?.[metric]}
           {#if n!=null&&(slot===index||rows.length<55||rows[index-1]?.[side]?.[metric]==null||rows[index+1]?.[side]?.[metric]==null)}
            {#if i}<rect x={x(index)-3} y={y(n)-3} width="6" height="6" fill={color}/>
            {:else}<circle cx={x(index)} cy={y(n)} r={slot===index?5:3} stroke={color} stroke-width="2" fill="var(--bg)"/>{/if}
           {/if}
          {/each}
         {/each}
         {#each rows as row,index}
          {#if metric==='pulse'&&row.comparable}
           <line x1={x(index)-4} x2={x(index)+4} y1="126" y2="126" stroke="var(--mint)" stroke-width="3"/>
          {/if}
          {#if index===slot||Math.abs(x(index)-x(slot))>26&&index%Math.max(1,Math.ceil(rows.length*29/width))===0}
           <text x={x(index)} y="143" text-anchor="middle" fill={index===slot?'var(--text)':'var(--muted)'}>{row.km}</text>
          {/if}
         {/each}
        </svg>
       {/if}
       {#if rows.length>1}
        <input type="range" min="0" max={rows.length-1} step="1" bind:value={slot}
         aria-label="Kilometar na zajedničkom grafikonu" aria-valuetext={selected.km+'. km · A '+(a==null?'nema mjerenja':reading(a))+' · B '+(b==null?'nema mjerenja':reading(b))}/>
       {/if}
      </div>
     </div>
     <div class="nav">
      <button class="btn" aria-label="Prethodni kilometar" disabled={slot===0} onclick={()=>slot--}>←</button>
      <b>{selected.km}. km</b>
      <button class="btn" aria-label="Sljedeći kilometar" disabled={slot===rows.length-1} onclick={()=>slot++}>→</button>
     </div>
     <div class="picked" aria-live="polite">
      <span>A · {reading(a)}</span><span class="second">B · {reading(b)}</span>
      <strong>A − B · {a!=null&&b!=null?change(a-b):'nema obaju mjerenja'}</strong>
     </div>
     {#if metric==='pulse'||metric==='pace'}
      {@const first=selected.first?.pace??null}
      {@const second=selected.second?.pace??null}
      <small aria-live="polite">
       <b>{selected.comparable?'Uključen u usporedbu pulsa.':'Izostavljen iz usporedbe pulsa.'}</b>
       Tempo A {pace(first)} · B {pace(second)} min/km. Dopuštena razlika ≤ 6 s/km. Provjeravamo nezaokruženi tempo.
       {#if !selected.comparable}
        {#if selected.reason&&Object.hasOwn(splitReasons,selected.reason)}
         {splitReasons[selected.reason]}
        {:else if first==null||second==null||selected.first?.pulse==null||selected.second?.pulse==null}
         Nedostaje tempo ili puls.
        {:else if Math.abs(first-second)>6}Razlika u tempu prelazi granicu.
        {:else}Uvjeti za usporedbu treninga ili pouzdanost mjerenja nisu zadovoljeni.{/if}
       {/if}
      </small>
     {:else if !selected.comparable&&selected.reason&&Object.hasOwn(splitReasons,selected.reason)}
      <small aria-live="polite">Izostavljen iz usporedbe pulsa. {splitReasons[selected.reason]}</small>
     {/if}
     {#if metric==='head'}<small>Na grafu je vjetar u prsa iznad nule, a vjetar u leđa ispod nule. Pozitivna razlika znači nepovoljniji vjetar na trčanju A.</small>{/if}
     {#if metric==='pace'}<small>Brži tempo je više na grafu. Minus znači brže.</small>{/if}
     <small>Odaberi kilometar na grafu ili strelicama. Redni broj kilometra ne jamči istu rutu. Znak — umjesto broja znači da mjerenje nedostaje.</small>
     <details>
      <summary>Promjena od prvog do zadnjeg punog kilometra</summary>
      {#each sides as side,i}
       {@const r=result[side]}
       <p>{i?'B':'A'} · {r.change?.[metric]!=null?'1. → '+r.sensor.expected+'. km · '+change(r.change[metric]):'Nedostaju mjerenja na početku ili kraju.'}</p>
      {/each}
      <small>Završnu vrijednost svakog trčanja uspoređujemo s njegovim prvim kilometrom. Promjena može biti dio plana.</small>
     </details>
    {:else}
     <p>Za ovaj pokazatelj nema mjerenja po kilometrima. Odaberi drugi pokazatelj.</p>
    {/if}
   {:else}<p>U arhivi nema punih kilometara za grafikon.</p>{/if}

   {#if query}
    {#key result}<RunHalves {query}/>{/key}
   {/if}

   <details>
    <summary>Prehrana prije oba trčanja</summary>
    {#each sides as side,i}
     <b class:second={i===1}>{i?'B':'A'} · {dateText(result[side].day)}</b>
     {#each result[side].food as entry}
      <div class="food">
       <span>{dateText(entry.day)}</span>
       <span>{entry.carbs==null?'—':fmt(entry.carbs)+' g UH'}</span>
       <span>{entry.kcal==null?'—':fmt(entry.kcal,0)+' kcal'}</span>
      </div>
     {/each}
    {/each}
    <small>UH su ugljikohidrati. Crtica označava nedostatak potvrđenog podatka. Zajednički datumi mogu se ponoviti. Iz ove usporedbe ne možemo izdvojiti učinak prehrane.</small>
   </details>
  {/if}
 {/if}
</details>
<style>
 details > summary::before{content:'›';display:inline-block;margin-inline-end:.65rem;color:var(--cyan);font-size:1.12em;line-height:1;transform-origin:center}
 details[open] > summary::before{transform:rotate(90deg)}
 details > summary{list-style:none}
 .duel{font-size:.94rem;line-height:1.45;min-width:0}
 .controls,.pair{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(13rem,100%),1fr));gap:.6rem}
 label{display:grid;min-width:0;gap:.25rem;color:var(--muted);font-size:.88rem}
 select,input{font:inherit;width:100%;min-width:0;min-height:44px}
 input[type=date]{background:var(--bg);color:var(--text);border:1px solid var(--line);border-radius:.6rem;padding:.5rem}
 .pair{margin:.75rem 0;grid-template-columns:repeat(2,minmax(0,1fr))}
 .pair>div{display:grid;grid-template-rows:auto 1fr auto auto auto;align-content:start;overflow-wrap:anywhere;gap:.18rem;border-top:2px solid var(--cyan);padding:.55rem .45rem;background:var(--surface-hi);border-radius:.4rem}
 .pair>div+div{border-color:#c3abff}
 .pair b,.picked span,.legend span{color:var(--cyan)}
 .pair span,small{color:var(--muted);font-size:.86rem}
 .duel .second{color:#c3abff}
 .pair strong{font-size:1.1rem}
 p,small{display:block;margin:.45rem 0}
 .legend,.nav,.picked,.food{display:flex;align-items:center;justify-content:space-between;gap:.35rem .7rem;flex-wrap:wrap}
 .legend{font-size:.82rem;margin-top:.85rem}
 .legend span::before{content:'';display:inline-block;width:1.2rem;border-top:2px solid currentColor;vertical-align:middle;margin-right:.35rem}
 .ticks::before{content:'';display:inline-block;width:.65rem;border-top:3px solid var(--mint);vertical-align:middle;margin-right:.35rem}
 .legend .second::before{border-top-style:dashed}
 .graph{display:grid;grid-template-columns:3rem minmax(0,1fr);margin:.35rem 0;gap:.25rem}
 .axis,.plot{position:relative;height:150px;min-width:0}
 .axis span,.axis small{position:absolute;right:0;color:var(--muted);font-size:.75rem}
 .axis span{transform:translateY(-50%)}
 .axis small{bottom:.08rem;margin:0}
 svg{display:block;font-size:.75rem}
 .plot input{position:absolute;inset:0;opacity:0;cursor:pointer;margin:0;height:100%;padding:0;border:0}
 .plot:focus-within{outline:2px solid var(--cyan);outline-offset:1px}
 .nav button{min-width:44px;min-height:44px}
 .picked{margin:.5rem 0;background:var(--surface-hi);border-radius:.5rem;padding:.55rem}
 .picked strong{flex-basis:100%}
 .duel details{border-top:1px solid var(--line);margin-top:.55rem}
 .duel details summary{cursor:pointer;min-height:44px;padding:.65rem 0;font-weight:650;color:var(--cyan)}
 .food{padding:.32rem 0;margin-bottom:.32rem;font-size:.88rem}
</style>
