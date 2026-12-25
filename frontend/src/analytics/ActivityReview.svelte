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
 import WatchRating,{type WatchData} from './WatchRating.svelte';
 let {workout,day,initial,revision}:{workout:Workout;day:string;initial:WatchData;revision:string}=$props();
</script>

<article>
 <strong>{workout.name}</strong>
 <div class="activity-summary">
  {#each summary(workout) as part}<span>{part}</span>{/each}
  <a href="#activity-details" aria-label={'Otvori aktivnost: '+workout.name} onclick={()=>document.dispatchEvent(new CustomEvent('analytics:activity-select',{detail:workout}))}>Otvori aktivnost ↗</a>
 </div>
 <WatchRating id={workout.id} {day} {initial} {revision}/>
</article>
<style>
 article{min-width:0;padding:.85rem 1rem;border:1px solid var(--line);border-radius:var(--studio-ui-radius-card,14px);background:var(--surface);line-height:1.55}
 strong{display:block;overflow-wrap:anywhere;line-height:1.4}
 .activity-summary{display:flex;align-items:center;gap:.35rem .85rem;flex-wrap:wrap;color:var(--muted);margin-top:.5rem;font:inherit;font-size:var(--studio-ui-text-detail,var(--text-detail));font-variant-numeric:tabular-nums}
 .activity-summary span{white-space:nowrap}
 .activity-summary span:first-child{font-weight:700;color:var(--text)}
 a{display:inline-flex;align-items:center;color:var(--cyan);min-height:var(--studio-ui-touch,44px);text-decoration:none}
 a:hover,a:focus-visible{text-decoration:underline}
</style>
