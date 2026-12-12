<script lang="ts">
 import {fiberText} from '../lib/fiber';
 import {onMount,onDestroy} from 'svelte';
 import {fmt,nutritionApi,type Energy,type WeightGoal} from '../lib/nutritionApi';
 import {averageEnergy,dailyEnergy,groupTrendDays,nutrientStatus,nutrientSummary,summarizeEnergy,trendMetrics,type Grouping,type TrendDay,type TrendMetricKey} from '../lib/nutritionTrends';
 import {weekSummary} from '../lib/energyWeek';
 import {display} from '../lib/energyBalance';
 import WeeklyEnergyTrend from './WeeklyEnergyTrend.svelte';
 import WeightGoals from './WeightGoals.svelte';
 import NutritionTraining from '../analytics/NutritionTraining.svelte';

 type Weight={date:string;weightKg:number};
 type TrendSource<T>={status:'available'|'partial'|'unavailable';history:T[]};
 type WeightSource=TrendSource<Weight>&{latest?:Weight|null;historyAvailable?:boolean};
 const periods=[{label:'7 dana',days:7,months:0},{label:'1 mjesec',months:1},
   {label:'3 mjeseca',months:3},{label:'6 mjeseci',months:6},{label:'1 godina',months:12}] as const;
 let {date,today,energy,revision,sourceRefresh}:{date:string;today:string;energy:Energy|null;revision:number;sourceRefresh:number}=$props();
 let periodIndex=$state(0),host:HTMLElement,mounted=$state(false);
 let metricKey=$state<TrendMetricKey>('protein');
 let days=$state<TrendDay[]|null>(null),diaryFailed=$state(false);
 let weightResponse=$state<{end:string;source:WeightSource}|null>(null);
 let expenditure=$state<TrendSource<NonNullable<Energy['history']>[number]>|null>(null);
 let checkWeight=$state(0);
 let goalRefresh=$state(0),goals=$state<WeightGoal[]>([]);
 let charts:typeof import('../lib/charts')|undefined;

 function shift(day:string,offset:number){
   const value=new Date(day+'T12:00:00Z');
   value.setUTCDate(value.getUTCDate()+offset);
   return value.toISOString().slice(0,10);
 }
 function rangeStart(end:string,index:number){
   const period=periods[index];
   if('days' in period)return shift(end,1-period.days);
   const value=new Date(end+'T12:00:00Z');
   const day=value.getUTCDate();
   value.setUTCDate(1);
   value.setUTCMonth(value.getUTCMonth()-period.months);
   const lastDay=new Date(Date.UTC(value.getUTCFullYear(),value.getUTCMonth()+1,0)).getUTCDate();
   value.setUTCDate(Math.min(day,lastDay)+1);
   return value.toISOString().slice(0,10);
 }
 const start=$derived(rangeStart(date,periodIndex));
 const period=$derived(periods[periodIndex]);
 const grouping=$derived<Grouping>(periodIndex<2?'day':periodIndex<4?'week':'month');
 const buckets=$derived(groupTrendDays(days??[],grouping));
 const metric=$derived(trendMetrics.find(option=>option.key===metricKey)??trendMetrics[0]);
 const summaries=$derived(trendMetrics.map(option=>{
   const summary=nutrientSummary(days??[],option.key);
   return {...option,...summary,...{status:nutrientStatus(option.rule,summary.difference)}};
 }));
 const dateFormat=new Intl.DateTimeFormat('hr-HR',{dateStyle:'medium',timeZone:'UTC'});
 const formatDate=(day:string)=>dateFormat.format(new Date(day+'T12:00:00Z'));
 const weight=$derived(weightResponse?.end===date?weightResponse.source:null);
 const historyThroughDate=$derived((weight?.history??[]).filter(row=>row.date<=date));
 const filteredWeight=$derived(historyThroughDate.filter(row=>row.date>=start));
 const lastKnown=$derived(historyThroughDate.at(-1)??(weight?.latest&&weight.latest.date<=date?weight.latest:null));
 const latest=$derived(filteredWeight.at(-1)??lastKnown);
 const showSingleReference=$derived(filteredWeight.length===0&&latest!==null);
 const change=$derived(filteredWeight.length>1&&latest ? latest.weightKg-filteredWeight[0].weightKg : null);
 const chartGoal=$derived(goals.find(goal=>!goal.cancelledOn&&goal.startedOn<=date&&(!goal.completedOn||goal.completedOn>=start)));
 const week=$derived(periodIndex===0 && days && !diaryFailed
   ? weekSummary(days,energy?.date===date?energy:null,today) : null);
 const energyPoints=$derived(week?.points??dailyEnergy(days??[],expenditure?.history??[],energy,{today,recordedOnly:true}));
 const budget=$derived(summarizeEnergy(energyPoints,'budget'));
 const balance=$derived(summarizeEnergy(energyPoints,'balance'));
 const groupedLabel=$derived(grouping==='day'?undefined:grouping==='week'?'Tjedni prosjeci':'Mjesečni prosjeci');

 onMount(()=>{
   let disposed=false;
   void import('../lib/charts').then(module=>{if(!disposed){charts=module;mounted=true}});
   const timer=window.setInterval(()=>{if(!document.hidden)checkWeight++},5*60*1000);
   return()=>{disposed=true;window.clearInterval(timer)};
 });
 onDestroy(()=>{if(host)charts?.disposeChartsInside(host)});

 $effect(()=>{
   const query=new URLSearchParams({start,end:date,summary:'true'});
   const request=new AbortController();
   const requestRevision=revision;
   days=null;
   diaryFailed=false;
   void nutritionApi<TrendDay[]>('/analytics?'+query,'GET',undefined,request.signal).then(rows=>{
     if(!request.signal.aborted&&revision===requestRevision)days=rows;
   }).catch(()=>{if(!request.signal.aborted&&revision===requestRevision){diaryFailed=true;days=[]}});
   return()=>request.abort();
 });
 let lastForce=0;
 let lastCheck=0;
 $effect(()=>{
   const end=date;
   const refresh=sourceRefresh;
   const check=checkWeight;
   const request=new AbortController();
   const query=new URLSearchParams({start:rangeStart(end,4),end});
   const force=refresh!==lastForce||check!==lastCheck;
   if(force)query.set('force','true');
   lastForce=refresh;
   lastCheck=check;
   void nutritionApi<WeightSource>('/trends/weight?'+query,'GET',undefined,request.signal)
     .then(source=>{if(!request.signal.aborted)weightResponse={end,source}})
     .catch(()=>{if(!request.signal.aborted)weightResponse={end,source:{status:'unavailable',history:[]}}})
     .finally(()=>{if(force&&!request.signal.aborted)goalRefresh++});
   return()=>request.abort();
 });
 let lastExpenditureRefresh=0;
 $effect(()=>{
   const refresh=sourceRefresh;
   expenditure=null;
   if(periodIndex===0)return;
   const request=new AbortController();
   const query=new URLSearchParams({start,end:date});
   if(refresh!==lastExpenditureRefresh)query.set('force','true');
   lastExpenditureRefresh=refresh;
   void nutritionApi<TrendSource<NonNullable<Energy['history']>[number]>>('/trends/expenditure?'+query,'GET',undefined,request.signal)
     .then(result=>{if(!request.signal.aborted)expenditure=result})
     .catch(()=>{if(!request.signal.aborted)expenditure={status:'unavailable',history:[]}});
   return()=>request.abort();
 });
 $effect(()=>{
   if(!mounted)return;
   const weightGoal=!showSingleReference&&chartGoal?{
     start:chartGoal.startedOn<start?start:chartGoal.startedOn,
     end:chartGoal.completedOn&&chartGoal.completedOn<date?chartGoal.completedOn:date,
     target:Number(chartGoal.targetKg),
     baseline:chartGoal.startedOn>=start?Number(chartGoal.startKg):undefined,
   }:undefined;
   charts?.renderNutritionSeries('nutrition-weight-chart',filteredWeight,[{key:'weightKg',label:'Tjelesna masa',color:'#69d7ef'}],
     'kg','Garminova vaganja','records',{weightRange:{start,end:date},weightGoal});
 });
 $effect(()=>{
   if(!mounted)return;
   const points=buckets.map(bucket=>{
     const summary=nutrientSummary(bucket.days,metric.key);
     const note=[metric.key==='fiber' && summary.estimated?'Procjena':'',summary.partial?'Djelomičan unos':'',summary.reported?'Prema zapisima':''].filter(Boolean).join(' · ');
     return {date:bucket.date,end:bucket.end,
       fiberLabel:metric.key==='fiber'?fiberText(summary.value,summary.partial>0):undefined,
       intake:summary.value,target:summary.target,
       comparisonTarget:note?null:summary.target,intakeNote:note};
   });
   charts?.renderNutritionSeries('nutrition-macro-chart',points,[{key:'intake',label:metric.label,color:'#69d7ef'},
     {key:'target',label:'Cilj',color:'#b9a2fa',dashed:true}],'g','Makronutrijenti','days',
     {allowSingle:true,buckets:grouping!=='day',bucketsLabel:groupedLabel,
       intakeStack:{intakeKey:'intake',targetKey:'comparisonTarget',aboveColor:nutrientStatus(metric.rule,1).color??'#6097dc'}});
 });
 $effect(()=>{
   if(!mounted)return;
   const points=grouping==='day'?energyPoints:averageEnergy(energyPoints,buckets);
   const chartOptions={buckets:grouping!=='day',bucketsLabel:groupedLabel};
   const dailyColumns=periodIndex===0;
   const energyChartPoints=dailyColumns?energyPoints.map(point=>({
     ...point, comparableExpenditure:point.balance===null?null:point.expenditure,
   })):points;
   charts?.renderNutritionSeries('nutrition-energy-chart',energyChartPoints,[{key:'intake',label:'Unos',color:'#69d7ef'},
     {key:'expenditure',label:'Garmin ukupno',color:'#b9a2fa',dashed:dailyColumns},
     ...(dailyColumns?[{key:'goal',label:'Cilj',color:'#f4c66b',referenceOnly:true}]:[])],'kcal','Unos i potrošnja','days',
     {...chartOptions,...(dailyColumns?{allowSingle:true,extraColumns:[
       {label:'Bilanca',value:point=>typeof point.delta==='number'?display(point.delta,true)+' kcal':'—'},
       {label:'Dnevnik',value:point=>String(point.state)},
     ],intakeStack:{
       intakeKey:'intake',targetKey:'comparableExpenditure',aboveColor:'#ff9c9c',aboveLabel:'Iznad potrošnje',
     }}:{})});
   charts?.renderNutritionSeries('nutrition-balance-chart',points,[{key:'balance',label:'Unos − potrošnja',color:'#69d7ef'},
     {key:'budget',label:'Unos − cilj',color:'#b9a2fa',dashed:true}],
     'kcal','Kalorijske razlike · potvrđeni dani','days',chartOptions);
 });
 function energySummary(average:number|null,kind:'balance'|'budget'){
   if(average===null)return 'Nema dovoljno podataka';
   if(Math.round(Math.abs(average))===0)return kind==='balance'?'Unos i potrošnja su približno jednaki':'Unos je približno na cilju';
   const label=kind==='balance'?(average<0?'manje od potrošnje':'više od potrošnje'):(average<0?'ispod cilja':'iznad cilja');
   return fmt(Math.abs(average),0)+' kcal '+label+' dnevno';
 }
