<script module lang="ts">
 export type Workout = {
  id:string; name:string; type?:string; isRun?:boolean; isSauna?:boolean;
  averageSpeedMps?:number|null; distanceMeters?:number|null; elapsedSeconds?:number|null; durationSeconds?:number|null;
  paceSecondsPerKm?:number|null; avgHeartRate?:number|null; averagePower?:number|null; calories?:number|null;
 };
 const cyclingTypes=new Set(['cycling','indoor_cycling','road_biking','mountain_biking','gravel_cycling','virtual_ride']);
 function clock(seconds:number){
  const total=Math.round(seconds), minutes=Math.floor(total/60);
  const tail=String(total%60).padStart(2,'0');
  return minutes<60 ? minutes+':'+tail : Math.floor(minutes/60)+':'+String(minutes%60).padStart(2,'0')+':'+tail;
 }
 function summary(a:Workout){
  const bike=!a.isSauna && cyclingTypes.has(a.type??'');
  const run=!a.isSauna && a.isRun;
  const parts:string[]=[];
  if((run||bike) && a.distanceMeters!=null)parts.push(numberText(a.distanceMeters/1000,2)+' km');
  if(a.elapsedSeconds!=null)parts.push('Trajanje '+clock(a.elapsedSeconds));
  else if(a.durationSeconds!=null)parts.push('Trajanje '+clock(a.durationSeconds));
  if(run && a.paceSecondsPerKm!=null)parts.push(clock(a.paceSecondsPerKm)+' min/km');
  if(bike && a.averageSpeedMps!=null)parts.push(numberText(3.6*a.averageSpeedMps)+' km/h');
  else if(bike && a.distanceMeters!=null && a.durationSeconds!=null && a.durationSeconds>0)
   parts.push(numberText(3.6*a.distanceMeters/a.durationSeconds)+' km/h');
  if(bike && a.averagePower!=null)parts.push(numberText(a.averagePower,0)+' W');
  if(a.avgHeartRate!=null)parts.push(numberText(a.avgHeartRate,0)+' bpm');
  if(a.calories!=null)parts.push(numberText(a.calories,0)+' kcal');
  return parts;
 }
 import {numberText} from '../lib/analyticsApi';
</script>
<script lang="ts">
 import {onDestroy,untrack} from 'svelte';
 import {analytics} from '../lib/analyticsApi';
 let {workout,day,initial,revision}:{workout:Workout;day:string;initial:Review;revision:string}=$props();
 type Review={checkedAt:number|null;watchRpe:number|null;watchFeel:number|null;manualRpe:number|null;manualFeel:number|null};
 const names:Record<number,string>={0:'Vrlo slabo',25:'Slabo',50:'Uobičajeno',75:'Snažno',100:'Vrlo snažno'};
 let data=$state<Review|null>(untrack(()=>initial)), error=$state(''), busy=$state(false);
 let effort=$state<number|undefined>(), feel=$state<number|undefined>();
 const controller=new AbortController();
 const path=()=>'/activity-review/'+encodeURIComponent(workout.id)+'?day='+day;
 let generation=0;
 async function load(){
  const version=++generation;
  try{const next=await analytics<Review>(path(),controller.signal);if(version!==generation)return;data=next;error=''}
  catch{if(!controller.signal.aborted)error='Ocjene trenutačno nisu dostupne.'}
 }
 $effect(()=>{
  const snapshot=initial;
  void revision;
  untrack(()=>{
   if(busy)return;
   data=snapshot;
   if(!snapshot.checkedAt||Date.now()/1000-snapshot.checkedAt>=300)void load();
  });
 });
 onDestroy(()=>controller.abort());
 async function save(){
  generation++;busy=true;
  try{data=await analytics<Review>(path(),controller.signal,{rpe:effort,feel});error='';effort=undefined;feel=undefined}
  catch{if(!controller.signal.aborted)error='Spremanje nije uspjelo.'}
  finally{busy=false}
 }
</script>
<article>
 <strong>{workout.name}</strong>
 <p class="activity-summary">
  {#each summary(workout) as part}<span>{part}{' · '}</span>{/each}
  <a href="#activity-details" aria-label={'Otvori aktivnost: '+workout.name} onclick={()=>document.dispatchEvent(new CustomEvent('analytics:activity-select',{detail:workout}))}>Otvori aktivnost</a>
 </p>
 {#if data}
  {@const r=data.watchRpe??data.manualRpe}
  {@const f=data.watchFeel??data.manualFeel}
  {#if r!=null}<p>Težina treninga · {r}/10 · {data.watchRpe!=null?'Garmin':'Ručni unos'}</p>{/if}
  {#if f!=null}<p>Osjećaj nakon treninga · {names[f]} · {data.watchFeel!=null?'Garmin':'Ručni unos'}</p>{/if}
  {#if data.watchRpe==null || data.watchFeel==null}
   <details><summary>Dopuni osvrt</summary>
   {#if data.watchRpe==null}<label>Težina <input type="number" min="0" max="10" step="1" bind:value={effort}/></label>{/if}
   {#if data.watchFeel==null}<label>Osjećaj <select bind:value={feel}><option value={undefined}>Odaberi</option>{#each Object.entries(names) as [k,v]}<option value={Number(k)}>{v}</option>{/each}</select></label>{/if}
   <button onclick={save} disabled={busy||(effort==null&&feel==null)||(effort!=null&&(!Number.isInteger(effort)||effort<0||effort>10))}>Spremi osvrt</button>
   </details>
  {/if}
 {:else if !error}<small>Učitavanje ocjena…</small>{/if}
 {#if error}<p role="alert">{error}</p>{#if !data}<button onclick={load}>Pokušaj ponovno</button>{/if}{/if}
</article>
<style>
 .activity-summary span,.activity-summary a{display:inline-block;white-space:nowrap;margin-inline-end:.2em}
 article{padding:.65rem 0;border-bottom:1px solid var(--line)}p,small,label{display:block;margin:.3rem 0;color:var(--muted)}summary{cursor:pointer}select,input,button{margin:.25rem}
</style>
