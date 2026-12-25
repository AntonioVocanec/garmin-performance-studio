<script lang="ts">
 import {windText} from '../lib/runWind';
 import {onDestroy} from 'svelte';
 import {requestJson} from '../lib/api';
 import {numberText as fmt} from '../lib/analyticsApi';
 import {formatPace} from '../lib/runProgression';
 import type {Earlier,Fuel,Lap} from './RunRepeats.svelte';
 import type {SharedConditions} from './RunConditions.svelte';
 let {matching,lap,food,id,day,more,two=$bindable(false)}:{two?:boolean;matching:Earlier[];lap:Lap;food:Fuel;id:string;day:string;more:boolean}=$props();
 let busy=$state(false),failed=$state(0);
 let air=$state.raw<Record<string,SharedConditions>>({});
 const ctrl=new AbortController();
 onDestroy(()=>ctrl.abort());
 const rows=$derived.by(()=>{
   const seen=new Set<string>();
   return matching.filter(x=>{
     if(x.day>=day||seen.has(x.day))return false;
     seen.add(x.day);return true;
   }).map(x=>({day:x.day,id:x.id,food:x.food,lap:x.work[lap.number-1]}));
 });
 const all=$derived([{id,day,food,lap},...rows]);
 const exposure=$derived(two?'two':'grams');
 function num(x:number|null|undefined){return x==null?'—':fmt(x)}
 const stats=$derived.by(()=>{
   const metrics:[string,(r:typeof all[number])=>number|null|undefined,string][]=[
    ['Tempo',r=>r.lap.pace,'min/km'],['Puls',r=>r.lap.pulse,'bpm'],['Početni puls',r=>r.lap.startHR,'bpm'],
    ['Puls na 30 s',r=>r.lap.hr30,'bpm'],['Puls na 60 s',r=>r.lap.hr60,'bpm'],
    ['Pad u odmoru',r=>r.lap.drop,'bpm'],
    ['UH',r=>r.food[exposure],'g'],['San',r=>r.food.sleep==null?null:r.food.sleep/60,'min'],
    ['HRV',r=>r.food.hrv,'ms'],['Opterećenje',r=>r.food.load,''],['Uspon',r=>r.food.ascent,'m'],
    ['Temperatura',r=>air[r.id]?.temp,'°C'],['Vjetar',r=>air[r.id]?.head,'km/h']
   ];
   return metrics.map(([name,get,unit])=>{
     const values=rows.map(get).filter((x):x is number=>x!=null&&Number.isFinite(x)).sort((a,b)=>a-b);
     const n=values.length;
     const show=(v:number|null|undefined)=>v==null?'—':name==='Tempo'?formatPace(v):name==='Vjetar'?windText(v,false):num(v);
     return {name,n,unit,current:show(get(all[0])),median:n?show((values[Math.floor((n-1)/2)]+values[Math.floor(n/2)])/2):'—',
       range:n>1&&values[0]!==values[n-1]?show(values[0])+' – '+show(values[n-1]):''};
   });
 });
 async function weather(){
  busy=true;failed=0;
  try{
   for(const r of all.filter(r=>!air[r.id]).slice(0,5)){
    if(ctrl.signal.aborted)return;
    try{
     if(!/^[1-9]\d{0,19}$/.test(r.id))throw Error();
     const response=await requestJson<{activityId:string;insight?:SharedConditions}>('/api/activities/'+r.id+'/conditions',{signal:ctrl.signal});
     if(!response.insight||response.activityId!==r.id||response.insight.activityId!==r.id)throw Error();
     air={...air,[r.id]:response.insight};
    }catch{failed++}
   }
  }finally{busy=false}
 }
</script>
<div class="history" role="region" aria-label="Osobna povijest ponavljanja">
 <b>#{lap.number} · {rows.length} ranijih datuma</b>
 <small>{more?'Djelomičan pregled. ':''}Jedna serija po datumu. Tempo i puls odnose se na isto ponavljanje, uspon i vrijeme na cijeli trening. Svaki redak ima svoj broj mjerenja.</small>
 <select aria-label="Razdoblje UH za serije" bind:value={two}>
  <option value={false}>UH dan prije</option><option value={true}>UH prethodna dva dana</option>
 </select>
 <small>Odabir dana za UH vrijedi i za zaključak o intervalima.</small>
 <div class="grid header"><span>Mjera</span><span>Sada</span><span>Ranije · medijan</span></div>
 {#each stats as s}
  <div class="grid"><span>{s.name} {s.unit}</span><b>{s.current}</b><span>{#if s.n}{s.median} · {s.n}/{rows.length}{:else}—{/if}{#if s.range}<small>{s.range}</small>{/if}</span></div>
 {/each}
 <small>Potpuni dnevnici UH · {rows.filter(r=>r.food[exposure]!=null).length}/{rows.length} ranijih datuma. Dvodnevni zbroj zahtijeva oba potvrđena dana.</small>
 <details>
  <summary>Vrijednosti po datumu</summary>
  {#each all as r}
   <p><b>{r.day}</b> · {formatPace(r.lap.pace)} min/km · {num(r.lap.pulse)} bpm · UH {num(r.food[exposure])} g</p>
   <small>Početak {num(r.lap.startHR)} bpm · 30 s {num(r.lap.hr30)} bpm · 60 s {num(r.lap.hr60)} bpm</small>
   <small>Odmor · pad {num(r.lap.drop)} bpm · san {r.food.sleep==null?'—':fmt(r.food.sleep/60)} min · HRV {num(r.food.hrv)} ms · opterećenje {num(r.food.load)} · uspon {num(r.food.ascent)} m · {num(air[r.id]?.temp)} °C · vjetar {windText(air[r.id]?.head)}</small>
  {/each}
 </details>
 {#if all.some(r=>!air[r.id])}
  <small>Open-Meteo prima datume i područja zaokružena na 0,1° za najviše pet treninga po kliku.</small>
  <button class="btn" disabled={busy} onclick={weather}>{busy?'Učitavam…':'Učitaj uvjete serija'}</button>
 {/if}
 {#if failed}<small>Nedostupni uvjeti · {failed}. Ponovi dohvat.</small>{/if}
</div>
<style>
 .history{margin:.5rem 0;font-size:var(--studio-ui-text-detail,var(--text-detail))}
 .grid{display:grid;grid-template-columns:1fr .65fr 1.24fr;gap:.45rem;padding:.38rem 0;border-bottom:1px solid var(--line)}
 small,.header{display:block;color:var(--muted);font-size:inherit}.grid.header{display:grid}
 b{color:var(--mint)}summary{color:var(--cyan);cursor:pointer;min-height:var(--studio-ui-touch,44px);align-content:center}
 select,button{max-width:100%;margin:.5rem 0}
</style>
