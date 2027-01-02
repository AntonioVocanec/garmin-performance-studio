<script lang="ts">
 import {contentScrollRoot} from "../lib/dashboardViews";
 import DynamicsChange,{type DynamicsReport} from './DynamicsChange.svelte';
 import PerformanceChange,{type Changes} from './PerformanceChange.svelte';
 import {onDestroy} from 'svelte';
 import {analytics,numberText as fmt} from '../lib/analyticsApi';
 type Metric='paceSecondsPerKm'|'avgHeartRate';
 interface Run {conditions?:{status:string};id:string;name:string;date:string;type:string;distanceMeters:number|null;elevationGain:number|null;avgHeartRate:number|null;paceSecondsPerKm:number|null}
 interface Group {metric:Metric;accepted:Run[];count:number;distinctDates:number;reasons:Record<string,number>}
 interface Report {dynamicsChange?:DynamicsReport|null;performanceChange?:Changes|null;criteria:{distancePercent:number;ascentMeters:number;pulseBpm:number;paceSecondsPerKm:number};anchor:Run;start:string;end:string;groups:Group[];coverage:{completeDays:number;expectedDays:number};missingAnchorFields:string[]}
 let {id,treadmill=false,revision=0}:{id:string;treadmill?:boolean;revision?:number}=$props();
 let open=$state(false),metric=$state<Metric>('paceSecondsPerKm'),report=$state<Report|null>(null),error=$state(''),retry=$state(0);
 $effect(()=>{
   const anchor=id,mode=treadmill;void retry;void revision;
   if(!open)return;
   const ctrl=new AbortController();report=null;error='';
   analytics<Report>('/running-history/'+encodeURIComponent(anchor)+(mode?'?treadmill=true':''),ctrl.signal).then(r=>{if(!ctrl.signal.aborted&&String(r.anchor.id)===anchor)report=r}).catch(e=>{if(!ctrl.signal.aborted)error=e.message});
   return ()=>ctrl.abort();
 });
 const group=$derived(report?.groups.find(g=>g.metric===metric));
 const rows=$derived(report&&group?[...group.accepted,report.anchor]:[]);
 const values=$derived(rows.flatMap(r=>r[metric] == null?[]:[r[metric]!]));
 const low=$derived(Math.min(...values)),high=$derived(Math.max(...values));
 const time=(s:string)=>Date.parse(s+'T00:00:00Z');
 function pointX(r:Run){return 52+328*(time(r.date)-time(report!.start))/(time(report!.end)-time(report!.start))}
 function pointY(v:number){const n=high===low?.5:(v-low)/(high-low);return 16+104*(metric==='paceSecondsPerKm'?n:1-n)}
 function pace(v:number|null){if(v==null)return '—';const s=Math.round(v);return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')}
 const value=(v:number|null)=>metric==='paceSecondsPerKm'?pace(v):fmt(v,0);
 const reasons:Record<string,string>={unknownStartOrder:'Nepoznat redoslijed istoga dana',chronology:'Kasniji ili neusporediv početak',subtype:'Različit podtip',distance:'Razlika udaljenosti',ascent:'Razlika uspona',pulse:'Razlika pulsa',pace:'Razlika tempa',missingMeasurement:'Nedostaje obavezno mjerenje',duplicate:'Duplikat',invalidId:'Nevaljan ID',invalidDate:'Nevaljan datum'};
 const fields:Record<string,string>={distanceMeters:'udaljenost',avgHeartRate:'puls',paceSecondsPerKm:'tempo',elevationGain:'uspon'};
 function clearReturn(){const b=document.getElementById('return-run-history');if(b){b.hidden=true;b.onclick=null}}
 onDestroy(clearReturn);
 function visit(event:MouseEvent,run:Run){
   event.preventDefault();
   const origin=event.currentTarget as HTMLElement,root=contentScrollRoot(),offset=origin.getBoundingClientRect().top;
   document.dispatchEvent(new CustomEvent('analytics:activity-select',{detail:run}));
   const b=document.getElementById('return-run-history');
   if(!b)return;
   b.hidden=false;
   b.onclick=()=>{
     clearReturn();
     document.querySelector<HTMLAnchorElement>('.quick-nav a[href="#running-comparison"]')?.click();
     window.dispatchEvent(new Event("dashboard:restore-scroll"));
     origin.focus({preventScroll:true});
     root.scrollBy({top:origin.getBoundingClientRect().top-offset,behavior:'instant'});
     // On mobile the viewport may settle after the panel changes.
     requestAnimationFrame(()=>requestAnimationFrame(()=>{
       if(document.activeElement!==origin)return;
       const item=origin.getBoundingClientRect(),view=root.getBoundingClientRect();
       if(item.top<view.top||item.bottom>view.bottom)origin.scrollIntoView({block:'center',behavior:'instant'});
     }));
   };
 }
 const conditions:Record<string,string>={unknown:'uvjeti nepoznati',partial:'djelomično poznati uvjeti',different:'poznate razlike u uvjetima',confirmed:'podudarnost evidentiranih uvjeta potvrđena'};
 function description(r:Run){return r.date+' · '+r.name+' · '+fmt(r.distanceMeters==null?null:r.distanceMeters/1000,2)+' km · '+pace(r.paceSecondsPerKm)+' min/km · '+fmt(r.avgHeartRate,0)+' bpm · uspon '+fmt(r.elevationGain)+' m'+(r.conditions?' · '+conditions[r.conditions.status]:'')}
</script>
<details bind:open><summary>Povijest usporedivih trčanja</summary>
{#if open}
 {#if error}<p role="status">{error} <button onclick={()=>retry++}>Pokušaj ponovno</button></p>
 {:else if report && String(report.anchor.id)===id && group}
 {#if treadmill}<p><b>Opisna usporedba na traci</b> · Povijest od 84 dana. Nagib, kalibracija i oprema mogu se razlikovati.</p>{/if}
 <p><b>Polazno trčanje · {report.anchor.name}</b><br/>{description(report.anchor)}</p>
 <p>{report.start} – {report.end} · {report.coverage.completeDays}/{report.coverage.expectedDays} prethodna cijela dana potpuno arhivirana. Na završni datum ulaze samo potvrđeni raniji počeci.</p>
 <label>Mjerenje povijesti <select bind:value={metric}><option value="paceSecondsPerKm">Tempo pri sličnom pulsu</option><option value="avgHeartRate">Puls pri sličnom tempu</option></select></label>
 {#if report.dynamicsChange}<DynamicsChange report={report.dynamicsChange}/>{/if}
 {#if report.performanceChange}<PerformanceChange report={report.performanceChange} {metric}/>{/if}
 <p>{group.count} aktivnosti · {group.distinctDates} različitih datuma</p>
 <p>Sva su trčanja uspoređena s odabranim treningom. Uvjeti između pojedinačnih povijesnih trčanja mogu se razlikovati.</p>
 {#if group.count}
 <p>{metric==='paceSecondsPerKm'?'Tempo u min/km · brže je više na grafu':'Prosječni puls u bpm'} · ◆ polazno trčanje</p>
 <svg viewBox="0 0 400 150" style="width:100%;max-width:640px" aria-label="Izmjerene vrijednosti prema datumu">
 <text x="0" y="21">{value(metric==='paceSecondsPerKm'?low:high)}</text><text x="0" y="122">{value(metric==='paceSecondsPerKm'?high:low)}</text>
 {#each rows as r}{#if r[metric]!=null}<a href="#activity-details" aria-label={description(r)} onclick={e=>visit(e,r)}><title>{description(r)}</title>
 {#if r.id===report.anchor.id}<path d="M0 -6 L6 0 L0 6 L-6 0 Z" transform={'translate('+pointX(r)+' '+pointY(r[metric]!)+')'} fill="currentColor"/>
 {:else}<circle cx={pointX(r)} cy={pointY(r[metric]!)} r="4" fill="currentColor"/>{/if}</a>{/if}{/each}
 <text x="52" y="145">{report.start}</text><text x="380" text-anchor="end" y="145">{report.end}</text></svg>
 {:else}<p>Nema prihvaćenih aktivnosti za ovaj prikaz.</p>{/if}
 {#if report.missingAnchorFields.length}<p>Polaznom treningu nedostaje {report.missingAnchorFields.map(k=>fields[k]).join(', ')}.</p>{/if}
 {#if report.coverage.completeDays<report.coverage.expectedDays}<p>Arhiva je nepotpuna. Moguće su dodatne aktivnosti.</p>{/if}
 <details><summary>Aktivnosti i uvjeti odabira</summary>
 <p>Isti podtip, udaljenost ±{fmt(report.criteria.distancePercent,0)} %, {treadmill?'uspon nije uvjet':'uspon ±'+fmt(report.criteria.ascentMeters,0)+' m'} i {metric==='paceSecondsPerKm'?'prosječni puls ±'+fmt(report.criteria.pulseBpm,0)+' bpm':'tempo ±'+fmt(report.criteria.paceSecondsPerKm,0)+' s/km'} prema polaznom treningu.</p>
 {#each group.accepted as r}<p><a href="#activity-details" onclick={e=>visit(e,r)}>{description(r)}</a></p>{/each}
 {#each Object.entries(group.reasons) as [key,n]}<div>{reasons[key]??key} · {n}</div>{/each}
 <p>Ruta, podloga, vrijeme, struktura i pauze mogu se razlikovati.</p></details>
 {:else}<p role="status">Učitavam povijest…</p>{/if}
{/if}</details>
<style>svg text{fill:currentColor;font-size:var(--studio-axis)}svg a{color:inherit}</style>
