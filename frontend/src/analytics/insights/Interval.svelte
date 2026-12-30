<script lang="ts">
 import {type Run,type Range,clock,iso} from './studio/data';
 import {analytics} from '../../lib/analyticsApi';
 import {num} from './overview/metrics';
 import RunComparisonLink from '../RunComparisonLink.svelte';
 let {run,range,inspect}:{run:Run;range:Range;inspect:(offset:number,len:number)=>void}=$props();
 type Row={id:string;day:string;name:string;pace:number;pulse:number|null;power:number|null;coverage:number};
 let rows=$state.raw<Row[]|null>(null),error=$state(false),retry=$state(0);
 const start=$derived(Math.round(range[0]*run.s.distanceMeters)),end=$derived(Math.min(Math.round(range[1]*run.s.distanceMeters),Math.floor(run.s.distanceMeters)));
 const first=$derived(Math.ceil(start/1000)+1),last=$derived(Math.floor(end/1000));
 $effect(()=>{
    retry;rows=null;error=false;
    if(last<first||!run.km.length)return;
    const c=new AbortController();
    const q=new URLSearchParams({day:run.day,type:run.type,first:String(first),last:String(last)});
    analytics<{current:Row|null;references:Row[];first:number;last:number}>('/run-kilometers/'+encodeURIComponent(run.id)+'?'+q,c.signal)
      .then(p=>{if(c.signal.aborted)return;
        if(p.first!==first||p.last!==last||(p.current&&(p.current.id!==run.id||p.current.day!==run.day)))throw Error();
        rows=p.current?[p.current,...p.references]:[];
      }).catch(()=>{if(!c.signal.aborted)error=true});
    return ()=>c.abort();
 });
</script>
<div class="range-comparison">
 {#if first<=last && run.km.length}
  <h3>{first===last?first+'. kilometar':first+'. – '+last+'. kilometar'} · usporedba punih kilometara</h3>
  {#if error}<p role="alert">Usporedba nije dostupna. <button class="jump" onclick={()=>retry++}>Ponovi</button></p>
  {:else if rows===null}<p>Tražim ranija trčanja…</p>
  {:else if rows.length}
  <div class="table-wrap">
   <table><thead><tr><th>Trčanje</th><th>Tempo /km</th><th>Puls</th><th>Snaga</th><th>Pokriće</th></tr></thead>
    <tbody>{#each rows as row,i}
     <tr><th>{i===0?'Odabrano':iso(row.day)}</th><td>{clock(row.pace)}</td><td>{row.pulse==null?'—':num(row.pulse,0)+' bpm'}</td><td>{row.power==null?'—':num(row.power,0)+' W'}</td><td>{num(row.coverage*100,0)} %</td></tr>
    {/each}</tbody>
   </table>
  </div>
  {#if rows.length>1}
   {@const days=rows.slice(1).map(row=>row.day).sort()}
   <p class="guide">Ranija trčanja iste vrste · {days.length} od najviše 5 · {iso(days[0])}{days[0]!==days.at(-1)?' – '+iso(days[days.length-1]):''}. Svaki kilometar ima najmanje 95 % pokrića. Prikazane su vrijednosti na istoj udaljenosti od početka. Podudarnost rute nije potvrđena.</p>
   <RunComparisonLink run={{id:run.id,type:run.type,date:run.day}} peer={{id:rows[1].id,day:rows[1].day}}/>
  {:else}<p class="guide">Nema ranijeg zapisa s dovoljnom pokrivenošću ovih kilometara.</p>{/if}
  {:else}<p class="guide">Nedostaje pouzdan zapis za cijele kilometre u odabiru.</p>{/if}
 {:else if run.km.length}<p class="guide">Obuhvati cijeli kilometar za usporedbu s ranijim trčanjima.</p>{/if}
 {#if !run.indoor&&end-start>=1000}
  <button class="jump" onclick={()=>inspect(start,end-start)}>Istraži odabranu dionicu u Analizi →</button>
  <p class="guide">Za precizne granice dionice izvorna analiza traži detaljan vremenski trag.</p>
 {/if}
</div>
