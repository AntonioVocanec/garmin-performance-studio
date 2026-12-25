<script lang="ts">
 import {windText} from '../lib/runWind';
 import {hoursMinutes,numberText as fmt} from '../lib/analyticsApi';
 import {shortDay} from '../lib/trainingFuel';
 import {matchingReason,middle,movingConfirms,structuralReason,type EvidenceFilters,type EvidenceResult,type EvidenceRow} from '../lib/runEvidence';

 let {result,filters,weatherBusy,loadWeather,canLoad}:{
  result:EvidenceResult;filters:EvidenceFilters;weatherBusy:boolean;loadWeather:()=>void;canLoad:boolean
 }=$props();
 const names={sleep:'San',load:'Prethodno opterećenje',hrv:'Noćni HRV',rest:'Puls u mirovanju',
   effort:'Osjećaj napora',temperature:'Temperatura',wind:'Vjetar u prsa ili u leđa',drift:'Promjena pulsa kroz trčanje'};
 type Key=keyof typeof names;
 const units:Record<Key,string>={sleep:'',load:'bod.',hrv:'ms',rest:'bpm',effort:'/10',temperature:'°C',wind:'km/h',drift:'bpm'};
 let key=$state<Key>('sleep');
 const needsConditions=$derived(['temperature','wind','drift'].includes(key));
 const pulse=$derived(filters.metric==='avgHeartRate');
 const current=$derived(read(result.anchor,key));
 function read(r:EvidenceRow,k:Key){
   const {run,conditions}=r;
   const known=(field:'sleepSeconds'|'hrv'|'restingHeartRate')=>run.retained.includes(field)?null:run[field];
   return {sleep:known('sleepSeconds'),load:run.load,hrv:known('hrv'),rest:known('restingHeartRate'),
     effort:run.rpe,temperature:conditions?.temp,wind:conditions?.head,
     drift:conditions?.similarPace?conditions.pulseDelta:null}[k]??null;
 }
 const matches=$derived.by(()=>{
   // This is a separate, descriptive check. Do not select by the value of the
   // suspected factor, the nutrition log, or the direction of performance.
   const f={...filters,sleep:false,load:false,energy:false,profile:!!result.anchor.run.section&&filters.profile,weather:false};
   const byDate=new Map<string,EvidenceRow>();
   for(const row of result.rows){
     if(byDate.has(row.run.date)||structuralReason(row.run,f.allowUnknown)||
       (filters.sectionRoute&&row.run.section?.sameRoute!==true)||matchingReason(result.anchor,row,f)||read(row,key)==null)continue;
     byDate.set(row.run.date,row);
   }
   return Array.from(byDate.values());
 });
 const reference=$derived(middle(matches.map(row=>read(row,key)!)));
 const perf=(row:EvidenceRow)=>pulse?row.run.avgHeartRate:row.run.paceSecondsPerKm;
 const delta=$derived(matches.length&&perf(result.anchor)!=null?perf(result.anchor)!-middle(matches.map(row=>perf(row)!))!:null);
 function value(n:number|null){
   if(n==null)return '—';
   if(key==='sleep')return hoursMinutes(n);
   if(key==='wind')return windText(n);
   return fmt(n)+(key==='effort'?'':' ')+units[key];
 }
 const note=$derived.by(()=>{
   if(current==null||reference==null)return 'Nema dovoljno istovrsnih mjerenja za izravnu usporedbu.';
   if(result.anchor.run.section&&matches.some(r=>r.run.section?.roleConfirmed!==true))
     return 'Opisna usporedba. Ista uloga dionice u planu nije potvrđena za sve uključene datume.';
   if(matches.length<3||filters.allowUnknown)return 'Opisna usporedba. Za isticanje trebaju barem tri datuma s poznatom namjenom.';
   if(delta==null||Math.abs(delta)<(pulse?3:5))return 'Za ove datume nema izraženog odstupanja izvedbe.';
   if(!pulse&&result.anchor.run.section){
     const moving=matches.map(r=>r.run.section?.movingPace);
     const median=moving.every((n):n is number=>n!=null&&Number.isFinite(n))?middle(moving):null;
     if(!movingConfirms(delta,result.anchor.run.section.movingPace,median))
       return 'Tempo u kretanju ne potvrđuje razliku sa sata. Provjeri zaustavljanja na dionici.';
   }
   const typical=middle(matches.map(r=>Math.abs(read(r,key)!-reference!)))!;
   if(value(current)===value(reference)||Math.abs(current-reference)<=typical)
     return 'Odabrani pokazatelj nije se izdvojio iz uobičajenog rasipanja vrijednosti.';
   return 'Razlika je veća od tipičnog odstupanja na ovim datumima. Sama ne objašnjava promjenu izvedbe.';
 });
