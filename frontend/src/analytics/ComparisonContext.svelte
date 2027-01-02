<script lang="ts">
 import {windText} from '../lib/runWind';
 import {numberText as fmt} from '../lib/analyticsApi';
 import {dateText,pace,type N} from '../lib/runPerformance';

 import {difference,measures,splitReasons,type SplitReason,type Economy,type Measure as Key} from '../lib/runEconomy';
 import RunDifference from './RunDifference.svelte';
 import RunEconomy from './RunEconomy.svelte';
 import RunHalves from './RunHalves.svelte';
 import RunRouteMatch from './RunRouteMatch.svelte';
 import PairDelta from './PairDelta.svelte';
 import {differentRunDistance} from '../lib/splitDelta';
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
 type Run={id:string;date:string;type:string;name:string;distanceMeters?:number|null};
 let {a:first,b:second,duel}:{a:Run;b:Run;duel:unknown}=$props();
 function valid(data:unknown):data is Duel{
   const d=data as Duel|null;
   const matches=(run:Run,side?:Side)=>side?.activityId===run.id&&side.day===run.date&&
     Array.isArray(side.sensor?.warnings)&&Array.isArray(side.food);
   return d?.ok===true&&first.id!==second.id&&matches(first,d.first)&&matches(second,d.second)&&
     [d.lower,d.higher,d.matched].every(n=>Number.isSafeInteger(n)&&n>=0)&&d.lower+d.higher<=d.matched&&
     Array.isArray(d.km)&&Array.isArray(d.warnings);
 }
 const result=$derived(valid(duel)?duel:null);
 const query=$derived({day:first.date,activityId:first.id,otherDay:second.date,otherId:second.id});
 let metric=$state<Key>('pulse'),slot=$state(0),width=$state(0);
 const keys=Object.keys(measures) as Key[];
 const sides=['first','second'] as const;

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

<section class="duel" aria-label="Kontekst usporedbe">
 {#if result}
   <h4>Kako se razlikovao puls?</h4>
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
   <RunRouteMatch {query}/>

   <details class="chart">
    <summary>Grafikon po kilometrima · puls, tempo i ostala mjerenja</summary>
   {#if rows.some(r=>r.first||r.second)}
    <label>Pokazatelj
     <select aria-label="Pokazatelj za oba trčanja" bind:value={metric}>
      {#each keys as key}<option value={key}>{measures[key][0]} · {measures[key][1]}</option>{/each}
     </select>
    </label>
    {#if values.length}
     <div class="legend"><span>A · {dateText(first.date)}</span><span class="second">B · {dateText(second.date)}</span></div>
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
      {#if metric!=='pulse'&&metric!=='pace'}
       <strong>A - B · {a!=null&&b!=null?change(a-b):'nema obaju mjerenja'}</strong>
      {/if}
      <PairDelta first={selected.first} second={selected.second} pulseFlag={selected.reason==='sensor'}/>
     </div>
     <small aria-live="polite">
      <b>{selected.comparable?'Uključen u usporedbu pulsa pri sličnom tempu.':'Izostavljen iz usporedbe pulsa pri sličnom tempu.'}</b>
      {#if !selected.comparable}
       {#if selected.reason==='tempo'}Razlika tempa prelazi prag od 6 s/km.
       {:else if selected.reason&&Object.hasOwn(splitReasons,selected.reason)}
        {splitReasons[selected.reason]}
       {:else}Nedostaju usporedivi podaci za taj kilometar.{/if}
      {/if}
     </small>
     {#if differentRunDistance(first.distanceMeters,second.distanceMeters)}
      <small class="distance-note">Trčanja nisu iste duljine. Razlike vrijede samo za zajedničke pune kilometre.</small>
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

   </details>
   <RunHalves {query}/>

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
 {:else if duel}
  <p role="status">Za ovaj par nema potpunih podataka o uvjetima i mjerenjima.</p>
 {/if}
</section>
<style>
 details > summary::before{content:'›';display:inline-block;margin-inline-end:.65rem;color:var(--cyan);font-size:1.12em;line-height:1;transform-origin:center}
 details[open] > summary::before{transform:rotate(90deg)}
 details > summary{list-style:none}
 .duel{font-size:.94rem;line-height:1.45;min-width:0;overflow-wrap:anywhere;border-top:1px solid var(--line);margin-top:.75rem;padding-top:.75rem}
 label{display:grid;min-width:0;gap:.25rem;color:var(--muted);font-size:.88rem}
 select,input{font:inherit;width:100%;min-width:0;min-height:var(--studio-ui-touch,44px)}
 .picked > span,.legend span{color:var(--cyan)}
 small{color:var(--muted);font-size:.86rem}
 .duel .second{color:var(--ui-violet)}
 p,small{display:block;margin:.45rem 0}
 .legend,.nav,.picked,.food{display:flex;align-items:center;justify-content:space-between;gap:.35rem .7rem;flex-wrap:wrap}
 .legend{font-size:.82rem;margin-top:.85rem}
 .legend span::before{content:'';display:inline-block;width:1.2rem;border-top:2px solid currentColor;vertical-align:middle;margin-right:.35rem}
 .ticks::before{content:'';display:inline-block;width:.65rem;border-top:3px solid var(--mint);vertical-align:middle;margin-right:.35rem}
 .legend .second::before{border-top-style:dashed}
 .graph{display:grid;grid-template-columns:3rem minmax(0,1fr);margin:.35rem 0;gap:.25rem}
 .axis,.plot{position:relative;height:150px;min-width:0}
 .axis span,.axis small{position:absolute;right:0;color:var(--muted);font-size:var(--studio-axis)}
 .axis span{transform:translateY(-50%)}
 .axis small{bottom:.08rem;margin:0}
 svg{display:block;font-size:var(--studio-label)}
 .plot input{position:absolute;inset:0;opacity:0;cursor:pointer;margin:0;height:100%;padding:0;border:0}
 .plot:focus-within{outline:2px solid var(--cyan);outline-offset:1px}
 .nav button{min-width:var(--studio-ui-touch,44px);min-height:var(--studio-ui-touch,44px)}
 .picked{margin:.5rem 0;background:var(--surface-hi);border-radius:var(--studio-ui-radius-control);padding:.55rem}
 .picked strong{flex-basis:100%}
 .duel details{border-top:1px solid var(--line);margin-top:.55rem}
 .duel details summary{cursor:pointer;min-height:var(--studio-ui-touch,44px);padding:.65rem 0;font-weight:650;color:var(--cyan)}
 .food{padding:.32rem 0;margin-bottom:.32rem;font-size:.88rem}
</style>