</script>

<div bind:this={host} class="nutrition-grid trends">
 <article class="panel nutrition-wide">
   <header><h3>Tjelesna masa</h3>
     {#if latest}<span>Garmin · <time datetime={latest.date}>{formatDate(latest.date)}</time></span>{/if}
   </header>
   {#if weight===null}
     <p class="quiet" role="status">Učitavam Garminova vaganja…</p>
   {:else if latest}
     <div class="weight-summary">
       <strong class="nutrition-value">{fmt(latest.weightKg,1)} <small>kg</small></strong>
       {#if showSingleReference}
         <span>{weight.historyAvailable===false?'Povijest za odabrano razdoblje trenutačno nije dostupna.':
           latest.date<start?'Nema vaganja u odabranom razdoblju.':'Prikaz pojedinačnog mjerenja.'}</span>
       {:else}
         <span>Broj mjerenja: {filteredWeight.length}</span>
         {#if change!==null}<span>{change>0?'+':''}{fmt(change,1)} kg u odnosu na prvo vaganje u razdoblju</span>{/if}
       {/if}
     </div>
   {:else if weight.status!=='available'}
     <p class="quiet">Garminova vaganja trenutačno nisu dostupna.</p>
   {:else}
     <p class="quiet">Nema spremljenih Garminovih vaganja do odabranog datuma.</p>
   {/if}
   <div hidden={!filteredWeight.length}><div id="nutrition-weight-chart"></div></div>
   <WeightGoals bind:goals refresh={goalRefresh}/>
 </article>
 <div class="panel nutrition-wide range">
   <fieldset aria-labelledby="trends-period">
     <header>
       <h3 id="trends-period">Razdoblje trendova</h3>
       <span aria-live="polite">{formatDate(start)} – {formatDate(date)}</span>
     </header>
     <div class="periods">
       {#each periods as option,index (option.label)}
         <button type="button" class="btn" aria-pressed={periodIndex===index} onclick={()=>periodIndex=index}>{option.label.split(' ')[0]} <span>{option.label.split(' ')[1]}</span></button>
       {/each}
     </div>
   </fieldset>
 </div>
 {#if diaryFailed}<p class="nutrition-wide error" role="alert">Dnevni zbrojevi trenutačno nisu dostupni.</p>
 {:else if days===null}<p class="nutrition-wide quiet" role="status">Učitavam dnevne zbrojeve…</p>{/if}
 <article class="panel nutrition-wide">
   <header><h3>Makronutrijenti · {period.label}</h3><span>Dnevni prosjek</span></header>
   <fieldset class="metric-options" aria-label="Odaberi nutrijent za graf">
     <div class="metrics">
       {#each summaries as summary (summary.key)}
         <button type="button" class="btn metric" aria-pressed={metricKey===summary.key} onclick={()=>metricKey=summary.key}>
           <span class="nutrient">{summary.label}</span>
           <strong>{summary.key==='fiber'?fiberText(summary.value,summary.partial>0,summary.estimated>0).replace(' g','\u00a0g'):summary.value===null?'Nema podataka':fmt(summary.value)+' g'}{#if summary.value!==null}<span class="sr">{' dnevno'}</span>{/if}</strong>
           {#if summary.target!==null}<small>Cilj {summary.key==='fiber'?fiberText(summary.target):fmt(summary.target)+' g'}</small>{/if}
           {#if summary.status.text}
             <small class:positive={summary.status.color==='#81dfac'} class:over={summary.status.color==='#ff9c9c'}>
               {summary.status.text}{summary.difference!==null&&Math.abs(summary.difference)>=.5?' · '+fmt(Math.abs(summary.difference))+' g':''}
             </small>
           {/if}
           <small class="coverage"><span class="sr">{'Podaci za '}</span>{summary.available} / {days?.length??0} dana</small>
           {#if summary.partial}<small>Djelomično{summary.partial===summary.available?'':' · '+summary.partial+' dana'}</small>{/if}
           {#if summary.reported}<small>Prema zapisima{summary.reported===summary.available?'':' · '+summary.reported+' dana'}</small>{/if}
           {#if summary.compared>0&&summary.compared<summary.available}<small>Usporedba za {summary.compared} dana</small>{/if}
         </button>
       {/each}
     </div>
   </fieldset>
   {#if metric.key==='carbs'}<p class="quiet">Usporedba s ciljem koristi ugljikohidrate s odvojenim vlaknima. Za ostale dane graf prikazuje unos prema zapisima kad je dostupan.</p>{/if}
   {#if summaries.find(summary=>summary.key===metric.key)?.partial}
     <p class="quiet">Djelomični iznosi uključuju stavke s dostupnim podacima i ulaze u prosjek unosa. Usporedba s ciljem koristi potpune podatke.</p>
   {/if}
   <div id="nutrition-macro-chart"></div>
 </article>
 <article class="panel nutrition-wide">
   <header><h3>Unos i potrošnja · {period.label}</h3><span>{groupedLabel??'Po danima'} · kcal</span></header>
   {#if periodIndex!==0&&expenditure===null}<p class="quiet" role="status">Učitavam Garminovu potrošnju…</p>
   {:else if expenditure?.status==='unavailable'}<p class="quiet">Garminova potrošnja trenutačno nije dostupna.</p>
   {:else if expenditure?.status==='partial'}<p class="quiet">Garminova potrošnja dostupna je za dio razdoblja.</p>{/if}
   {#if week}<WeeklyEnergyTrend {week}/>{/if}
   <div class:weekly={periodIndex===0}><div id="nutrition-energy-chart"></div></div>
   {#if periodIndex===0}
    <p class="quiet chart-key">Prosjeci uključuju sve dostupne vrijednosti. Zbroj bilanci i oznaka unosa iznad potrošnje obuhvaćaju samo potvrđene dane s konačnom potrošnjom.</p>
   {/if}
   <section class="energy-comparison" aria-labelledby="energy-comparison-title">
   <h4 id="energy-comparison-title">Dnevni prosjek za potvrđene dane</h4>
   <div class="nutrition-grid energy-results">
     <div role="group" aria-labelledby="intake-goal-title">
       <h5 id="intake-goal-title">Unos prema osobnom cilju</h5>
       <strong>{energySummary(budget.average,'budget')}</strong>
       <p class="quiet">Usporedba za {budget.available} / {days?.length??0} dana</p>
     </div>
     <div role="group" aria-labelledby="intake-expenditure-title">
       <h5 id="intake-expenditure-title">Unos prema Garminovoj potrošnji</h5>
       <strong>{energySummary(balance.average,'balance')}</strong>
       <p class="quiet">Usporedba za {balance.available} / {days?.length??0} dana</p>
     </div>
   </div>
   <details class="nutrition-details" open>
     <summary>Graf kalorijskih razlika</summary>
     <p class="quiet">Iznad nule unos je veći od cilja ili potrošnje. Ispod nule unos je manji. Privremena Garminova potrošnja ne ulazi u usporedbu.</p>
     <div id="nutrition-balance-chart"></div>
   </details>
   </section>
 </article>
 <NutritionTraining {date} {revision} {sourceRefresh}/>
</div>

<style>
 .trends {container-type:inline-size;font-variant-numeric:tabular-nums}
 header {display:flex;align-items:baseline;gap:.25rem .75rem;justify-content:space-between;flex-wrap:wrap;margin-bottom:.85rem}
 header h3 {margin:0}
 header span,.weight-summary span,.metric small {font-size:var(--text-detail);color:var(--muted)}
 .weight-summary {display:flex;align-items:center;gap:.35rem 1rem;flex-wrap:wrap}
 .weight-summary strong {line-height:1.15;white-space:nowrap}
 .range fieldset,.metric-options {border:0;padding:0;margin:0;min-width:0}
 .periods {display:grid;grid-template-columns:repeat(5,minmax(0,1fr));padding:.25rem;gap:.2rem;background:var(--bg);border-radius:.9rem}
 .periods button {padding:.25rem .1rem;border:1px solid transparent;color:var(--muted);background:transparent;font-weight:600;line-height:1.25}
 .metrics {display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:.6rem;margin-bottom:.9rem}
 .sr {position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
 .metrics .metric {display:flex;box-shadow:none;background:var(--surface);flex-direction:column;align-items:flex-start;gap:.18rem;text-align:start;padding:.85rem;line-height:1.35;min-width:0;border-radius:.85rem}
 .metric .nutrient {font-weight:600}
 .metric strong {font-size:1.24rem;margin:.13rem 0}
 .metric .coverage {margin-top:auto;padding-top:.4rem;font-variant-numeric:tabular-nums}
 .metric .positive {color:var(--mint)}
 .metric .over {color:var(--rose)}
 .periods [aria-pressed=true],.metrics .metric[aria-pressed=true] {
   border-color:color-mix(in srgb,var(--cyan) 40%,var(--line));
   background:color-mix(in srgb,var(--cyan) 8%,var(--surface));box-shadow:inset 0 -2px var(--cyan)}
 .periods [aria-pressed=true],.metric[aria-pressed=true] .nutrient {color:var(--cyan)}
 .periods button:hover,.metrics .metric:hover {border-color:var(--cyan)}
 .energy-comparison {margin-top:1rem;padding-top:1rem;border-top:1px solid var(--line)}
 .energy-comparison h4,.energy-results h5,.energy-results p {margin:0}
 .energy-results {margin:.9rem 0;gap:1.2rem}
 .energy-results>div {display:grid;gap:.3rem;align-content:start;padding-left:.9rem;border-left:3px solid var(--cyan)}
 .energy-results>div+div {border-color:var(--mint)}
 .energy-results h5 {font-size:.9rem;color:var(--muted);font-weight:500}
 .energy-results strong {font-size:1.1rem;line-height:1.28}
 .energy-comparison details {border-top:1px solid var(--line)}
 .energy-comparison summary {align-items:center}
 .energy-comparison summary::after {content:'+';color:var(--cyan);font-size:1.2rem}
 .energy-comparison details[open] summary::after {content:'−'}
 .chart-key {margin-top:.7rem}
 /* Keep all four kcal columns together. Date and diary status head each day. */
 @container (max-width:44rem) {
  .weekly :global(.chart-data-table) {min-width:0;display:block;font-variant-numeric:tabular-nums}
  .weekly :global(thead),.weekly :global(tbody) {display:block}
  .weekly :global(tr) {display:grid;grid-template-columns:repeat(4,minmax(0,1fr));align-items:end;border-bottom:1px solid var(--line);padding:.35rem 0}
  .weekly :global(th),.weekly :global(td) {min-width:0;white-space:normal;overflow-wrap:anywhere;padding:.2rem;text-align:center;border:0;font-size:var(--text-caption)}
  .weekly :global(th:first-child),.weekly :global(th:nth-child(n+6)) {position:absolute;width:1px;height:1px;padding:0;clip-path:inset(50%)}
  .weekly :global(td:first-child) {grid-column:1/3;grid-row:1;text-align:left;padding-left:.5rem}
  .weekly :global(td:nth-child(6)) {grid-column:3/5;grid-row:1;text-align:right;padding-right:.5rem;color:var(--muted)}
  .weekly :global(td:last-child) {grid-column:1/-1;text-align:left;padding-inline:.5rem}
  .weekly :global(td.empty-context) {display:none}
 }
 @container (max-width:70rem) {
  .metrics {grid-template-columns:repeat(3,minmax(0,1fr))}
 }
 @container (max-width:36rem) {
  .metrics {grid-template-columns:repeat(2,minmax(0,1fr));gap:.45rem}
  .metrics .metric {padding:.65rem}
  .metric strong {font-size:1.08rem}
  .periods button {font-size:.87rem;display:block}
  .periods button span {display:block;font-weight:500;font-size:.8rem}
 }
 @container (max-width:20rem) {
  .periods {display:flex;flex-wrap:wrap}
  .periods button {flex:1 1 30%}
  .metrics .metric {padding:.5rem}
 }
 @container (max-width:17rem) {
  .metrics {grid-template-columns:1fr}
 }
</style>