</script>
<details>
 <summary>Provjeri druge čimbenike i bez dnevnika</summary>
 <label>Što želiš usporediti?
  <select bind:value={key} aria-label="Čimbenik izvedbe">
   {#each Object.entries(names) as [k,label]}
    {#if !((result.anchor.run.section||result.anchor.run.type==='treadmill_running')&&['wind','temperature','drift'].includes(k))}
     <option value={k}>{label}</option>
    {/if}
   {/each}
  </select>
 </label>
 <div aria-live="polite">
  <p>{names[key]} · <b>{value(current)}</b> · medijan {value(reference)} · {matches.length} ranijih datuma</p>
  {#if delta!=null}
   <p>{pulse?'Puls pri sličnom tempu':'Tempo pri sličnom pulsu'} · <b>{Math.abs(delta)<.05?'jednako medijanu':fmt(Math.abs(delta))+(pulse?' bpm '+(delta>0?'više':'niže'):' s/km '+(delta>0?'sporije':'brže'))}</b></p>
  {/if}
  <p>{note}</p>
 </div>
 {#if key==='effort' && result.anchor.run.section}
  <small>Osjećaj napora opisuje cijelo trčanje. Tempo i puls odnose se na odabranu dionicu.</small>
 {/if}
 {#if result.anchor.run.intent!=='undecided'}
  <button class="btn" type="button" onclick={()=>window.dispatchEvent(new CustomEvent('run:track-question',{detail:key==='temperature'?'heat':key}))}>Prati ovaj čimbenik</button>
 {/if}
 {#if needsConditions && canLoad}
  <small>Po odabiru Open-Meteo prima datume i područja zaokružena na 0,1° za do osam ranijih trčanja.</small>
  <button class="btn" disabled={weatherBusy} onclick={loadWeather}>{weatherBusy?'Učitavam…':'Dohvati podatke za ovaj čimbenik'}</button>
 {/if}

 {#if key==='drift'}<small>Druga polovica u odnosu na prvu. Uključene su samo polovice s usporedivim tempom i poznatim pulsom.</small>{/if}
 {#if matches.length}
  <details>
   <summary>Izvorne vrijednosti za ove datume</summary>
   {#each matches as r}
    <p>{shortDay(r.run.date)} · {value(read(r,key))} · {fmt(perf(r))} {pulse?'bpm':'s/km'}</p>
   {/each}
  </details>
 {/if}
 <small>Ovdje vrijede vrsta, namjena, udaljenost, uspon i odabrani kriterij tempa ili pulsa. Filtri prehrane, sna, opterećenja i vremena ne sužavaju ovu zasebnu provjeru. Tipično odstupanje mjerimo medijanom apsolutnih odstupanja od medijana.</small>
</details>
<style>
 summary{min-height:var(--studio-ui-touch,44px);align-content:center;cursor:pointer;font-weight:600}
 details{border-top:1px solid var(--line);margin-top:.65rem}
 p{margin:.4rem 0} label{display:grid;max-width:24rem;gap:.3rem}
 label,small{font-size:var(--studio-ui-text-detail,var(--text-detail));color:var(--muted)}
 small{display:block;margin-top:.35rem}
 button{white-space:normal;min-height:var(--studio-ui-touch,44px);margin:.45rem 0}
</style>
