<script lang="ts">
 import {onDestroy} from 'svelte';
 import {analytics} from '../lib/analyticsApi';
 import {requestJson} from '../lib/api';
 import {initialFilters,evidenceFor,type EvidenceFilters,type EvidenceReport,type SectionChoice} from '../lib/runEvidence';
 import type {Saved} from '../lib/runTracking';
 import type {IntervalOptions} from '../lib/runProgression';
 import type {SharedConditions} from './RunConditions.svelte';
 import RunEvidence from './RunEvidence.svelte';
 import RunFollowup from './RunFollowup.svelte';

 let {reviewNames,day,id,total,outdoor,treadmill,metric,revision,sourceRefresh,insight,onMetric,openDiary}:{
   reviewNames:(ids:string[])=>void;day:string;id:string;total:number;outdoor:boolean;treadmill:boolean;metric:string;revision:number;sourceRefresh:number;
   insight:SharedConditions|null;onMetric:(key:string)=>void;openDiary:(day:string)=>void;
 }=$props();
 let panel=$state<RunEvidence>();
 let requested=$state(false),loading=$state(false),error=$state(false),days=$state(28),retry=$state(0);
 let choices=$state<EvidenceFilters>({...initialFilters});
 let report=$state.raw<EvidenceReport|null>(null);
 let weather=$state.raw<Record<string,SharedConditions>>({});
 let weatherBusy=$state(false),weatherFailed=$state(0);
 const attempted=new Set<string>();
 let weatherController:AbortController|undefined;
 let section=$state.raw<SectionChoice|null>(null);
 let intervalWeather=$state(false);
 let sameRoute=$state(false),similarProfile=$state(false);
 const filters=$derived(section?{...choices,metric,weather:false,profile:similarProfile,
   sectionRoute:sameRoute,allowUnknown:section.unknown}:{...choices,metric});
 function selectSection(next:SectionChoice|null){
   if(section===next && next)retry++;
   intervalWeather=false;
   section=next;
   weatherController?.abort();
   weatherBusy=false;weatherFailed=0;
 }
 export function showSections(){
   selectSection({offset:0,batch:0,unknown:false});
   return showComparisons();
 }
 export function openInterval(offset:number,length:number,options?:IntervalOptions){
   days=options?.days??90;
   sameRoute=options?.sameRoute??false;
   similarProfile=options?.profile??false;
   if(options?.metric==='pace'||options?.metric==='pulse')
     onMetric(options.metric==='pace'?'paceSecondsPerKm':'avgHeartRate');
   selectSection({offset,length,batch:0,unknown:options?.unknown??false});
   return showComparisons();
 }
 function restore(item:Saved){
   const part=item.section;
   if(part){
     choices={...choices,metric:item.filters.metric,meal:item.filters.meal,exposure:item.filters.exposure,
       sleep:item.filters.sleep,load:item.filters.load,energy:item.filters.energy};
     sameRoute=part.sameRoute;similarProfile=item.filters.profile;
     selectSection({offset:part.offsetMeters,length:part.lengthMeters,batch:0,unknown:false});
     intervalWeather=!!part.weatherConsent;
   }else{
     selectSection(null);
     choices=outdoor?{...item.filters}:{...item.filters,weather:false,profile:false};
   }
   onMetric(item.filters.metric);
   return showComparisons();
 }
 const conditions=$derived(insight?.activityId===id?{...weather,[id]:insight}:weather);
 const analysis=$derived(report?evidenceFor(report,filters,conditions):null);
 const weatherCount=$derived(analysis?.weatherCandidates.filter(r=>weather[r.id]).length??0);
 function incomplete(w?:SharedConditions){
   return w?.temp==null||w.head==null||w.cross==null||w.profile?.length!==4;
 }
 const partial=$derived(analysis?.weatherCandidates.filter(r=>weather[r.id]&&incomplete(weather[r.id])).length??0);
 export function showComparisons(){
   requested=true;
   return panel?.showComparisons();
 }
 function configure(f:EvidenceFilters){
   if(section){
     similarProfile=f.profile;sameRoute=!!f.sectionRoute;
     if(section.unknown!==f.allowUnknown)section={...section,unknown:f.allowUnknown,batch:0};
     choices={...choices,metric:f.metric,meal:f.meal,exposure:f.exposure,sleep:f.sleep,load:f.load,energy:f.energy};
   }else choices=report?.anchor.type==='treadmill_running'?{...f,weather:false,profile:false}:{...f};
   onMetric(f.metric);
 }
 function onDays(n:number){days=n;if(section)section={...section,batch:0}}
 function onOpen(){requested=true}
 $effect(()=>{
   revision;sourceRefresh;retry;
   const end=day,runId=id,range=days,belt=treadmill;
   if(!requested)return;
   const controller=new AbortController();
   loading=true;error=false;report=null;
   const query=new URLSearchParams({day:end,activityId:runId,days:String(range),treadmill:String(belt)});
   const target=section;
   if(target){
     query.delete('treadmill');
     if(intervalWeather)query.set('sectionWeather','true');
     query.set('offsetMeters',String(target.offset));
     if(target.length!=null)query.set('lengthMeters',String(target.length));
     query.set('batch',String(target.batch));
     query.set('unknown',String(target.unknown));
   }
   void analytics<EvidenceReport>((target?'/run-sections?':'/run-evidence?')+query,controller.signal).then(result=>{
     if(controller.signal.aborted)return;
     if(!result.ok||result.anchor.id!==runId||result.day!==end||result.days!==range||
        result.anchor.date!==end||!Array.isArray(result.candidates))throw new Error();
     if(target){
       const meta=result.section;
       if(!meta || !result.anchor.section || meta.batch!==target.batch || meta.offsetMeters!==target.offset ||
          meta.allowUnknown!==target.unknown || (target.length!=null && meta.lengthMeters!==target.length) ||
          result.candidates.some(r=>!r.section || r.date>=end))throw new Error();
     }else if(result.section)throw new Error();
     report=result;
   }).catch(()=>{if(!controller.signal.aborted)error=true})
     .finally(()=>{if(!controller.signal.aborted)loading=false});
   return ()=>controller.abort();
 });
 onDestroy(()=>weatherController?.abort());
 $effect(()=>{
   sourceRefresh;
   weatherController?.abort();
   attempted.clear();
   weatherBusy=false;weather={};weatherFailed=0;
 });
 async function loadWeather(){
   if(!analysis||weatherBusy)return;
   const pending=analysis.weatherCandidates.filter(r=>incomplete(weather[r.id]) && /^[1-9]\d{0,19}$/.test(r.id));
   if(pending.every(r=>attempted.has(r.id)))attempted.clear();
   const runs=pending.filter(r=>!attempted.has(r.id)).slice(0,8);
   if(!runs.length)return;
   const controller=weatherController=new AbortController();
   const signal=controller.signal;
   weatherFailed=0;
   weatherBusy=true;
   // Only an explicit user action can initiate lookups for older runs.
   const worker=async()=>{
     while(runs.length&&!signal.aborted){
       const run=runs.shift()!;
       attempted.add(run.id);
       try{
         const result=await requestJson<{activityId:string;insight?:SharedConditions}>(
           '/api/activities/'+run.id+'/conditions',{signal,cache:'no-store'});
         if(signal.aborted)return;
         if(result.activityId!==run.id||result.insight?.activityId!==run.id)throw new Error();
         weather={...weather,[run.id]:result.insight};
       }catch{if(!signal.aborted)weatherFailed++}
     }
   };
   await Promise.all([worker(),worker()]);
   if(!signal.aborted)weatherBusy=false;
 }
</script>

<RunEvidence {reviewNames} bind:this={panel} {section} {total} {outdoor} {selectSection} {report} {analysis} {loading} {error} {days} {filters} {onDays} {onOpen}
 onFilters={configure} retry={()=>retry++} {weatherBusy} {weatherCount} {partial} {loadWeather} {openDiary}/>
{#if weatherFailed}<p role="status">Za dio trčanja dohvat uvjeta nije uspio ({weatherFailed}). Pokušaj ponovno u prikazu usporedbe.</p>{/if}
{#key section?section.offset+'-'+(section.length??'end'):'whole'}
<RunFollowup {day} {id} {report} {analysis} {filters} {conditions} {loading} {error} {days}
  {onOpen} {onDays} {section} {total} {outdoor} {restore} retry={()=>retry++}/>
{/key}
