<script module lang="ts">
 export type RunWeather={
   readings?:Record<string,number|undefined>;
   segments?:{km:number;head:number|null;cross:number|null;coverage:number}[];
   kilometers?:{km:number;head:number|null}[];
   showKilometers?:()=>void;
 };
 export type SourceStatus={id:string;day:string;type:string;weather:string;wind:string;trace:string;values:{km:number;hr:number|null}[];current?:RunWeather};
 export type SharedConditions={
   metricsUpdated?:string|null; halfWind?:number[]; activityId:string; temp:number|null; humidity:number|null; wind:number|null;
   head:number|null; cross:number|null; coverage:number; pulseDelta:number|null;
   paceDelta:number|null; similarPace:boolean; ascent:number|null; profile:number[]|null;
 };
</script>
<script lang="ts">
 import {tick,untrack} from 'svelte';
 import {requestJson} from '../lib/api';
 import {numberText as fmt} from '../lib/analyticsApi';
 import RunSplitComparison,{coverage,pace,type Segment,type Section} from './RunSplitComparison.svelte';

 const labels={available:'Dostupno',partial:'Djelomično',unavailable:'Nedostupno',not_applicable:'Nije primjenjivo'};
 type Status=keyof typeof labels;
 type Conditions={
   activityId:string;windCache?:'local'|'saved'|'offline';
   weather:{status:Status;source:string|null;temp:number|null;humidity:number|null;rain:number|null;
     wind:number|null;direction:number|null;gust:number|null};
   wind:{status:Status;coverage:number;headMeters:number;tailMeters:number;crossMeters:number;calmMeters?:number};
   segments:Segment[];reason:string|null;
   insight?:SharedConditions; halves?:Section[]; timerCoverage?:number|null;
 };
 let {activityId,activityType,day,revision=0,onReport,onSources,analysis=false,embedded=false,segmentsOnly=false}:{
   activityId:string;activityType:string;day:string;revision?:number;analysis?:boolean;embedded?:boolean;segmentsOnly?:boolean;onSources?:(value:SourceStatus)=>void;onReport?:(value:SharedConditions|null)=>void;
 }=$props();
 const eligible=$derived(/^[1-9][0-9]{0,19}$/.test(activityId) &&
   ['running','track_running','trail_running'].includes(activityType));
 let report=$state.raw<Conditions|null>(null);
 let pending=$state(true), failed=$state(false), expanded=$state(false), retry=$state(0);
 let comparison=$state.raw<{first:number;second:number;opener:HTMLButtonElement}|null>(null);
 const canCompare=$derived((report?.segments.length??0)>1);
 const weather=$derived(report?.weather);
 const wind=$derived(report?.wind);
 const insight=$derived(report?.insight);
 const stops=$derived(report?.segments.some(s=>s.stoppedSeconds));
 const comparisonDistance=$derived(report?.halves?.[0]?.expected);
 const hasRoute=$derived(wind && wind.coverage>0 && (wind.status==='available'||wind.status==='partial'));
 const strongestHeadwind=$derived.by(()=>{
   if(wind?.status!=='available' || !report)return null;
   const full=report.segments.filter(s=>(s.expected??s.meters)>=1000 && s.meters>=950 && s.coverage>=.95);
   if(full.length<2)return null;
   let best:Segment|null=null;
   for(const segment of full){
     if(segment.head==null || segment.head<.05)continue;
     if(!best || segment.head>(best.head??0))best=segment;
   }
   return best;
 });
 let sent=0;
 let deleting=$state(false),deleteFailed=$state(false);
 async function forget(){
   const current=report;
   if(!current||deleting||pending)return;
   deleting=true;deleteFailed=false;
   try{
     const result=await requestJson<{activityId:string}>('/api/activities/'+current.activityId+'/conditions/forget',
       {method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
     if(result.activityId!==current.activityId)throw Error();
     if(current===report)report={...current,windCache:undefined};
   }catch{if(current===report)deleteFailed=true}
   finally{deleting=false}
 }
 const retryable=$derived(failed || report?.windCache==='offline' || [weather?.status,wind?.status].some(s=>s==='partial'||s==='unavailable'));

 function compare(opener:HTMLButtonElement,index=0){
   // Use adjacent recorded segments even when the GPS trace skips a kilometre.
   const second=Math.max(1,index);
   comparison={first:second-1,second,opener};
 }
 async function back(){
   const button=comparison?.opener;
   comparison=null;
   await tick();
   button?.focus();
 }
 let kilometers=$state<HTMLOListElement>();
 async function showKilometers(){
   comparison=null;
   expanded=true;
   await tick();
   kilometers?.focus({preventScroll:true});
   kilometers?.scrollIntoView({block:'start'});
 }
 $effect(()=>{if(!expanded)comparison=null});
 $effect(()=>{if(segmentsOnly||embedded)expanded=true});
 $effect(()=>{
   const value=eligible && insight?.activityId===activityId ? insight : null;
   const notify=onReport;
   if(notify)untrack(()=>notify(value));
 });

 $effect(()=>{
   if(!onSources)return;
   const active=report?.activityId===activityId?report:null;
   const empty=!eligible?'Nije primjenjivo':pending?'Provjeravam…':'Nedostupno';
   const fraction=active?.timerCoverage;
   const values=active?.segments??[];
   const w=active?.weather;
   const current:RunWeather={};
   if(w&&(w.status==='available'||w.status==='partial')){
     current.readings={temperature:w.temp??undefined,humidity:w.humidity??undefined,wind:w.wind??undefined,
       gust:w.gust??undefined,direction:w.direction??undefined,rain:w.rain??undefined};
   }
   if(active&&hasRoute&&values.length){
     current.segments=values;
     current.kilometers=values.filter(s=>(s.expected??s.meters)>=1000).map(s=>({
       km:s.km,head:s.coverage>=.95&&s.meters>=950?s.head:null
     }));
     current.showKilometers=showKilometers;
   }
   onSources({id:activityId,day,type:activityType,current:active?current:undefined,weather:active?labels[active.weather.status]:empty,
     wind:active?labels[active.wind.status]:empty,values,
     trace:!active?empty:!values.length||fraction===0?'Nedostupno':
       fraction==null?'Nepotvrđeno':fraction>=.95?'Dostupno':'Djelomično'});
 });

 // A manual retry keeps the current details readable. A different run or refresh invalidates them.
 $effect(()=>{
   activityId;activityType;revision;
   report=null;deleteFailed=false;
   expanded=untrack(()=>segmentsOnly||embedded);
 });
 $effect(()=>{
   activityType;revision;retry;
   const id=activityId,manual=retry!==sent;
   sent=retry;
   if(!eligible)return;
   const controller=new AbortController();
   const {signal}=controller;
   failed=false;
   pending=true;
   void requestJson<Conditions>('/api/activities/'+id+'/conditions'+(manual?'?retry=true':''),{signal,cache:'no-store'}).then(data=>{
     if(signal.aborted)return;
     if(data.activityId!==id || !Object.hasOwn(labels,data.weather?.status) ||
       !Object.hasOwn(labels,data.wind?.status) || !Array.isArray(data.segments))throw new Error();
     comparison=null;
     report=data;
   }).catch(()=>{if(!signal.aborted)failed=true})
     .finally(()=>{if(!signal.aborted)pending=false});
   return ()=>controller.abort();
 });

 const value=(n:number|null,unit:string)=>n==null?'—':fmt(n)+' '+unit;
 function along(head:number|null){
   if(head==null)return '—';
   const speed=value(Math.abs(head),'km/h');
   return Math.abs(head)<.05?'0 km/h':head>0?'U prsa '+speed:'U leđa '+speed;
 }
</script>

{#snippet status(label:string,state:Status)}
 <span class="title">{label} <span class="state" class:available={state==='available'} class:partial={state==='partial'}>{labels[state]}</span></span>
{/snippet}

{#if eligible && !(weather?.status==='not_applicable' && wind?.status==='not_applicable')}
 <section aria-label="Vrijeme i vjetar na ruti" aria-busy={pending}>
  {#if report && weather && wind}
   <details bind:open={expanded}>
    <summary>
     {#if segmentsOnly}
      <strong>Vjetar, bočna komponenta i prolazi</strong>
     {:else if embedded}
      <strong>Izvor procjene i pokrivenost rute{hasRoute?' · '+coverage(wind.coverage):''}</strong>
     {:else}
     <span class="glance">
      <span>
       {@render status('Vrijeme',weather.status)}
       {#if weather.temp!=null || weather.humidity!=null}
        <span class="reading"><b>{value(weather.temp,'°C')}</b>{#if weather.humidity!=null} · vlaga {value(weather.humidity,'%')}{/if}</span>
       {/if}
       {#if weather.wind!=null}<span class="reading">Vjetar na području · {value(weather.wind,'km/h')}</span>{/if}
      </span>
      <span>
       {@render status('Vjetar na ruti',wind.status)}
       {#if report.windCache==='offline'}<span class="reading">Spremljena procjena · bez veze s Garminom</span>{/if}
       {#if hasRoute}
        <span class="reading">Obrađeno <b>{coverage(wind.coverage)} rute</b></span>
        {#if insight?.head!=null}<span class="reading">Prosjek · {along(insight.head)}</span>{/if}
       {/if}
      </span>
      {#if strongestHeadwind}
       <span class="highlight">Najjači vjetar u prsa na <b>{strongestHeadwind.km}. km</b> · prosječno <b>{value(strongestHeadwind.head,'km/h')}</b></span>
      {/if}
     </span>
     {/if}
     <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>
    </summary>
    {#if expanded}
     {#if comparison}
      <RunSplitComparison segments={report.segments} hasRoute={!!hasRoute} initial={comparison} {back}/>
     {/if}
     <div class="detail" hidden={comparison!==null}>
      {#if embedded && segmentsOnly}
       {#if strongestHeadwind}
        <p>Najjači vjetar u prsa na <b>{strongestHeadwind.km}. km</b> · prosječno <b>{value(strongestHeadwind.head,'km/h')}</b></p>
       {/if}
       {#if insight?.head!=null}<p>Prosjek na pokrivenom dijelu rute · {along(insight.head)}</p>{/if}
      {/if}
      {#if embedded && report.windCache==='offline'}<p>Spremljena procjena · bez veze s Garminom</p>{/if}
      {#if !segmentsOnly}
      {#if weather.status==='available' || weather.status==='partial'}
       {#if !embedded}
       <dl class="facts">
        <div><dt>Kiša</dt><dd>{value(weather.rain,'mm')}</dd></div>
        {#if !analysis}<div><dt>Vjetar na području</dt><dd>{value(weather.wind,'km/h')}</dd></div>{/if}
        <div><dt>Udari vjetra</dt><dd>{value(weather.gust,'km/h')}</dd></div>
        <div><dt>Vjetar iz smjera</dt><dd>{weather.direction==null?'—':fmt(weather.direction,0)+'°'}</dd></div>
       </dl>
       {/if}
       {#if analysis && weather.wind==null}
        <p>Brzina vjetra na području nije dostupna.</p>
       {:else if analysis && !hasRoute}
        <p>Regionalna procjena ne govori je li ti vjetar puhao u prsa ili u leđa. Za to trebamo i smjer kretanja na ruti.</p>
       {/if}
       {#if weather.rain!=null && weather.rain>0}
        <p>Količina kiše obuhvaća cijele sate koje je trčanje zahvatilo. Dio je mogao pasti prije ili poslije trčanja.</p>
       {/if}
      {/if}
      {#if hasRoute}
       <dl class="facts route" aria-label="Vjetar na pokrivenom dijelu rute">
        <div><dt>U prsa</dt><dd>{value(wind.headMeters,'m')}</dd></div>
        <div><dt>U leđa</dt><dd>{value(wind.tailMeters,'m')}</dd></div>
        <div><dt>Bočno</dt><dd>{value(wind.crossMeters,'m')}</dd></div>
        {#if wind.calmMeters!=null && wind.calmMeters>0}
         <div><dt>Zatišje</dt><dd>{value(wind.calmMeters,'m')}</dd></div>
        {/if}
       </dl>
      {/if}
      {#if report.reason}<p>{report.reason}</p>{/if}
      {/if}
      {#if segmentsOnly||!embedded||!hasRoute}
      {#if report.halves?.length===2 && insight}
       <div class="halves" role="region" aria-label="Usporedba polovica trčanja">
        <h4>Kako se mijenjao puls?</h4>
        {#if insight.pulseDelta!=null && insight.paceDelta!=null}
         <p class="result">
          U drugoj polovici puls je bio <b>{insight.pulseDelta===0?'jednak':fmt(Math.abs(insight.pulseDelta))+' bpm '+(insight.pulseDelta>0?'viši':'niži')}</b>
          {#if insight.similarPace} pri sličnom tempu.{:else} uz različit tempo. Promjenu pulsa treba promatrati uz promjenu brzine.{/if}
         </p>
        {:else}
         <p>Za usporedbu polovica nedostaje dovoljno potpun zapis udaljenosti, vremena ili pulsa.</p>
        {/if}
        <dl class="half-grid">
         {#each report.halves as half,index}
          <div>
           <dt>{index===0?'Prva':'Druga'} polovica</dt>
           <dd>{value(half.hr,'bpm')}<small>{pace(half.pace)}</small></dd>
           {#if half.stoppedSeconds}<dd class="note">U kretanju {pace(half.movingPace??null)} · stajanje {fmt(half.stoppedSeconds)} s</dd>{/if}
           <dd class="note">Uspon {value(half.ascent,'m')}</dd>
           <dd class="note">{half.coverage>=.95 && half.head!=null?along(half.head):'Vjetar bez potpune procjene'}</dd>
           <dd class="note">Trag {coverage(half.motionCoverage??0)} · puls {coverage(half.pulseCoverage??0)}</dd>
          </div>
         {/each}
        </dl>
        <p>Polovice prema udaljenosti{comparisonDistance?' · po '+fmt(comparisonDistance)+' m':''}. Sličan tempo znači razliku do 10 s/km i na satu i u kretanju. Za usporedbu treba barem 95 % udaljenosti i zapisa pulsa u obje polovice. Na puls mogu utjecati zagrijavanje, uspon i vjetar. Iz tih razlika ne može se utvrditi učinak UH.</p>
       </div>
      {/if}
      {#if report.segments.length}
       <div class="split-heading">
        <h4>Po kilometrima</h4>
        {#if canCompare}
         <button type="button" class="compare" onclick={event=>compare(event.currentTarget)}>Usporedi dionice</button>
        {/if}
       </div>
       {#if hasRoute}
        <p>Vjetar na području je regionalna procjena. Na ruti ga računamo prema smjeru kretanja. Suprotni se smjerovi u prosjeku mogu poništiti. Najjači vjetar u prsa uspoređujemo samo među cijelim kilometrima.</p>
       {/if}
       <p>Tempo uključuje stajanje s aktivnim satom i izostavlja zabilježene pauze.{#if stops} Tempo u kretanju izostavlja i intervale bez prijeđene udaljenosti.{/if}
        {#if report.timerCoverage!=null && report.timerCoverage<1} Obrađeno vrijeme na satu · {coverage(report.timerCoverage)}. Prosjeci su za zabilježeni dio.{/if}</p>
       <ol bind:this={kilometers} tabindex="-1" aria-label="Uvjeti po kilometrima">
        {#each report.segments as segment,index}
         {@const covered=hasRoute && segment.coverage>0}
         <li class:selectable={canCompare}>
          <div class="km">
           <b>{segment.km}. km</b>{#if (segment.expected??segment.meters)<1000}<small>Završnica</small>{/if}
           <small>{value(segment.meters,'m')}</small>
          </div>
          <div class="flow">
           {#if covered}
            <b class:head={(segment.head??0)>=.05} class:tail={(segment.head??0)<=-.05}>{along(segment.head)}</b>
            <small>Bočno {value(segment.cross,'km/h')}</small>
            {#if segment.coverage<1}<small>Pokriveno {coverage(segment.coverage)}</small>{/if}
           {:else}
            <small>Vjetar nije poznat</small>
           {/if}
          </div>
          <dl class="effort">
           <div><dt>Tempo</dt><dd>{pace(segment.pace)}</dd></div>
           <div><dt>Puls</dt><dd>{value(segment.hr,'bpm')}</dd></div>
           <div><dt>Uspon</dt><dd>{value(segment.ascent,'m')}</dd></div>
          </dl>
          {#if segment.stoppedSeconds}
           <small class="split-note">Stajanje {fmt(segment.stoppedSeconds)} s · u kretanju {pace(segment.movingPace??null)}</small>
          {/if}
          {#if segment.motionCoverage!=null && segment.motionCoverage<.95}
           <small class="split-note">Zabilježeno {coverage(segment.motionCoverage)} dionice. Nedovoljno za tempo i puls.</small>
          {/if}
          {#if canCompare}
           <button class="pick" type="button" aria-label={'Usporedi '+segment.km+'. km'} onclick={event=>compare(event.currentTarget,index)}>
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>
           </button>
          {/if}
         </li>
        {/each}
       </ol>
      {/if}
      {/if}
      {#if !segmentsOnly}
      {#if report.windCache}
       <p>Satne procjene spremljene su lokalno za ovo trčanje. Brisanje uklanja tu kopiju, a sažeci po kilometrima ostaju u analizi.</p>
       <button class="btn" type="button" disabled={pending||deleting} onclick={forget}>Obriši lokalnu kopiju vremena</button>
       {#if deleteFailed}<p role="alert">Brisanje nije uspjelo. Pokušaj ponovno.</p>{/if}
      {/if}
      {#if weather.source}
       <p>Procjena za šire područje trčanja prema modelu
        {#if weather.source.startsWith('Open-Meteo')}
         <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">{weather.source}</a>
        {:else}{weather.source}{/if}
       </p>
      {/if}
      {/if}
     </div>
    {/if}
   </details>
  {:else if pending}
   <span role="status">Učitavam vrijeme i vjetar…</span>
  {:else}
   <div class="glance">{@render status('Vrijeme','unavailable')}{@render status('Vjetar na ruti','unavailable')}</div>
  {/if}
  {#if retryable}
   <div class="retry">
    {#if failed}<span role="alert">Uvjete trenutačno nije moguće učitati.</span>{/if}
    <button class="btn" type="button" disabled={pending} onclick={()=>retry++}>
     {pending?'Učitavam uvjete…':'Ponovno učitaj uvjete'}
    </button>
   </div>
  {/if}
 </section>
{/if}

<style>
 ol{scroll-margin-block-start:calc(140px + var(--run-sticky-top,0px))}
 section{container-type:inline-size;min-width:0;margin:.65rem 0;font-size:var(--studio-ui-text-detail,var(--text-detail));font-variant-numeric:tabular-nums;overflow-wrap:anywhere;color:var(--muted)}
 details,summary,dl,dd,h4,p,ol{margin:0}
 section summary{display:flex;align-items:center;gap:.55rem;list-style:none;min-height:var(--studio-ui-touch,44px);cursor:pointer;padding:.4rem 0}
 summary::-webkit-details-marker{display:none}
 summary svg{flex:none;color:var(--cyan)}
 details[open] summary svg{transform:rotate(180deg)}
 summary:focus-visible,button:focus-visible,a:focus-visible{outline:2px solid var(--cyan);outline-offset:2px}
 .glance{flex:1;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.5rem 1rem;min-width:0}
 .title,.retry{display:flex;align-items:center;flex-wrap:wrap;gap:.25rem .55rem}
 .title,h4,b,dd{font-weight:600;color:var(--text)}
 .state{display:inline-flex;align-items:center;gap:.35rem;color:var(--muted);background:var(--surface-hi);border-radius:1rem;padding:.1rem .5rem;font-size:var(--text-caption)}
 .state::before{content:'';width:.38rem;height:.38rem;border-radius:50%;background:currentColor}
 .state.available,.state.partial{background:color-mix(in srgb,currentColor 10%,var(--surface))}
 .available,.tail{color:var(--mint)}
 .partial,.head{color:var(--amber)}
 .reading,small{display:block;color:var(--muted);font-size:var(--studio-ui-text-detail,var(--text-detail))}
 .reading{margin-top:.18rem}
 .highlight{grid-column:1/-1;font-size:var(--text-caption)}
 .highlight b{white-space:nowrap}
 .detail{display:grid;gap:.6rem;padding:.7rem 0;border-top:1px solid var(--line);grid-template-columns:minmax(0,1fr)}
 .detail[hidden]{display:none}
 .detail p{margin:0;font-size:var(--text-caption);line-height:1.55}
 .split-heading{display:flex;align-items:center;justify-content:space-between;gap:0 .6rem;flex-wrap:wrap}
 .compare,.pick{background:none;border:none;color:var(--cyan);font:inherit;min-height:var(--studio-ui-touch,44px);padding:0;cursor:pointer}
 .compare{font-weight:600;text-decoration:underline;text-underline-offset:.2rem}
 .selectable{position:relative;padding-inline-end:1.4rem}
 .pick{display:flex;justify-content:flex-end;align-items:center;position:absolute;inset:0;width:100%;height:100%;color:var(--muted)}
 .selectable:hover,.selectable:focus-within{background:var(--surface-hi)}
 .pick:hover,.pick:focus-visible{color:var(--cyan)}
 .facts,.effort,li{display:grid;gap:.55rem;grid-template-columns:repeat(3,minmax(0,1fr))}
 .facts{grid-template-columns:repeat(auto-fit,minmax(min(100%,7rem),1fr))}
 .route{background:var(--surface-hi);padding:.6rem .75rem;border-radius:.65rem}
 .halves{padding:.75rem;border:1px solid var(--line);border-radius:.7rem;display:grid;gap:.45rem;min-width:0}
 .half-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.5rem}
 .half-grid>div{border-inline-start:2px solid var(--cyan);padding-inline-start:.6rem}
 .half-grid>div+div{border-color:var(--mint)}
 .half-grid dt,.note{font-size:var(--text-caption)}
 .note{font-weight:400;color:var(--muted)}
 .halves .result,.half-grid dd:not(.note){font-size:var(--studio-ui-text-detail,var(--text-detail))}
 .split-note{grid-column:1/-1;font-size:var(--text-caption)}
 h4{font-size:var(--studio-control)}
 ol{list-style:none;padding:0}
 li{grid-template-columns:1fr 2fr 4fr;align-items:center;border-top:1px solid var(--line);padding:.6rem 0}
 .km small,.flow small,dt{font-size:var(--text-caption)}
 .retry{justify-content:space-between}
 .retry button{margin-left:auto;min-height:var(--studio-ui-touch,44px);white-space:normal;font-size:var(--text-caption)}
 a{color:var(--cyan);text-underline-offset:.18rem}
 @container(max-width:38rem){
  li{grid-template-columns:1fr 2fr}
  .selectable{padding-inline-end:0}
  .selectable .km b{color:var(--cyan);text-decoration:underline;text-underline-offset:.2rem}
  .pick svg{display:none}
  .flow{text-align:right}
  .effort{grid-column:1/-1;grid-template-columns:1.35fr 1fr 1fr}
 }
 @container(max-width:28rem){
  .glance{grid-template-columns:minmax(0,1fr)}
  .facts{grid-template-columns:repeat(2,minmax(0,1fr))}
  .route{padding:.55rem}
  .route:has(> :last-child:nth-child(3)){grid-template-columns:repeat(3,minmax(0,1fr))}
  .title{justify-content:space-between}
  .effort{font-size:var(--text-caption)}
 }
</style>
