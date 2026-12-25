<script module lang="ts">
 import {analytics} from '../lib/analyticsApi';
 export type WatchData={watchRpe:number|null;watchFeel:number|null;checkedAt:number|null};
 export const watchFeelEmoji:Record<number,string>={0:'😞',25:'🙁',50:'😐',75:'🙂',100:'😄'};
 export const watchFeelNames:Record<number,string>={0:'Vrlo slabo',25:'Slabo',50:'Uobičajeno',75:'Snažno',100:'Vrlo snažno'};
</script>

<script lang="ts">
 let {id,day,initial=null,revision=''}:{id:string;day:string;initial?:WatchData|null;revision?:string}=$props();
 let marker:HTMLDivElement;
 let data=$state<WatchData|null>(null);
 let failed=$state(false);
 $effect(()=>{
   const path='/activity-review/'+encodeURIComponent(id)+'?day='+day;
   const snapshot=initial;
   void revision;
   data=snapshot;
   failed=false;
   if(snapshot?.checkedAt && Date.now()/1000-snapshot.checkedAt<300)return;
   // Only consult the existing watch endpoint for a visible activity.
   const controller=new AbortController();
   const {signal}=controller;
   const observer=new IntersectionObserver(entries=>{
     if(signal.aborted || !entries.some(e=>e.isIntersecting))return;
     observer.disconnect();
     analytics<WatchData>(path,signal).then(result=>{if(!signal.aborted)data=result},()=>{if(!signal.aborted)failed=true});
   },{root:document.getElementById('app-content')});
   observer.observe(marker);
   return ()=>{controller.abort();observer.disconnect()};
 });
</script>

<div class="rating" bind:this={marker}>
 {#if data?.watchRpe!=null || data?.watchFeel!=null}
  <span>Garmin</span>
  {#if data?.watchRpe!=null}<span>Težina treninga <b>{data.watchRpe}/10</b></span>{/if}
  {#if data?.watchFeel!=null}<span>Osjećaj nakon treninga <b><span aria-hidden="true">{watchFeelEmoji[data.watchFeel]}</span> {watchFeelNames[data.watchFeel]}</b></span>{/if}
 {:else if failed}<span>Garminov osvrt trenutačno nije dostupan.</span>{/if}
</div>
<style>
 .rating{display:flex;flex-wrap:wrap;gap:.2rem 1rem;color:var(--muted);font-size:var(--studio-ui-text-detail,var(--text-detail));min-height:1px}
 .rating:not(:empty){border-top:1px solid var(--line);margin-top:.55rem;padding-top:.55rem}
 span:first-child{color:var(--cyan);font-weight:600}
 b{font-weight:600;color:var(--text);margin-left:.15rem}
</style>
