<script module lang="ts">
 export type CalendarPreference={mode:'garmin'|'budget';budget:number|null};
</script>

<script lang="ts">
 import {tick} from 'svelte';
 import {icon} from '../training/ui.js';
 import {fmt,nutritionApi,type Energy} from '../lib/nutritionApi';
 import {shift} from '../lib/analyticsApi';
 import {dailyEnergy,energyGoalSegments,type TrendDay} from '../lib/nutritionTrends';

 let {date,today,onselect,preference}:{
   date:string;today:string;onselect:(day:string)=>void;preference:CalendarPreference;
 }=$props();
 const monthFormatter=new Intl.DateTimeFormat('hr-HR',{month:'long',year:'numeric',timeZone:'UTC'});
 const dayFormatter=new Intl.DateTimeFormat('hr-HR',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
 const weekdays=['Pon','Uto','Sri','Čet','Pet','Sub','Ned'];
 const dateFormatter=new Intl.DateTimeFormat('hr-HR',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
 const dayLabel=(day:string)=>dayFormatter.format(new Date(day+'T12:00:00Z'));

 let dialog:HTMLDialogElement;
 let trigger:HTMLButtonElement;
 let open=$state(false), month=$state(''), todayDate=$state('');
 const mode=$derived(preference.mode);
 const budget=$derived(preference.budget);
 let days=$state<TrendDay[]|null>(null), history=$state<NonNullable<Energy['history']>|null>(null);
 let diaryError=$state(false), garminError=$state(false);
 const unknownDiary=$derived(days===null?(diaryError?'Unosi za ovaj dan trenutačno nisu dostupni.':'Učitavam unose za ovaj dan.') : null);
 const monthStart=$derived(month?month+'-01':'');
 const maxDay='9999-12-31';
 const previousDay=$derived(shift(date,-1));
 const followingDay=$derived(date<maxDay?shift(date,1):date);
 const next=$derived(month&&month<'9999-12' ? monthShift(month,1):'');
 const monthEnd=$derived(next?shift(next+'-01',-1):month==='9999-12'?maxDay:'');
 const firstOffset=$derived(monthStart?(new Date(monthStart+'T12:00:00Z').getUTCDay()+6)%7:0);
 const calendarDays=$derived(monthEnd?Array.from({length:Number(monthEnd.slice(-2))},(_,index)=>shift(monthStart,index)):[]);
 const energyPoints=$derived(new Map(dailyEnergy(days??[],history??[],null,{recordedOnly:true}).map(point=>[point.date,point])));
 const diaries=$derived(new Map((days??[]).map(day=>[day.date,day])));
 const weeks=$derived.by(()=>{
   const cells=[...Array<null>(firstOffset).fill(null),...calendarDays];
   return Array.from({length:Math.ceil(cells.length/7)},(_,index)=>{
     const week=cells.slice(index*7,index*7+7);
     const dates=week.flatMap(day=>day===null?[]:[day]);
     const comparable=dates.flatMap(day=>{
       const difference=values(day).difference;
       return difference===null?[]:[difference];
     });
     const total=comparable.length?Math.round(comparable.reduce((sum,value)=>sum+value,0)):null;
     const number=weekNumber(shift(monthStart,index*7-firstOffset));
     return {week,number,total,compared:comparable.length,days:dates.filter(day=>day<=todayDate).length};
   });
 });

 function weekNumber(monday:string){
   const thursday=new Date(shift(monday,3)+'T12:00:00Z');
   const start=Date.UTC(thursday.getUTCFullYear(),0,1,12);
   return Math.floor((thursday.valueOf()-start)/604800000)+1;
 }

 function monthShift(value:string,offset:number){
   const initial=new Date(value+'-01T12:00:00Z');
   initial.setUTCMonth(initial.getUTCMonth()+offset);
   return initial.toISOString().slice(0,7);
 }

 $effect(()=>{
   if(!open||!monthStart||!monthEnd)return;
   const request=new AbortController();
   const query=new URLSearchParams({start:monthStart,end:monthEnd,summary:'true'});
   days=null;
   diaryError=false;
   void nutritionApi<TrendDay[]>('/analytics?'+query,'GET',undefined,request.signal)
     .then(result=>{if(!request.signal.aborted)days=result})
     .catch(()=>{if(!request.signal.aborted)diaryError=true});
   return()=>request.abort();
 });

 $effect(()=>{
   if(!open||mode!=='garmin'||!monthStart||!monthEnd)return;
   const request=new AbortController();
   const query=new URLSearchParams({start:monthStart,end:monthEnd});
   history=null;
   garminError=false;
   void nutritionApi<{status:string;history:NonNullable<Energy['history']>}>('/trends/expenditure?'+query,'GET',undefined,request.signal)
     .then(result=>{if(!request.signal.aborted){history=result.history;garminError=result.status==='unavailable'}})
     .catch(()=>{if(!request.signal.aborted){history=[];garminError=true}});
   return()=>request.abort();
 });

 async function show(){
   todayDate=today;
   month=date.slice(0,7);
   open=true;
   await tick();
   if(!dialog.open){trigger.focus({preventScroll:true});dialog.showModal()}
 }
 function close(){
   open=false;
   dialog.close();
 }
 function choose(day:string){
   close();
   if(date!==day)onselect(day);
 }
 function values(day:string){
   const point=energyPoints.get(day);
   const diary=diaries.get(day);
   const intake=point?.intake??null;
   const reference=mode==='garmin'?point?.expenditure??null:budget;
   const difference=intake===null||reference===null?null:intake-reference;
   const compared=Boolean(diary?.complete&&reference!==null&&reference>0&&difference!==null&&
     (mode==='budget'||point?.balance!=null));
   const ratio=intake===null||reference===null||reference<=0?null:intake/reference;
   const status=!compared||difference===null?'neutral':Math.abs(difference)<0.05?'equal':difference<0?'under':'above';
   const label=status==='neutral'
      ? intake===null?'Nema unosa':!diary?.complete?'Dnevnik nije potvrđen':mode==='garmin'?'Bilanca nije dostupna':'Budžet nije postavljen'
      : status==='equal'?mode==='garmin'?'Približna ravnoteža':'Na budžetu'
      : mode==='garmin'?status==='under'?'Procijenjeni deficit':'Procijenjeni suficit':status==='under'?'Ispod budžeta':'Iznad budžeta';
   const showRatio=ratio!==null&&(mode==='budget'||compared);
   const segments=energyGoalSegments(showRatio?ratio:null);
   const excess=showRatio&&ratio!==null&&ratio>1?(ratio-1)*100:null;
   return {intake,label,status,difference:day<=todayDate&&compared?difference:null,segments,excess,
     percent:showRatio&&ratio!==null?fmt(ratio*100)+' %':''};
 }
</script>

<div class="date-navigation" role="group" aria-label="Datum dnevnika">
  <button type="button" class="btn day-arrow" aria-label="Prethodni dan"
    disabled={date<='1900-01-01'} onclick={()=>onselect(previousDay)}>{@html icon('left')}</button>
  <button type="button" class="btn date-trigger" aria-haspopup="dialog" aria-label={'Otvori kalendar · '+dayLabel(date)}
    bind:this={trigger} onclick={show}>
    <span class="calendar-icon" aria-hidden="true"></span>
    <time datetime={date} aria-live="polite">{date===today?'Danas, ':''}{dateFormatter.format(new Date(date+'T12:00:00Z'))}</time>
  </button>
  <button type="button" class="btn day-arrow" aria-label="Sljedeći dan"
    disabled={date>=maxDay} onclick={()=>onselect(followingDay)}>{@html icon('right')}</button>
</div>

<!-- A queued close from the previous opening must not empty a reopened calendar. -->
<dialog class="panel nutrition-dialog calorie-calendar" bind:this={dialog} onclose={()=>{if(!dialog.open)open=false}} aria-labelledby="calorie-calendar-title">
 {#if open}
  <header class="meal-dialog-header">
    <h3 id="calorie-calendar-title">Kalendar kalorija</h3>
    <button class="btn" type="button" onclick={close}>Zatvori</button>
  </header>
  <div class="month-nav">
    <button class="btn" type="button" aria-label="Prethodni mjesec" disabled={month<='1900-01'} onclick={()=>month=monthShift(month,-1)}>{@html icon('left')}</button>
    <strong aria-live="polite">{monthFormatter.format(new Date(monthStart+'T12:00:00Z'))}</strong>
    <button class="btn" type="button" aria-label="Sljedeći mjesec" disabled={!next} onclick={()=>month=next}>{@html icon('right')}</button>
  </div>
  {#if diaryError}<p class="quiet" role="status">Unosi za ovaj mjesec trenutačno nisu dostupni.</p>
  {:else if days===null||mode==='garmin'&&history===null}<p class="quiet" role="status">Učitavam podatke za mjesec…</p>
  {/if}
  {#if mode==='garmin'&&garminError}<p class="quiet" role="status">Garminova potrošnja trenutačno nije dostupna.</p>{/if}
  <div class="month" role="group" aria-label="Dani u mjesecu">
    {#each weekdays as name}<span class="weekday">{name}</span>{/each}
    <span class="weekday" aria-hidden="true"></span>
    {#each weeks as week (week.number)}
      {#each week.week as day}
        {#if day}
          {@const info=values(day)}
          <button type="button" class="day" class:under={info.status==='under'} class:above={info.status==='above'} class:equal={info.status==='equal'}
            aria-current={day===date?'date':undefined} class:future={day>todayDate} onclick={()=>choose(day)}
            aria-label={dayLabel(day)+(day>todayDate?', plan obroka':unknownDiary?', '+unknownDiary:', '+(info.intake===null?'nema unosa':fmt(info.intake,0)+' kcal')+', '+info.label+(info.percent?', '+info.percent:'')+(info.excess===null?'':', '+(info.excess<.5?'< 1':fmt(info.excess))+' % iznad cilja'))}
            title={day<=todayDate?(unknownDiary??info.label):undefined}>
            <span class="day-number">{Number(day.slice(-2))}</span>
            {#if day<=todayDate}
              <span class="gauge" style:--goal-progress={info.segments.goal*180+'deg'}
                style:--total-progress={(info.segments.goal+info.segments.excess)*180+'deg'} aria-hidden="true"></span>
              <span class="kcal">{fmt(info.intake,0)}</span>
              {#if info.percent}<span class="percent">{info.percent}</span>{/if}
            {/if}
          </button>
        {:else}
          <span aria-hidden="true"></span>
        {/if}
      {/each}
      {@const status=week.total===null?'':week.total<0?'Under':week.total>0?'Over':'Even'}
      {@const coverage=week.compared+' / '+week.days+' dana u izračunu'}
      <div class="week-total" class:under={status==='Under'} class:above={status==='Over'}
        role="group" aria-label={'Week '+week.number+' · '+(week.total===null?'nema dovoljno podataka':status+' '+fmt(Math.abs(week.total),0)+' kcal')+' · '+coverage}
        title={coverage}>
        <span class="week-label">Week {week.number}</span>
        <strong>{week.total===null?'—':fmt(Math.abs(week.total),0)}</strong>
        {#if status}<small>{status}</small>{/if}
      </div>
    {/each}
  </div>
  <div class="quiet legend">
    <span>Unos i tjedna razlika u kcal</span>
    <span class="legend-under">{mode==='garmin'?'Deficit / ravnoteža':'Do budžeta'}</span>
    <span class="legend-above">{mode==='garmin'?'Suficit':'Iznad budžeta'}</span>
  </div>
 {/if}
</dialog>

<style>
 .date-navigation {display:grid;grid-template-columns:44px minmax(0,1fr) 44px;align-items:center;gap:.3rem;width:min(100%,28rem);margin-inline:auto}
 .day-arrow {min-width:var(--nutrition-touch,44px);min-height:var(--nutrition-touch,44px);padding:0;font-size:var(--studio-number)}
 .date-navigation .date-trigger {min-height:var(--nutrition-touch,44px);min-width:0;text-align:center;line-height:1.25}
 .date-trigger {display:inline-flex;align-items:center;justify-content:center;gap:.65rem}
 @media (max-width:32rem) {
   .date-navigation .date-trigger {min-height:max(44px,calc(2.5em + 1rem + 2px));padding-block:.5rem}
 }
 .calendar-icon {flex:none;width:1.05rem;height:1rem;border:1.5px solid var(--cyan);border-radius:var(--studio-ui-radius-mark);position:relative}
 .calendar-icon::before {content:'';position:absolute;inset:.24rem 0 auto;border-top:1.5px solid var(--cyan)}
 .calendar-icon::after {content:'';position:absolute;inset:-.2rem .2rem auto;height:.28rem;border-inline:1.5px solid var(--cyan)}
 .calorie-calendar {width:min(650px,calc(100% - 18px));padding:clamp(.65rem,2.4vw,1.15rem)}
 .month-nav {display:grid;grid-template-columns:auto 1fr auto;align-items:center;text-align:center;margin:.75rem 0 .4rem}
 .month-nav strong {text-transform:capitalize}
 .month-nav .btn {padding:0 .8rem;font-size:1.35rem}
 .month {display:grid;grid-template-columns:repeat(7,minmax(0,1fr)) minmax(2.6rem,1.35fr);gap:clamp(2px,.8vw,7px)}
 .weekday {text-align:center;color:var(--muted);font-size:var(--studio-label)}
 .day {--day-color:var(--muted);min-width:0;min-height:4rem;padding:.2rem .08rem;
   display:grid;place-items:center;align-content:start;gap:.1rem;border:1px solid var(--line);border-radius:.55rem;
   color:var(--text);background:var(--surface);font:inherit;cursor:pointer}
 .day[aria-current=date] {border-color:var(--cyan)}
 .day.future .day-number {color:var(--muted)}
 .day.under,.day.equal {--day-color:var(--ui-green)}
 .day.above {--day-color:var(--ui-rose)}
 .week-total {grid-column:8;display:grid;place-items:center;align-content:center;gap:.12rem;
   min-width:0;border-left:1px solid var(--line);font-size:var(--studio-axis);line-height:1.2}
 .week-total .week-label {color:var(--muted);font-size:var(--studio-axis)}
 .week-total strong {font-variant-numeric:tabular-nums}
 .week-total small {font-size:inherit;color:var(--muted)}
 .week-total.under small {color:var(--ui-green)}
 .week-total.above small {color:var(--ui-rose)}
 .day-number {font-size:.82rem;font-weight:650}
 .kcal,.percent {font-size:var(--studio-axis);font-variant-numeric:tabular-nums;white-space:nowrap;line-height:1.2}
 .percent {color:var(--day-color)}
 .gauge {width:min(83%,2.65rem);aspect-ratio:2/1;overflow:hidden;position:relative}
 .gauge::before {content:'';display:block;width:100%;aspect-ratio:1;border-radius:50%;
   background:conic-gradient(from 270deg,var(--mint) 0 var(--goal-progress),
     var(--rose) var(--goal-progress) var(--total-progress),var(--line) var(--total-progress));
   mask:radial-gradient(circle,transparent 55%,black 57%)}
 /* Put the total below its seven dates instead of shrinking amounts to 8px. */
 @media (max-width:34rem) {
   .month{grid-template-columns:repeat(7,minmax(0,1fr));gap:3px}
   .weekday[aria-hidden]{display:none}
   .week-total{grid-column:1/-1;display:flex;justify-content:flex-end;align-items:center;
     gap:.5rem;text-align:right;padding:.25rem .25rem .5rem;border-left:none}
   .week-total .week-label{margin-right:auto}
   .day{font-variant-numeric:tabular-nums;letter-spacing:-.02em}
   .kcal,.percent{white-space:normal;overflow-wrap:anywhere;letter-spacing:-.035em}
 }
 .legend {display:flex;justify-content:center;flex-wrap:wrap;gap:.15rem .65rem;margin-top:.65rem}
 .legend-under {color:var(--ui-green)}
 .legend-above {color:var(--ui-rose)}
</style>
