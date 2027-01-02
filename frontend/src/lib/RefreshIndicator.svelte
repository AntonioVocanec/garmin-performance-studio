<script lang="ts">
 import {onMount} from 'svelte';
 import {icon} from '../training/ui.js';
 import type {SourceRefreshStatus} from './api';
 import {sourcePublicationFinished} from './toolFreshness';

 type Cycle={startedAt?:string;finishedAt?:string;complete?:boolean;eligible?:number;received?:number;empty?:number;deferred?:number;failed?:number;blocked?:number};
 type Progress={eligible:number|null;processed:number;startedAt?:string;activityRevision?:string};
 type Status=SourceRefreshStatus & {paused?:boolean;pauseRequested?:boolean;activeCycle?:Progress|null;nextScheduledAt?:number;lastCycle?:Cycle|null};
 let snapshot=$state<Status|null>(null);
 let online=$state(true), failed=$state(false),manual=$state(false);
 let manualDeclined=$state(false);
 let now=$state(Date.now());
 let lastCycle=$state<Cycle|undefined>(),nextAt=$state<number|null>(null);
 let generation=0, controller:AbortController|undefined;
 let timer:ReturnType<typeof setTimeout>;
 let mounted=false,manualSession=false;
 const active=$derived(Boolean(snapshot?.running||snapshot?.pending||manual));
 const blocked=$derived(snapshot?.state==='blocked'||snapshot?.state==='failed'||snapshot?.state==='interrupted'||snapshot?.state==='state_unavailable');
 const paused=$derived(Boolean(snapshot?.paused||snapshot?.pauseRequested&&!snapshot.running));
 const knownProgress=$derived.by(()=>{
   const p=snapshot?.activeCycle;
   if(!snapshot?.running||!p||typeof p.eligible!=='number'||!Number.isInteger(p.eligible)||p.eligible<=0||!Number.isInteger(p.processed)||p.processed<0||p.processed>p.eligible)return null;
   return {percent:Math.round(100*p.processed/p.eligible),processed:p.processed,total:p.eligible}
 });
 const scheduled=$derived(online&&!failed&&snapshot?.enabled&&!active&&!blocked&&!paused&&nextAt!==null);
 const until=$derived(scheduled?Math.max(0,Math.ceil((nextAt!-now)/1000)):null);
 const pendingPercent=$derived.by(()=>{
   if(!scheduled||!lastCycle?.startedAt||nextAt===null)return null;
   const start=Date.parse(lastCycle.startedAt);
   return Number.isFinite(start)&&nextAt>start?Math.max(0,Math.min(100,Math.floor((now-start)/(nextAt-start)*100))):null
 });
 const recentCompletion=$derived.by(()=>{
   const finished=Date.parse(lastCycle?.finishedAt??'');
   return Boolean(snapshot?.completedCycles && lastCycle?.complete && (lastCycle?.eligible??0)>0 &&
     Number.isFinite(finished)&&now>=finished&&now-finished<8000);
 });
 const mode=$derived(!online?'offline':failed?'unknown':!snapshot?'loading':paused?'paused':active?'active':blocked?'blocked':!snapshot.enabled?'disabled':recentCompletion?'complete':scheduled?'scheduled':'idle');
 const title=$derived(mode==='offline'?'Izvan mreže':mode==='unknown'?'Status nije dostupan':mode==='loading'?'Provjera osvježavanja':mode==='paused'?'Osvježavanje pauzirano':mode==='active'?(snapshot?.running?(knownProgress?.percent===100?'Završna provjera':'Osvježavanje u tijeku'):snapshot?.pending?'Osvježavanje zakazano':'Provjera zahtjeva'):mode==='blocked'?'Osvježavanje zaustavljeno':mode==='disabled'?'Automatsko osvježavanje isključeno':mode==='complete'?'Osvježavanje završeno':mode==='scheduled'?'Sljedeće osvježavanje':'Spremno za osvježavanje');
 const lastTime=$derived(lastCycle?.finishedAt&&Number.isFinite(Date.parse(lastCycle.finishedAt))?new Intl.DateTimeFormat('hr-HR',{timeZone:'Europe/Zagreb',hour:'2-digit',minute:'2-digit'}).format(new Date(lastCycle.finishedAt)):null);
 const remainingText=$derived(until===null?'':until===0?'Uskoro':Math.floor(until/60)+':'+String(until%60).padStart(2,'0'));
 const detail=$derived(mode==='active'?(knownProgress?knownProgress.processed+' / '+knownProgress.total+' poslova':snapshot?.pending?'Zahtjev zaprimljen':snapshot?.activeCycle?.eligible===0?'Nema dospjelih poslova':'Dohvat podataka') :mode==='blocked'?'Dohvat nije dostupan; prikazani su spremljeni podaci.':mode==='paused'?'Nastavak nakon održavanja.':mode==='offline'||mode==='unknown'?'Prikazani su spremljeni podaci.':manualDeclined?'Novi zahtjev trenutačno nije prihvaćen.':mode==='complete'?(lastCycle?.eligible+' / '+lastCycle?.eligible+' poslova'):mode==='scheduled'?(lastTime?(lastCycle?.complete===false?'Zadnji ciklus djelomičan ':'Zadnji ciklus ')+lastTime:'Automatski dohvat spreman'):lastTime?'Zadnji ciklus '+lastTime:'');
 const progress=$derived(mode==='active'?knownProgress?.percent??null:mode==='complete'?100:mode==='scheduled'?pendingPercent:null);
 const spin=$derived(mode==='active'&&progress===null);
 function accept(value:Status){
   if(typeof value?.enabled!=='boolean'||typeof value.running!=='boolean'||typeof value.pending!=='boolean')return;
   const revision=value.activeCycle?.activityRevision;
   if(value.enabled && value.running && typeof revision==='string' && /^\d{1,20}$/.test(revision) &&
      revision!==snapshot?.activeCycle?.activityRevision)sourcePublicationFinished('activity');
   snapshot=value;failed=false;now=Date.now();
   if(Object.hasOwn(value,'nextScheduledAt')){
     const n=value.nextScheduledAt;
     nextAt=typeof n==='number'&&Number.isFinite(n)?n*1000:null;
   }
   if(Object.hasOwn(value,'lastCycle'))lastCycle=value.lastCycle??undefined;
 }
 function schedule(delay:number){clearTimeout(timer);if(mounted&&!manualSession&&!document.hidden&&online)timer=setTimeout(poll,delay)}
 async function poll(){
   if(!mounted||manualSession||document.hidden||!online||controller)return;
   const version=generation;
   const c=new AbortController();controller=c;
   const signal=AbortSignal.any([c.signal,AbortSignal.timeout(10000)]);
   try{
     const r=await fetch('/api/source-refresh?progress=true',{cache:'no-store',signal});
     if(!r.ok)throw Error('status unavailable');
     const value=await r.json();
     if(!mounted||c.signal.aborted||version!==generation)return;
     if(typeof value?.enabled!=='boolean')throw Error('invalid status');
     const previous=snapshot?.completedCycles;
     accept(value);
     if(previous!=null && value.enabled && !value.running && !value.pending &&
       Number.isSafeInteger(value.completedCycles) && value.completedCycles!==previous)sourcePublicationFinished();
   }catch{if(mounted&&!c.signal.aborted&&version===generation)failed=true}
   finally{if(controller===c)controller=undefined;if(mounted)schedule(version!==generation?0:active?5000:blocked?30000:15000)}
 }
 onMount(()=>{
   mounted=true;online=navigator.onLine;
   const clock=setInterval(()=>{now=Date.now()},1000);
   const request=()=>{generation++;manualSession=true;manual=true;manualDeclined=false;clearTimeout(timer);controller?.abort()};
   const response=(e:Event)=>{generation++;manual=false;const v=(e as CustomEvent<Status>).detail;manualDeclined=v?.accepted===false&&!v?.running&&!v?.pending;accept(v)};
   const finished=()=>{manualSession=false;manual=false;schedule(0)};
   const unavailable=()=>{generation++;manual=false;failed=true;schedule(0)};
   const resume=()=>{online=navigator.onLine;if(!online){controller?.abort();clearTimeout(timer)}else if(!document.hidden){schedule(0)}};
   window.addEventListener('studio:source-refresh-request',request);
   window.addEventListener('studio:source-refresh-status',response);
   window.addEventListener('studio:source-refresh-unavailable',unavailable);window.addEventListener('studio:source-refresh-finished',finished);
   window.addEventListener('online',resume);window.addEventListener('offline',resume);document.addEventListener('visibilitychange',resume);
   schedule(0);
   return()=>{mounted=false;clearInterval(clock);clearTimeout(timer);controller?.abort();window.removeEventListener('studio:source-refresh-request',request);window.removeEventListener('studio:source-refresh-status',response);window.removeEventListener('studio:source-refresh-unavailable',unavailable);window.removeEventListener('studio:source-refresh-finished',finished);window.removeEventListener('online',resume);window.removeEventListener('offline',resume);document.removeEventListener('visibilitychange',resume)}
 });
