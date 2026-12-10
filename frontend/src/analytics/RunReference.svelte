<script module lang="ts">
 interface Member {id:string;date:string;name:string;type:string;distanceMeters:number;avgHeartRate:number;paceSecondsPerKm:number;elevationGain:number|null;conditions?:{status:string;fields:Record<string,string|number|null>;differingFields:string[]}}
 interface Stat {current:number|null;reference:number|null;median:number|null;minimum:number|null;maximum:number|null;delta:number|null;count:number;unit:string}
 interface Group extends Stat {metric:string;accepted:Member[];considered:number;excluded:number;reasons:Record<string,number>}
 export interface RunReference {treadmillContext?:Record<string,string|number|null>;activityId:string;date:string;name:string;subtype:string;start:string;end:string;archivedAt:string|null;groups:Group[];dynamics:Record<string,Stat>;
   measurementCoverage?:Record<string,{current:boolean}>; criteria:{days:number;distancePercent:number;ascentMeters:number;pulseBpm:number;paceSecondsPerKm:number}; archiveCoverage?:{completeDates:number;expectedDates:number}}
</script>
<script lang="ts">
 import {numberText as fmt,strideMeters} from '../lib/analyticsApi';
 let {report}:{report:RunReference}=$props();
 const conditionLabel:Record<string,string>={confirmed:'podudarnost evidentiranih uvjeta potvrđena',different:'poznate razlike',unknown:'nepoznati',partial:'djelomično poznati'};
 const fieldLabel:Record<string,string>={inclinePercent:'nagib (%)',equipmentId:'traka',calibration:'kalibracija',speedSource:'izvor brzine',distanceSource:'izvor udaljenosti'};
 const labels:Record<string,string>={averageCadence:'Kadenca',groundContactTime:'Kontakt s tlom',verticalOscillation:'Vertikalna oscilacija',verticalRatio:'Vertikalni omjer',strideLength:'Duljina koraka',averagePower:'Snaga'};
 const reasons:Record<string,string>={invalidId:'Nevaljan identifikator',invalidDate:'Nevaljan datum',duplicate:'Duplikat',chronology:'Izvan razdoblja ili kasniji početak',unknownStartOrder:'Redoslijed početka istog dana nije poznat',subtype:'Različit ili nepoznat podtip',missingMeasurement:'Nedostaje obavezno mjerenje',distance:'Razlika udaljenosti',ascent:'Razlika uspona',pulse:'Razlika pulsa',pace:'Razlika tempa'};
 function value(v:number|null,unit:string){
   if(v==null)return '—';
   if(unit==='s/km'){const s=Math.round(v);return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')+' min/km'}
   return (unit==='m'?strideMeters(v):fmt(v))+' '+unit;
 }
 function difference(g:Group){
   if(g.delta==null)return '';
   if(!g.delta)return 'Jednako referenci';
   const faster=g.metric==='paceSecondsPerKm';
   return fmt(Math.abs(g.delta))+' '+g.unit+' '+(faster?(g.delta<0?'brži':'sporiji'):(g.delta<0?'niži':'viši'));
 }
</script>
<section class="run-reference" aria-label="Usporedba s prethodnim trčanjima">
 <h3>{report.name} · {report.date} · {report.criteria.days} dana</h3>
 {#if report.treadmillContext}<p><b>Opisna usporedba na traci</b> · Uspoređuju se zabilježene vrijednosti. Nagib, stvarna brzina, kalibracija i promjena opreme mogu utjecati i na dinamiku trčanja.</p>{/if}
 {#each report.groups as g}
  <section>
   <h4>{g.metric==='paceSecondsPerKm'?'Tempo pri sličnom pulsu':'Puls pri sličnom tempu'}</h4>
   <p><strong>{value(g.current,g.unit)}</strong>
   {#if g.count} · {g.metric==='paceSecondsPerKm'?'Medijan':'Prosjek'} {value(g.reference,g.unit)} · {difference(g)}<br/>
    {g.count===1?'Pojedinačna usporedba (1)':'Usporediva trčanja: '+g.count}
   {:else} · Nema usporedivih trčanja · 0 prihvaćenih.{/if}</p>
   {#if !g.count}
    {#if g.current==null}<p>Aktualno mjerenje za ovaj pokazatelj nedostaje.</p>{/if}
    {#each Object.entries(report.measurementCoverage??{}).filter(([key,v])=>key!==g.metric && !v.current) as [key]}
     <p>Za odabir je potrebno mjerenje: {({distanceMeters:'udaljenost',avgHeartRate:'puls',paceSecondsPerKm:'tempo',elevationGain:'uspon'} as Record<string,string>)[key]??key}.</p>
    {/each}
    {#if report.subtype==='treadmill_running' && report.measurementCoverage?.elevationGain?.current===false}<p>Za usporedbu na traci potreban je zabilježeni uspon. U ovom zapisu nedostaje.</p>{/if}
    {#if g.reasons.unknownStartOrder}<p>Za dio trčanja istog dana nedostaje pouzdan redoslijed početka.</p>{/if}
    {#if g.reasons.missingMeasurement}<p>Za dio usporedbi nedostaju obavezna mjerenja.</p>{/if}
    {#if report.archiveCoverage && report.archiveCoverage.completeDates<report.archiveCoverage.expectedDates}<p>Arhiva djelomično pokriva razdoblje. Dodatne reference možda postoje.</p>{/if}
   {/if}
   <details><summary>Kako su odabrana trčanja?</summary>
    <p>{report.start} – {report.end}, do početka odabranog treninga. Isti Garminov podtip ({report.subtype}), udaljenost ±{fmt(report.criteria.distancePercent)} %, {report.treadmillContext?'uspon nije obavezan kriterij':'uspon ±'+report.criteria.ascentMeters+' m'},
    {g.metric==='paceSecondsPerKm'?'puls ±'+report.criteria.pulseBpm+' bpm':'tempo ±'+report.criteria.paceSecondsPerKm+' s/km'}.</p>
    {#if report.treadmillContext}<p>Polazno trčanje · {Object.entries(report.treadmillContext).map(([k,v])=>fieldLabel[k]+' '+(v??'nepoznato')).join(' · ')}</p>{/if}
    <p>Razmotreno {g.considered} · Prihvaćeno {g.count} · Isključeno {g.excluded}</p>
    {#each Object.entries(g.reasons) as [reason,n]}<div>{reasons[reason]??reason} · {n}</div>{/each}
    {#if g.count>1}<p>Raspon {value(g.minimum,g.unit)} – {value(g.maximum,g.unit)}</p>{/if}
    {#each g.accepted as run (run.id)}
     <p><a href="#activity-details" onclick={()=>document.dispatchEvent(new CustomEvent('analytics:activity-select',{detail:run}))}>{run.date} · {run.name}</a><br/>
     {fmt(run.distanceMeters/1000,2)} km · {value(run.paceSecondsPerKm,'s/km')} · {run.avgHeartRate} bpm · uspon {fmt(run.elevationGain)} m
     {#if run.conditions}<br/>Uvjeti na traci · {conditionLabel[run.conditions.status]}
       {#each Object.entries(run.conditions.fields) as [key,v]}{#if v!=null} · {fieldLabel[key]} {v}{/if}{/each}
     {/if}</p>
    {/each}
    <p class="quiet">Tempo je trajanje aktivnosti po kilometru. Ruta, podloga, vremenski uvjeti i raspored intervala mogu se razlikovati.</p>
    {#if report.archiveCoverage}<p class="quiet">Potpuno dohvaćeni datumi u arhivi: {report.archiveCoverage.completeDates}/{report.archiveCoverage.expectedDates} (uključujući odabrani dan).</p>{/if}
    {#if report.archivedAt}<p class="quiet">Arhivirani sažetak aktivnosti · {report.archivedAt}</p>{/if}
   </details>
  </section>
 {/each}
 <details><summary>Dinamika trčanja pri sličnom tempu</summary>
  <p class="quiet">Za svaku metriku medijan obuhvaća trčanja s dostupnim mjerenjem.</p>
  {#each Object.entries(report.dynamics) as [k,g]}
   <p><b>{labels[k]}</b> · {value(g.current,g.unit)}<br/>
    Medijan {value(g.reference,g.unit)} · Mjerenja u {g.count} od {report.groups.find(group=>group.metric==='avgHeartRate')?.count??0} aktivnosti
    {#if g.delta!=null} · Razlika {g.delta>0?'+':''}{value(g.delta,g.unit)}{/if}
    {#if g.count>1}<br/>Raspon {value(g.minimum,g.unit)} – {value(g.maximum,g.unit)}{/if}</p>
  {/each}
 </details>
</section>
<style>
 .run-reference{min-width:0;overflow-wrap:anywhere;margin-block:1rem}
 .run-reference section{margin-block:1rem}
 .run-reference h4,.run-reference p{margin-block:.45rem}
 .run-reference summary{cursor:pointer}
</style>
