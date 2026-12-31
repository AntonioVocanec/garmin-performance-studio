<script lang="ts">
 import {analytics,numberText as fmt} from '../lib/analyticsApi';
 import {zagrebToday} from '../lib/api';
 import {pace,dateText,type SimilarSession} from '../lib/runPerformance';
 import RunComparisonLink from './RunComparisonLink.svelte';
 let {session,day,km,detailed,activityId,treadmill=false,compact=false,reload}:{
   session:SimilarSession;day:string;km:number;detailed:boolean;activityId:string;treadmill?:boolean;compact?:boolean;reload:()=>void
 }=$props();
 let pending=$state(false),message=$state('');
 let controller:AbortController|undefined;
 $effect(()=>{
   activityId;day;session.id;session.day;session.basis;
   pending=false;message='';
   return ()=>controller?.abort();
 });
 async function verify(){
   if(pending)return;
   const ctrl=controller=new AbortController();
   pending=true;message='';
   try{
     const result=await analytics<{status:string}>('/run-archive/segments',ctrl.signal,
       {day,activityId,otherDay:session.day,otherId:session.id,treadmill});
     if(ctrl.signal.aborted)return;
     if(result.status==='verified'||result.status==='different'){
       reload();
     }else message=result.status==='missing'?'Garmin nema dovoljno odvojenih radnih dionica za ovaj par.':'Raspored radnih intervala još nije potvrđen.';
   }catch(e){if(!ctrl.signal.aborted)message=e instanceof Error?e.message:'Provjera nije uspjela.'}
   finally{if(!ctrl.signal.aborted)pending=false}
 }
 // Diagnostics can describe the median effort. Compare whole-session averages only.
 const run=$derived({day,km,pace:session.currentPace,pulse:session.currentPulse});
 const paceGap=$derived(session?.pace!=null&&run.pace!=null?Math.round(run.pace)-Math.round(session.pace):null);
 const pulseGap=$derived(session?.pulse!=null&&run.pulse!=null?run.pulse-session.pulse:null);
</script>
  <div class="similar-session">
   <span class="caption">{session.differentStructure?'Isti naziv, različit raspored':session.basis==='title'?'Sličan trening po nazivu':'Slične radne dionice'} · {dateText(session.day)}</span>
   <strong>{session.label}</strong>
   {#if session.segments}<div>Garmin · {session.segments}</div>{/if}
   {#if session.differentStructure}<small>Uspoređujemo cijele treninge i potvrđene dionice koje se podudaraju. Višak ostaje bez para.</small>
   {:else if session.differentRecovery}<small>Radne dionice su slične, ali odmori se razlikuju.</small>{/if}
   {#if !compact}
   <p>{run.day===zagrebToday()?'Danas':'Na odabranom treningu'} si trčao <strong>{fmt(run.km,2)} km</strong>, a tada {fmt(session.meters/1000,2)} km.</p>
   <span class="caption">Razlika u prosjecima cijelog treninga</span>
   <div class="session-gaps">
    <span>Tempo <strong>{paceGap==null?'bez usporedbe':paceGap===0?'jednak':fmt(Math.abs(paceGap))+' s/km '+(paceGap<0?'brži':'sporiji')}</strong></span>
    <span>Puls <strong>{pulseGap==null?'bez usporedbe':Math.abs(pulseGap)<.05?'jednak':fmt(Math.abs(pulseGap))+' bpm '+(pulseGap<0?'niži':'viši')}</strong></span>
   </div>
   {/if}
   {#if session.watchPair}
    <div class="watch-pair">
     <span>Dionice sata · A <strong>{session.watchPair.current}</strong> · B <strong>{session.watchPair.previous}</strong></span>
     {#if session.watchPair.commonKm && !treadmill}
      <span>Zajednički puni kilometri · <strong>{session.watchPair.commonKm}</strong></span>
     {/if}
    </div>
    <RunComparisonLink run={{id:activityId,date:day,type:session.watchPair.type}} peer={session}/>
   {/if}
   {#if session.basis==='title' && !session.differentStructure && (!session.watchPair || session.watchPair.structured)}
    <small>{session.watchPair?'Dionice sata ne potvrđuju da su radni intervali jednaki.':'Ne možemo potvrditi isti raspored dionica.'}</small>
    <button type="button" class="btn" disabled={pending} onclick={verify}>{pending?'Provjeravam dionice…':session.watchPair?'Provjeri radne intervale na Garminu':'Provjeri dionice na Garminu'}</button>
    {#if message}<small role="status">{message}</small>{/if}
   {/if}
   {#if detailed && !compact}
    <div class="session-details">
     {#if session.name&&session.name!==session.label}<strong>{session.name}</strong>{/if}
     <p>{#if !session.differentStructure}{session.basis==='title'?'U oba naziva prepoznat je isti zadatak.':'Garmin je zabilježio isti redoslijed i slične duljine ili trajanja radnih dionica.'} {/if}Prosjeci obuhvaćaju cijeli zapis, uključujući zagrijavanje i rastrčavanje ako su zabilježeni.</p>
     {#each [run,session] as row}
      <div class="member">
       <span>{dateText(row.day)}</span>
       <span>{row.pace!=null?pace(row.pace)+' min/km':'Tempo nedostupan'} · {row.pulse!=null?fmt(row.pulse)+' bpm':'Puls nedostupan'}</span>
      </div>
     {/each}
    </div>
   {/if}
  </div>
<style>
 .similar-session{overflow-wrap:anywhere;min-width:0;margin-block:.5rem;padding:.7rem;border:1px solid var(--line);border-radius:.7rem;background:var(--panel);font-variant-numeric:tabular-nums}
 .session-gaps{display:flex;gap:.2rem 1rem;flex-wrap:wrap}
 .session-gaps strong{white-space:nowrap}
 .watch-pair{display:flex;flex-wrap:wrap;gap:.24rem 1.1rem;border-top:1px solid var(--line);margin-top:.65rem;padding-top:.6rem;font-size:.94rem}
 .session-details{border-top:1px solid var(--line);margin-top:.5rem;padding-top:.5rem}
 .member{display:flex;flex-wrap:wrap;justify-content:space-between;gap:.12rem .5rem}
 .member span:last-child{color:var(--muted)}
 .caption{display:block;color:var(--muted);font-size:.9rem;font-weight:550;margin-bottom:.14rem}
 small{display:block;color:var(--muted);font-size:inherit;margin:.4rem 0}
 p{margin:.4rem 0}
 button{max-width:100%;min-height:var(--studio-ui-touch,44px);white-space:normal}
</style>