</script>
<div class="refresh-indicator" data-state={mode} aria-label="Status osvježavanja">
 <div class="refresh-ring" class:spin style:--progress={progress??0} role={mode==="active"||mode==="scheduled"||mode==="complete"?"progressbar":"img"} aria-label={mode==='active'||mode==='complete'?'Napredak osvježavanja':'Vrijeme do osvježavanja'} aria-valuemin={mode==="active"||mode==="scheduled"||mode==="complete"?0:undefined} aria-valuemax={mode==="active"||mode==="scheduled"||mode==="complete"?100:undefined} aria-valuenow={progress??undefined}>
   {#if (mode==='active'||mode==='complete')&&progress!==null}<span>{progress}%</span>{:else if mode==='blocked'}<span aria-hidden="true">!</span>{:else if mode==='paused'}<span aria-hidden="true">II</span>{:else if mode==='scheduled'}<span class="cycle" aria-hidden="true">{@html icon('refresh',16)}</span>{:else}<span aria-hidden="true">·</span>{/if}
 </div>
 <div class="refresh-copy"><strong aria-live="polite">{title}</strong><small>{detail}</small></div>
 {#if mode==='scheduled'}<span class="time-chip" aria-hidden="true">{remainingText}</span>{/if}
</div>
<style>
 .refresh-indicator{display:flex;align-items:center;gap:.7rem;min-height:56px;padding:.45rem .7rem;border:1px solid var(--line);border-radius:var(--studio-ui-radius-card);background:var(--surface);margin-bottom:12px;min-width:0;max-width:28rem;margin-inline-start:auto}
 .refresh-ring{width:37px;height:37px;flex:0 0 37px;position:relative;display:grid;place-items:center;isolation:isolate;border-radius:50%;background:conic-gradient(var(--cyan) calc(var(--progress)*1%),color-mix(in srgb,var(--ui-ink) 17%,transparent) 0)}
 .refresh-ring:before{content:'';position:absolute;inset:3px;border-radius:50%;background:var(--surface);z-index:-1}
 .refresh-ring .cycle{display:grid;place-items:center}
 .refresh-ring span{font-size:var(--studio-label);font-weight:650;color:var(--cyan);font-variant-numeric:tabular-nums}
 .refresh-ring.spin{background:conic-gradient(from 0deg,transparent 0 60%,var(--cyan) 90%,transparent);animation:refresh-spin 1.4s linear infinite}
 .refresh-ring.spin span{visibility:hidden}
 @keyframes refresh-spin{to{transform:rotate(360deg)}}
 .refresh-copy{min-width:0;flex:1;display:grid;line-height:1.28;gap:.12rem}
 .refresh-copy strong{font-size:.83rem;color:var(--text);font-weight:650}
 .refresh-copy small{color:var(--muted);font-size:var(--studio-label);overflow-wrap:anywhere}
 .time-chip{font-size:var(--studio-label);color:var(--cyan);font-variant-numeric:tabular-nums;font-weight:650;padding:.15rem .4rem;border-radius:var(--studio-ui-radius-inner);min-width:3.1rem;text-align:center;background:color-mix(in srgb,var(--ui-blue) 8%,transparent)}
 [data-state=complete] .refresh-ring{background:var(--mint)}
 [data-state=complete] .refresh-ring span{color:var(--mint)}
 [data-state=blocked] .refresh-ring{background:var(--ui-yellow)}
 [data-state=blocked] .refresh-ring span{color:var(--ui-yellow)}
 [data-state=paused] .refresh-ring{background:var(--muted)}
 @media(prefers-reduced-motion:reduce){.refresh-ring.spin{animation:none}}
</style>
