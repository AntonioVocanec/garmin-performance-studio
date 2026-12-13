<script module lang="ts">
 export type Link={easy:number;fast:number;off:number;start:number|null;end:number|null;nextStart:number|null;
   nextPace:number;nextOff:number;nextPulse:number|null;goal:number;unit:string;length:number;easyGoal:number;easyLength:number;easyUnit:string};
</script>
<script lang="ts">
 import {numberText as fmt} from '../lib/analyticsApi';
 import {formatPace} from '../lib/runProgression';
 let {links,select}:{links:Link[];select:(n:number)=>void}=$props();
 const sets=$derived.by(()=>{
  const map=new Map<string,Link[]>();
  for(const x of links){
   const key=JSON.stringify([x.goal,x.length,x.unit,x.easyGoal,x.easyLength,x.easyUnit]);
   if(!map.has(key))map.set(key,[]);
   map.get(key)!.push(x);
  }
  return [...map.values()];
 });
 function num(x:number|null){return x==null?'—':fmt(x)}
 function median(rows:Link[]){
  const values=rows.flatMap(r=>r.nextStart==null?[]:[r.nextStart]).sort((a,b)=>a-b);
  const n=values.length;
  return n?num((values[Math.floor((n-1)/2)]+values[Math.floor(n/2)])/2)+' bpm ('+n+'/'+rows.length+')':'—';
 }
 function signed(x:number){return (x>0?'+':'')+fmt(x)}
</script>
<details>
 <summary>Aktivni oporavak · {links.length} prijelaza</summary>
 <small>Uspoređujemo lakši dio između dva jednaka brza zadatka. Puls je medijan prvih ili posljednjih 8 sekundi. Crtica označava nedostatna mjerenja.</small>
 {#each sets as rows}
  <h4>Cilj {formatPace(rows[0].easyGoal)} → {formatPace(rows[0].goal)} min/km</h4>
  {@const quick=rows.filter(x=>x.off< -5)}
  {@const usual=rows.filter(x=>Math.abs(x.off)<=5)}
  {@const late=rows.filter(x=>x.off>5)}
  <p>Početni puls sljedeće brze dionice · medijan</p>
  {#each [{name:'Nakon bržeg',rows:quick},{name:'Nakon ciljanog',rows:usual},{name:'Nakon sporijeg',rows:late}] as g}
   {#if g.rows.length}<div class="stat"><span>{g.name} lakšeg dijela</span><b>{median(g.rows)}</b></div>{/if}
  {/each}
  <p>U cilju sljedeće brze dionice · {rows.filter(x=>Math.abs(x.nextOff)<=5).length}/{rows.length}</p>
  {#each rows as x}
   <div class="entry">
    <strong>#{x.easy} → #{x.fast}</strong>
    <div>Lakši dio · {formatPace(x.easyGoal+x.off)} min/km ({signed(x.off)} s/km)
     <small>Puls {num(x.start)} → {num(x.end)} bpm</small>
     <small>Brzi dio · početak {num(x.nextStart)} bpm · tempo {formatPace(x.nextPace)} min/km</small>
    </div>
    <button class="btn" onclick={()=>select(x.fast)}>Otvori #{x.fast}</button>
   </div>
  {/each}
 {/each}
 <small>Redoslijed i prethodni napor mogu se razlikovati. Ova usporedba unutar jednog treninga ne utvrđuje uzrok.</small>
</details>
<style>
 details{margin:.5rem 0;border-block:1px solid var(--line);padding:.25rem 0;font-size:var(--text-detail)}
 summary{color:var(--cyan);cursor:pointer;min-height:44px;align-content:center;font-weight:650}
 .entry,.stat{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:.45rem}
 .entry{padding:.65rem 0;border-top:1px solid var(--line)}
 .entry div{flex:1 1 14rem}small{display:block;color:var(--muted);font-size:inherit}
 b,strong{color:var(--mint)}h4,p{margin:.5rem 0}
</style>
