<script lang="ts">
 import RunOverlay from '../RunOverlay.svelte';
 import {analytics} from '../../lib/analyticsApi';
 import {calculations,iso, type Run, type Archive} from './studio/data';
 import {num,recoveryValue} from './overview/metrics';
 type Input={id:string;date:string;type:string;name:string;distanceMeters:number|null;durationSeconds:number|null;trace?:Record<string,unknown>[]};
 type Sample={elapsedSeconds?:number;km?:number;heartRate?:number|null;paceSecondsPerKm?:number|null;power?:number|null};
 let {runs}:{runs:Input[]}=$props();
 let results=$state.raw<{run:Run;profile:Archive['profile']}[]>([]),failed=$state(false),retry=$state(0);
 $effect(()=>{
   retry;failed=false;results=[];
   const c=new AbortController();
   Promise.all(runs.map(async r=>{
     const query=new URLSearchParams({day:r.date,type:r.type});
     const entry=await analytics<{run:Run;profile:Archive['profile']}>('/run-insights/'+encodeURIComponent(r.id)+'?'+query,c.signal);
     const row=entry.run;
     if(row.id!==r.id||row.day!==r.date||row.type!==r.type||
        (r.distanceMeters!=null&&Math.abs(row.s.distanceMeters-r.distanceMeters)>.05)||
        (r.durationSeconds!=null&&Math.abs(row.s.durationSeconds-r.durationSeconds)>.05))throw Error();
     return entry;
   })).then(data=>{if(!c.signal.aborted)results=data}).catch(()=>{if(!c.signal.aborted)failed=true});
   return ()=>c.abort();
 });
 const metrics=$derived(results.map(({run,profile},i)=>{
   const {overview}=calculations(run,profile);
   const times:Sample[]=[],distance:Sample[]=[];
   for(const [t,,pulse,speed,power] of run.bins){
     const prior=times.at(-1)?.elapsedSeconds;
     if(prior!=null&&run.period&&t>prior+run.period)times.push({elapsedSeconds:prior+run.period});
     times.push({elapsedSeconds:t,heartRate:pulse,paceSecondsPerKm:speed&&speed>0?1000/speed:null,power});
   }
   for(const k of run.km){
     const prior=distance.at(-1)?.km;
     if(prior!=null&&k.km>prior+1)distance.push({km:prior+1});
     distance.push({km:k.km,heartRate:k.pulse,paceSecondsPerKm:k.pace,power:k.power});
   }
   return {name:String.fromCharCode(i+65)+' · '+iso(run.day),times,distance,overview};
 }));
 const timeCount=$derived(metrics.filter(m=>m.times.length).length);
 const kmCount=$derived(metrics.filter(m=>m.distance.length).length);
 let requested=$state<'original'|'time'|'distance'>('original');
 const byKm=$derived(requested==='distance');
 const traces=$derived(metrics.map(m=>({name:m.name,trace:byKm?m.distance:m.times})));
</script>
{#if failed}
 <p role="alert">Dio mjerenja nije potvrđen za odabrana trčanja. <button class="btn" onclick={()=>retry++}>Ponovi</button></p>
{:else if metrics.length}
 <h3>Oporavak i aerobna izvedba</h3>
 <div class="analytics-table compare-estimates">
 <table><thead><tr><th>Trčanje</th><th>Efektivni VO₂max</th><th>Oporavak nakon vježbe</th></tr></thead>
  <tbody>{#each metrics as m}<tr><th>{m.name}</th><td>{m.overview.vo2==null?'—':num(m.overview.vo2,2)}</td><td>{m.overview.recoveryHours===null?'—':recoveryValue(m.overview.recoveryHours)+' h'}</td></tr>{/each}</tbody>
 </table>
 </div>
 <p class="quiet">VO₂max se procjenjuje prema istom profilu. Oporavak je Garminovo očitanje nakon pojedinog trčanja. Crtica označava da nema jednoznačnog podatka.</p>
 {#if kmCount||timeCount}
 <div class="analytics-controls">
  <button class="btn" aria-pressed={requested==='original'} onclick={()=>requested='original'}>Izvorna usporedba</button>
  <button class="btn" aria-pressed={byKm} disabled={!kmCount} onclick={()=>requested='distance'}>Puni kilometri · {kmCount}/{metrics.length}</button>
  <button class="btn" aria-pressed={requested==='time'} disabled={!timeCount} onclick={()=>requested='time'}>Vremenski intervali · {timeCount}/{metrics.length}</button>
 </div>
 {#if requested!=='original'}
 <p class="quiet">{byKm?'Vrijednosti pripadaju cijelom kilometru.':'Vrijeme označava početak spremljenog intervala.'} {#if (byKm?kmCount:timeCount)<metrics.length}Neka trčanja nemaju taj zapis.{/if}</p>
 {/if}
 {:else}<p class="quiet">Za ova trčanja nema dodatnih mjerenja po vremenu ili kilometrima.</p>{/if}
{:else}<p role="status">Učitavam pokazatelje za usporedbu…</p>{/if}
<RunOverlay runs={requested==='original'||!metrics.length?runs:traces} {byKm}/>
