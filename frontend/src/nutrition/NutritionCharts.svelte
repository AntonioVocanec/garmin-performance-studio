<script lang="ts">
 import {fiberText} from '../lib/fiber';
 import {onMount,onDestroy,tick} from 'svelte';
 import {fmt,nutritionApi,type Energy,type WeightGoal,type Diary} from '../lib/nutritionApi';
 import {averageEnergy,dailyEnergy,groupTrendDays,nutrientStatus,nutrientSummary,summarizeEnergy,visibleMetrics,isMicro,unitFor,type Grouping,type TrendMetricKey} from '../lib/nutritionTrends';
 import {dailyGap,weekSummary,energySummary as energyStats} from '../lib/energyWeek';
 import {display,fullDayEstimate,dailyAdjustment} from '../lib/energyBalance';
 import TrendComparison from './TrendComparison.svelte';
 import {closed,diaryCarbs,type DiaryDay} from '../lib/trendComparison';
 import WeightGoals from './WeightGoals.svelte';

 import TrendEnergy from './TrendEnergy.svelte';
 import WeeklyEnergyTrend from './WeeklyEnergyTrend.svelte';
 import {RecipeShelf} from '../lib/recipeShelf.svelte';
 import NutritionPatterns from '../analytics/NutritionPatterns.svelte';
 import {runTool,revealTool} from '../lib/runTools';

 type Weight={date:string;weightKg:number;source?:string;measuredAtMs?:number|null};
 type TrendSource<T>={status:'available'|'partial'|'unavailable';history:T[]};
 type WeightSource=TrendSource<Weight>&{latest?:Weight|null;historyAvailable?:boolean};
 const periods=[{label:'7 dana',days:7,months:0},{label:'1 mjesec',months:1},
   {label:'3 mjeseca',months:3},{label:'6 mjeseci',months:6},{label:'1 godina',months:12}] as const;
 let {date,today,energy,diary,onDate,revision,sourceRefresh,onLog,onFind,meals}:{meals:Record<string,string>;onFind:(r:import('../lib/nutritionApi').Recipe)=>void;onLog:(r:import('../lib/nutritionApi').Recipe,q:number,slot:string)=>void;diary:Diary|null;onDate:(d:string)=>void;date:string;today:string;energy:Energy|null;revision:number;sourceRefresh:number}=$props();
 const shelf=new RecipeShelf();
 let patterns=$state<NutritionPatterns>();
 let comparison=$state.raw<{date:string;subtype?:string;treadmill:boolean;metric:string}>();
 const context=$derived(comparison?.date===date?comparison:undefined);
 $effect(()=>{
   const target=$runTool;
   if(target?.kind!=='nutrition'||date!==target.date||!patterns)return;
   return revealTool(target,()=>{
     comparison=target;
     void patterns?.showComparisons();
   });
 });
 $effect(()=>{
   if(!shelf.requested)return;
   void sourceRefresh;
   void revision;
   void shelf.refresh();
   return shelf.cancel;
 });
 let intelligenceOpen=$state(typeof location!=='undefined'&&['#nutrition-intelligence','#zamjena'].includes(location.hash));
 function showIntelligence(){
   intelligenceOpen=true;
   void tick().then(()=>{if(host?.isConnected)jumpTo('#nutrition-intelligence summary')});
 }
 onMount(()=>{
   const reveal=()=>{
     if(['#nutrition-intelligence','#zamjena'].includes(location.hash))showIntelligence();
     if(location.hash==='#nutrition-energy-detail'){
       resetAndOpenDailyEnergy();
     }
   };
   reveal();
   window.addEventListener('dashboard:navigation',reveal);
   return ()=>window.removeEventListener('dashboard:navigation',reveal);
 });
 let periodIndex=$state(0),host:HTMLElement,mounted=$state(false);
 let metricKey=$state<TrendMetricKey>('carbs');
 let loadedRange='';
 let sourceDays=$state.raw<DiaryDay[]|null>(null),diaryFailed=$state(false);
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
 $effect(()=>{void date;void periodIndex;confirmed=false;omitted=null;selected='';fromSwap=false});
 const start=$derived(rangeStart(date,periodIndex));
 const period=$derived(periods[periodIndex]);
 const grouping=$derived<Grouping>(periodIndex<2?'day':periodIndex<4?'week':'month');
 let confirmed=$state(false),omitted=$state<string|null>(null);
 const all=$derived(sourceDays??[]);
 // The full same-day trend read can supply or withdraw a bounded diary goal.
 const plannerDiary=$derived.by(()=>{
   if(!diary || diary.date!==date || diary.targets.calorieGoalMode!=='garmin')return diary;
   const day=all.find(row=>row.date===date && row.targets?.calorieGoalMode==='garmin')??diary;
   const provisional=day.targets.calories!=null && (day.calorieGoalProvisional??diary.calorieGoalProvisional);
   if(day.targets.calories===diary.targets.calories && provisional===diary.calorieGoalProvisional)return diary;
   return {...diary,targets:day.targets,calorieGoalProvisional:provisional};
 });
 const subset=$derived(confirmed&&all.some(d=>closed(d,today))?all.filter(d=>closed(d,today)):all);
 const reported=$derived(diaryCarbs(subset));
 const days=$derived(subset.filter(d=>d.date!==omitted));
 const buckets=$derived(groupTrendDays(days,grouping));
 const metrics=$derived(visibleMetrics(all));
 const metric=$derived(metrics.find(option=>option.key===metricKey)??metrics.find(m=>m.key==='carbs')!);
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
 const week=$derived(periodIndex===0 && sourceDays && !diaryFailed
   ? weekSummary(subset,energy?.date===date?energy:null,today) : null);
 const subsetPoints=$derived(week?.points??dailyEnergy(subset,expenditure?.history??[],energy,{today,recordedOnly:true}));
 const energyPoints=$derived(subsetPoints.filter(p=>p.date!==omitted));
 const budget=$derived(summarizeEnergy(energyPoints,'budget'));
 const finalized=$derived(energyPoints.filter(p=>p.balance!==null));
 const finalIntake=$derived(finalized.reduce((sum,p)=>sum+p.intake!,0));
 const finalSpent=$derived(finalized.reduce((sum,p)=>sum+p.expenditure!,0));
 const todayPoint=$derived(energyPoints.find(p=>p.date===today));
 const todayConfirmed=$derived(days.some(d=>d.date===today&&d.complete));
 const goalParts=$derived(diary?.date===today&&diary.targets.calorieGoalMode==='garmin'?diary.goalParts:null);
 const adjustment=$derived(diary?.date===today?dailyAdjustment(diary):0);
 const groupedLabel=$derived(grouping==='day'?undefined:grouping==='week'?'Tjedni prosjeci':'Mjesečni prosjeci');

 onMount(()=>{
   let disposed=false;
   void import('../lib/charts').then(module=>{if(!disposed){charts=module;mounted=true}});
   const timer=window.setInterval(()=>{if(!document.hidden)checkWeight++},5*60*1000);
   return()=>{disposed=true;window.clearInterval(timer)};
 });
 onDestroy(()=>{if(host)charts?.disposeChartsInside(host)});

 $effect(()=>{
   const query=new URLSearchParams({start,end:date,summary:'true',trendDetails:'true'});
   const request=new AbortController();
   const requestRevision=revision;
   const range=query.toString();
   if(range!==loadedRange)sourceDays=null;
   loadedRange=range;
   diaryFailed=false;
   void nutritionApi<DiaryDay[]>('/analytics?'+query,'GET',undefined,request.signal).then(rows=>{
     if(!request.signal.aborted&&revision===requestRevision)sourceDays=rows;
   }).catch(()=>{if(!request.signal.aborted&&revision===requestRevision){diaryFailed=true;sourceDays=[]}});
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
   const query=new URLSearchParams({start,end:date,sumComponents:'true'});
   if(refresh!==lastExpenditureRefresh)query.set('force','true');
   lastExpenditureRefresh=refresh;
   void nutritionApi<TrendSource<NonNullable<Energy['history']>[number]>>('/trends/expenditure?'+query,'GET',undefined,request.signal)
     .then(result=>{if(!request.signal.aborted)expenditure=result})
     .catch(()=>{if(!request.signal.aborted)expenditure={status:'unavailable',history:[]}});
   return()=>request.abort();
 });
 $effect(()=>{
   if(!mounted||detail!=='mass'||!filteredWeight.length)return;
   const lastMeasurement=filteredWeight[filteredWeight.length-1].date;
   // The selected day stays unchanged; only the measured weight chart ends here.
   const weightRange={start:start===lastMeasurement?shift(start,-1):start,end:lastMeasurement};
   const weightGoal=!showSingleReference&&chartGoal&&chartGoal.startedOn<=lastMeasurement?{
     start:chartGoal.startedOn<start?start:chartGoal.startedOn,
     end:chartGoal.completedOn&&chartGoal.completedOn<lastMeasurement?chartGoal.completedOn:lastMeasurement,
     target:Number(chartGoal.targetKg),
     baseline:chartGoal.startedOn>=start?Number(chartGoal.startKg):undefined,
   }:undefined;
   charts?.renderNutritionSeries('nutrition-weight-chart',filteredWeight,[{key:'weightKg',label:'Tjelesna masa',color:'var(--ui-blue)'}],
     'kg','Vaganja','records',{allowSingle:true,weightRange,weightGoal});
 });
 $effect(()=>{
   if(!mounted)return;
   const points=buckets.map(bucket=>{
     const summary=nutrientSummary(bucket.days,metric.key,reported);
     const note=[summary.estimated?'Procjena':'',summary.partial?'Djelomičan unos':'',summary.reported?'Prema zapisima':''].filter(Boolean).join(' · ');
     return {date:bucket.date,end:bucket.end,
       fiberLabel:metric.key==='fiber'?fiberText(summary.value,summary.partial>0):undefined,
       intake:summary.value,target:summary.target,
       comparisonTarget:note?null:summary.target,intakeNote:note};
   });
   charts?.renderNutritionSeries('nutrition-macro-chart',points,[{key:'intake',label:metric.label,color:'var(--ui-blue)'},
     {key:'target',label:'Cilj',color:'var(--ui-violet)',dashed:true}],unitFor(metric.key),metric.label,'days',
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
   charts?.renderNutritionSeries('nutrition-energy-chart',energyChartPoints,[{key:'intake',label:'Unos',color:'var(--ui-blue)'},
     {key:'expenditure',label:'Garmin ukupno',color:'var(--ui-violet)',dashed:dailyColumns},
     ...(dailyColumns?[{key:'goal',label:'Cilj',color:'#f4c66b',referenceOnly:true}]:[])],'kcal','Unos i potrošnja','days',
     {...chartOptions,...(dailyColumns?{allowSingle:true,extraColumns:[
       {label:'Bilanca',value:point=>typeof point.delta==='number'?display(point.delta,true)+' kcal':'—'},
       {label:'Dnevnik',value:point=>String(point.state)},
     ],intakeStack:{
       intakeKey:'intake',targetKey:'comparableExpenditure',aboveColor:'var(--ui-rose)',aboveLabel:'Iznad potrošnje',
     }}:{})});
 });
 let detail=$state(''),selected=$state(''),fromSwap=$state(false);
 const stats=$derived(energyStats(energyPoints));
 const goalPoints=$derived(energyPoints.filter(d=>d.intake!==null&&d.goal!==null&&d.goal>0));
 const avgGoal=$derived(goalPoints.length?goalPoints.reduce((a,d)=>a+d.goal!,0)/goalPoints.length:null);
 const count=$derived(all.filter(d=>closed(d,today)).length);
 const focus=$derived(days.find(d=>d.date===selected)??(confirmed||omitted===date?days.at(-1):days.find(d=>d.date===date)));
 const selectedDay=$derived(focus?.date??date);
 const daily=$derived.by(():Energy|null=>{
   if(energy?.date===selectedDay)return energy;
   const source=periodIndex===0?energy?.history:expenditure?.history;
   const row=source?.find(r=>r.date===selectedDay);
   if(!row&&!source)return null;
   return {date:selectedDay,status:row?.totalCalories==null?'unavailable':'available',source:'Garmin',fetchedAt:null,
     totalCalories:row?.totalCalories??null,activeCalories:row?.activeCalories??null,restingCalories:row?.restingCalories??null,
     localEstimate:null,provisional:selectedDay===today||!!row?.provisional};
 });
 const dailyEstimate=$derived(selectedDay===today?fullDayEstimate(daily):null);
 const shortFormat=new Intl.DateTimeFormat('hr-HR',{day:'numeric',month:'short',timeZone:'UTC'});
 const short=(d:string)=>shortFormat.format(new Date(d+'T12:00Z'));
 const rollTo=$derived([0,1,2,3,4].find(i=>historyThroughDate.filter(d=>d.date>=rangeStart(date,i)).length>=2));
 function setFilter(v:boolean){confirmed=v;omitted=null;selected=''}
 function toggle(id:string){detail=detail===id?'':id}
 function resetAndOpenDailyEnergy(){
   setFilter(false);detail='daily';
   void tick().then(()=>{
     if(host?.isConnected&&location.hash==='#nutrition-energy-detail')jumpTo('#nutrition-energy-detail');
   });
 }
 function step(i:number){if(focus)selected=days[days.indexOf(focus)+i]?.date??selected}
 function jumpTo(selector:string){
   const el=host.querySelector<HTMLElement>(selector);
   el?.focus({preventScroll:true});el?.scrollIntoView({block:'start'});
 }
 async function viewDiary(day:string){selected=day;fromSwap=true;await tick();jumpTo('.day')}
 const span=$derived(1+Math.round((Date.parse(date)-Date.parse(start))/86400000));
 const oldEnd=$derived(shift(start,-1));
 const oldStart=$derived(shift(start,-span));
 function paired(points:ReturnType<typeof dailyEnergy>){
   const x=energyStats(points.filter(p=>p.balance!==null));
   return [x.intake,x.spent,x.count?x.cumulative!/x.count:null,x.count] as const;
 }
 const present=$derived(paired(energyPoints));
 let prior=$state<ReturnType<typeof paired>|null>(null),priorFailed=$state(false);
 const formatDiff=(n:number|null)=>n==null?'—':(Math.round(n)>0?'+':'')+fmt(n);
 $effect(()=>{
   if(detail!=='compare')return;
   void revision;
   prior=null;priorFailed=false;
   const request=new AbortController();
   const query=new URLSearchParams({start:oldStart,end:oldEnd});
   const asOf=today;
   void Promise.all([
     nutritionApi<DiaryDay[]>('/analytics?'+query+'&summary=true&trendDetails=true','GET',undefined,request.signal),
     nutritionApi<TrendSource<NonNullable<Energy['history']>[number]>>('/trends/expenditure?'+query+'&sumComponents=true','GET',undefined,request.signal)
   ]).then(([rows,history])=>{
     if(!request.signal.aborted)prior=paired(dailyEnergy(rows,history.history,null,{today:asOf,recordedOnly:true}));
   }).catch(()=>{if(!request.signal.aborted)priorFailed=true});
   return ()=>request.abort();
 });
</script>
{#snippet arrow(dir:string)}
 <svg class={'chev '+dir} width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>
{/snippet}
{#snippet icon(what:string)}
 <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
 {#if what==='fire'}<path d="M12 22c4 0 7.5-2.9 7.5-7.5C19.5 9 15 4 11 2c1.3 5.2-3 6.8-3.1 10-1.6-.9-2.2-2-2.3-3.4C2 14 4 22 12 22Z"/><path d="M12 22a3.3 3.3 0 0 1-3.2-3.3c0-1.6 1.3-3.2 3.7-5.3.4 2.4 2.6 3.2 2.6 5.3A3.3 3.3 0 0 1 12 22Z"/>
 {:else if what==='mass'}<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M7 8q5-4 10 0l-2 4H9Z M12 12l1-3"/>
 {:else if what==='calendar'}<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v7m10-4v7M3 10h18"/>
 {:else}<path d="M3 7h17l-4-4M21 17H4l4 4"/>{/if}
 </svg>
{/snippet}

<div class="trends" bind:this={host}>
 <div class="pagebar">
  <button class="shortcut" onclick={showIntelligence}>Planer obroka {@render arrow('down')}</button>
  <div class="datepick">
   <button onclick={()=>onDate(shift(date,-1))} aria-label="Prethodni datum">{@render arrow('left')}</button>
   <label>{@render icon('calendar')}{date===today?'Danas · ':''}{formatDate(date)}<input type="date" max={today} aria-label="Završni datum" value={date} onchange={e=>{const d=e.currentTarget.value;if(d&&d<=today)onDate(d);else e.currentTarget.value=date}}/></label>
   <button onclick={()=>onDate(shift(date,1))} aria-label="Sljedeći datum" disabled={date>=today}>{@render arrow('right')}</button>
  </div>
 </div>
 <NutritionPatterns bind:this={patterns} {date} {revision} {sourceRefresh}
  subtype={context?.subtype} treadmill={context?.treadmill??false} metric={context?.metric}/>
 <article class="panel composition" aria-labelledby="tit">
   <div class="line title"><h3 id="tit">Energija i sastav prehrane</h3>
   <div class="segments filter" role="group" aria-label="Obuhvat">
    <button disabled={!count} aria-pressed={confirmed&&!!count} onclick={()=>setFilter(true)}>Potvrđeni do jučer · {count}</button>
    <button aria-pressed={!confirmed||!count} onclick={()=>setFilter(false)}>Svi dani · {all.length}</button>
   </div></div>
   <div class="line mainrange">
    <div class="periods segments" role="group" aria-label="Razdoblje trendova">
     {#each periods as option,index (option.label)}
       <button aria-pressed={periodIndex===index} onclick={()=>periodIndex=index}>{option.label.split(' ')[0]} <span>{option.label.split(' ')[1]}</span></button>
     {/each}
    </div>
    <span class="dates" aria-live="polite">{short(start)} – {formatDate(date)}</span>
   </div>
   {#if diaryFailed}<p class="error" role="alert">Dnevni zbrojevi trenutačno nisu dostupni.</p>
   {:else if sourceDays===null}<p class="quiet" role="status">Učitavam dnevne zbrojeve…</p>
   {:else if !all.length}<p class="quiet">Nema zapisa za ovo razdoblje.</p>
   {:else}
   {#if todayPoint}
    {@const gap=todayPoint.intake!==null&&todayPoint.goal!==null&&todayPoint.goal>0?todayPoint.intake-todayPoint.goal:null}
    <section class="today-goal" aria-label="Današnji unos i cilj">
     <div class="line"><h4>Danas · {short(today)}</h4><span>{todayConfirmed?'Dnevnik potvrđen':'Dnevnik otvoren'}</span></div>
     {#if gap!==null}
      <strong>{gap===0?'Na dnevnom cilju':display(Math.abs(gap))+' kcal '+(gap<0?'ispod':'iznad')+' cilja'}</strong>
      <p>Uneseno {fmt(todayPoint.intake)} kcal · cilj {fmt(todayPoint.goal)} kcal</p>
      {#if goalParts && Number.isFinite(goalParts.restingCalories) && Number.isFinite(goalParts.activeCalories) && goalParts.restingCalories+goalParts.activeCalories+adjustment===todayPoint.goal}
       <p class="quiet">Cilj za danas · {fmt(goalParts.restingCalories)} kcal mirovanja + {fmt(goalParts.activeCalories)} aktivnih kcal{#if adjustment} {adjustment<0?'−':'+'} {fmt(Math.abs(adjustment))} kcal prema postavkama{/if}</p>
      {/if}
     {:else}
      <p>{todayPoint.intake===null?'Današnji unos kalorija nije poznat.':'Današnji kalorijski cilj nije dostupan.'}</p>
     {/if}
     <p class="quiet">{todayPoint.expenditure===null?'Garminova potrošnja još nije dostupna.':'Garmin dosad · '+fmt(todayPoint.expenditure)+' kcal. Potrošnja još nije konačna.'}</p>
    </section>
   {/if}
   <WeeklyEnergyTrend week={stats} {today} {avgGoal} goalDays={goalPoints.length}/>
   <div class="energy-results">
     <div role="group" aria-labelledby="intake-goal-title">
       <h5 id="intake-goal-title">Unos prema osobnom cilju</h5>
       <strong>{dailyGap(budget.average,'budget')}</strong>
       <p class="quiet">Potvrđeni dnevnici · {budget.available} / {days.length} dana{todayPoint&&todayPoint.budget!==null?' · uključujući danas':''}</p>
     </div>
     <div role="group" aria-labelledby="intake-expenditure-title">
       <h5 id="intake-expenditure-title">Unos prema Garminovoj potrošnji</h5>
       {#if stats.cumulative!==null}
        <strong>{dailyGap(stats.cumulative/stats.count,'balance')}</strong>
        <p class="quiet">Završeni dani s potvrđenim unosom i potrošnjom · {stats.count} / {days.length} dana</p>
        <details class="balance-math">
         <summary>Kako je dobiven prosjek?</summary>
         <p>Ukupno za {stats.count} {stats.count===1?'dan':'dana'}</p>
         <p>Uneseno {display(finalIntake)} kcal − potrošeno {display(finalSpent)} kcal</p>
         <p>Razlika <b>{display(stats.cumulative,true)} kcal</b> ÷ {stats.count} ≈ {display(stats.cumulative/stats.count,true)} kcal dnevno</p>
        </details>
       {:else}
        <p>Nema završenih dana s potvrđenim unosom i poznatom potrošnjom.</p>
       {/if}
     </div>
   </div>
   <div class="line kpi-foot">
    <button class="stat-note" aria-expanded={detail==='basis'} onclick={()=>toggle('basis')}>Kako se računa? <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="10" cy="10" r="8"/><path d="M10 9v7M10 6v.2"/></svg></button>
    <button class="text-btn" aria-expanded={detail==='compare'} onclick={()=>toggle('compare')}>{@render icon('compare')}Usporedi razdoblja {@render arrow(detail==='compare'?'up':'down')}</button>
   </div>
   {#if detail==='basis'}
    <div class="reveal compare">
     <h3>Kako se računa sažetak?</h3>
     <p>Dnevni prosjeci uključuju dostupne vrijednosti u odabiru. Osobni cilj je prosjek ciljeva koji su vrijedili na dane s evidentiranim unosom.</p>
     <p>Za usporedbu s ciljem svaki dan oduzimamo tadašnji cilj od unosa. Kod Garminova cilja baza je mirovanje za cijeli prethodni dan. Dodajemo aktivne kalorije tog dana. Usporedba za 7 dana odgovara sažetku pri zaključivanju za isti datum uz odabir „Svi dani” bez izostavljanja dana.</p>
     <p>Garmin bilježi potrošnju do kraja dana. Prosjek obuhvaća završene dane s poznatim unosom i potrošnjom.</p>
    </div>
   {/if}
   {#if detail==='compare'}
   <div class="reveal compare">
     <h3>Usporedba dnevnih prosjeka</h3>
     <p class="quiet">Samo završeni dani s potvrđenim unosom i potrošnjom. Oba razdoblja imaju po {span} dana.{omitted?' Odabrani dan privremeno je izuzet.':''}</p>
     <div class="compare-dates"><span>Prije · {formatDate(oldStart)} – {formatDate(oldEnd)}</span><span>Odabir · {formatDate(start)} – {formatDate(date)}</span></div>
     {#if priorFailed}<p role="alert">Usporedba nije dostupna.</p>
     {:else if !prior}<p role="status">Učitavam prethodno razdoblje…</p>
     {:else}
     <div class="matrix">
       <div><small>kcal/dan</small><span>Prije</span><b>Odabir</b><small>Razlika</small></div>
       {#each ['Unos','Potrošnja','Bilanca'] as name,i}
       <div><span>{name}</span><span>{i===2?formatDiff(prior[i]):fmt(prior[i])}</span><b>{i===2?formatDiff(present[i]):fmt(present[i])}</b><b>{formatDiff(prior[i]!=null&&present[i]!=null?present[i]!-prior[i]!:null)}</b></div>
       {/each}
       <div><small>Dana</small><span>{prior[3]}</span><span>{present[3]}</span><small></small></div>
     </div>
     {/if}
   </div>
   {/if}
   {/if}
   <div class="contexts">
    <button class="context" id="nutrition-energy-detail" aria-expanded={detail==='daily'} onclick={()=>toggle('daily')}>
     <span class="ico">{@render icon('fire')}</span>
     <span class="context-text"><b>Dnevna potrošnja</b><small>{dailyEstimate?'Danas · procjena za cijeli dan':selectedDay===today?'Danas · dosad':short(selectedDay)+(daily?.totalCalories==null?'':' · cijeli dan')}</small></span>
     <span class="context-n">{dailyEstimate?'≈ ':''}{fmt(dailyEstimate?.total??daily?.totalCalories)} <small>kcal</small></span>{@render arrow(detail==='daily'?'up':'down')}
    </button>
   {#if detail==='daily'}
    <div class="reveal">
     <div class="line">
      <h3>{selectedDay===today?'Danas · ':''}{formatDate(selectedDay)}</h3>
      <div class="datepick">
        <button aria-label="Prethodni dan potrošnje" disabled={!focus||focus===days[0]} onclick={()=>step(-1)}>{@render arrow('left')}</button>
        <button disabled={selectedDay===today} onclick={()=>{onDate(today);setFilter(false)}}>Danas</button>
        <button aria-label="Sljedeći dan potrošnje" disabled={focus===days.at(-1)} onclick={()=>step(1)}>{@render arrow('right')}</button>
      </div>
     </div>
     <TrendEnergy date={selectedDay} energy={daily} estimate={dailyEstimate} diary={selectedDay===date?diary:focus??null}/>
     <button class="text-btn" disabled={!focus} onclick={()=>jumpTo('.day')}>Prikaži obroke tog dana {@render arrow('down')}</button>
    </div>
   {/if}
    <button class="context" aria-expanded={detail==='mass'} onclick={()=>toggle('mass')}>
     <span class="ico">{@render icon('mass')}</span>
     <span class="context-text"><b>Tjelesna masa</b><small>{latest?short(latest.date):weight?"Bez mjerenja":"Učitavam…"}{showSingleReference?' · izvan razdoblja':change!==null?' · '+(change>0?'+':'')+fmt(change,1)+' kg':latest?' · jedno vaganje':''}</small></span>
     <span class="context-n">{fmt(latest?.weightKg,1)} <small>kg</small></span>{@render arrow(detail==='mass'?'up':'down')}
    </button>
   <div hidden={detail!=='mass'} class="reveal weight">
    <div class="line"><h3>Vaganja · {period.label}</h3>{#if latest}<span class="quiet">{latest.source==='manual'?'Ručni unos':latest.source?.startsWith('legacy:')?'Spremljeno mjerenje':'Garmin'} · <time datetime={latest.date}>{formatDate(latest.date)}</time></span>{/if}</div>
    {#if !weight}<p role="status">Učitavam Garminova vaganja…</p>
    {:else if !latest}<p>{weight.status==='available'?'Nema spremljenih vaganja do odabranog datuma.':'Garminova vaganja trenutačno nisu dostupna.'}</p>
    {:else if weight.historyAvailable===false}<p><b>{fmt(latest.weightKg,1)} kg</b> · Povijest za odabrano razdoblje trenutačno nije dostupna.</p>
    {:else if showSingleReference}
     <p>Nema vaganja u odabranom razdoblju. Posljednja izmjerena masa iznosila je <b>{fmt(latest?.weightKg,1)} kg</b>.</p>
     {#if rollTo!=null}<button class="text-btn" onclick={()=>periodIndex=rollTo!}>Prikaži razdoblje s vaganjima · {periods[rollTo].label} {@render arrow('right')}</button>{/if}
    {:else}
     <div class="mass-grid">
      <span>Prvo vaganje<b>{fmt(filteredWeight[0].weightKg,1)} kg</b></span>
      <span>Posljednje<b>{fmt(latest?.weightKg,1)} kg</b></span>
      <span>Promjena<b>{change==null?'—':(change>0?'+':'')+fmt(change,1)+' kg'}</b></span>
     </div>
     <small>Broj mjerenja · {filteredWeight.length}{change==null?' · Za trend su potrebna barem dva vaganja.':''}</small>
    {/if}
    <div hidden={!filteredWeight.length}><div id="nutrition-weight-chart"></div></div>
    <WeightGoals bind:goals refresh={goalRefresh}/>

   </div>
   </div>
   {#if days.length}
   <TrendComparison {all} {days} {subset} {subsetPoints} {reported} {today} points={energyPoints}
     bind:metricKey bind:confirmed bind:omitted bind:selected backToPattern={fromSwap?()=>jumpTo('#zamjena'):null}/>
   {/if}
   <header class="chart-heading"><h3>{metric.label} · {period.label}</h3><span>{groupedLabel??'Po danima'} · {unitFor(metric.key)}</span></header>
   <div id="nutrition-macro-chart"></div>
   <header class="chart-heading"><h3>Unos i potrošnja · {period.label}</h3><span>{groupedLabel??'Po danima'} · kcal</span></header>
   {#if periodIndex!==0&&expenditure===null}<p class="quiet" role="status">Učitavam Garminovu potrošnju…</p>
   {:else if expenditure?.status==='unavailable'}<p class="quiet">Garminova potrošnja trenutačno nije dostupna.</p>
   {:else if expenditure?.status==='partial'}<p class="quiet">Garminova potrošnja dostupna je za dio razdoblja.</p>{/if}
   <div class:weekly={periodIndex===0}><div id="nutrition-energy-chart"></div></div>
   <section id="zamjena">
    <details class="intelligence" id="nutrition-intelligence" bind:open={intelligenceOpen}>
     <summary>Planer obroka <small>Nutrition Intelligence · recepti i zamjene</small></summary>
     {#if intelligenceOpen}
      {#if diary?.date===date}
       {#await import('./planner/Planner.svelte')}
        <p>Učitavam planer…</p>
       {:then planner}
        {#key date}<planner.default diary={plannerDiary!} {today} {shelf} {meals} {onLog} {onFind} {onDate} viewDay={(d)=>viewDiary(d)} inPeriod={(d)=>days.some(x=>x.date===d)} {revision} {sourceRefresh}/>{/key}
       {:catch}<p>Planer nije dostupan. Ponovno učitaj stranicu.</p>{/await}
      {:else}<p class="quiet">Čekam dnevnik za {formatDate(date)}.</p>{/if}
     {/if}
    </details>
   </section>
 </article>
</div>

<style>
.intelligence{margin-top:16px;min-width:0}
.intelligence summary{font-weight:650;cursor:pointer;padding:10px 0;min-height:var(--nutrition-touch,44px)}
.intelligence summary small{color:var(--muted);font-weight:400;margin-left:6px}
.pagebar{flex-wrap:wrap}

button{min-height:var(--nutrition-touch,44px);min-width:0;border:1px solid transparent;cursor:pointer;border-radius:var(--nutrition-radius-control,10px);font:inherit;color:inherit;background:transparent}
.line,.pagebar,.datepick,.datepick label,.text-btn,.chart-heading{display:flex;align-items:center;justify-content:space-between;gap:.45rem .8rem;flex-wrap:wrap}
.pagebar{margin-bottom:13px;font-size:.85rem}
.datepick{gap:1px;flex-wrap:nowrap}
.datepick label,.datepick button{display:inline-flex;align-items:center;justify-content:center;position:relative;font-size:.83rem;border:1px solid transparent;gap:var(--nutrition-space-2,8px);font-weight:540}
.datepick button{min-width:var(--nutrition-touch,44px);padding:0 6px;color:var(--cyan)}
.datepick label{padding:0 5px}
.datepick label svg{width:17px;color:var(--cyan)}
.datepick input{position:absolute;inset:0;opacity:0;width:100%;height:100%;cursor:pointer}
.datepick input::-webkit-calendar-picker-indicator{position:absolute;inset:0;width:100%;height:100%;margin:0;cursor:pointer}
.chev{flex-shrink:0;color:var(--cyan)}.chev.down{transform:rotate(90deg)}.chev.left{transform:rotate(180deg)}.chev.up{transform:rotate(-90deg)}
.segments{display:flex;background:var(--bg);border-radius:var(--studio-ui-radius-card);gap:2px;padding:3px}
.segments button{font-weight:560;font-size:.84rem;border-color:transparent;color:var(--muted);padding:4px 11px}
.segments button[aria-pressed=true]{color:var(--cyan);background:var(--ui-raised);border-color:var(--ui-edge)}
.segments.periods button[aria-pressed=true]{box-shadow:inset 0 -2px var(--cyan)}
.mainrange{margin:14px 0 17px;border-bottom:1px solid var(--line);padding-bottom:16px}
.periods{flex:1}
.periods button{flex:1;white-space:nowrap;padding:4px 5px}
.dates{margin-left:auto}
.kpi-foot{font-size:.82rem;color:var(--muted);margin:3px 0 7px;gap:0 .5rem}
button.text-btn{color:var(--cyan);border-color:transparent;gap:6px;padding:3px 0;font-weight:570;font-size:.82rem}
button.text-btn:hover{border-color:transparent;text-decoration:underline;background:transparent}
.text-btn svg{width:16px}
.contexts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}
.context{display:grid;grid-template-columns:auto minmax(0,1fr) auto auto;gap:var(--nutrition-space-3,12px);text-align:left;align-items:center;background:var(--ui-panel);min-height:70px;padding:10px 12px}
.context[aria-expanded=true]{border-color:var(--ui-soft);background:var(--ui-raised)}
.context b,.context small{display:block}
.context .ico{display:grid;place-items:center;color:var(--cyan)}
.context:nth-of-type(2) .ico{color:var(--mint)}
.context-text b{font-size:.9rem;font-weight:600}
.context-text small{margin-top:2px;font-size:var(--studio-label)}
.context-n{font-size:1.13rem;line-height:1.28;white-space:nowrap;letter-spacing:-.02em;font-weight:655;text-align:right}
.context-n small{display:inline;font-size:var(--studio-label);letter-spacing:0}
.reveal{border-radius:var(--nutrition-radius-card,14px);background:var(--ui-inset);margin-top:8px;padding:clamp(12px,2cqi,19px);font-size:.9rem}
.compare{margin:0 0 10px}
.mass-grid{display:grid;grid-template-columns:repeat(3,1fr);margin:14px 0 3px;gap:4px}
.mass-grid span{color:var(--muted);font-size:.8rem}
.mass-grid b{display:block;font-size:var(--studio-lead);color:var(--text)}
.matrix>div{display:grid;grid-template-columns:1.1fr 1.4fr 1.4fr .88fr;gap:5px;text-align:right;padding:.55rem 0;align-items:center;border-bottom:1px solid var(--line);font-size:.89rem}
.matrix>div>*:first-child{text-align:left}
.matrix>div:first-child,.matrix>div:last-child{font-size:var(--studio-label);color:var(--muted)}
.matrix>div:last-child{border:0}
.matrix>div b:last-child{color:var(--cyan)}
.chart-heading{padding-top:1rem;border-top:1px solid var(--line);margin:1rem 0 .85rem}
.chart-heading h3{font-size:1.13rem}
.chart-heading span{font-size:.83rem;color:var(--muted)}
.energy-results{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--nutrition-space-3,12px);margin:12px 0}
.energy-results>div{padding-left:12px;border-left:3px solid var(--cyan)}
.energy-results>div+div{border-color:var(--mint)}
.energy-results h5{font-size:.89rem;color:var(--muted);margin:0 0 3px}
.today-goal{font-variant-numeric:tabular-nums;padding-bottom:12px;border-bottom:1px solid var(--line);margin-bottom:14px}
.today-goal h4{margin:0;font-size:var(--studio-control)}
.today-goal span,.today-goal p,.balance-math summary{font-size:var(--nutrition-text-detail,var(--text-detail))}
.today-goal span,.balance-math summary{color:var(--cyan)}
.today-goal strong{display:block;font-size:1.28rem;margin-top:6px}
.today-goal p{margin:3px 0 0}
.balance-math summary{cursor:pointer;min-height:var(--nutrition-touch,44px);padding:10px 0}
.energy-results strong{font-size:var(--studio-control)}
.energy-results p{font-size:var(--text-caption);margin:2px 0 0}
.energy-results>div{overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
@container(max-width:50rem){
 .mainrange{gap:6px}.dates{font-size:.79rem}
 .periods button{font-size:.8rem}
 .context{gap:var(--nutrition-space-2,8px);padding:10px}
}
@container(max-width:46rem){
 .mainrange{display:grid;grid-template-columns:1fr}.dates{margin:0 auto}
 .contexts{grid-template-columns:1fr;gap:6px}
 .context{padding:8px 12px;min-height:62px;gap:var(--nutrition-space-3,12px)}
 .title{gap:var(--nutrition-space-3,12px)}
 .segments.filter{width:100%}.filter button{flex:1}
}
@container(max-width:38rem){
 .pagebar{margin-bottom:7px;gap:0;font-size:.79rem}
 .pagebar label{font-size:var(--studio-label)}
 .mainrange{margin:8px 0 12px;padding-bottom:9px}
 .composition{border-radius:var(--nutrition-radius-card,14px)}
 .periods button{white-space:normal;line-height:1.2;padding:3px 1px}
 .periods button span{display:block;font-size:var(--studio-label)}
 .segments.filter button{padding:4px 2px;font-size:.81rem}
 .energy-results{grid-template-columns:1fr}
 .context-n{font-size:var(--studio-control)}
 .context-text small{font-size:var(--studio-label)}
 .context-text b{font-size:.85rem}
 .context{gap:7px;padding:8px 9px}
 .context svg{width:18px}
 .context .chev{width:14px}
 .kpi-foot,.kpi-foot .text-btn{font-size:var(--studio-label)}
 .kpi-foot{margin:5px 0 8px;gap:0}
 .matrix>div{font-size:var(--studio-label)}.matrix>div:first-child,.matrix>div:last-child,.matrix small{font-size:var(--studio-label)}
 .title h3{font-size:1.13rem}
 .matrix>div{grid-template-columns:1.15fr 1fr 1fr .95fr}
 .matrix>div:first-child>*{max-width:68px;justify-self:end}
 .matrix>div:first-child>*:first-child{justify-self:start}
 .chart-heading h3{font-size:var(--studio-control)}
 .reveal h3{font-size:.95rem}
}
@container(max-width:28rem){
 .kpi-foot .text-btn svg:first-child{display:none}
 .kpi-foot .text-btn{margin-left:auto}
 .context-n small{display:block}
 .mass-grid b{font-size:.93rem}
 .matrix>div{gap:3px;overflow-wrap:anywhere}
}
@container(max-width:22rem){
 .kpi-foot{margin:10px 0 2px}.kpi-foot .text-btn{margin:0 auto}
 .context .ico{display:none}.context{grid-template-columns:1fr auto auto}
 .context-text small{font-size:var(--studio-label)}
 .reveal{padding:9px}
 .datepick{gap:0}
 .matrix>div{font-size:var(--studio-label)}
 .title h3{font-size:var(--studio-control)}
 .dates{font-size:var(--studio-label)}
}
.trends{container-type:inline-size;font-variant-numeric:tabular-nums;min-width:0;--violet:var(--ui-violet);--mint:var(--ui-green)}
.composition{display:block;min-width:0}
.title h3{margin:0;font-size:clamp(var(--studio-lead),3cqi,var(--studio-section))}
.trends button:disabled{opacity:.5;cursor:default}
.trends button:focus-visible,.datepick label:focus-within{outline:2px solid var(--cyan);outline-offset:2px}
.shortcut,.stat-note{display:inline-flex;align-items:center;gap:6px;color:var(--cyan);padding:2px}
.stat-note{color:var(--muted)}
.contexts .reveal{margin:0;grid-column:1/-1;min-width:0}
.context[aria-expanded=true]{grid-row:1}
.contexts .context{grid-row:1}
.contexts .reveal :global(.daily-energy){background:transparent;padding:0;border:none}
.contexts .reveal :global(.daily-energy .readings b),.contexts .reveal :global(.daily-energy .readings strong){font-size:var(--studio-section)}
.contexts .reveal :global(.daily-energy .forecast){padding:.75rem}
.compare p,.weight p{margin:8px 0}
.mainrange .dates,.weight small,.chart-heading span{font-size:var(--text-caption);color:var(--muted)}
.periods{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));flex:1}
.context{width:100%}

@container(max-width:46rem){.contexts .context{grid-row:auto}}
@container(max-width:28rem){.pagebar{justify-content:center}.pagebar .datepick{width:100%;justify-content:space-between}.shortcut{order:2}.segments button{overflow-wrap:anywhere}}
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
</style>
