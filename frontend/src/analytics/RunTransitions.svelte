<script module lang="ts">
 export type Link={hr30?:number|null;hr60?:number|null;easy:number;fast:number;off:number;start:number|null;end:number|null;nextStart:number|null;
   nextPace:number;nextOff:number;nextPulse:number|null;goal:number;unit:string;length:number;easyGoal:number;easyLength:number;easyUnit:string};
</script>
<script lang="ts">
 import {numberText as fmt} from '../lib/analyticsApi';
 import {formatPace} from '../lib/runProgression';
 import type {Earlier} from './RunRepeats.svelte';
 let {links,select,matching,more}:{matching:Earlier[];more:boolean;links:Link[];select:(n:number)=>void}=$props();
 import {order,transitionSets,signed as change} from '../lib/runVerdict';
 const sets=$derived(transitionSets(links));
 type Metric='nextStart'|'hr30'|'hr60'|'nextPace';
 const fields:Metric[]=['nextStart','hr30','hr60','nextPace'];
 const labels={nextStart:'Početak',hr30:'30 s',hr60:'60 s',nextPace:'Tempo'};
 const dates=$derived.by(()=>{
   const seen=new Set<string>();
   return matching.filter(m=>{if(seen.has(m.day))return false;seen.add(m.day);return true});
 });
 function position(x:Link){
   return dates.flatMap(m=>(m.links??[]).filter(y=>y.fast===x.fast&&y.easy===x.easy&&y.goal===x.goal&&y.easyGoal===x.easyGoal).slice(0,1));
 }
 function value(x:Link,k:Metric){
   return k==='nextPace'?formatPace(x.nextPace):num(x[k]);
 }
 function middle(rows:Link[],k:Metric){
   const values=rows.flatMap(r=>r[k]==null?[]:[r[k]!]).sort((a,b)=>a-b);
   const n=values.length;
   if(!n)return '—';
   const v=(values[Math.floor((n-1)/2)]+values[Math.floor(n/2)])/2;
   return (k==='nextPace'?formatPace(v):num(v))+' ('+n+')';
 }
 function difference(quick:Link[],usual:Link[],k:Metric){
   if([...quick,...usual].some(x=>x[k]==null))return '—';
   function medianOf(items:Link[]){
    const a=items.map(x=>x[k]!).sort((a,b)=>a-b);
    return (a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2;
   }
   return signed(medianOf(quick)-medianOf(usual));
 }
 function band(x:Link){return x.off< -5?'brže':x.off>5?'sporije':'u cilju'}
 function split(rows:Link[],group:Link[]){
   const half=Math.floor(rows.length/2);
   const count=(arr:Link[])=>arr.filter(y=>group.includes(y)).length;
   return 'Prva polovica '+count(rows.slice(0,half))+' · '+(rows.length%2?'sredina '+count([rows[half]])+' · ':'')+'druga polovica '+count(rows.slice(rows.length-half));
 }
 function num(x:number|null|undefined){return x==null?'—':fmt(x)}
 function median(rows:Link[]){
  const values=rows.flatMap(r=>r.nextStart==null?[]:[r.nextStart]).sort((a,b)=>a-b);
  const n=values.length;
  return n?num((values[Math.floor((n-1)/2)]+values[Math.floor(n/2)])/2)+' bpm ('+n+'/'+rows.length+')':'—';
 }
 function signed(x:number){return (x>0?'+':'')+fmt(x)}
</script>
<details>
 <summary>Aktivni oporavak · {links.length} prijelaza</summary>
 {#if !dates.length}<small>Za usporedbu istog prijelaza na ranijim treninzima otvori „Usporedi serije i UH” i pronađi jednake rasporede.</small>{/if}
 <small>Uspoređujemo lakši dio između dva jednaka brza zadatka. Puls je medijan prvih ili posljednjih 8 sekundi. Crtica označava nedostatna mjerenja.</small>
 {#each sets as rows}
  <h4>Cilj {formatPace(rows[0].easyGoal)} → {formatPace(rows[0].goal)} min/km</h4>
  {@const quick=rows.filter(x=>x.off< -5)}
  {@const usual=rows.filter(x=>Math.abs(x.off)<=5)}
  {@const late=rows.filter(x=>x.off>5)}
  <p>Početni puls sljedeće brze dionice · medijan</p>
  {#each [{name:'Nakon bržeg',rows:quick},{name:'Nakon ciljanog',rows:usual},{name:'Nakon sporijeg',rows:late}] as g}
   {#if g.rows.length}<div class="stat"><span>{g.name} lakšeg dijela</span><b>{median(g.rows)}</b></div>
    <small>{split(rows,g.rows)} · lakši dijelovi {g.rows.map(r=>'#'+r.easy).join(', ')}</small>
    <small>Na 30 s · {middle(g.rows,'hr30')} bpm · na 60 s · {middle(g.rows,'hr60')} bpm (broj mjerenja u zagradi)</small>{/if}
  {/each}
  {#if quick.length&&usual.length}
   <div class="delta">
    <strong>Razlika pulsa nakon bržeg i ciljanog oporavka</strong>
    <div>{#each fields.slice(0,3) as k}<span>{labels[k]}<b>{difference(quick,usual,k)} bpm</b></span>{/each}</div>
    <small>Razlika medijana iz potpunih skupina. Plus znači viši puls nakon bržeg lakšeg dijela.</small>
   </div>
  {/if}
  {@const sequence=order(rows)}
  {#if sequence.n>=2}
   <div class="delta order">
    <strong>Redoslijed · zadnjih {sequence.n} prema prvih {sequence.n} prijelaza</strong>
    <div>{#each fields.slice(0,3) as k,i}<span>{labels[k]}<b>{change(sequence.byTime[i])} bpm</b></span>{/each}</div>
    <small>Razlika medijana. {rows.length%2?'Srednji prijelaz izostavljen.':''}</small>
   </div>
  {/if}
  {#if sequence.count}
   <small>Unutar iste brze dionice · medijan promjene od početka do 60 s {change(sequence.paired)} bpm ({sequence.count}/{rows.length}).</small>
  {/if}
  {#if quick.length&&usual.length&&Math.max(...usual.map(x=>rows.indexOf(x)))<Math.floor(rows.length/2)}
   <p class="caution">Svi lakši dijelovi u cilju bili su u prvoj polovici prijelaza. Viši puls kasnije može biti povezan i s dotadašnjim naporom.</p>
  {/if}
  <p>U cilju sljedeće brze dionice · {rows.filter(x=>Math.abs(x.nextOff)<=5).length}/{rows.length}</p>
  {#each rows as x}
   <div class="entry">
    <strong>#{x.easy} → #{x.fast}</strong>
    <div>Lakši dio · {formatPace(x.easyGoal+x.off)} min/km ({signed(x.off)} s/km)
     <small>Puls {num(x.start)} → {num(x.end)} bpm</small>
     <small>Na 30 s · {num(x.hr30)} bpm · na 60 s · {num(x.hr60)} bpm</small>
     <small>Brzi dio · početak {num(x.nextStart)} bpm · tempo {formatPace(x.nextPace)} min/km</small>
    </div>
    <button class="btn" onclick={()=>select(x.fast)}>Otvori #{x.fast}</button>
   </div>
   {@const past=position(x)}
   {#if past.length}
    <details class="compare">
     <summary>Prijelaz #{x.easy} → #{x.fast} na istom mjestu · {past.length} ranijih datuma</summary>
     <small>Puls u bpm, tempo u min/km. Ranije vrijednosti su medijani s brojem dostupnih mjerenja u zagradama. {more?'Pregled je djelomičan.':''}</small>
     <div class="matrix">
      <b class="group-label">Lakši dio</b>{#each fields as k}<b>{labels[k]}</b>{/each}
      <span>Sada · {band(x)}</span>{#each fields as k}<strong>{value(x,k)}</strong>{/each}
      {#each ['brže','u cilju','sporije'] as group}
       {@const subset=past.filter(r=>band(r)===group)}
       {#if subset.length}
        <span>Ranije · {group}</span>{#each fields as k}<span>{middle(subset,k)}</span>{/each}
       {/if}
      {/each}
     </div>
    </details>
   {/if}
  {/each}
 {/each}
 <small>Redoslijed i prethodni napor mogu se razlikovati. Ova usporedba unutar jednog treninga ne utvrđuje uzrok.</small>
</details>
<style>
 .delta{margin:.65rem 0}.delta div{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.3rem;margin:.5rem 0}
 .delta span{background:color-mix(in srgb,var(--ui-blue) 5.5%,transparent);padding:.45rem .25rem;border-radius:var(--studio-ui-radius-control);text-align:center}.delta b{display:block;color:var(--mint)}
 .caution{padding:.55rem .7rem;border-left:3px solid var(--cyan);background:color-mix(in srgb,var(--ui-blue) 6%,transparent)}
 .matrix{display:grid;grid-template-columns:1.35fr repeat(4,1fr);gap:.6rem .24rem;align-items:center;margin:.55rem 0;overflow-wrap:anywhere}
 .matrix strong{color:var(--mint)}.compare{font-size:inherit}
 @media(max-width:480px){.group-label{display:none}.matrix{grid-template-columns:repeat(4,1fr)}.matrix>*:nth-child(5n+1){grid-column:1/-1;color:var(--muted)}}
 details{margin:.5rem 0;border-block:1px solid var(--line);padding:.25rem 0;font-size:var(--studio-ui-text-detail,var(--text-detail))}
 summary{color:var(--cyan);cursor:pointer;min-height:var(--studio-ui-touch,44px);align-content:center;font-weight:650}
 .entry,.stat{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:.45rem}
 .entry{padding:.65rem 0;border-top:1px solid var(--line)}
 .entry div{flex:1 1 14rem}small{display:block;color:var(--muted);font-size:inherit}
 b,strong{color:var(--mint)}h4,p{margin:.5rem 0}
</style>
