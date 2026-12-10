<script lang="ts">
 import {onMount,onDestroy} from 'svelte';
 import {analytics,selectedDate,numberText,type PersonalReference} from '../lib/analyticsApi';
 import {onVisibleDate,viewIsActive} from '../lib/dashboardViews';
 let {view}:{view:'overview'|'lab'}=$props();
 type Key=PersonalReference['metric'];
 type Metric={reference:PersonalReference;source:string;fetchedAt:string|null;attemptStatus:string;attemptedAt:string|null;retained:boolean};
 type Training={date:string;activityCount:number;activityCoverage:boolean;load:number|null;durationSeconds:number|null;runningMeters:number|null;fatigue:number|null;activities:{type:string;rpe:number|null}[]};
 type Day={date:string;metrics:Record<Key,Metric>;currentCount:number;referenceCount:number;comparable:number;outside:number;previousTraining:Training};
 type Stats={current:number;references:number;unavailable:number;below:number;within:number;above:number;consecutive:number;finalPosition:string|null};
 type Pattern={documented:number;days:number;consecutive:number};
 type Report={end:string;rows:Day[];summary:Record<Key,Stats>;completeDays:number;patterns:{lowHrvHighRhr:Pattern;withShortSleep:Pattern}};
 const names:Record<Key,string>={hrv:'Noćni HRV',restingHeartRate:'Puls u mirovanju',sleepSeconds:'Trajanje sna'};
 const keys=Object.keys(names) as Key[];
 const positions:Record<string,string>={below:'ispod',within:'unutar',above:'iznad'};
 const statuses:Record<string,string>={unknown:'nepoznato',available:'uspješno',failed:'neuspješno ili ranije djelomično',partial:'djelomično'};
 function value(v:number|null,u:string){return v===null?'—':u==='s'?numberText(v/60)+' min':numberText(v)+' '+u}
 let opened=$state(false),span=$state(14),report=$state<Report|null>(null),focus=$state(''),error=$state(''),busy=$state(false);
 let controller:AbortController|undefined;
 let row=$derived(report?.rows.find(r=>r.date===focus));
 async function load(){
   controller?.abort();report=null;error='';busy=false;
   if(!opened||!viewIsActive(view))return;
   const c=new AbortController();controller=c;
   const day=selectedDate();busy=true;
   try{const result=await analytics<Report>('/recovery-context?end='+day+'&days='+span,c.signal);
    if(!c.signal.aborted&&result.end===day&&selectedDate()===day){report=result;focus=day}}
   catch(e){if(!c.signal.aborted)error='Lokalni pregled oporavka nije dostupan.'}
   finally{if(controller===c)busy=false}
 }
 onMount(()=>onVisibleDate(view,load));
 onDestroy(()=>controller?.abort());
</script>
<details class="panel analytics-panel" ontoggle={(e)=>{opened=e.currentTarget.open;if(opened)void load();else controller?.abort()}}>
 <summary><strong>Zajednički pregled oporavka</strong></summary>
 {#if opened}
 <label>Prikaz povijesti <select bind:value={span} onchange={load}><option value={14}>14 dana</option><option value={28}>28 dana</option></select></label>
 {#if busy}<p role="status">Učitavanje lokalnih mjerenja…</p>{:else if error}<p role="alert">{error} <button onclick={load}>Pokušaj ponovno</button></p>{:else if report&&row}
 <label>Datum mjerenja <select bind:value={focus}>{#each [...report.rows].reverse() as r}<option value={r.date}>{r.date} · {r.comparable}/3 usporedive metrike</option>{/each}</select></label>
 <p>{row.currentCount}/3 aktualna mjerenja · {row.referenceCount}/3 osobne reference. Izvan osobnog IQR-a · {row.outside} od {row.comparable} usporedivih metrika.</p>
 {#each keys as k}
 {@const m=row.metrics[k]} {@const r=m.reference}
 <details><summary>{names[k]} · {value(r.current,r.unit)} · {r.position?positions[r.position]+' IQR-a':r.current===null?'nema mjerenja':'nedovoljna referenca'}</summary>
 <p>Osobni medijan {value(r.median28d,r.unit)} · odstupanje {value(r.delta,r.unit)} · {r.relativePercent==null?'—':numberText(r.relativePercent)+' %'}.
 Referenca {r.windowStart} – {r.windowEnd} · {r.sampleDays}/28 dana, potrebno 7. Srednjih 50 % mjerenja · {r.typical?r.typical.map(v=>value(v,r.unit)).join(' – '):'—'}.</p>
 <p>{m.source} · dohvat mjerenja {m.fetchedAt??'nepoznat'}. Zadnji evidentirani pokušaj · {statuses[m.attemptStatus]} {m.attemptedAt??''}.
 {#if m.retained}Sačuvano je posljednje valjano mjerenje za ovaj datum.{/if}
 {#if r.freshness==='stale'}Istekla je svježina dohvata ili je sinkronizacija nepotpuna.{/if}</p></details>
 {/each}
 {@const t=row.previousTraining}
 <details><summary>Trening i subjektivni zapisi · {t.date}</summary>
 <p>{t.activityCoverage?'Potpuna arhiva aktivnosti':'Nepotpuna arhiva aktivnosti'} · evidentirano {t.activityCount}. Dnevni zbroj opterećenja {numberText(t.load)} · trčanje {value(t.runningMeters,'m')} · trajanje {value(t.durationSeconds,'s')}.</p>
 {#each t.activities as a}<div>{a.type} · RPE {numberText(a.rpe)}</div>{/each}
 <p>Dnevni umor {numberText(t.fatigue)}. Vrijeme osjećaja nije potvrđeno.</p></details>
 <details><summary>Obrasci tijekom {span} dana</summary>
 <p>Sva tri mjerenja s referencama · {report.completeDays}/{span} dana.</p>
 {#each keys as k}{@const s=report.summary[k]}<p><b>{names[k]}</b> · mjerenje {s.current}, referenca {s.references}. Ispod / unutar / iznad IQR-a · {s.below} / {s.within} / {s.above}. Bez usporedbe {s.unavailable}. Završni niz · {s.consecutive} dana {positions[s.finalPosition??'']??''}.</p>{/each}
 {#each [[report.patterns.lowHrvHighRhr,'HRV ispod i puls iznad osobnog IQR-a'],[report.patterns.withShortSleep,'Isti obrazac uz trajanje sna ispod IQR-a']] as entry}
 {@const p=entry[0] as Pattern}<p>{entry[1]} · {p.days} od {p.documented} dokumentiranih dana. Niz do {report.end} · {p.consecutive}.</p>{/each}
 <p>IQR obuhvaća srednjih 50 % osobnih mjerenja. Nedostajući dan prekida potvrđeni niz. Istodobna odstupanja opisuju mjerenja toga dana.</p></details>
 {/if}{/if}
</details>
<style>summary{cursor:pointer}label{display:inline-block;margin:.5rem .75rem .25rem 0}details details{margin:.5rem 0}p{overflow-wrap:anywhere}select{max-width:100%}</style>
