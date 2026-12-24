// @ts-nocheck -- legacy DOM renderer; API access and validation live in typed api.ts.
import {syncDashboardDay} from '../lib/dashboardDate';
import {watchEffortInfo} from '../lib/watchEffortTone';
import {finishSourceRefresh} from "../lib/sourceRefresh";
import {captureToday,takeToday} from '../lib/tabResume';
import {strideMeters,referenceNote} from '../lib/analyticsApi';
import { forgetDaily, freshDaily, previousDaily, onRemoteNutritionChange } from '../lib/dailyNutritionCache';
import { workoutTitle } from '../lib/workoutTitle';
import {overviewDistance, overviewWindow, instructionLines, runnaTimestamp} from '../lib/overviewRunna';
import {overviewActivity} from '../lib/overviewActivity';
import {activityRange} from '../lib/activityRange';
import {renderSessionComparison} from '../lib/sessionPacePulse';
import {selectRun} from '../lib/selectedRun';
import { zagrebToday, analyzeBloodLabPdfs, correctBloodLabResult, deleteBloodLabReport, deleteLifeEvent, getActivityDetails, getBloodLabReports, getDashboard, requestSourceRefresh, waitForSourceRefresh, hasGarminSources, getEcgDetail, getGarminProfile, getJournal, getSkinTemperature, labArchiveRevisionKey, saveActivityRpe, saveBloodLabReport, saveJournal, saveLifeEvent } from "../lib/api";
import { delayedDayFeedback } from "../lib/dayLoading";
import { viewIsActive, whenDashboardView } from "../lib/dashboardViews";
import {publishDashboard} from '../lib/analyticsApi';
import {useOverviewV1, daily, skin, checkIn} from '../overview/day';
import {mountOverview} from '../overview/mount';
import {series as economySeries} from '../economy/model';
import {economyProfile} from '../economy/profile';
import {renderWeeklyHeartRateZones} from '../training/weeklyHeartRateZones';
import {activitySport} from '../training/progress.js';
import {kmNumber} from '../training/ui.js';
import {TIMELINE_WINDOWS, timelineWindow} from '../training/performanceTimeline';
import '../training/chartDateSteps.css';
import {category as trainingStatusCategory} from '../training/statusHistory'
import {nativePerformanceRanges} from '../training/nativePerformanceRanges';

function batteryFetchNote(history) {
  const value = Date.parse(history.fetchedAt);
  if (!Number.isFinite(value)) return "";
  const time = new Intl.DateTimeFormat("hr-HR", {timeZone:"Europe/Zagreb",hour:"2-digit",minute:"2-digit"}).format(value);
  return ` · Dohvat ${time}${history.freshness === "stale" ? " (spremljeni zapis)" : ""}`;
}

let chartModulePromise;
let chartAnnotations = [];
const chartModule=()=>chartModulePromise??=(import("../lib/charts").then(module => {
  module.setChartAnnotations(chartAnnotations);
  return module;
}).catch(error=>{chartModulePromise=null;throw error}));
const pendingCharts=new Map();
// Leave the first sleep summary chart eager. Prepare longer graphs near the reading area.
const viewportChartIds=new Set([
  "sleep-chart", "skin-temperature-chart", "body-battery-day-chart",
  "recovery-sleep-chart", "recovery-hrv-chart", "recovery-battery-chart", "recovery-rhr-chart",
]);
const observedCharts=new Map();
const nearCharts=new WeakSet();
let chartObserver;
function unobserveChart(id) {
  const target=observedCharts.get(id);
  if (!target) return;
  chartObserver.unobserve(target);
  observedCharts.delete(id);
  nearCharts.delete(target);
}
function observeChart(target, options) {
  chartObserver ??= new IntersectionObserver(entries => {
    for (const {target, isIntersecting} of entries) {
      if (observedCharts.get(target.id)!==target) continue;
      if (isIntersecting) {
        nearCharts.add(target);
        flushChart(target.id);
      } else {
        nearCharts.delete(target);
      }
    }
  }, {root:document.getElementById("app-content"), rootMargin:"160px 0px"});
  if (observedCharts.get(target.id)===target) return;
  unobserveChart(target.id);
  observedCharts.set(target.id,target);
  chartObserver.observe(target);
  if (!target.querySelector("canvas")) {
    target.style.minHeight=options.height+"px";
    target.tabIndex=0;
    target.setAttribute("aria-label",options.ariaLabel);
  }
}
function chartCanRender(id,target) {
  return !target.closest("[hidden],details:not([open])") &&
    (!observedCharts.has(id) || nearCharts.has(target) || document.activeElement===target);
}
function finishChart(id,target) {
  if (observedCharts.get(id)===target) {
    unobserveChart(id);
    target.style.removeProperty("min-height");
  }
  pendingCharts.delete(id);
}
// Wait for a brief tab visit to settle before the first chart download.
let firstChartTimer;
function flushChart(id, settled = false) {
  const request = pendingCharts.get(id), target = document.getElementById(id);
  if (!request || !target || !chartCanRender(id,target)) return;
  if (!chartModulePromise && !settled) {
    if (firstChartTimer === undefined) {
      firstChartTimer = setTimeout(() => {
        firstChartTimer = undefined;
        for (const chartId of pendingCharts.keys()) flushChart(chartId, true);
      }, 120);
    }
    return;
  }
  void chartModule().then(module => {
    if (pendingCharts.get(id) !== request || target !== document.getElementById(id) || !chartCanRender(id,target)) return;
    finishChart(id,target);
    module[request.method](...request.args);
  }).catch(() => {
    if (pendingCharts.get(id) !== request || target !== document.getElementById(id)) return;
    finishChart(id,target);
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'btn';
    retry.textContent = 'Graf se nije učitao. Pokušaj ponovno';
    retry.onclick = () => location.reload();
    target.replaceChildren(retry);
  });
}
function chartRenderer(method) {
  return (...args)=>{
    const id=args[0];
    pendingCharts.set(id,{method,args});
    const target=document.getElementById(id);
    if (target && viewportChartIds.has(id) && typeof IntersectionObserver!=="undefined") {
      observeChart(target,args[3]);
    }
    flushChart(id);
  };
}
const disposeChartsInside=container=>{
  for(const id of pendingCharts.keys()){
    const target=document.getElementById(id);
    if(!target || container?.contains(target)){
      unobserveChart(id);
      pendingCharts.delete(id);
    }
  }
  if(chartModulePromise)void chartModulePromise.then(module=>module.disposeChartsInside(container));
};
const renderEcgWaveform=chartRenderer('renderEcgWaveform');
const renderLineChart=chartRenderer('renderLineChart');
const renderIntradayLineChart=chartRenderer('renderIntradayLineChart');
const renderPairLineChart=chartRenderer('renderPairLineChart');
const renderTimelineSeriesChart=chartRenderer('renderTimelineSeriesChart');
const renderCorrelationScatter=chartRenderer('renderCorrelationScatter');
const renderHeartRateZoneComparison=chartRenderer('renderHeartRateZoneComparison');

export function startLegacyDashboard(initial, initialGate, takeLinkedRun) {
  const v1 = useOverviewV1();
  whenDashboardView("overview",mountOverview);
const $=id=>document.getElementById(id), dateInput=$("date");
  const chartColors={cyan:"#69d7ef",blue:"#78bce8",sky:"#8eb0ee",violet:"#b9a2fa",plum:"#c79be8",slate:"#91aebb",teal:"#5bb6d0"};
  // The navigation shell owns the selected date, including during module import.
  const escapeHtml=v=>String(v??"—").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]));
  const numberFormats=new Map();
  const num=(value,digits=0)=>{
    if(value==null||!Number.isFinite(Number(value)))return "—";
    if(!numberFormats.has(digits))numberFormats.set(digits,new Intl.NumberFormat("hr-HR",{maximumFractionDigits:digits}));
    return numberFormats.get(digits).format(Number(value));
  };
  const displayDate=new Intl.DateTimeFormat("hr-HR",{day:"2-digit",month:"short"});
  const displayTime=new Intl.DateTimeFormat("hr-HR",{hour:"2-digit",minute:"2-digit"});
  const weekdayDate=new Intl.DateTimeFormat("hr-HR",{weekday:"short",day:"2-digit",month:"2-digit"});
  const fullDate=new Intl.DateTimeFormat("hr-HR",{day:"2-digit",month:"2-digit",year:"numeric"});

  const baselineReference=(metric,divisor=1,precision=0,unit="")=>{
    const median=metric?.median28d==null?null:Number(metric.median28d),samples=Number(metric?.sampleDays);
    if(median==null||!Number.isFinite(median)||!Number.isFinite(samples)||samples<7)return null;
    const value=median/divisor,formatted=`${num(value,precision)}${unit}`;
    return {value,label:`Medijan · ${formatted}`,context:`medijan prethodnih 28 dana · ${num(samples)}/28 mjerenja ${metric.method?referenceNote(metric):""}`,color:chartColors.slate};
  };
  const changeIcon=value=>{const direction=value==null||value===0?"flat":value>0?"up":"down",path=direction==="up"?'<path d="M3 11 7 7l3 3 4-5"/><path d="M10 5h4v4"/>':direction==="down"?'<path d="m3 5 4 4 3-3 4 5"/><path d="M10 11h4V7"/>':'<path d="M3 8h10"/><path d="m10 5 3 3-3 3"/>';return `<svg class="change-icon" data-direction="${direction}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`};
  const changeMarkup=(value,label)=>`<span class="change-inline">${changeIcon(value)}<span>${escapeHtml(label)}</span></span>`;
  const duration=(s,withSeconds=false)=>{if(s==null||!Number.isFinite(Number(s)))return"—";s=Math.max(0,Math.round(Number(s)));const h=Math.floor(s/3600),m=Math.floor(s%3600/60),sec=s%60;if(withSeconds)return`${String(h).padStart(2,"0")}:${String(m).padStart(2,"0")}:${String(sec).padStart(2,"0")}`;return h?`${h} h ${String(m).padStart(2,"0")} min`:`${m} min`};
  const pace=s=>s==null||!Number.isFinite(Number(s))?"—":`${Math.floor(Math.round(s)/60)}:${String(Math.round(s)%60).padStart(2,"0")}/km`;
  const fmtDate=v=>{if(!v)return"—";const d=new Date(v.length===10?`${v}T12:00:00`:v);return Number.isNaN(d.valueOf())?String(v):displayDate.format(d)};
  const fmtDateTime=v=>{if(!v)return"Vrijeme nije navedeno";const d=new Date(v);return Number.isNaN(d.valueOf())?"Vrijeme nije navedeno":displayTime.format(d)};
  const fmtIsoDay=v=>{if(!v)return"—";const d=new Date(`${String(v).slice(0,10)}T12:00:00`);return Number.isNaN(d.valueOf())?String(v):weekdayDate.format(d)};
  const fmtIsoYearDay=v=>{if(!v)return"—";const d=new Date(`${String(v).slice(0,10)}T12:00:00`);return Number.isNaN(d.valueOf())?String(v):fullDate.format(d)};
  const humanType=v=>({running:"Trčanje",trail_running:"Trail trčanje",treadmill_running:"Traka",track_running:"Atletska staza",cycling:"Biciklizam",indoor_cycling:"Sobni bicikl",indoor_cardio:"Indoor cardio",walking:"Hodanje",hiking:"Planinarenje",strength_training:"Snaga"}[String(v||"").toLowerCase()]||String(v||"Aktivnost").replaceAll("_"," "));
  const componentLabels={vigorousDaysAvg:"Intenzivni dani / tjedan",vigorousMinutesAvg:"Intenzivne minute / tjedan",rhr:"Resting heart rate",bmi:"BMI komponenta"};
  const garminTrainingStatusLabels={PRODUCTIVE:"Produktivan",MAINTAINING:"Održavanje forme",RECOVERING:"Oporavak",STRAINED:"Opterećen",UNPRODUCTIVE:"Neproduktivan",DETRAINING:"Pad forme",OVERREACHING:"Preopterećenje",PEAKING:"Vrhunska forma"};
  const garminAcwrStatusLabels={OPTIMAL:"Optimalno",LOW:"Nisko",HIGH:"Povišeno",VERY_LOW:"Nisko",VERY_HIGH:"Povišeno"};
  const garminLoadFocusLabels={AEROBIC_HIGH_SHORTAGE:"Manjak visokog aerobnog opterećenja",AEROBIC_LOW_SHORTAGE:"Manjak niskog aerobnog opterećenja",ANAEROBIC_SHORTAGE:"Manjak anaerobnog opterećenja",BALANCED:"Raspodjela opterećenja uravnotežena"};
  const isoShift=(value,days)=>{const date=new Date(`${String(value||"").slice(0,10)}T12:00:00Z`);if(Number.isNaN(date.valueOf()))return"";date.setUTCDate(date.getUTCDate()+days);return date.toISOString().slice(0,10)};
  const timelineRangeText=range=>{
    const format=value=>new Date(`${value}T12:00:00`).toLocaleDateString("hr-HR",{day:"2-digit",month:"2-digit",year:"numeric"});
    return `${format(range.start)} – ${format(range.end)}`;
  };
let calendarDaysByDate=new Map(),calendarActivitiesById=new Map(),selectedCalendarDate=null;
let latestSkinTemperature=null,latestGarminProfile=null,lastDashboardPayload=null,latestJournalHistory=[];
let ecgSelectionController=null,selectedEcgId=null,ecgReadingsById=new Map(),ecgDetailsById=new Map();
  const averageInRange=(rows,key,start,end)=>{
    const days=new Map();
    for(const row of rows||[]){
      const day=row?.date,value=row?.[key];
      if(typeof day!=="string"||day<start||day>end||days.has(day)||day!==isoShift(day,0))continue;
      if(Number.isFinite(value))days.set(day,value);
    }
    const count=days.size;
    return {value:count?[...days.values()].reduce((sum,value)=>sum+value/count,0):null,count};
  };
  const renderHealthOverview=(payload,movement)=>{
    const n=payload.normalized||{},sleep=n.sleep||{},debt=n.sleepDebt||{},recovery=n.recovery||{},baseline=n.personalRecoveryBaseline||{},trends=n.recoveryTrends||[],end=String(payload.date||"").slice(0,10);
    const score=sleep.score==null||sleep.score===""?null:Number(sleep.score),sleepValid=score!=null&&Number.isFinite(score),scoreLabel=!sleepValid?"Nema Sleep Score":score>=90?"Izvrsno":score>=80?"Dobro":score>=60?"Zadovoljavajuće":"Nisko",sleepTone=!sleepValid?"empty":score>=80?"good":score>=60?"watch":"low";
    const hrv=baseline.hrv||{},rhr=baseline.restingHeartRate||{},hrvDelta=hrv.delta==null?null:Number.isFinite(Number(hrv.delta))?Number(hrv.delta):null,rhrDelta=rhr.delta==null?null:Number.isFinite(Number(rhr.delta))?Number(rhr.delta):null;
    const rawHrvStatus=String(recovery.hrvStatus||"").trim(),hrvStatusKey=rawHrvStatus.toLowerCase(),hrvStatusLabel=({balanced:"U ravnoteži",unbalanced:"Izvan ravnoteže",low:"Nizak",poor:"Nizak",strained:"Opterećen",unbalanced_low:"Ispod ravnoteže",unbalanced_high:"Iznad ravnoteže",no_status:"Nedovoljno mjerenja"})[hrvStatusKey]||rawHrvStatus||"Nema HRV statusa",recoveryTone=/unbalanced|low|poor|strained/.test(hrvStatusKey)?"watch":/balanced|optimal|good/.test(hrvStatusKey)?"good":"neutral";
    $("health-overview-title").textContent="Kako se tjedan promijenio";
    $("health-overview-summary").textContent=`${fmtIsoDay(end)} · zadnjih 7 dana prema prethodnih 7`;
    const battery=recovery.bodyBattery==null?null:Number(recovery.bodyBattery),batteryRing=$("today-energy-ring"),batteryHistory=recovery.bodyBatteryHistory||{};
    $("today-energy").textContent=battery==null||!Number.isFinite(battery)?"—":num(battery,0);
    batteryRing.style.setProperty("--battery-angle",`${battery==null||!Number.isFinite(battery)?0:Math.max(0,Math.min(100,battery))*3.6}deg`);
    batteryRing.setAttribute("aria-label",battery==null||!Number.isFinite(battery)?"Body Battery nije dostupna":`Garmin Body Battery ${num(battery,0)} od 100`);
    $("today-energy-note").textContent=battery==null?"Garmin nije vratio Body Battery za ovaj dan.":batteryHistory.date===end&&batteryHistory.latestTime?`Zadnji uzorak · ${batteryHistory.latestTime}${batteryFetchNote(batteryHistory)}`:"Garmin · zadnji dostupni zapis";
    const training=n.garminTraining||{},trainingStatus=training.trainingStatus||null,trainingFeedback=String(trainingStatus?.feedback||"").split("_")[0].toUpperCase(),trainingLabel=trainingStatus?garminTrainingStatusLabels[trainingFeedback]||trainingFeedback.replaceAll("_"," "):"Nije dostupan",trainingFocus=training.loadFocus||null,focusCode=String(trainingFocus?.feedback||"").toUpperCase(),acwrCode=String(trainingStatus?.acwrStatus||"").toUpperCase();
    $("today-training-status").textContent=trainingLabel;
    $("today-training-status").dataset.tone=["PRODUCTIVE","PEAKING"].includes(trainingFeedback)?"good"
      :["STRAINED","UNPRODUCTIVE","DETRAINING","OVERREACHING"].includes(trainingFeedback)?"watch":"neutral";
    $("today-training-context").textContent=trainingStatus?`Garminov akutni load ${num(trainingStatus.acuteLoad,0)} · kronični ${num(trainingStatus.chronicLoad,0)}.`:"Garmin Training Status nije dostupan za odabrani dan.";
    $("today-acwr").textContent=trainingStatus?.loadRatio==null?"—":`${num(trainingStatus.loadRatio,2)} · ${garminAcwrStatusLabels[acwrCode]||"Garmin status"}`;
    $("today-load-focus").textContent=trainingFocus?garminLoadFocusLabels[focusCode]||focusCode.replaceAll("_"," "):"Nije dostupan";
    const sleepBaseline=baseline.sleep||{},sleepMedian=sleepBaseline.median28d==null?null:Number(sleepBaseline.median28d),sleepDelta=sleepBaseline.delta==null?null:Number(sleepBaseline.delta),sleepSamples=Number(sleepBaseline.sampleDays)||0;
    $("today-sleep-duration").textContent=duration(sleepBaseline.method?sleepBaseline.current:sleep.totalSeconds);
    $("today-sleep-context").textContent=sleepValid?`Sleep Score ${num(score,0)}/100 · ${scoreLabel}`:"Sleep Score nije dostupan";
    $("today-sleep-bar").style.width=sleepValid?`${Math.max(0,Math.min(100,score))}%`:"0%";
    $("today-sleep-bar").dataset.tone=sleepTone;
    const sleepDeltaLabel=sleepDelta==null||sleepMedian==null?"Osobni medijan nije dostupan":`${sleepDelta>=0?"+":"−"}${duration(Math.abs(sleepDelta))} prema medijanu ${duration(sleepMedian)}`;
    $("today-sleep-context").title=sleepDeltaLabel;
    $("today-sleep-baseline").textContent=sleepDeltaLabel;
    const hrvCurrent=hrv.method?hrv.current:recovery.hrvLastNight,hrvMedian=hrv.median28d==null?null:Number(hrv.median28d);
    const displayedHrvDelta=hrvDelta;
    $("today-hrv").textContent=hrvCurrent==null?"—":`${num(hrvCurrent,0)} ms`;
    $("today-hrv-context").textContent=hrvCurrent==null?"HRV nije zabilježen":hrvMedian==null?"Osobni medijan nije dostupan":`${displayedHrvDelta>=0?"+":"−"}${num(Math.abs(displayedHrvDelta),1)} ms prema medijanu ${num(hrvMedian,1)} ms`;
    $("today-hrv-status").textContent=hrvStatusLabel;
    $("today-hrv-status").dataset.tone=recoveryTone;
    const resting=rhr.method?rhr.current:recovery.restingHeartRate;
    $("today-rhr").textContent=resting==null?"—":`${num(resting,0)} bpm`;
    const restingContext=rhr.median28d==null
      ? "Osobni medijan nije dostupan"
      : `Medijan ${num(rhr.median28d,1)} bpm`;
    const restingChange=rhrDelta==null?"":`${rhrDelta>0?"+":rhrDelta<0?"−":""}${num(Math.abs(rhrDelta),1)} bpm prema bazi · `;
    $("today-rhr-context").textContent=resting==null?"Puls u mirovanju nije zabilježen":restingChange+restingContext;
    for (const [id,metric] of [["today-sleep-baseline",sleepBaseline],["today-hrv-context",hrv],["today-rhr-context",rhr]]) {
      if(metric.method){
        $(id).title=referenceNote(metric);
        if(metric.sampleStatus==="insufficient") $(id).textContent=referenceNote(metric);
      }
    }
    const recentStart=isoShift(end,-6),previousEnd=isoShift(end,-7),previousStart=isoShift(end,-13);
    const sleepRows=(sleep.history||[]).map(row=>({date:row.date,value:row.totalSeconds}));
    const weeklyPair=(rows,key)=>({
      recent:averageInRange(rows,key,recentStart,end),
      previous:averageInRange(rows,key,previousStart,previousEnd),
    });
    const weekly={
      sleep:weeklyPair(sleepRows,"value"),
      hrv:weeklyPair(trends,"hrv"),
      rhr:weeklyPair(trends,"restingHeartRate"),
      battery:weeklyPair(trends,"bodyBattery"),
    };
    const reading=value=>value==null||value===""||!Number.isFinite(Number(value))?null:Number(value);
    const measuredSleep=reading(sleepBaseline.method?sleepBaseline.current:sleep.totalSeconds),measuredHrv=reading(hrvCurrent),measuredRhr=reading(resting);
    const coverage=[
      measuredSleep!=null || sleepValid,
      Number.isFinite(battery) || measuredHrv!=null || measuredRhr!=null,
      movement.steps!=null || movement.minutes!=null,
    ].filter(Boolean).length;
    $("health-overview-coverage").textContent=`${coverage}/3`;
    const sleepBase=baselineReference(sleepBaseline),hrvBase=baselineReference(hrv),rhrBase=baselineReference(rhr);
    const sleepDifference=measuredSleep!=null&&sleepBase?measuredSleep-sleepBase.value:null;
    const validHrvDelta=measuredHrv!=null&&hrvBase?measuredHrv-hrvBase.value:null;
    const validRhrDelta=measuredRhr!=null&&rhrBase?measuredRhr-rhrBase.value:null;
    const difference=(delta,format)=>delta===0?"na osobnom medijanu":`${format(Math.abs(delta))} ${delta>0?"iznad":"ispod"} osobnog medijana`;
    const hrvMeaning=payload.sources?.hrv?.ok===false||payload.sources?.hrv?.freshness==="stale"?null:{
      balanced:"Tvoj sedmodnevni prosjek HRV-a u osobnom je rasponu. To može biti znak dobre ravnoteže između treninga i oporavka.",
      unbalanced:"Tvoj sedmodnevni prosjek HRV-a izašao je iz osobnog raspona. Pogledaj kako su se tijekom tjedna mijenjali san i puls u mirovanju.",
      low:"Tvoj sedmodnevni HRV znatno je ispod osobnog raspona. Uzmi u obzir i kako se osjećaš nakon posljednjih treninga.",
      unbalanced_low:"Tvoj sedmodnevni HRV ispod je osobnog raspona. Usporedi ga sa snom i pulsom u mirovanju.",
      unbalanced_high:"Tvoj sedmodnevni HRV iznad je osobnog raspona. Pogledaj i trend sna i pulsa u mirovanju.",
      poor:"Garmin bilježi nizak HRV za tvoju dobnu skupinu. Pogledaj kako se kreće tvoj osobni trend.",
    }[hrvStatusKey];
    const details={
      sleep:measuredSleep==null?null:sleepDifference==null
        ? `San je trajao ${duration(measuredSleep)}, a osobni medijan sna još nije dostupan.`
        : `San je trajao ${duration(measuredSleep)}, ${sleepDifference===0?"jednako osobnom medijanu":`${duration(Math.abs(sleepDifference))} ${sleepDifference>0?"dulje":"kraće"} od osobnog medijana`}.`,
      hrv:measuredHrv==null?null:validHrvDelta==null
        ? `Noćni HRV je ${num(measuredHrv,1)} ms, a osobni medijan HRV-a još nije dostupan.`
        : `Noćni HRV je ${num(measuredHrv,1)} ms, ${difference(validHrvDelta,value=>num(value,1)+" ms")}.`,
      rhr:measuredRhr==null?null:validRhrDelta==null
        ? `Puls u mirovanju je ${num(measuredRhr,1)} bpm, a osobni medijan pulsa još nije dostupan.`
        : `Puls u mirovanju je ${num(measuredRhr,1)} bpm, ${difference(validRhrDelta,value=>num(value,1)+" bpm")}.`,
      battery:Number.isFinite(battery)?`Garmin bilježi Body Battery ${num(battery)}/100 za odabrani dan.`:null,
    };
    const sleepContext=sleepDifference==null?null:sleepDifference===0?"san je trajao jednako osobnom medijanu"
      : `san je trajao ${duration(Math.abs(sleepDifference))} ${sleepDifference>0?"dulje":"kraće"} od osobnog medijana`;
    const rhrContext=validRhrDelta==null?null:`puls u mirovanju je ${difference(validRhrDelta,value=>num(value,1)+" bpm")}`;
    const debtSeconds=reading(debt.debtSeconds);
    const hrvRatio=measuredHrv!=null&&hrvBase?.value>0?measuredHrv/hrvBase.value:null;
    const highResting=validRhrDelta!=null&&validRhrDelta>3;
    const lowHrv=hrvRatio!=null&&hrvRatio<0.9;
    const nearBase=hrvRatio!=null&&Math.abs(hrvRatio-1)<=0.1&&validRhrDelta!=null&&Math.abs(validRhrDelta)<=3;
    let insightTitle="Dnevni signali za odabrani datum";
    let first="Za odabrani datum nema dovoljno zapisa za dnevni uvid.";
    let context=[];
    let trend=null;
    if(debtSeconds!=null&&debtSeconds>0){
      trend="sleep";
      insightTitle=`Sleep Debt · ${duration(debtSeconds)} manjka sna`;
      const nights=reading(debt.daysAvailable),expected=reading(debt.daysExpected)??14;
      first=reading(debt.average7dSeconds)!=null
        ? "Prosjek sna zadnjih 7 dana je "+duration(debt.average7dSeconds)+"."
        : details.sleep??"Procjena se temelji na zabilježenim noćima.";
      if(nights!==null && nights<expected)first+=" Za procjenu manjka sna dostupno je "+num(nights)+" od "+num(expected)+" noći.";
    }else if(sleepValid&&score<60){
      trend="sleep";
      insightTitle=`Garmin je ocijenio san s ${num(score)}/100`;
      first=details.sleep??"Garmin za ovu noć ima ocjenu sna.";
      context=[rhrContext];
    }else if(lowHrv&&highResting){
      trend="rhr";
      insightTitle="Puls i noćni HRV odstupaju od osobne baze";
      first=`Puls u mirovanju je ${num(measuredRhr,1)} bpm, ${difference(validRhrDelta,value=>num(value,1)+" bpm")}, dok je noćni HRV ${difference(validHrvDelta,value=>num(value,1)+" ms")}.`;
      context=[sleepContext];
    }else if(highResting||lowHrv){
      trend=highResting?"rhr":"hrv";
      insightTitle=highResting?"Puls u mirovanju je iznad osobne baze":"Noćni HRV je ispod osobne baze";
      first=details[trend];
      context=[sleepContext,highResting?null:rhrContext];
    }else if(nearBase){
      trend="hrv";
      insightTitle="HRV i puls blizu su osobne baze";
      first=details.hrv;
      context=[rhrContext,sleepContext];
    }else{
      trend=["sleep","hrv","rhr","battery"].find(key=>details[key])??null;
      if(trend){
        insightTitle={sleep:"Trajanje sna",hrv:"Noćni HRV",rhr:"Puls u mirovanju",battery:"Body Battery"}[trend];
        first=details[trend];
        if(trend==="sleep"&&sleepDifference!=null)context=[rhrContext];
      }else if(debtSeconds===0){
        insightTitle="Sleep Debt · bez manjka sna";
        first="U dostupnom prozoru zabilježeno je 0 min manjka sna.";
      }
    }
    const secondary=context.filter(Boolean).join(", a ");
    const insightCopy=secondary
      ? `${first} ${secondary[0].toLocaleUpperCase("hr-HR")}${secondary.slice(1)}.`
      : first;
    $("today-interpretation").textContent=insightTitle;
    const nightNote=hrvStatusKey==="balanced" && hrv.position==="below" && measuredHrv!=null
      ? " Zadnje noći HRV je ipak bio niži nego što ti je uobičajeno." : "";
    $("hero-executive-copy").textContent=insightCopy;
    const meaning=$("hero-hrv-meaning");
    meaning.hidden=!hrvMeaning;
    meaning.textContent=hrvMeaning?hrvMeaning+nightNote:"";
    const period=trend?weekly[trend]:null;
    $("hero-weekly-link").hidden=!(period&&period.recent.count>=4&&period.previous.count>=4);
    $("hero-check-in-link").hidden=end!==zagrebToday();

    const compare=({recent,previous},formatter,unit="",target="lab-recovery-panel-sleep")=>{
      const delta=recent.value==null||previous.value==null?null:recent.value-previous.value;
      const change=delta==null?"Nedovoljno podataka":changeMarkup(delta,`${delta>0?"+":delta<0?"−":""}${formatter(Math.abs(delta))}${unit}`);
      const valueText=value=>value==null?"—":formatter(value)+unit;
      return `<a class="health-trend" href="#${target}"><span>${escapeHtml(formatter.label)}</span><b>${valueText(recent.value)} <small>· ${valueText(previous.value)}</small></b><small>${change}</small><em>${recent.count}/7 sada · ${previous.count}/7 prije</em></a>`;
    };
    const hoursFormatter=value=>duration(value);hoursFormatter.label="Trajanje sna";
    const numberFormatter=value=>num(value,0);numberFormatter.label="HRV";
    const rhrFormatter=value=>num(value,0);rhrFormatter.label="Puls u mirovanju";
    const batteryFormatter=value=>num(value,0);batteryFormatter.label="Body Battery";
    $("health-weekly-range").textContent=`${fmtIsoDay(recentStart)}–${fmtIsoDay(end)}`;
    $("health-weekly-trends").innerHTML=[compare(weekly.sleep,hoursFormatter),compare(weekly.hrv,numberFormatter," ms","lab-recovery-panel-baseline"),compare(weekly.rhr,rhrFormatter," bpm","lab-recovery-panel-baseline"),compare(weekly.battery,batteryFormatter,"","body-battery-day")].join("");
    return {title:insightTitle,copy:insightCopy,hrv:hrvMeaning?hrvMeaning+nightNote:"",status:hrvStatusLabel,
      sleepMedian:sleepBase?.value??null,hrvMedian:hrvBase?.value??null,restingMedian:rhrBase?.value??null,
      week:!$("hero-weekly-link").hidden};
  };
  let skinTemperatureController=null;
  const skinDeviation=value=>value==null||!Number.isFinite(Number(value))?"—":`${Number(value)>0?"+":Number(value)<0?"−":""}${num(Math.abs(Number(value)),1)} °C`;
  const loadSkinTemperature=async(target,forceRefresh=false)=>{
    skinTemperatureController?.abort();
    latestSkinTemperature=null;
    skin.set(null);
    const controller=new AbortController();skinTemperatureController=controller;
    const chart=$("skin-temperature-chart");
    if (!v1) {
    $("skin-temperature-date").textContent=fmtIsoDay(target);
    $("skin-temperature-date").removeAttribute("title");
    $("skin-temperature-period").textContent="—";
    $("skin-temperature-current").textContent="—";$("skin-temperature-median").textContent="—";$("skin-temperature-coverage").textContent="—";
    $("skin-temperature-current-note").textContent="Dohvaćam Garminov zapis…";
    $("skin-temperature-calibration").textContent="Dohvaćam podatke o osobnoj Garminovoj bazi…";
    chart.innerHTML='<div class="loading">Učitavam Garminovu povijest temperature kože…</div>';
    }
    try{
      const result=await getSkinTemperature(target,forceRefresh,controller.signal);
      if(controller.signal.aborted||dateInput.value!==target){
        if(skinTemperatureController===controller && secondaryDates.get("skin")===target)secondaryDates.delete("skin");
        return;
      }
      const data=result.data||{},history=data.history||[],available=Number(data.nightsAvailable)||0,current=data.currentDeviationC;
      latestSkinTemperature=data;
      skin.set({...data,partial:result.partial});
      if (v1) return;
      $("skin-temperature-period").textContent=`${fmtDate(data.periodStart)} – ${fmtDate(data.periodEnd)}`;
      $("skin-temperature-current").textContent=skinDeviation(current);
      $("skin-temperature-current-note").textContent=current==null?"Nema noćnog mjerenja za odabrani datum.":`${fmtIsoDay(target)} · noćni zapis`;
      $("skin-temperature-median").textContent=skinDeviation(data.medianDeviationC);
      $("skin-temperature-coverage").textContent=`${available}/${Number(data.nightsExpected)||28}`;
      $("skin-temperature-date").textContent=result.partial?"Dio noći nedostaje":current==null?"Nema zapisa za noć":"Garmin Connect";
      const calibrationDays=data.calibrationDays;
      $("skin-temperature-calibration").textContent=calibrationDays==null
        ?"Garmin nije vratio trajanje uspostave osobne baze."
        :data.calibrationStatus==="establishing"
          ?`Garmin još uspostavlja osobnu bazu · ${num(calibrationDays)} dana.`
          :`Osobna Garminova baza · ${num(calibrationDays)} dana.`;
      if(result.message)$("skin-temperature-date").title=result.message;
      disposeChartsInside(chart);
      if(available>=2){
        renderLineChart("skin-temperature-chart",history,"deviationC",{
          color:"#f2a98b",height:170,unit:" °C",referenceLine:{value:0},dateKey:"date",
          formatValue:value=>`${value>0?"+":value<0?"−":""}${num(Math.abs(value),1)}`,
          ariaLabel:"Garminovo noćno odstupanje temperature kože od osobne baze tijekom 28 noći",sourceLabel:"Garmin Connect",
        },"Odstupanje od osobne baze");
      }else{
        chart.innerHTML=`<div class="empty-chart">${available===1?"Zabilježena je jedna noć; za trend su potrebna barem dva mjerenja.":"Garmin nije vratio noćna mjerenja temperature kože za ovo razdoblje."}</div>`;
      }
      refreshPersonalContext();
      renderCorrelationEngine();
    }catch(error){
      if(skinTemperatureController===controller && secondaryDates.get("skin")===target)secondaryDates.delete("skin");
      if(error.name==="AbortError"||controller.signal.aborted)return;
      if(dateInput.value!==target)return;
      if (v1) return;
      $("skin-temperature-date").textContent="Nedostupno";
      $("skin-temperature-current-note").textContent=error.message||"Garmin Connect nije dostupan.";
      $("skin-temperature-calibration").textContent="Provjeri vezu s Garmin Connectom i osvježi podatke.";
      chart.innerHTML=`<div class="empty-chart">${escapeHtml(error.message||"Garminova povijest temperature kože nije dostupna.")}</div>`;
    }
  };
  const raceTime=seconds=>{
    if(seconds==null||!Number.isFinite(Number(seconds)))return"—";
    const value=Math.max(0,Math.round(Number(seconds))),hours=Math.floor(value/3600),minutes=Math.floor(value%3600/60),remaining=value%60;
    return hours?`${hours}:${String(minutes).padStart(2,"0")}:${String(remaining).padStart(2,"0")}`:`${minutes}:${String(remaining).padStart(2,"0")}`;
  };
  function showEconomy(target, status, raw=null) {
    economyProfile.set({target,status,points:economySeries(raw,target,365)});
  }
  const rhythmLabel=value=>({SINUS_NORMAL:"Sinusni ritam",AFIB_POSSIBLE:"Moguća fibrilacija atrija · Garmin klasifikacija",UNCLASSIFIED:"Neodređen zapis",INCONCLUSIVE:"Neodređen zapis",NOISE:"Smetnje u zapisu",HIGH_HR:"Puls izvan klasifikacijskog raspona",LOW_HR:"Puls izvan klasifikacijskog raspona"})[String(value||"").toUpperCase()]||String(value||"Nema klasifikacije").replaceAll("_"," ");
  const renderEcgReadingList=()=>{
    const readings=[...ecgReadingsById.values()];
    $("ecg-readings").innerHTML=readings.length?readings.map(row=>{
      const id=String(row.id),selected=id===selectedEcgId,metrics=[row.heartRateAverage==null?null:`HR ${num(row.heartRateAverage)} bpm`,row.rmssdHrv==null?null:`RMSSD ${num(row.rmssdHrv)} ms`].filter(Boolean).join(" · ");
      return `<button type="button" class="ecg-reading-row" data-ecg-reading-id="${escapeHtml(id)}" aria-pressed="${selected}" aria-label="Prikaži ECG očitanje ${escapeHtml(fmtIsoDay(row.date))} · ${escapeHtml(rhythmLabel(row.rhythmClassification))}"><span class="ecg-reading-date"><b>${escapeHtml(fmtIsoDay(row.date))}</b><small>${escapeHtml(fmtDateTime(row.localTime))}</small></span><span class="ecg-reading-summary"><b>${escapeHtml(rhythmLabel(row.rhythmClassification))}</b><small>${escapeHtml(metrics||"Sažetak nije dostupan")}</small></span><span class="ecg-reading-action">${selected?"Odabrano":"Prikaži"}</span></button>`;
    }).join(""):'<div class="empty-chart">Nema Garmin ECG očitanja za dostupno razdoblje.</div>';
  };
  const renderEcgSignal=(reading,waveform,loading=false,message=null)=>{
    $("ecg-rhythm").textContent=reading?rhythmLabel(reading.rhythmClassification):"Nema ECG zapisa";
    $("ecg-date").textContent=reading?`${fmtIsoDay(reading.date)} · ${fmtDateTime(reading.localTime)}`:"Garmin nije vratio ECG očitanja.";
    $("ecg-heart-rate").textContent=reading?.heartRateAverage==null?"—":`${num(reading.heartRateAverage)} bpm`;
    $("ecg-hrv").textContent=reading?.rmssdHrv==null?"—":`${num(reading.rmssdHrv)} ms`;
    const chart=$("ecg-waveform-chart");disposeChartsInside(chart);
    if(loading){$("ecg-sample-count").textContent="Učitavam signal…";chart.innerHTML='<div class="loading">Dohvaćam detalje odabranog ECG zapisa…</div>';return}
    if(waveform?.samples?.length>=2&&Number(waveform.sampleRate)>0){
      $("ecg-sample-count").textContent=`${num(waveform.durationSeconds,0)} s · ${num(waveform.sampleCount)} uzoraka`;
      renderEcgWaveform("ecg-waveform-chart",waveform.samples,waveform.sampleRate,waveform.sampleStride,waveform.durationSeconds,`Garmin ECG signal od ${fmtIsoDay(reading.date)}; sirovi zapis bez dijagnostičke interpretacije`,waveform.sampleIndices);
    }else{
      $("ecg-sample-count").textContent="Signal nije dostupan";
      chart.innerHTML=`<div class="empty-chart">${escapeHtml(message||"Za ovo očitanje Garmin nije vratio detaljni signal.")}</div>`;
    }
  };
  const selectEcgReading=async id=>{
    id=String(id||"");const reading=ecgReadingsById.get(id);if(!reading)return;
    ecgSelectionController?.abort();const controller=new AbortController();ecgSelectionController=controller;selectedEcgId=id;
    for(const button of $("ecg-readings").querySelectorAll("[data-ecg-reading-id]")){
      const selected=button.dataset.ecgReadingId===id;
      button.setAttribute("aria-pressed",String(selected));
      button.querySelector(".ecg-reading-action").textContent=selected?"Odabrano":"Prikaži";
    }
    const cached=ecgDetailsById.get(id);if(cached){renderEcgSignal(cached.reading||reading,cached.waveform);return}
    renderEcgSignal(reading,null,true);
    try{
      const result=await getEcgDetail(id,false,controller.signal);
      if(controller.signal.aborted||selectedEcgId!==id)return;
      ecgDetailsById.set(id,result.data||{});renderEcgSignal(result.data?.reading||reading,result.data?.waveform||null);
    }catch(error){
      if(error.name==="AbortError"||controller.signal.aborted||selectedEcgId!==id)return;
      renderEcgSignal(reading,null,false,error.message||"Nije moguće učitati signal ovog očitanja.");
    }
  };
  const renderGarminProfile=(data,partial=false)=>{
    const gear=data.gear||{},items=Array.isArray(gear.items)?gear.items:[],active=items.filter(item=>String(item.status).toLowerCase()==="active"),retired=items.filter(item=>String(item.status).toLowerCase()!=="active"),overLimit=active.filter(item=>Number(item.usagePercent)>=100).length;
    const inventoryUnavailable=(!data.gear||gear.available===false)&&!items.length;
    const chips=inventoryUnavailable?['<span class="gear-summary-chip">Podaci o opremi nisu dostupni.</span>']:[`<span class="gear-summary-chip">${num(gear.activeCount??active.length)} aktivnih komada</span>`,`<span class="gear-summary-chip">${num(gear.retiredCount??retired.length)} arhivirano</span>`];
    if(overLimit)chips.push(`<span class="gear-summary-chip alert">${num(overLimit)} na ili iznad praga</span>`);
    $("gear-inventory-summary").innerHTML=`<div>${chips.join("")}</div><span class="badge">Garmin Connect</span>`;
    const gearCard=(item,isRetired=false)=>{
      const pct=Number(item.usagePercent),used=item.totalDistanceKm,max=item.maximumDistanceKm,remaining=item.remainingDistanceKm,durationUsed=item.usedDurationSeconds,durationMax=item.maximumDurationSeconds;
      const hasDistance=used!=null&&max!=null,hasDuration=durationUsed!=null&&durationMax!=null,over=Number.isFinite(pct)&&pct>=100;
      const partialDuration=s=>s>0&&s<1?"<1 s":duration(s,s>0&&s<60);
      const timedGear=s=>s>0&&s<1?"<1 s":s>0&&s%1!==0?`${num(s,3)} s`:duration(s,s>0&&s%60!==0);
      const kmText=v=>v>0&&v<.05?kmNumber(v):num(v,1);
      const nearDistance=hasDistance&&used!==max&&num(used,1)===num(max,1);
      const pctText=pct!==100&&Math.round(pct)===100?(pct<100?"<100":">100"):num(pct,0);
      const usageText=hasDistance?`${nearDistance?num(used,3):kmText(used)} / ${nearDistance?num(max,3):Number.isInteger(max)?num(max,0):kmText(max)} km`:hasDuration?`${timedGear(durationUsed)} / ${timedGear(durationMax)}`:used!=null?`${kmText(used)} km ukupno`:durationUsed!=null?`${partialDuration(durationUsed)} ukupno`:"Garmin nije zabilježio potrošnju";
      const remainingText=hasDistance?used===max?"Prag je dosegnut.":over?`Prag premašen za ${kmText(Math.max(0,used-max))} km`:`Preostalo do praga ${kmText(remaining)} km`:hasDuration?durationUsed===durationMax?"Prag je dosegnut.":durationUsed>durationMax?`Prag premasen za ${timedGear(durationUsed-durationMax)}`:`Preostalo ${timedGear(durationMax-durationUsed)}`:max!=null?`Garminov prag: ${kmText(max)} km`:durationMax!=null?`Garminov prag: ${partialDuration(durationMax)}`:"Prag nije zadan";
      const tags=[item.isDefault?`Zadano · ${(item.defaultSports||[]).map(humanType).join(", ")||"aktivnost"}`:"",item.firstUseDate?`U uporabi od ${fmtDate(item.firstUseDate)}`:"",item.totalActivities!=null?`${num(item.totalActivities)} aktivnosti`:""].filter(Boolean);
      const typeLabel=({SHOES:"Obuća",BIKE:"Bicikl",RACKET:"Reket",OTHER:"Oprema"})[String(item.type||"").toUpperCase()]||String(item.type||"Oprema").replaceAll("_"," ");
      return `<article class="gear-card"><div class="gear-card-top"><div><span class="badge">${escapeHtml(typeLabel)}${isRetired?" · arhivirano":""}</span><h4>${escapeHtml(item.name||"Oprema")}</h4>${item.customName?`<div class="gear-card-sub">${escapeHtml(item.customName)}</div>`:""}</div>${item.usagePercent!=null?`<span class="badge">${escapeHtml(pctText)}%</span>`:""}</div>${tags.length?`<div class="gear-card-tags">${tags.map(tag=>`<span>${escapeHtml(tag)}</span>`).join("")}</div>`:""}<div class="gear-wear-meta"><span>${hasDistance?"Udaljenost prema Garminovu pragu":"Korištenje"}</span><b>${escapeHtml(usageText)}</b></div>${item.usagePercent!=null?`<div class="gear-usage-track"><i class="${over?"over":""}" style="width:${Math.min(100,Math.max(0,pct))}%"></i></div>`:""}<div class="gear-card-note">${escapeHtml(remainingText)}${item.notes?` · ${escapeHtml(item.notes)}`:""}</div></article>`;
    };
    $("gear-active-list").innerHTML=active.length?active.map(item=>gearCard(item)).join(""):inventoryUnavailable?'<div class="empty-chart">Podaci o opremi nisu dostupni.</div>':'<div class="empty-chart">Nema aktivne opreme u Garmin Connectu.</div>';
    $("gear-retired-details").hidden=!retired.length;
    $("gear-retired-count").textContent=num(retired.length);
    $("gear-retired-list").innerHTML=retired.map(item=>gearCard(item,true)).join("");

    const race=data.racePredictions||{},predictions=race.predictions||[];
    $("race-predictions-date").textContent=race.date?`Ažurirano ${fmtDate(race.date)}`:"Garmin Connect";
    $("race-predictions-grid").innerHTML=predictions.length?predictions.map(item=>`<div class="race-prediction"><span>${escapeHtml(item.label)}</span><b>${raceTime(item.timeSeconds)}</b></div>`).join(""):'<div class="empty-chart">Garmin Race Predictor nije vratio procjene.</div>';

    showEconomy(data.date,data.runningEconomyUnavailable?"error":"ready",data.runningEconomy);

    const records=data.personalRecords||[],recordsUnavailable=data.personalRecordsUnavailable===true&&!records.length;
    const recordAnnotations=records.flatMap(item=>{
      const date=chartDate(item.date);if(!date)return[];
      const result=item.distanceKm!=null?`${num(item.distanceKm,2)} km`:raceTime(item.timeSeconds);
      return [{id:`record:${item.typeId||item.label}:${date}`,date,kind:"record",title:`Osobni rekord · ${item.label||"trčanje"}`,detail:[result,item.activityName||"Garmin aktivnost"].filter(Boolean).join(" · ")}];
    });
    dashboardChartAnnotations=[...baseChartAnnotations,...recordAnnotations];updateChartAnnotations();
    $("personal-records-count").textContent=recordsUnavailable?"Nedostupno":`${num(records.length)} prihvaćenih rekorda`;
    $("personal-records-grid").innerHTML=records.length?records.map(item=>`<article class="personal-record"><span>${escapeHtml(item.label)}</span><b>${item.distanceKm!=null?`${num(item.distanceKm,2)} km`:raceTime(item.timeSeconds)}</b><small>${escapeHtml(item.activityName||"Garmin aktivnost")}${item.date?` · ${escapeHtml(fmtDate(item.date))}`:""}</small></article>`).join(""):'<div class="empty-chart">'+(recordsUnavailable?'Osobni rekordi trenutačno nisu dostupni.':'Nema prihvaćenih Garminovih rekorda u trčanju.')+'</div>';

  if (!v1) {
      const body=data.bodyComposition||{},history=body.history||[],latest=body.latest;
      $("weight-latest").textContent=latest?.weightKg==null?"—":`${num(latest.weightKg,1)} kg`;
      $("weight-date").textContent=latest?.date?fmtDate(latest.date):"Garmin Connect";
      $("weight-change").textContent=body.changeKg==null?"":`${Number(body.changeKg)>0?"+":Number(body.changeKg)<0?"−":""}${num(Math.abs(Number(body.changeKg)),1)} kg od prethodnog vaganja`;
      $("weight-context").textContent=latest?`${num(body.sampleCount)} vaganja u dostupnoj povijesti${body.previous?.date?` · prethodno ${fmtDate(body.previous.date)}`:""}`:"Garmin nema spremljena vaganja u ovom razdoblju.";
      const weightChart=$("weight-chart");disposeChartsInside(weightChart);
      if(history.filter(row=>row.weightKg!=null).length>=2)renderLineChart("weight-chart",history,"weightKg",{color:"#69d7ef",unit:" kg",height:150,dateKey:"date",formatValue:value=>num(value,1),ariaLabel:"Garminova spremljena vaganja kroz dostupnu povijest",sourceLabel:"Garmin Connect"},"Tjelesna masa");
      else weightChart.innerHTML=history.length?'<div class="empty-chart">Dostupno je jedno vaganje; trend će se prikazati nakon sljedećeg.</div>':'<div class="empty-chart">Garmin nema vaganja za odabrano razdoblje.</div>';
      $("weight-history").innerHTML=history.length?history.slice(-6).reverse().map(row=>`<div class="weight-history-item"><span>${escapeHtml(fmtDate(row.date))}</span><b>${row.weightKg==null?"—":`${num(row.weightKg,1)} kg`}</b></div>`).join(""):'<div class="quiet">Nema dodatnih mjerenja.</div>';
  }

    const ecg=data.ecg||{},readings=ecg.readings||[],latestEcg=ecg.latest;
    ecgSelectionController?.abort();ecgReadingsById=new Map(readings.filter(row=>row.id!=null).map(row=>[String(row.id),row]));ecgDetailsById.clear();selectedEcgId=null;
    $("ecg-count").textContent=`${num(readings.length)} očitanja`;
    if(latestEcg?.id){
      ecgReadingsById.set(String(latestEcg.id),latestEcg);
      if(partial&&!ecg.waveform){
        // A partial profile cannot establish that the detail itself is empty.
        // Show its summary without an extra request; only an explicit selection retries.
        selectedEcgId=String(latestEcg.id);
        renderEcgSignal(latestEcg,null,false,"Detalji nisu potpuno učitani. Ponovno odaberi očitanje za provjeru signala.");
      }else{
        ecgDetailsById.set(String(latestEcg.id),{reading:latestEcg,waveform:ecg.waveform||null});
        void selectEcgReading(latestEcg.id);
      }
    }else renderEcgSignal(null,null,false,"Nema ECG očitanja u Garmin Connectu.");
    renderEcgReadingList();
  };
  let garminProfileController=null;
  const loadGarminProfile=async(target,forceRefresh=false)=>{
    garminProfileController?.abort();const controller=new AbortController();garminProfileController=controller;
    showEconomy(target,"loading");
    ecgSelectionController?.abort();ecgReadingsById=new Map();ecgDetailsById.clear();selectedEcgId=null;$("ecg-readings").innerHTML='<div class="loading">Učitavam dostupna očitanja…</div>';
    $("gear-inventory-summary").innerHTML='<div class="loading">Učitavam Garminovu opremu…</div>';
    $("gear-retired-details").open=false;
    $("gear-retired-details").hidden=true;
    $("gear-retired-list").replaceChildren();
    $("gear-retired-count").textContent="—";
    $("race-predictions-date").textContent="—";
    $("personal-records-count").textContent="—";
    $("gear-active-list").innerHTML="";$("race-predictions-grid").innerHTML='<div class="loading">Učitavam procjene…</div>';
    $("personal-records-grid").innerHTML='<div class="loading">Učitavam Garminove rekorde…</div>';
    $("ecg-rhythm").textContent="Učitavam ECG očitanja…";
    if (!v1) {
      $("weight-latest").textContent="—";
    $("weight-date").textContent="—";$("weight-change").textContent="";$("weight-context").textContent="Učitavam vaganja…";
    $("weight-history").replaceChildren();disposeChartsInside($("weight-chart"));$("weight-chart").replaceChildren();
    }
    $("ecg-count").textContent="Garmin Connect";$("ecg-date").textContent="";
    $("ecg-heart-rate").textContent="—";$("ecg-hrv").textContent="—";$("ecg-sample-count").textContent="";
    disposeChartsInside($("ecg-waveform-chart"));$("ecg-waveform-chart").replaceChildren();
    try{
      const result=await getGarminProfile(target,forceRefresh,controller.signal);
      if(controller.signal.aborted||dateInput.value!==target){
        if(garminProfileController===controller && secondaryDates.get("profile")===target)secondaryDates.delete("profile");
        return;
      }
      if(result.data.date!==target)throw new Error("Datum profila ne odgovara odabranom danu.");
      latestGarminProfile=result.data;renderGarminProfile(result.data,result.partial===true);
    }catch(error){
      if(garminProfileController===controller && secondaryDates.get("profile")===target)secondaryDates.delete("profile");
      if(error.name==="AbortError"||controller.signal.aborted)return;
      if(dateInput.value!==target)return;
      $("gear-inventory-summary").innerHTML=`<div class="error">${escapeHtml(error.message||"Garmin Connect nije dostupan.")}</div>`;
      $("gear-active-list").innerHTML="";$("race-predictions-grid").innerHTML='<div class="empty-chart">Garminove procjene trenutačno nisu dostupne.</div>';
      $("personal-records-grid").innerHTML='<div class="empty-chart">Osobni rekordi trenutačno nisu dostupni.</div>';
      showEconomy(target,"error");
      if (!v1) { $("weight-latest").textContent="—";$("weight-context").textContent="Garminova vaganja trenutačno nisu dostupna."; }
      $("ecg-rhythm").textContent="ECG trenutačno nije dostupan";$("ecg-date").textContent=error.message||"Provjeri lokalnu Garmin Connect sesiju.";
      $("ecg-waveform-chart").innerHTML='<div class="empty-chart">Nije moguće učitati Garminova ECG očitanja.</div>';
    }
  };
  const renderTrainingWeek=payload=>{
    const training=payload.normalized?.training||{},activitySource=payload.sources?.activities;
    const observedCount=Number(training.runCount7d)||0;
    const activityUnavailable=activitySource?.ok===false,emptyPartial=activitySource?.partial&&observedCount===0;
    const trainingLoad=activityUnavailable||emptyPartial?null:training.trainingLoad7d;
    const runDistance=activityUnavailable||emptyPartial?null:training.runDistance7dKm;
    const countLabel=activitySource?.partial?'Najmanje zabilježenih trčanja':'Broj trčanja';
    $("training-week-summary").innerHTML=`<a class="today-hero-link" href="#training-load">Zadnjih 7 dana · opterećenje ${num(trainingLoad,0)} · ${num(runDistance,1)} km · ${countLabel}: ${activityUnavailable||emptyPartial?'—':num(observedCount)} ↗</a>`;

  };
  const sourceNames={profile:"Garmin profil",dailySummaries:"Dnevni sažeci",sleep:"San · danas",sleepHistory:"Povijest sna",bodyBattery:"Body Battery · dnevni izvještaji",bodyBatteryIntraday:"Body Battery · mjerenja tijekom dana",heartRate:"Puls",hrv:"HRV",stress:"Stres",steps:"Koraci",hydration:"Hidratacija",spo2:"SpO₂",activities:"Aktivnosti",fitnessAge:"Dob kondicije",heartRateZones:"Pulsne zone",wellnessActivity:"Zdravstveni sažeci",activityDetail:"Detalji zadnje aktivnosti",activityWorkout:"Strukturirani Garmin trening",garminTraining:"Garminove napredne metrike",runnaCalendar:"Runna kalendar",runnaArchive:"Lokalna arhiva plana"};
  const renderSourceAvailability=sources=>{
    const status=$("api-status"),heroMeta=status?.parentElement;
    if(!status||!heroMeta)return;
    let warning=$("source-warning");
    if(!warning){warning=document.createElement("a");warning.id="source-warning";warning.className="source-warning";warning.href="#data-sources";warning.setAttribute("aria-label","Otvori status Garminovih izvora");status.insertAdjacentElement("afterend",warning);}
    const affected=Object.entries(sources||{}).filter(([,source])=>source.configured!==false&&(!source.ok||source.partial));
    warning.hidden=affected.length===0;
    warning.textContent=!affected.length?"":sources?.activities?.ok===false?"Povijest aktivnosti nije dostupna":sources?.activities?.partial?"Povijest aktivnosti je djelomična":`Djelomični podaci · ${num(affected.length)} izvora`;
    if(affected.some(([,source])=>source.status===429))warning.textContent="Garmin privremeno ograničava osvježavanje";
    warning.title=affected.map(([key,source])=>`${sourceNames[key]||key}: ${source.freshness==="stale"?"posljednji dostupni podatak":source.partial?"djelomično":source.message||"nije dostupno"}`).join("\n");
  };
  const renderSchedule=(s,fetchedAt)=>{
    if(!s?.configured || !s.ok){
      const summary=s?.configured?"Runna kalendar trenutačno nije dostupan.":"Runna kalendar nije povezan.";
      $("schedule").innerHTML='<div class="schedule-empty"><p class="next-title">' +summary+'</p><a class="runna-link" href="#data-sources">Izvori podataka</a></div>';
      return;
    }
    const durationText=e=>{
      const range=e?.durationRangeSeconds;
      if(Array.isArray(range)&&range.length===2&&range.every(x=>Number.isFinite(Number(x))))return duration(range[0])+'–'+duration(range[1]);
      return e?.durationSeconds?duration(e.durationSeconds):"";
    };
    const distanceText=e=>{
      const distance=overviewDistance(e);
      if(distance!=null){
        const total=num(distance,1)+" km";
        if(e.distanceStatus==="total_inferred_from_interval_title"&&e.intervalDistanceKm!=null)return total+" ukupno · interval "+num(e.intervalDistanceKm,1)+" km";
        return total;
      }
      if(e?.distanceStatus==="interval_only"&&e.intervalDistanceKm!=null)return "Interval "+num(e.intervalDistanceKm,1)+" km · ukupno nije navedeno";
      if(e?.distanceStatus==="ambiguous")return "Ukupna udaljenost nije sigurna";
      return "";
    };
    const safeRunnaUrl=e=>{
      try{const u=new URL(e?.runnaUrl);return u.protocol==="https:"&&u.hostname==="club.runna.com"?u.href:""}catch{return""}
    };
    const planStat=(label,p)=>{
      if(p?.runCount==null)return "";
      const count=Number(p.runCount)||0,coverage=Number(p.distanceCoverage)||0;
      const km=p.knownDistanceKm==null?"":num(p.knownDistanceKm,1)+" km";
      const coverageNote=count&&coverage<count?"Udaljenost za "+coverage+"/"+count:"";
      return '<div class="plan-window"><span>'+escapeHtml(label)+'</span><strong>'+escapeHtml(count+(count===1?" trčanje":" trčanja")+(km?" / "+km:""))+'</strong>'+(coverageNote?'<small>'+escapeHtml(coverageNote)+'</small>':"")+'</div>';
    };
    const details=e=>{
      const desc=String(e?.description||"").trim();
      if(!desc)return "";
      return '<details class="run-info"><summary>Plan treninga i upute</summary><div>'+escapeHtml(desc)+'</div></details>';
    };
    const row=(e,index)=>{
      const meta=[distanceText(e),durationText(e),e.allDay?"":fmtDateTime(e.start)].filter(Boolean).join(" · ");
      return '<div class="schedule-row" data-zebra="'+(index%2===0?"odd":"even")+'"><div class="schedule-day">'+escapeHtml(fmtIsoDay(e.date))+'</div><div class="schedule-entry"><div class="schedule-name">'+escapeHtml(workoutTitle(e.title))+'</div><div class="schedule-meta">'+escapeHtml(meta||"Detalji nisu navedeni")+'</div>'+details(e)+'</div></div>';
    };
    const next=s.nextRun;
    const upcoming=(s.upcomingRuns||[]).slice(1);
    const nextRow=upcoming.length?row(upcoming[0],0):"";
    const laterRows=upcoming.slice(1).map((event,index)=>row(event,index+1)).join("");
    const rows=nextRow+(laterRows?'<details class="run-info schedule-more"><summary>Ostali planirani treninzi</summary>'+laterRows+'</details>':"");
    const start=s.referenceDate||zagrebToday();
    const windowStats=days=>overviewWindow(s["plan"+days+"d"],s.upcomingRuns||[],start,isoShift(start,days-1));
    const planStats=[planStat("Sljedećih 7 dana",windowStats(7)),planStat("Sljedećih 14 dana",windowStats(14))].filter(Boolean).join("");
    const stats=planStats?'<div class="schedule-summary">'+planStats+'</div>':"";
    if(next){
      const timestamp=runnaTimestamp(fetchedAt);
      const context=timestamp ? "Dohvat "+timestamp : "Od "+fmtIsoYearDay(start);
      const nextDuration=durationText(next),href=safeRunnaUrl(next);
      const distance=overviewDistance(next);
      const title=workoutTitle(next.title);
      const facts=[distance!=null&&!/\d\s*km\b/i.test(title)?distanceText(next):"",
        nextDuration&&"Procjena "+nextDuration].filter(Boolean);
      const instructions=instructionLines(next,!!next.durationRangeSeconds);
      const nextDetails=instructions.length?'<ol class="run-steps" aria-label="Izvorne Runna upute">'+
        instructions.map(line=>'<li>'+escapeHtml(line)+'</li>').join("")+'</ol>':"";
      const link=href?'<a class="runna-link" href="'+escapeHtml(href)+'" target="_blank" rel="noopener noreferrer">Otvori trening u Runni ↗</a>':"";
      const dateText=[fmtIsoDay(next.date),next.allDay?"":fmtDateTime(next.start)].filter(Boolean).join(" · ");
      const factItems=facts.map(f=>`<span>${escapeHtml(f)}</span>`).join("");
      $("schedule").innerHTML=`
        <div class="next-run">
          <div class="section-note" id="schedule-context">Runna · aktualni raspored · ${escapeHtml(context)}</div>
          <div class="schedule-kicker">Sljedeće planirano trčanje</div>
          <div class="next-title">${escapeHtml(title)}</div>
          <div class="next-date">${escapeHtml(dateText)}</div>
          ${factItems?`<div class="next-facts">${factItems}</div>`:""}
          ${nextDetails}
          ${link?`<div class="next-actions">${link}</div>`:""}
        </div>
        <div class="schedule-list">${stats}${rows||'<div class="quiet">Nema drugih nadolazećih trčanja.</div>'}</div>`;
      return;
    }
    const otherEvents=(s.upcomingEvents||[]).length;
    $("schedule").innerHTML='<div class="schedule-empty"><p class="next-title">Nema nadolazećih trčanja u Runni.</p>'+
      (otherEvents?'<p class="quiet">Ostale planirane sesije: '+num(otherEvents)+'</p>':"")+'</div>';
  };
  const renderPlanActual=(summary,activitySource)=>{
    if(!summary){
      for(const id of ["planned30-count","matched30-count","match-rate","actual30-distance",
        "planned14-count","planned14-distance","planned14-coverage","plan-archive-count","plan-actual-asof"]){
        $(id).textContent="—";
      }
      for(const id of ["plan30-coverage-note","plan-archive-start","plan-match-note"])$(id).textContent="";
      $("plan-archive-note").textContent="Runna arhiva nije dostupna.";
      $("plan-actual-weeks").innerHTML='<tr><td colspan="5" class="quiet">Nije moguće učitati lokalnu Runna arhivu.</td></tr>';
      return;
    }
    const past=summary.past30d||{},next=summary.next14d||{};
    const expectedDays=Number(past.expectedDays)||30;
    const archiveDate=summary.archiveStartDate?Date.parse(`${String(summary.archiveStartDate).slice(0,10)}T12:00:00Z`):NaN;
    const targetDate=Date.parse(`${dateInput.value}T12:00:00Z`);
    const windowStart=new Date(targetDate);windowStart.setUTCDate(windowStart.getUTCDate()-expectedDays+1);
    const coverageStart=Number.isFinite(archiveDate)?Math.max(archiveDate,windowStart.getTime()):NaN;
    const fallbackCovered=Number.isFinite(coverageStart)&&Number.isFinite(targetDate)?Math.max(0,Math.min(expectedDays,Math.floor((targetDate-coverageStart)/86400000)+1)):0;
    const coveredDays=past.coveredDays==null?fallbackCovered:Number(past.coveredDays)||0;
    const pastCoverageComplete=past.coverageComplete===true||(past.coverageComplete==null&&fallbackCovered>=expectedDays);
    const archiveDateLabel=summary.archiveStartDate?`Runna arhiva od ${fmtIsoDay(summary.archiveStartDate)}`:"Još nema spremljenih planova";
    $("plan-archive-note").textContent=pastCoverageComplete
      ?`${archiveDateLabel} · pokriveno ${num(coveredDays)}/${num(expectedDays)} dana`
      :archiveDateLabel;

    const unavailable=pastCoverageComplete?"—":"Nedostupno";
    $("planned30-count").textContent=pastCoverageComplete?num(past.plannedRunCount):unavailable;
    $("matched30-count").textContent=activitySource?.ok===false?"Nedostupno":activitySource?.partial?"Nepotpuno":pastCoverageComplete?num(past.matchedRunCount):unavailable;
    $("match-rate").textContent=activitySource?.ok===false?"Nedostupno":activitySource?.partial?"Nije pouzdano":!pastCoverageComplete||past.matchRatePct==null?unavailable:num(past.matchRatePct,0)+"%";
    $("actual30-distance").textContent=activitySource?.ok===false?"Nedostupno":past.actualDistanceKm==null?(Number(past.actualRunCount)?"Udaljenost —":activitySource?.partial?"Nepotpuna povijest":"Nema trčanja"):`${activitySource?.partial?"≥ ":""}${num(past.actualDistanceKm,1)} km`;
    const coverage=pastCoverageComplete?"":`Runna arhiva pokriva ${num(coveredDays)}/${num(expectedDays)} dana. `;
    $("plan30-coverage-note").textContent=coverage+(activitySource?.ok===false
      ?"Garminova povijest nije dostupna za usporedbu."
      :activitySource?.partial?`Djelomična povijest · najmanje ${num(past.actualRunCount)} trčanja.`
      :`Garmin · ${num(past.actualRunCount)} trčanja${!pastCoverageComplete||past.plannedDistanceKm==null?"":` · planirano ${num(past.plannedDistanceKm,1)} km`}`);

    const nextCount=Number(next.plannedRunCount)||0,knownDistance=Number(next.knownDistanceCount)||0;
    $("planned14-count").textContent=nextCount?num(nextCount):"Nema treninga";
    $("planned14-distance").textContent=next.plannedDistanceKm==null?(nextCount?"Udaljenost nije navedena":"—"):num(next.plannedDistanceKm,1)+" km";
    $("planned14-coverage").textContent=nextCount?num(knownDistance)+"/"+num(nextCount):"—";
    $("plan-archive-count").textContent=num(summary.archivedPlanCount);
    $("plan-archive-start").textContent=summary.archiveStartDate
      ?"Spremljeni Runna treninzi"
      :"Brojat će se Runna treninzi nakon prvog uspješnog spremanja.";
    $("plan-match-note").textContent=!pastCoverageComplete
      ?"Za uparivanje je potreban plan za cijelo razdoblje."
      :past.plannedRunCount
        ?"Za neupareno trčanje ishod ostaje nepoznat."
        :"Nema Runna planova za usporedbu u zadnjih 30 dana.";

    // The archive query ends 13 days after the selected day, even when
    // the server returns the calendar boundaries of an additional full week.
    const asOf=dateInput.value,through=isoShift(asOf,13);
    const weeks=(summary.weeks||[]).filter(w=>w.start<=through);
    $("plan-actual-asof").textContent="Status do "+fmtIsoDay(asOf);
    $("plan-actual-weeks").innerHTML=weeks.length?weeks.map(w=>{
      const plannedCount=Number(w.plannedRunCount)||0,actualCount=Number(w.actualRunCount)||0;
      const futureWeek=String(w.start)>asOf;
      const partialWeek=w.end>through;
      const planKnown=w.planCoverageComplete===true||(w.planCoverageComplete==null&&summary.archiveStartDate&&String(summary.archiveStartDate)<=String(w.start));
      const dueCount=Number(w.duePlannedRunCount??(futureWeek?0:plannedCount))||0;
      const todayCount=Number(w.todayPlannedRunCount)||0;
      const upcomingCount=Number(w.upcomingPlanCount??(futureWeek?plannedCount:0))||0;
      const matchedDue=Number(w.matchedDueRunCount??w.matchedRunCount)||0;
      const matchedToday=Number(w.matchedTodayRunCount)||0;
      const planText=!planKnown?"Nije u arhivi":plannedCount?num(plannedCount):"Nema plana";
      const plannedKm=!planKnown?"—":w.plannedDistanceKm==null?(plannedCount?"Nije navedeno":"—"):num(w.plannedDistanceKm,1)+" km";
      let statusText;
      if(!planKnown)statusText="Nije usporedivo";
      else if(futureWeek)statusText=plannedCount?"Nadolazi":partialWeek?"Do tada nema zapisa":"Nema planiranih treninga";
      else if(activitySource?.ok===false||!plannedCount)statusText="—";
      else{
        const parts=[];
        if(dueCount)parts.push(`Upareno ${num(matchedDue)}/${num(dueCount)} dospjelih`);
        if(todayCount)parts.push(`Danas ${num(matchedToday)}/${num(todayCount)}`);
        if(upcomingCount)parts.push(`Nadolazi ${num(upcomingCount)}`);
        statusText=activitySource?.partial?`Djelomična Garminova povijest · u dostupnim zapisima ${num(matchedDue)}/${num(dueCount)} dospjelih`:parts.join(" · ")||"Plan je zabilježen";
      }
      let actualText;
      if(futureWeek)actualText="Još nije dospjelo";
      else if(activitySource?.ok===false)actualText="Garminova povijest nije dostupna";
      else if(actualCount)actualText=`${activitySource?.partial?"Najmanje ":""}${num(actualCount)} trč. · ${w.actualDistanceKm==null?"udaljenost nije dostupna":`${num(w.actualDistanceKm,1)} km`}`;
      else actualText=activitySource?.partial?"Nema trčanja u dostupnom uzorku":"Nema zabilježenih trčanja";
      const rowClass=!planKnown?"plan-week-unknown":futureWeek?"plan-week-future":"";
      const limit=partialWeek?`<br><small>Plan je obuhvaćen do ${escapeHtml(fmtIsoDay(through))}</small>`:"";
      return `<tr class="${rowClass}"><td data-label="Tjedan">${escapeHtml(fmtIsoDay(w.start))} — ${escapeHtml(fmtIsoDay(w.end))}${limit}</td><td data-label="Runna plan">${escapeHtml(planText)}</td><td data-label="Planirana udaljenost">${escapeHtml(plannedKm)}</td><td data-label="Status plana">${escapeHtml(statusText)}</td><td data-label="Garmin izvedba">${escapeHtml(actualText)}</td></tr>`;
    }).join(""):'<tr><td colspan="5" class="quiet">Još nema tjednog pregleda Runna plana.</td></tr>';
  };
  const renderCalendarDayDetail=day=>{
    const host=$("calendar-day-detail");
    if(!day){host.innerHTML='<div class="calendar-day-empty">Odaberi dan da vidiš zabilježena trčanja i njihove sažetke.</div>';return}
    const sessions=Array.isArray(day.sessions)?day.sessions:[],count=day.count==null?null:Number(day.count)||0,isFuture=!day.conflict&&day.count==null&&day.distanceKm==null,km=day.distanceKm==null?null:Number(day.distanceKm),dateLabel=fmtIsoDay(day.date);
    const partialHistory=lastDashboardPayload?.sources?.activities?.partial===true;
    const daySummary=day.conflict?"Nepouzdani zapisi aktivnosti":isFuture?"Budući dan":count?`${partialHistory?"Najmanje ":""}${num(count)} ${count===1?"trčanje":"trčanja"} · ${km==null?"udaljenost nije zabilježena":`${num(km,1)} km`}`:partialHistory?"Nema zapisa · povijest djelomična":"Bez zabilježenog trčanja";
    const rows=sessions.map(activity=>{
      const id=activity.id==null?"":String(activity.id),distance=activity.distanceMeters,meta=[Number.isFinite(distance)&&distance>=0?`${num(distance/1000,2)} km`:"udaljenost nije zabilježena",activity.durationSeconds!=null?duration(activity.durationSeconds,true):null,activity.paceSecondsPerKm!=null?pace(activity.paceSecondsPerKm):null,activity.avgHeartRate!=null?`${num(activity.avgHeartRate)} bpm`:null].filter(Boolean).join(" · ");
      const title=activity.name||humanType(activity.type);
      return `<button type="button" class="calendar-run-item" data-calendar-activity-id="${escapeHtml(id)}"${id?"":" disabled"} aria-label="Otvori detalje aktivnosti ${escapeHtml(title)}"><span class="calendar-run-icon" aria-hidden="true">↗</span><span class="calendar-run-copy"><b>${escapeHtml(title)}</b><small>${escapeHtml(meta||"Garminov sažetak aktivnosti")}</small></span><span class="calendar-run-action">Detalji</span></button>`;
    }).join("");
    host.innerHTML=`<div class="calendar-day-head"><div><span class="calendar-day-kicker">Odabrani dan</span><h4>${escapeHtml(dateLabel)}</h4></div><span class="badge">${escapeHtml(daySummary)}</span></div>${rows?`<div class="calendar-run-list">${rows}</div>`:""}`;
  };
  const renderTrainingPatterns=(t,activitySource,payloadDate)=>{
    const pattern=t.trainingPatterns||{},days=pattern.dailyRunCalendar||[],calendar=$("training-calendar");
    const note=$("training-pattern-note");
    if(activitySource?.ok===false){
      note.textContent="Garmin povijest aktivnosti nije dostupna";
      calendar.innerHTML='<div class="quiet calendar-unavailable">Kalendar čeka Garmin zapise.</div>';
      calendarDaysByDate=new Map();calendarActivitiesById=new Map();selectedCalendarDate=null;renderCalendarDayDetail(null);
      ["pattern-distance-28","pattern-run-days","pattern-run-count","pattern-longest-run","run-monotony","run-strain","all-monotony","all-strain"].forEach(id=>$(id).textContent="—");
      $("run-pattern-context").textContent="Load nije dostupan.";$("all-pattern-context").textContent="Load nije dostupan.";
      return;
    }
    note.textContent=activitySource?.partial?"Djelomična Garmin povijest · prazni dani mogu biti bez zapisa":"Garmin aktivnosti · zadnjih 13 tjedana";
    const maxKm=Math.max(0,...days.map(day=>Number(day.distanceKm)||0));
    calendarDaysByDate=new Map(days.map(day=>[String(day.date).slice(0,10),day]));calendarActivitiesById=new Map();
    calendar.innerHTML=Array.from({length:13},(_,week)=>{
      const column=days.slice(week*7,week*7+7),first=column[0];
      if(!first)return '<div class="calendar-week"></div>';
      const firstDate=new Date(`${first.date}T12:00:00`),previousWeek=days[(week-1)*7];
      const previousMonth=previousWeek?new Date(`${previousWeek.date}T12:00:00`).getMonth():-1;
      const monthLabel=week===0||firstDate.getMonth()!==previousMonth?firstDate.toLocaleDateString("hr-HR",{month:"short"}):"";
      return '<div class="calendar-week"><span class="calendar-month">'+escapeHtml(monthLabel)+'</span>'+column.map((day,weekday)=>{
        const km=day.distanceKm==null?null:Number(day.distanceKm)||0,count=day.count==null?null:Number(day.count)||0;
        const sessions=Array.isArray(day.sessions)?day.sessions:[];sessions.forEach(activity=>{if(activity?.id!=null)calendarActivitiesById.set(String(activity.id),activity)});
        const level=km==null?0:km>0&&maxKm?Math.min(4,Math.max(1,Math.ceil(km/maxKm*4))):count>0?1:0;
        const isFuture=!day.conflict&&day.count==null&&day.distanceKm==null,dateLabel=fmtIsoDay(day.date),text=day.conflict?`${dateLabel} · nepouzdani zapisi aktivnosti`:isFuture?`${dateLabel} · budući dan`:count?`${dateLabel} · ${activitySource?.partial?"najmanje ":""}${num(count)} ${count===1?"trčanje":"trčanja"} · ${km==null?"udaljenost nije zabilježena":`${num(km,1)} km`}`:activitySource?.partial?`${dateLabel} · nema zapisa u djelomičnoj povijesti`:`${dateLabel} · bez zabilježenog trčanja`;
        const isSelected=String(day.date).slice(0,10)===selectedCalendarDate,index=week*7+weekday;
        return `<button type="button" class="calendar-day" data-date="${escapeHtml(day.date)}" data-level="${level}" data-week="${week}" data-weekday="${weekday}" data-calendar-index="${index}" aria-pressed="${isSelected}" aria-label="${escapeHtml(text)}${isFuture?"":". Odaberi dan za pregled trčanja."}" title="${escapeHtml(text)}"${isFuture?" disabled":""} tabindex="${isSelected?0:-1}"></button>`;
      }).join("")+'</div>';
    }).join("");
    selectedCalendarDate=calendarDaysByDate.has(selectedCalendarDate)?selectedCalendarDate:(calendarDaysByDate.has(payloadDate)?payloadDate:days.filter(day=>day.count>0).at(-1)?.date||null);
    calendar.querySelectorAll(".calendar-day").forEach(button=>{const selected=button.dataset.date===selectedCalendarDate;button.setAttribute("aria-pressed",String(selected));button.tabIndex=selected?0:-1});
    renderCalendarDayDetail(calendarDaysByDate.get(selectedCalendarDate));
    const recent=pattern.last28Days||{};
    $("pattern-distance-28").textContent=recent.distanceKm==null?"—":`${num(recent.distanceKm,1)} km`;
    $("pattern-run-days").textContent=recent.runDays==null?"—":`${num(recent.runDays)} / 28`;
    $("pattern-run-count").textContent=recent.runCount==null?"—":num(recent.runCount);
    const longest=$("pattern-longest-run");longest.textContent=recent.longestRunKm==null?"—":`${num(recent.longestRunKm,1)} km`;longest.title=recent.longestRunDate?fmtIsoDay(recent.longestRunDate):"";
    const load=pattern.loadPattern||{};
    const renderLoad=(sport,prefix)=>{
      const current=sport?.last7||{},previous=sport?.previous7||{};
      const noObservedActivity=activitySource?.partial&&Number(current.activityDays)===0;
      $(prefix+"-monotony").textContent=noObservedActivity||current.monotony==null?"—":num(current.monotony,2);
      $(prefix+"-strain").textContent=noObservedActivity||current.strain==null?"—":num(current.strain,1);
      let context;
      if(noObservedActivity)context="Povijest djelomična; nema zapisa za potvrdu nultog opterećenja.";
      else if(activitySource?.partial)context=`Samo zabilježene aktivnosti · povijest djelomična.${current.activityDays==null?"":` ${num(current.activityDays)} aktivnih dana.`}`;
      else if(!current.complete)context=`Nedostaje Garmin load za ${num((current.windowDays||7)-(current.coveredDays||0))} od ${num(current.windowDays||7)} dana.`;
      else if(current.monotony==null)context="Tjedni load je bez varijacije ili bez opterećenja; monotonija nije definirana.";
      else if(previous.monotony!=null)context=`Prethodni tjedan ${num(previous.monotony,2)} · ${num(current.activityDays)} aktivnih dana.`;
      else context=`${num(current.activityDays)} aktivnih dana · ${num(current.totalLoad,0)} load bodova.`;
      $(prefix+"-pattern-context").textContent=context;
    };
    renderLoad(load.running,"run");renderLoad(load.allActivities,"all");
  };
  const renderTrainingBalance=(balance,activitySource)=>{
    const current=balance?.current||{},previous=balance?.previous||{},currentRows=current.sports||[],previousRows=previous.sports||[];
    if(activitySource?.ok===false){
      $("training-balance-rows").innerHTML='<tr><td colspan="3" class="quiet">Garminova povijest aktivnosti trenutačno nije dostupna.</td></tr>';
      $("training-balance-coverage").textContent="Nedostupno";$("training-balance-note").textContent=activitySource.message||"Pokušaj ponovno nakon osvježavanja podataka.";return;
    }
    const byKey=new Map([...currentRows,...previousRows].map(row=>[row.key,row]));
    const order=[...byKey.keys()].sort((a,b)=>{
      const av=currentRows.find(row=>row.key===a),bv=currentRows.find(row=>row.key===b);
      return Number(bv?.durationSeconds||0)-Number(av?.durationSeconds||0)||String(byKey.get(a)?.label||a).localeCompare(String(byKey.get(b)?.label||b),"hr");
    });
    const rowsByWindow={current:new Map(currentRows.map(row=>[row.key,row])),previous:new Map(previousRows.map(row=>[row.key,row]))};
    const metricText=(row,key,coverageKey)=>{
      if(!row||row[key]==null)return "—";
      const value=key==="durationSeconds"?duration(row[key]):key==="distanceKm"?`${num(row[key],1)} km`:num(row[key],0);
      return Number(row[coverageKey])<Number(row.activityCount)?`${value} · ${num(row[coverageKey])}/${num(row.activityCount)} zapisa`:value;
    };
    const cell=(row)=>!row||activitySource?.partial&&Number(row.activityCount)===0?'<span class="sport-balance-empty">Nedovoljno zapisa</span>':`<strong>${activitySource?.partial?"≥ ":""}${num(row.activityCount)} ${Number(row.activityCount)===1?"aktivnost":"aktivnosti"}</strong><small>${escapeHtml(metricText(row,"durationSeconds","durationCoverage"))} · ${escapeHtml(metricText(row,"distanceKm","distanceCoverage"))}</small><small>Garmin load ${escapeHtml(metricText(row,"trainingLoad","loadCoverage"))}</small>`;
    $("training-balance-rows").innerHTML=order.length?order.map(key=>`<tr><td>${escapeHtml(byKey.get(key)?.label||key)}</td><td data-label="Zadnjih 7 dana">${cell(rowsByWindow.current.get(key))}</td><td data-label="Prethodnih 7 dana">${cell(rowsByWindow.previous.get(key))}</td></tr>`).join(""):activitySource?.partial?'<tr><td colspan="3" class="quiet">Nema zapisa u dostupnom uzorku; povijest je djelomična.</td></tr>':'<tr><td colspan="3" class="quiet">Nema zabilježenih aktivnosti u ova dva tjedna.</td></tr>';
    const count=Number(current.activityCount)||0,durationCoverage=Number(current.durationCoverage)||0,distanceCoverage=Number(current.distanceCoverage)||0,loadCoverage=Number(current.loadCoverage)||0;
    $("training-balance-coverage").textContent=activitySource?.partial?`Djelomična povijest${count?` · najmanje ${num(count)} aktivnosti`:""}`:count?`${durationCoverage}/${count} trajanje · ${distanceCoverage}/${count} udaljenost · ${loadCoverage}/${count} load`:"Nema aktivnosti";
    $("training-balance-note").textContent=`Trenutačni prozor ${fmtIsoDay(current.start)}–${fmtIsoDay(current.end)}; usporedba ${fmtIsoDay(previous.start)}–${fmtIsoDay(previous.end)}.${activitySource?.partial?" Garminov izvor je djelomičan pa prazni dani možda nemaju zapis.":""} Kilometraža je prikazana samo za aktivnosti s poznatom udaljenošću.`;
  };
  const renderWeeklyReview=(n,payload)=>{
    const training=n.training||{},activitySource=payload.sources?.activities,activityUnavailable=activitySource?.ok===false,partialHistory=activitySource?.partial===true,confirmedEmpty=activitySource?.ok===true&&!partialHistory&&activitySource.count===0,balance=training.trainingBalance||{},current=balance.current||{},previous=balance.previous||{},running=(current.sports||[]).find(row=>row.key==="running"),priorRunning=(previous.sports||[]).find(row=>row.key==="running"),sleepDebt=n.sleepDebt||{},targetSeconds=Number(payload.settings?.sleepTargetMinutes||n.sleep?.sleepTargetMinutes||480)*60,context=n.weeklyContext||{},rpe=context.rpe||{},events=context.lifeEvents||[],schedule=n.runnaSchedule||{},next=schedule.nextRun;
    $("weekly-review-range").textContent=`${fmtIsoDay(current.start||payload.date)} – ${fmtIsoDay(current.end||payload.date)} · usporedba s prethodnih 7 dana`;
    const runCount=running?.activityCount,runKm=running?.distanceKm,priorKm=priorRunning?.distanceKm;
    $("weekly-run-summary").textContent=activityUnavailable?"Povijest nije dostupna":confirmedEmpty?"0 trčanja":partialHistory&&Number(runCount)===0?"Nema zapisa u dostupnom uzorku":runCount==null?"Nema dovoljno zapisa":`${partialHistory?"Najmanje ":""}${num(runCount)} ${runCount===1?"trčanje":"trčanja"}${runKm==null?"":` · ${num(runKm,1)} km`}`;
    $("weekly-run-change").textContent=activityUnavailable?"Nije dostupna Garminova povijest":partialHistory?"Usporedba nije pouzdana · djelomična povijest":runKm==null||priorKm==null?"Nije dostupna potpuna usporedba":priorKm>0?`${runKm>=priorKm?"+":""}${num((runKm/priorKm-1)*100,0)}% kilometraže · prije ${num(priorKm,1)} km`:priorRunning?`Prethodno razdoblje: ${num(priorKm,1)} km`:"Kilometraža prethodnog tjedna nije dostupna";
    $("weekly-activity-summary").textContent=activityUnavailable?"Povijest nije dostupna":confirmedEmpty?"0 aktivnosti":partialHistory&&Number(current.activityCount)===0?"Nema zapisa u dostupnom uzorku":current.activityCount==null?"—":`${partialHistory?"Najmanje ":""}${num(current.activityCount)} aktivnosti`;
    $("weekly-activity-duration").textContent=activityUnavailable?"Povijest nije dostupna":confirmedEmpty?"0 min ukupno":partialHistory&&Number(current.activityCount)===0?"Ukupno trajanje nije moguće potvrditi":current.durationSeconds==null?"Trajanje nije dostupno":`${duration(current.durationSeconds)} ukupno${partialHistory?" · djelomična povijest":Number(current.durationCoverage)<Number(current.activityCount)?` · ${num(current.durationCoverage)}/${num(current.activityCount)} zapisa`:""}`;
    const averageSleep=sleepDebt.average7dSeconds,weeklyDebt=sleepDebt.debtSeconds;
    $("weekly-sleep-average").textContent=averageSleep==null?"—":duration(averageSleep);
    $("weekly-sleep-debt").textContent=weeklyDebt==null?"—":duration(weeklyDebt);
    $("weekly-rpe-average").textContent=rpe.average==null?"—":`${num(rpe.average,1)} / 10`;
    $("weekly-rpe-coverage").textContent=activityUnavailable?"Povijest aktivnosti nije dostupna":partialHistory?"Povijest djelomična; obuhvat osobnih ocjena nije potpun":`${num(rpe.recordedCount||0)} od ${num(rpe.coverageCount||0)} Garmin aktivnosti ima osobnu ocjenu`;
    const labels={sauna:"Sauna",illness:"Bolest",travel:"Putovanje",alcohol:"Alkohol",caffeine:"Kofein",stress:"Stres",physical_load:"Fizičko opterećenje",recovery:"Oporavak",other:"Ostalo"},grouped={};
    for(const item of events){const key=item.category||"other";grouped[key]??={count:0,maxImpact:0};grouped[key].count+=1;grouped[key].maxImpact=Math.max(grouped[key].maxImpact,Number(item.impact)||0)}
    $("weekly-event-count").textContent=`${num(events.length)} ${events.length===1?"događaj":"događaja"}`;
    $("weekly-events").innerHTML=Object.entries(grouped).length?Object.entries(grouped).map(([key,value])=>`<span class="weekly-event-chip">${escapeHtml(labels[key]||key)}${value.count>1?` <b>×${num(value.count)}</b>`:""} · do ${num(value.maxImpact)}/5</span>`).join(""):'<span class="quiet">Nema zabilježenih događaja u ovom prozoru.</span>';
    $("weekly-next-run-title").textContent=next?.title||"Nema budućeg treninga u Runna feedu";
    $("weekly-next-run-date").textContent=next?`${schedule.referenceDate&&schedule.referenceDate!==payload.date?"Aktualni feed · ":""}${fmtIsoDay(next.date)}${next.distanceKm==null?"":` · ${num(next.distanceKm,1)} km`}${next.start?` · ${fmtDateTime(next.start)}`:""}`:"Plan nije dostupan ili nema nadolazećih treninga.";
    const belowTarget=averageSleep!=null && targetSeconds>0 && averageSleep<targetSeconds;
    $("weekly-guidance").hidden=!belowTarget;
    $("weekly-guidance").textContent=belowTarget?"Prosjek sna je ispod postavljenog cilja.":"";
  };
  const renderMonthlyReview=(n,payload)=>{
    const target=String(payload.date||"").slice(0,10),recentStart=isoShift(target,-27),previousStart=isoShift(target,-55),previousEnd=isoShift(target,-28),recentEnd=target;
    const dateLabel=value=>new Date(`${value}T12:00:00`).toLocaleDateString("hr-HR",{day:"2-digit",month:"short",year:"numeric"});
    $("monthly-review-range").textContent=`Prethodno ${dateLabel(previousStart)}–${dateLabel(previousEnd)} · zadnje ${dateLabel(recentStart)}–${dateLabel(recentEnd)}`;
    const period=(rows,key,start,end,aggregate)=>{
      const byDate=new Map((rows||[]).filter(row=>row?.date>=start&&row?.date<=end&&row?.[key]!=null&&Number.isFinite(Number(row[key]))).map(row=>[String(row.date).slice(0,10),Number(row[key])]));
      const values=[...byDate.values()];
      return {value:values.length>=14?aggregate(values):null,count:values.length};
    };
    const mean=values=>values.reduce((sum,value)=>sum+value,0)/values.length;
    const median=values=>{const sorted=[...values].sort((a,b)=>a-b),middle=Math.floor(sorted.length/2);return sorted.length%2?sorted[middle]:(sorted[middle-1]+sorted[middle])/2};
    const sleepRows=n.sleep?.history||[],trends=n.recoveryTrends||[];
    const metrics=[
      {label:"Prosječno trajanje sna",unit:"",key:"totalSeconds",rows:sleepRows,aggregate:mean,format:value=>duration(value),delta:value=>`${value>0?"+":value<0?"−":""}${duration(Math.abs(value))}`},
      {label:"HRV · medijan",unit:" ms",key:"hrv",rows:trends,aggregate:median,format:value=>`${num(value)} ms`,delta:value=>`${value>0?"+":value<0?"−":""}${num(Math.abs(value))} ms`},
      {label:"Puls u mirovanju · medijan",unit:" bpm",key:"restingHeartRate",rows:trends,aggregate:median,format:value=>`${num(value)} bpm`,delta:value=>`${value>0?"+":value<0?"−":""}${num(Math.abs(value))} bpm`},
    ];
    const highlights=[];
    const cards=metrics.map(metric=>{
      const recent=period(metric.rows,metric.key,recentStart,recentEnd,metric.aggregate),previous=period(metric.rows,metric.key,previousStart,previousEnd,metric.aggregate),comparable=recent.value!=null&&previous.value!=null,change=comparable?recent.value-previous.value:null;
      if(comparable)highlights.push(`${metric.label.replace(" · medijan","")} ${change===0?"bez promjene":metric.delta(change)}`);
      return `<article class="monthly-review-card"><span>${metric.label}</span><b>${recent.value==null?"Nedovoljno podataka":metric.format(recent.value)}</b><small>Zadnje: ${recent.count}/28 dana${previous.value==null?` · prethodno ${previous.count}/28`:`<br>Prethodno: ${metric.format(previous.value)} · ${previous.count}/28 dana`}</small><small class="monthly-period-delta">${comparable?`Promjena: ${change===0?"bez promjene":metric.delta(change)}`:"Usporedba nije dostupna · potrebno je 14 mjerenja po razdoblju"}</small></article>`;
    });
    const activitySource=payload.sources?.activities,activityUnavailable=activitySource?.ok===false,activityComparison=n.training?.activityComparison28d||{},recentActivityWindow=activityComparison.recent||{},previousActivityWindow=activityComparison.previous||{},sourceComplete=activitySource?.ok===true&&!activitySource?.partial;
    const recentSports=recentActivityWindow.sports||[],previousSports=previousActivityWindow.sports||[],sportMap=new Map([...recentSports,...previousSports].map(row=>[row.key,row]));
    const sportOrder=(activityUnavailable?[]:[...sportMap.keys()]).sort((a,b)=>{
      const currentA=recentSports.find(row=>row.key===a),currentB=recentSports.find(row=>row.key===b);
      return Number(currentB?.durationSeconds||0)-Number(currentA?.durationSeconds||0)||String(sportMap.get(a)?.label||a).localeCompare(String(sportMap.get(b)?.label||b),"hr");
    });
    const countFor=row=>{
      if(!row)return sourceComplete?0:null;
      const count=Number(row.activityCount)||0;
      return activitySource?.partial&&count===0?null:count;
    };
    const completeMetric=(row,metric,coverage)=>{
      const count=Number(row?.activityCount)||0;
      if(count===0&&sourceComplete)return 0;
      if(activitySource?.partial&&count===0)return null;
      if(!row||Number(row[coverage])<count||row[metric]==null)return null;
      return Number(row[metric]);
    };
    const signed=(value,format)=>value===0?"bez promjene":`${value>0?"+":"−"}${format(Math.abs(value))}`;
    const formatCount=value=>`${num(value)} ${value===1?"aktivnost":"aktivnosti"}`;
    const periodText=(row,count,key)=>{
      if(count==null)return "Zapisi nisu potpuni";
      if(count===0)return "0 aktivnosti";
      const parts=[formatCount(count)],seconds=completeMetric(row,"durationSeconds","durationCoverage");
      if(seconds!=null)parts.push(duration(seconds));
      else if(row?.durationCoverage)parts.push(`${num(row.durationCoverage)}/${num(count)} trajanje`);
      if(key!=="sauna"){
        const km=completeMetric(row,"distanceKm","distanceCoverage");
        if(km!=null&&km>0)parts.push(`${num(km,1)} km`);
        else if(row?.distanceCoverage)parts.push(`${num(row.distanceCoverage)}/${num(count)} udaljenost`);
      }
      return `${activitySource?.partial?"Najmanje ":""}${parts.join(" · ")}${activitySource?.partial?" · djelomična povijest":""}`;
    };
    const sportCards=sportOrder.map(key=>{
      const recent=recentSports.find(row=>row.key===key),previous=previousSports.find(row=>row.key===key),label=sportMap.get(key)?.label||key;
      const recentCount=countFor(recent),previousCount=countFor(previous),changes=[];
      if(sourceComplete&&recentCount!=null&&previousCount!=null){
        const countDelta=recentCount-previousCount;
        changes.push(`aktivnosti ${signed(countDelta,value=>num(value))}`);
        const recentDuration=completeMetric(recent,"durationSeconds","durationCoverage"),previousDuration=completeMetric(previous,"durationSeconds","durationCoverage");
        if(recentDuration!=null&&previousDuration!=null)changes.push(`trajanje ${signed(recentDuration-previousDuration,value=>duration(value))}`);
        if(key!=="sauna"){
          const recentKm=completeMetric(recent,"distanceKm","distanceCoverage"),previousKm=completeMetric(previous,"distanceKm","distanceCoverage");
          if(recentKm!=null&&previousKm!=null&&(recentKm>0||previousKm>0))changes.push(`udaljenost ${signed(recentKm-previousKm,value=>`${num(value,1)} km`)}`);
        }
      }
      if(recentCount!=null&&previousCount!=null&&changes.length&&changes[0]!=="aktivnosti bez promjene")highlights.push(`${label}: ${changes[0]}`);
      const primary=recentCount==null?"Nedovoljno podataka":formatCount(recentCount);
      const comparisonText=changes.length?changes.join(" · "):activitySource?.partial?"Usporedba nije pouzdana · djelomična povijest":"Usporedba nije dostupna";
      return `<article class="monthly-review-card monthly-activity-card" data-sport="${escapeHtml(key)}"><span>${escapeHtml(label)}</span><b>${primary}</b><small>Zadnje 28 dana: ${escapeHtml(periodText(recent,recentCount,key))}</small><small>Prethodno: ${escapeHtml(periodText(previous,previousCount,key))}</small><small class="monthly-period-delta">Promjena: ${escapeHtml(comparisonText)}</small></article>`;
    });
    if(activityUnavailable){
      sportCards.push(`<article class="monthly-review-card monthly-activity-card"><span>Garmin aktivnosti</span><b>Nedostupno</b><small>${escapeHtml(activitySource.message||"Povijest aktivnosti trenutačno nije dostupna.")}</small></article>`);
    }else if(!sportOrder.length&&activitySource?.partial){
      sportCards.push('<article class="monthly-review-card monthly-activity-card"><span>Garmin aktivnosti</span><b>Nepotpuna povijest</b><small>Ne mogu potvrditi da u uspoređivanim razdobljima nije bilo aktivnosti.</small></article>');
    }else if(!sportOrder.length){
      sportCards.push('<article class="monthly-review-card monthly-activity-card"><span>Garmin aktivnosti</span><b>Nema aktivnosti</b><small>Nema zabilježenih aktivnosti u oba 28-dnevna razdoblja.</small></article>');
    }
    cards.push(...sportCards);
    $("monthly-review-grid").innerHTML=cards.join("");
    $("monthly-review-highlights").textContent=highlights.length?`Promjene prema prethodnom 28-dnevnom razdoblju: ${highlights.join(" · ")}. Pokrivenost je navedena uz svaku metriku; ovo je opis povijesti, ne procjena spremnosti.`:`Nema usporedivih promjena za istaknuti. Zdravstvene metrike traže najmanje 14 mjerenja po razdoblju; usporedba aktivnosti ovisi o pokriću Garminove povijesti.${activitySource?.partial?" Povijest aktivnosti je djelomična, pa izostanak zapisa ne znači da aktivnosti nije bilo.":""}`;
  };
  const renderGoalRing=(id,value,target,unit,color,partial=false)=>{
    const current=value==null||!Number.isFinite(Number(value))?null:Math.max(0,Number(value));
    const goal=target==null||!Number.isFinite(Number(target))||Number(target)<=0?null:Number(target);
    const circumference=2*Math.PI*44,ratio=current!=null&&goal!=null?current/goal:null;
    const offset=circumference*(1-Math.min(1,ratio||0));
    const center=current==null?"—":num(current,0);
    const completion=current==null?"Nema mjerenja":partial?"Djelomičan zbroj":ratio==null?"Cilj nije dostupan":`${num(ratio*100,0)}% cilja`;
    const goalText=goal==null?"Garmin cilj nije dostupan":`Cilj ${num(goal,0)} ${unit}`;
    const remaining=ratio===null||partial?"":current>=goal?"Cilj ostvaren":`Još ${num(goal-current,0)} ${unit} do cilja`;
    const targetText=current==null?"Vrijednost nije dostupna":`${num(current,0)} / ${goal==null?"—":num(goal,0)} ${unit}`;
    const element=$(id);element.setAttribute("role","img");element.setAttribute("aria-label",`${targetText}; ${completion}. ${remaining}`);
    element.innerHTML=`<div class="goal-ring-layout"><div class="goal-ring-visual"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="goal-ring-track" cx="60" cy="60" r="44"></circle><circle class="goal-ring-progress" cx="60" cy="60" r="44" stroke="${color}" stroke-dasharray="${circumference}" stroke-dashoffset="${offset}"></circle></svg><div class="goal-ring-center"><b>${center}</b><span>${unit}</span></div></div><div class="goal-ring-copy"><b class="goal-ring-percent">${completion}</b><span>${goalText}</span>${remaining?`<strong>${remaining}</strong>`:""}</div></div>`;
  };
  const calorieBreakdown=(summary,selectedDate)=>{
    const asFinite=value=>value==null||value===""||!Number.isFinite(Number(value))?null:Number(value);
    const active=asFinite(summary.activeCalories),isToday=selectedDate===zagrebToday();
    const resting=isToday?asFinite(summary.previousDayRestingCalories):asFinite(summary.restingCalories);
    return {active,resting,total:active==null||resting==null?null:active+resting,isToday};
  };
  const renderActivityGoals=(movement,summary,selectedDate)=>{
    const {steps,stepGoal,minutes,goal,partial,days,complete}=movement;
    renderGoalRing("steps-goal-ring",steps,stepGoal,"koraka","#61d5be");
    renderGoalRing("exercise-goal-ring",minutes,goal,"min","#b49afa",partial);
    const coverage=days==null?"":`Zapisi za ${days}/7 dana.`+
      (complete!=null && complete<days?` Obje vrste minuta za ${complete}/7 dana.`:"");
    $("exercise-coverage").textContent=[coverage,"Umjerene minute + dvostruko ponderirane intenzivne minute."].filter(Boolean).join(" ");
    const calories=calorieBreakdown(summary,selectedDate);
    $("activity-calories-date").textContent=calories.isToday?"Danas":fmtIsoDay(selectedDate);
    $("activity-calories").textContent=calories.active==null?"—":num(calories.active,0)+" kcal";
    const energyLine=(label,value)=>`<div><span>${label}</span><b>${value==null?"—":(calories.isToday?"≈":"")+num(value,0)+" kcal"}</b></div>`;
    const restingLabel=calories.isToday?"Mirovanje · procjena prema jučer":"Mirovanje";
    const totalLabel=calories.isToday?"Procijenjeno ukupno danas":"Ukupno za dan";
    $("activity-calories-context").innerHTML=energyLine(restingLabel,calories.resting)+energyLine(totalLabel,calories.total);
  };
  const renderRunningTrends=(t,activitySource)=>{
    const trend=t.runningTrends90v365||{},recent=trend.recent90d||{},annual=trend.year365d||{};
    const note=$("run-trend-note"),fields=["run-trend-distance","run-trend-frequency","run-trend-pace","run-trend-distance-context","run-trend-frequency-context","run-trend-pace-context"];
    if(activitySource?.ok===false||activitySource?.partial){
      note.textContent=activitySource?.partial?"Garmin povijest je djelomična; trend nije prikazan.":"Garmin povijest trčanja nije dostupna.";
      fields.forEach(id=>$(id).textContent="—");return;
    }
    if(!trend.enoughHistory){
      note.textContent=`Za usporedbu je potrebno najmanje 180 dana aktivnosti; dostupno ${num(trend.historyDays||0)} dana.`;
      fields.forEach(id=>$(id).textContent="—");return;
    }
    note.textContent="Kraće razdoblje ulazi i u godišnji prosjek. Promjena opisuje volumen i tempo.";
    const change=(value,base)=>base>0?(value/base-1)*100:null;
    const deltaText=value=>changeMarkup(value,value==null?"Promjena —":`Promjena ${value>0?"+":value<0?"−":""}${num(Math.abs(value),0)}%`);
    $("run-trend-distance").textContent=`${num(recent.kmPerWeek,1)} km`;
    $("run-trend-distance-context").innerHTML=`365d ${escapeHtml(num(annual.kmPerWeek,1))} km/tj · ${deltaText(change(recent.kmPerWeek,annual.kmPerWeek))}`;
    $("run-trend-frequency").textContent=`${num(recent.sessionsPerWeek,1)}`;
    $("run-trend-frequency-context").innerHTML=`trčanja/tj · 365d ${escapeHtml(num(annual.sessionsPerWeek,1))} · ${deltaText(change(recent.sessionsPerWeek,annual.sessionsPerWeek))}`;
    $("run-trend-pace").textContent=pace(recent.avgPaceSecondsPerKm);
    const paceDelta=recent.avgPaceSecondsPerKm==null||annual.avgPaceSecondsPerKm==null?null:recent.avgPaceSecondsPerKm-annual.avgPaceSecondsPerKm;
    const paceDeltaLabel=paceDelta==null?"Promjena —":`Promjena ${paceDelta>0?"+":paceDelta<0?"−":""}${pace(Math.abs(paceDelta))}`;
    $("run-trend-pace-context").innerHTML=`365d ${escapeHtml(pace(annual.avgPaceSecondsPerKm))} · ${changeMarkup(paceDelta,paceDeltaLabel)}`;
  };
  const statusSummaryDate=new Intl.DateTimeFormat("hr-HR",{day:"numeric",month:"long",year:"numeric",timeZone:"UTC"});
  const renderGarminTraining=(data,source,day)=>{
    const metrics=data||{},record=metrics.trainingStatus||null,tolerance=metrics.runningTolerance||null,endurance=metrics.enduranceScore||null,vo2=metrics.vo2Max||null;
    const date=record?.date,at=typeof date==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(date)?new Date(date+"T00:00:00Z"):null;
    // The compact status card must not show a later Garmin record against an earlier selected day.
    const dated=at&&Number.isFinite(+at)&&at.toISOString().slice(0,10)===date;
    const status=dated&&date<=dateInput.value?record:null;
    const statusCode=trainingStatusCategory(status);
    const statusLabels={...garminTrainingStatusLabels,RECOVERY:"Oporavak",PAUSED:"Pauzirano",NO_STATUS:"Bez statusa (Garmin)",UNKNOWN:"Neprepoznat Garminov status",MISSING:"—"};
    $("garmin-training-status").dataset.code=statusCode;
    $("garmin-training-status").textContent=statusLabels[statusCode]||"—";
    $("garmin-training-sport").textContent=status?([status.sport?String(status.sport).toUpperCase()==="RUNNING"?"Trčanje":humanType(status.sport):"",
      source?.freshness==="stale"?"Spremljeni Garminov zapis":""].filter(Boolean).join(" · ")):
      (record&&!dated?"Garmin nije naveo datum zapisa.":record?"Za odabrani dan nema potvrđenog statusa.":source?.message||"Garmin Connect status nije dostupan za ovaj datum.");
    $("garmin-training-status-date").textContent=status?(date<dateInput.value?"Zadnji Garminov zapis · ":"Garmin · ")+statusSummaryDate.format(at):"";
    const acwrLabels=garminAcwrStatusLabels,acwrCode=String(status?.acwrStatus||"").toUpperCase();
    $("garmin-acute-load").textContent=status?.acuteLoad==null?"—":num(status.acuteLoad,0);
    $("garmin-chronic-load").textContent=status?.chronicLoad==null?"—":num(status.chronicLoad,0);
    $("garmin-acwr").textContent=status?.loadRatio==null?"—":`${num(status.loadRatio,2)}${acwrCode?` · ${acwrLabels[acwrCode]||acwrCode.replaceAll("_"," ")}`:""}`;
    $("garmin-chronic-range").textContent=status?.chronicLoadMin==null||status?.chronicLoadMax==null?"—":`${num(status.chronicLoadMin,0)}–${num(status.chronicLoadMax,0)}`;
    $("garmin-training-status-note").textContent=status?`Garminov omjer akutnog i kroničnog opterećenja: ${status.loadRatio==null?"nije dostupan":num(status.loadRatio,2)} · ${garminAcwrStatusLabels[String(status.acwrStatus||"").toUpperCase()]||"status nije dostupan"}. Kronični optimalni raspon: ${status.chronicLoadMin==null||status.chronicLoadMax==null?"nije dostupan":`${num(status.chronicLoadMin,0)}–${num(status.chronicLoadMax,0)}`}.`:source?.message||"Nema Garmin Training Status podataka za odabrani datum.";

    const hasVo2=Number.isFinite(vo2?.value)&&vo2.value>0&&vo2.date<=dateInput.value;
    $("garmin-vo2max-value").textContent=hasVo2?num(vo2.watchValue ?? vo2.value,1):"—";
    $("garmin-vo2max-date").textContent=hasVo2?fmtIsoDay(vo2.date):"Nedostupno";

    const validImpact=Number.isFinite(tolerance?.acuteImpactLoadKm),validLimit=Number.isFinite(tolerance?.acuteToleranceKm)&&tolerance.acuteToleranceKm>0;
    const validRatio=validImpact&&validLimit&&Number.isFinite(tolerance?.usedPercent),ratio=validRatio?tolerance.usedPercent:null;
    const over=tolerance?.status==="above",state=ratio==null?"—":over?"Iznad tolerancije":"Unutar tolerancije";
    const usage=ratio==null?"—":`${num(ratio,0)}% tolerancije`;
    const fill=$("running-tolerance-fill"),track=fill.parentElement;
    $("running-tolerance-summary-usage").textContent=usage;
    $("running-tolerance-summary-status").textContent=ratio==null?(validImpact||validLimit?"Omjer nije dostupan":"Nema podataka"):state;
    $("running-tolerance-load").textContent=validImpact?`${num(tolerance.acuteImpactLoadKm,1)} km`:"—";
    $("running-tolerance-usage").textContent=usage;
    $("running-tolerance-limit").textContent=validLimit?`${num(tolerance.acuteToleranceKm,1)} km`:"—";
    $("running-tolerance-distance").textContent=tolerance?.acuteDistanceKm==null?"—":`${num(tolerance.acuteDistanceKm,1)} km`;
    $("running-tolerance-status").textContent=tolerance?state:"Nema podataka";
    $("running-tolerance-feedback").textContent=!tolerance?"Garmin · nedostupno":
      String(tolerance.feedback||"").toUpperCase()==="MEDIUM_LOAD"?"Srednje opterećenje":
      String(tolerance.feedback||"").replaceAll("_"," ")||"Garmin · 28 dana";
    $("running-tolerance-feedback").dataset.state=ratio==null?"unavailable":over?"above":"within";
    track.classList.toggle("v2-no-tolerance",!validRatio);
    track.dataset.state=over?"above":ratio!=null&&ratio>=80?"near":"within";
    fill.style.width=`${Math.max(0,Math.min(100,ratio||0))}%`;
    $("running-tolerance-note").textContent="Impact load je biomehaničko opterećenje izraženo u km ekvivalentnog opterećenja; nije isto što i Garmin activity load.";

    const enduranceChart=$("endurance-score-chart"),enduranceHistory=Array.isArray(endurance?.history)?endurance.history:[];
    const scoreValues=enduranceHistory.map(point=>point.score==null?NaN:Number(point.score)).filter(Number.isFinite),firstScore=scoreValues[0],lastScore=scoreValues.at(-1),scoreDelta=scoreValues.length>1?lastScore-firstScore:null;
    $("endurance-score-date").textContent=endurance?.date?`Garmin · ${fmtIsoDay(endurance.date)}`:"Garmin · nedostupno";
    const score=endurance?.score==null?"—":num(endurance.score,0);
    const classification=endurance?.classification?.label||source?.message||"Garminova procjena izdržljivosti";
    const emptyEndurance=![endurance?.score,endurance?.periodAverage,endurance?.periodMax].some(Number.isFinite) && !scoreValues.length;
    enduranceChart.closest(".panel").classList.toggle("v2-no-metrics",emptyEndurance);
    $("endurance-score-note").textContent=emptyEndurance?"Za ovaj datum nema procjene izdržljivosti.":"Pokazatelji za zadnjih 28 dana.";
    $("endurance-score-value").textContent=score;
    $("endurance-score-class").textContent=classification;
    $("endurance-score-summary-value").textContent=score;
    $("endurance-score-summary-class").textContent=emptyEndurance?"Nema podataka":classification;
    $("endurance-score-average").textContent=endurance?.periodAverage==null?"—":num(endurance.periodAverage,0);
    $("endurance-score-maximum").textContent=endurance?.periodMax==null?"—":num(endurance.periodMax,0);
    $("endurance-score-change").textContent=scoreDelta==null?"—":`${scoreDelta>0?"+":""}${num(scoreDelta,0)}`;
    nativePerformanceRanges.publish(day,metrics);
  };
  const renderZoneComparison=(training,activitySource)=>{
    const comparison=training.heartRateZoneComparison28d||{},recent=comparison.recent||{},previous=comparison.previous||{},chart=$("hr-zone-comparison-chart"),recentZones=recent.zones||[],previousZones=previous.zones||[],recentReady=Number(recent.totalSeconds)>0,previousReady=Number(previous.totalSeconds)>0;
    disposeChartsInside(chart);
    if(activitySource?.ok===false){$("hr-zone-comparison-coverage").textContent="Nedostupno";chart.innerHTML='<div class="empty-chart">Garminova povijest aktivnosti nije dostupna.</div>';$("hr-zone-comparison-note").textContent=activitySource.message||"Osvježi podatke da bi se zone aktivnosti mogle usporediti.";return;}
    $("hr-zone-comparison-coverage").textContent=`${num(recent.coveredRuns)}/${num(recent.runCount)} · ${num(previous.coveredRuns)}/${num(previous.runCount)} trčanja`;
    if(recentReady||previousReady){
      renderHeartRateZoneComparison("hr-zone-comparison-chart",recentZones,previousZones);
      const currentCoverage=`zadnja 4 tjedna ${num(recent.coveredRuns)}/${num(recent.runCount)}`,priorCoverage=`prethodna 4 tjedna ${num(previous.coveredRuns)}/${num(previous.runCount)}`;
      $("hr-zone-comparison-note").textContent=`Udio se računa samo iz trčanja s dostupnim Garminovim zonama pulsa: ${currentCoverage} · ${priorCoverage}.${activitySource?.partial?" Garminova povijest aktivnosti je djelomična.":""}`;
    }else{
      chart.innerHTML='<div class="empty-chart">Nema Garminovih podataka o zonama pulsa za usporedbu ovih razdoblja.</div>';
      $("hr-zone-comparison-note").textContent=activitySource?.partial?"Povijest aktivnosti je djelomična; neki zapisi možda nedostaju.":"Vrijeme u zonama prikazuje se kad ga Garmin vrati u sažecima trčanja.";
    }
  };
  let performanceTimelineMode="load",performanceTimelineDays=7,performanceTimelineArchive=null;
  const renderPerformanceTimeline=()=>{
    const parent=$("performance-timeline"), chart=$("performance-timeline-chart");
    const mode=performanceTimelineMode, days=performanceTimelineDays, selectedDay=dateInput.value;
    const dateSteps=$("performance-timeline-date-steps");
    for(const button of parent.querySelectorAll("[data-performance-timeline]"))
      button.setAttribute("aria-pressed",String(button.dataset.performanceTimeline===mode));
    for(const button of parent.querySelectorAll("[data-performance-window]"))
      button.setAttribute("aria-pressed",String(Number(button.dataset.performanceWindow)===days));
    const failed=performanceTimelineArchive?.day===selectedDay && !performanceTimelineArchive.log;
    const source=timelineWindow(performanceTimelineArchive?.log,selectedDay,days);
    if(!source){
      dateSteps.hidden=true;
      chart.removeAttribute('aria-describedby');
      disposeChartsInside(chart);
      const note=failed?"Lokalna povijest aktivnosti nije dostupna.":"Učitavam lokalnu povijest aktivnosti.";
      const placeholder=document.createElement("div");placeholder.className="empty-chart";placeholder.textContent=note;
      chart.replaceChildren(placeholder);
      $("performance-timeline-context").textContent=note;
      $("load-history-note").textContent="";
      return;
    }
    let points, series, unit, sourceLabel, note, endDateKey;
    if(mode==="load"){
      points=source.load;unit="load";sourceLabel="Lokalna arhiva Garminovih aktivnosti";
      series=[
        {key:"run7d",joinMeasured:true,areaOpacity:.10,label:"Trčanje · 7 d",color:"#79bbf6",formatValue:value=>num(value,1)},
        {key:"run42d",joinMeasured:true,areaOpacity:.09,label:"Trčanje · 42 d",color:"#b9a2fa",formatValue:value=>num(value,1)},
        {key:"allActivity7d",joinMeasured:true,areaOpacity:.045,label:"Sve · 7 d",color:chartColors.sky,formatValue:value=>num(value,1),initiallySelected:false},
        {key:"allActivity42d",joinMeasured:true,areaOpacity:.045,label:"Sve · 42 d",color:chartColors.plum,formatValue:value=>num(value,1),initiallySelected:false},
      ];
      note="Studio računa eksponencijalne prosjeke (7 i 42 dana) iz zabilježenog opterećenja aktivnosti. Ovo nije Garminov Acute Load. Linije spajaju poznata očitanja i preko praznih dana. Za prazne dane nema vrijednosti, a izračun od sljedećeg zapisa počinje iznova.";
      if(source.measurableRun<days || source.measurableAll<days)note+=` Potvrđeno opterećenje: trčanje ${source.measurableRun}/${days}, sve aktivnosti ${source.measurableAll}/${days} dana.`;
    }else{
      const daily=days===7;
      points=source.growth;endDateKey="end";sourceLabel="Lokalna arhiva Garminovih trčanja";
      if(mode==="distance"){
        unit="km";series=[{key:"distanceKm",label:daily?"Dnevna kilometraža":"Tjedna kilometraža",color:"#69d7ef",formatValue:value=>value>0&&value<.05?kmNumber(value):num(value,1)}];
        note="Tjedni zbrojevi uključuju samo dane unutar odabranog raspona. Nula označava potvrđenu odsutnost kilometraže, a bez potvrde vrijednost ostaje prazna.";
      }else{
        unit="/km";series=[{key:"avgPaceSecondsPerKm",label:"Prosječni tempo",color:"#b9a2fa",formatValue:value=>pace(value).replace("/km","")}];
        note="Tempo je ukupno trajanje podijeljeno s ukupnom udaljenošću trčanja. Bez potvrđenih mjerenja nema točke.";
      }
    }
    $("performance-timeline-context").textContent=`${days} dana · ${timelineRangeText(source)} · potvrđena povijest ${source.covered}/${days} dana`;
    $("load-history-note").textContent=note;
    const title=mode==="load"?"Opterećenje aktivnosti":mode==="distance"?"Kilometraža":"Prosječni tempo";
    renderTimelineSeriesChart(chart.id,points,series,{height:245,endDateKey,unit,zoom:true,ariaLabel:title,sourceLabel,localRange:true,dateNavigation:{host:dateSteps,anchor:selectedDay}},title);
  };
  document.querySelectorAll("[data-performance-timeline]").forEach(button=>button.addEventListener("click",()=>{performanceTimelineMode=button.dataset.performanceTimeline;renderPerformanceTimeline()}));
  document.querySelectorAll("[data-performance-window]").forEach(button=>button.addEventListener("click",()=>{
    const days=Number(button.dataset.performanceWindow);if(!TIMELINE_WINDOWS.includes(days))return;
    performanceTimelineDays=days;renderPerformanceTimeline();
  }));
  window.addEventListener("training:timeline-archive",event=>{
    if(event.detail?.day!==dateInput.value)return;
    performanceTimelineArchive=event.detail;renderPerformanceTimeline();
  });
  const renderPerformance=(t,range,activitySource)=>{

    const noObservedActivity=activitySource?.partial&&Number(t.activityCount365d)===0;
    $("load-base-28").textContent=activitySource?.ok===false||noObservedActivity||t.trainingLoadPrevious28dWeeklyAverage==null?"—":num(t.trainingLoadPrevious28dWeeklyAverage,0);
    $("load-ratio-28").textContent=activitySource?.ok===false||noObservedActivity||t.trainingLoadVsPrevious28dRatio==null?"—":num(t.trainingLoadVsPrevious28dRatio,2);
    const trends=t.performanceTrends52w||[];
    $("performance-history").textContent=activitySource?.ok===false?"Garminova povijest aktivnosti nije dostupna":activitySource?.partial&&Number(t.activityCount365d)===0?"Djelomična povijest; broj aktivnosti nije moguće potvrditi":`${activitySource?.partial?"Najmanje ":""}${t.activityCount365d==null?"—":num(t.activityCount365d)} aktivnosti · podaci od ${fmtIsoDay(range?.activityStart||trends[0]?.start||"")} do ${fmtIsoDay(range?.end||trends.at(-1)?.end||"")}${activitySource?.partial?" · djelomična povijest":""}`;
    renderPerformanceTimeline();
    $("all-load-7").textContent=activitySource?.ok===false||noObservedActivity||t.allActivityLoad7d==null?"—":num(t.allActivityLoad7d,0);
    $("other-load-7").textContent=activitySource?.ok===false||noObservedActivity||t.otherSportLoad7d==null?"—":num(t.otherSportLoad7d,0);
    $("other-count-7").textContent=activitySource?.ok===false?"—":activitySource?.partial&&Number(t.otherSportCount7d)===0?"—":num(t.otherSportCount7d);
    $("all-load-base").textContent=activitySource?.ok===false||noObservedActivity||t.allActivityLoadPrevious21dWeeklyAverage==null?"—":num(t.allActivityLoadPrevious21dWeeklyAverage,0);

  };
  const renderDynamics=(t,range,activitySource)=>{
    const comparison=t.performanceComparison28d||{},recent=comparison.recent||{},previous=comparison.previous||{};
    const endDate=range?.end?new Date(`${range.end}T12:00:00`):null;
    const shift=(value,days)=>{const shifted=new Date(value);shifted.setDate(shifted.getDate()+days);return shifted;};
    const dateFormat=new Intl.DateTimeFormat("hr-HR",{day:"2-digit",month:"2-digit"});
    let currentRangeText="Razdoblje od 28 dana",previousRangeText="Razdoblje od 28 dana";
    if(endDate&&!Number.isNaN(endDate.valueOf())){
      const currentStart=shift(endDate,-27),previousEnd=shift(currentStart,-1),previousStart=shift(previousEnd,-27);
      currentRangeText=`${dateFormat.format(currentStart)} – ${dateFormat.format(endDate)}`;
      previousRangeText=`${dateFormat.format(previousStart)} – ${dateFormat.format(previousEnd)}`;
      $("performance-current-range-date").textContent=currentRangeText;
      $("performance-current-range-count").textContent=activitySource?.ok===false?"Povijest nedostupna":activitySource?.partial&&Number(recent.runCount)===0?"Djelomična povijest · nema zapisa":activitySource?.partial?`Zabilježeno najmanje ${num(recent.runCount)} trčanja`:`Broj trčanja: ${num(recent.runCount)}`;
      $("performance-previous-range-date").textContent=previousRangeText;
      $("performance-previous-range-count").textContent=activitySource?.ok===false?"Povijest nedostupna":activitySource?.partial&&Number(previous.runCount)===0?"Djelomična povijest · nema zapisa":activitySource?.partial?`Zabilježeno najmanje ${num(previous.runCount)} trčanja`:`Broj trčanja: ${num(previous.runCount)}`;
    }else{
      $("performance-current-range-date").textContent=currentRangeText;
      $("performance-current-range-count").textContent=activitySource?.ok===false?"Povijest nedostupna":activitySource?.partial&&Number(recent.runCount)===0?"Djelomična povijest · nema zapisa":activitySource?.partial?`Zabilježeno najmanje ${num(recent.runCount)} trčanja`:`Broj trčanja: ${num(recent.runCount)}`;
      $("performance-previous-range-date").textContent=previousRangeText;
      $("performance-previous-range-count").textContent=activitySource?.ok===false?"Povijest nedostupna":activitySource?.partial&&Number(previous.runCount)===0?"Djelomična povijest · nema zapisa":activitySource?.partial?`Zabilježeno najmanje ${num(previous.runCount)} trčanja`:`Broj trčanja: ${num(previous.runCount)}`;
    }
    const rows=[
      {label:"Kilometraža",key:"distanceKm",format:value=>num(value,1)+" km"},
      {label:"Broj trčanja",key:"runCount",format:value=>num(value)},
      {label:"Prosječni tempo",key:"avgPaceSecondsPerKm",format:value=>pace(value)},
      {label:"Prosječni puls",key:"avgHeartRate",format:value=>num(value)+" bpm"},
      {label:"Kadenca",key:"avgCadence",format:value=>num(value)+" spm"},
      {label:"Snaga",key:"avgPower",format:value=>num(value)+" W"},
      {label:"Duljina koraka",key:"avgStrideLength",format:value=>strideMeters(value)+" m"},
      {label:"Ground contact",key:"avgGroundContactTime",format:value=>num(value)+" ms"},
      {label:"Vertical oscillation",key:"avgVerticalOscillation",format:value=>num(value,1)+" cm"},
      {label:"Vertical ratio",key:"avgVerticalRatio",format:value=>num(value,1)+"%"},
    ];
    const currentCellLabel="Posljednja 4 tjedna",previousCellLabel="Prethodna 4 tjedna";
    const renderCell=(period,row,periodLabel)=>{
      const value=period[row.key];
      if(activitySource?.ok===false)return `<td data-label="${escapeHtml(periodLabel)}"><span class="performance-missing">—</span><small class="performance-missing-note">Garminova povijest nije dostupna</small></td>`;
      if(activitySource?.partial&&Number(period.runCount)===0)return `<td data-label="${escapeHtml(periodLabel)}"><span class="performance-missing">—</span><small class="performance-missing-note">Nema zapisa u dostupnoj, djelomičnoj povijesti</small></td>`;
      if(value!=null)return `<td data-label="${escapeHtml(periodLabel)}"><span class="performance-value">${escapeHtml(row.format(value))}</span></td>`;
      const runs=Number(period.runCount)||0,recorded=period.sampleCounts?.[row.key];
      const metric=row.key==="avgHeartRate"?"pulsa":row.key==="avgPaceSecondsPerKm"?"tempa":"ove metrike";
      const context=activitySource?.ok===false?"Garminova povijest nije dostupna":runs===0?(activitySource?.partial?"Nema trčanja u dostupnim podacima":"Nema trčanja u ovom razdoblju"):recorded==null?"Broj dostupnih zapisa nije poznat":recorded===0?`Nema zapisa ${metric} · 0/${runs} trčanja`:`Zabilježeno u ${num(recorded)}/${num(runs)} trčanja`;
      return `<td data-label="${escapeHtml(periodLabel)}"><span class="performance-missing">—</span><small class="performance-missing-note">${escapeHtml(context)}</small></td>`;
    };
    $("performance-dynamics").innerHTML=rows.map(row=>`<tr><td>${escapeHtml(row.label)}</td>${renderCell(recent,row,currentCellLabel)}${renderCell(previous,row,previousCellLabel)}</tr>`).join("");
    const recentSamples=recent.sampleCounts?.avgHeartRate??0,previousSamples=previous.sampleCounts?.avgHeartRate??0;
    const explanation=activitySource?.ok===false?["Garminova povijest aktivnosti nije dostupna; usporedne vrijednosti privremeno su skrivene."]:[
      "Uspoređuju se Garminova trčanja iz posljednja 4 tjedna i 4 tjedna prije njih. Broj trčanja uz svaki naslov pokazuje koliko je aktivnosti uključeno.",
      `Prosječni puls zabilježen je u ${num(recentSamples)}/${num(recent.runCount)} i ${num(previousSamples)}/${num(previous.runCount)} trčanja; prosjek je ponderiran trajanjem.`,
      "— znači da nema izračunate vrijednosti; oznaka ispod objašnjava je li zapis izostao ili u razdoblju nije bilo trčanja.",
      "Različite udaljenosti, intenzitet i podloga utječu na usporedbu.",
    ];
    if(activitySource?.partial)explanation.unshift("Garminova povijest je djelomična.");
    $("performance-dynamics-note").textContent=explanation.join(" ");
  };
  const renderBaseline=(normalized,recovery,sleep)=>{
    const baseline=normalized.personalRecoveryBaseline||{},hrv=baseline.hrv||{},rhr=baseline.restingHeartRate||{},sleepMetric=baseline.sleep||{};
    const valueText=(metric,unit,formatter=(v)=>num(v,1))=>(metric.current==null?"—":formatter(metric.current)+unit)+" / "+(metric.median28d==null?"—":formatter(metric.median28d)+unit);
    const sampleText=(metric,formatter=(v)=>num(v,1))=>{
      const delta=metric.delta,formatted=delta==null?"Promjena —":`Promjena ${delta>0?"+":delta<0?"−":""}${formatter(Math.abs(delta))}`;
      return metric.sampleStatus==="insufficient"?escapeHtml(referenceNote(metric)):`${escapeHtml(formatted)} · ${num(metric.sampleDays)}/28 dana`;
    };
    $("baseline-hrv").textContent=valueText(hrv," ms");$("baseline-hrv-delta").innerHTML=sampleText(hrv);
    $("baseline-rhr").textContent=valueText(rhr," bpm");$("baseline-rhr-delta").innerHTML=sampleText(rhr);
    $("baseline-sleep").textContent=valueText(sleepMetric,"",duration);$("baseline-sleep-delta").innerHTML=sampleText(sleepMetric,value=>duration(value));
    $("baseline-window").textContent=baseline.windowStart?fmtIsoDay(baseline.windowStart)+" — "+fmtIsoDay(baseline.windowEnd):"—";
    const skin=latestSkinTemperature?.date===lastDashboardPayload?.date?latestSkinTemperature:null;
    const skinContext=$("overview-skin-context");
    if(skinContext) skinContext.textContent=skin?.currentDeviationC==null
      ? "Temperatura kože · nema noćnog zapisa za odabrani datum"
      : `Temperatura kože · ${(skin.currentDeviationC>0?"+":"")+num(skin.currentDeviationC,1)+" °C"} od Garminove baze`;

  };
  const refreshPersonalContext=()=>{
    if(!lastDashboardPayload)return;
    renderBaseline(lastDashboardPayload.normalized||{},lastDashboardPayload.normalized?.recovery||{},lastDashboardPayload.normalized?.sleep||{});
  };
  let activityController=null,visibleActivities=[],selectedActivityId=null,selectedTraceMetric="heartRate";
  let selectedActivityDetailOnly=false;
  let activityDay=null, selectedRow=null;
  let activityResume=takeToday('training-activity');
  let rpeDraft=activityResume?.rpeDraft;
  let rpeOriginal;
  captureToday('training-activity',()=>activityDay===dateInput.value ? {
    id:selectedActivityId, trace:selectedTraceMetric, detailOnly:selectedActivityDetailOnly, rpeDraft
  } : null);
  $("activity-rpe-form").addEventListener("input",()=>{
    if(selectedActivityId)rpeDraft={id:selectedActivityId,rpe:$("activity-rpe").value,note:$("activity-rpe-note").value,original:rpeOriginal};
  });
  const activityDetailCache=new Map();
  const savingRpe=new Set();
  window.addEventListener("overview:check-rpe-draft",event=>{
    const id=event.detail?.id;
    if(id&&(rpeDraft?.id===id||savingRpe.has(id)||selectedActivityId===id&&$("activity-rpe-save").disabled))event.preventDefault();
  });
  let weeklyRefresh=0;
  async function onRpeSaved(event){
    const {activityId:id,entry,date}=event.detail||{};
    if(!id||!date||isoShift(date,0)!==date)return;
    const cached=activityDetailCache.get(id);
    if(cached){
      cached.detail={...cached.detail,localRpe:entry};
      if(selectedActivityId===id)renderActivityCard(cached.activity,cached.detail,cached.message);
    }

    // One rating belongs to the seven trailing-week windows ending on
    // this day and the following six days. Only re-read the visible date.
    for(let i=0;i<7;i++)forgetDaily("dashboard:"+isoShift(date,i));
    const end=dateInput.value;
    if(end<date||end>isoShift(date,6))return;
    const token=++weeklyRefresh;
    const current=()=>dateInput.value===end&&weeklyRefresh===token;
    $("weekly-rpe-average").textContent="—";
    $("weekly-rpe-coverage").textContent="Osvježavam ocjene napora…";
    try{
      const updated=await getDashboard(end);
      if(current())prepareSection("weekly-plan-disclosure",updated,()=>renderWeeklyReview(updated.normalized,updated));
    }catch{
      if(current())$("weekly-rpe-coverage").textContent="Ocjene nisu osvježene. Ponovno otvori datum.";
    }
  }
  window.addEventListener("overview:rpe-saved",onRpeSaved);
  window.addEventListener("training:rpe-saved",onRpeSaved);
  let activityRender=0;
  const range=activityRange($("session-pace-pulse"),()=>{
    const row=activityDetailCache.get(selectedActivityId);
    if(row)renderActivityCard(row.activity,row.detail,row.message);
  },()=>{
    const row=activityDetailCache.get(selectedActivityId);
    if(row){activityDetailCache.delete(selectedActivityId);void selectActivity(selectedActivityId,false,row.activity)}
  });
  const activityMetric=(label,value)=>`<div class="activity-stat"><b>${value}</b><span>${label}</span></div>`;
  const activityTraceMetrics=[
    {key:"heartRate",label:"Puls",unit:"bpm",color:chartColors.sky,title:"Puls tijekom aktivnosti",format:value=>num(value,0)},
    {key:"paceSecondsPerKm",label:"Tempo",unit:"/km",color:"#b9a2fa",title:"Tempo tijekom trčanja",format:value=>pace(value).replace("/km","")},
    {key:"powerWatts",label:"Snaga",unit:"W",color:chartColors.cyan,title:"Snaga tijekom aktivnosti",format:value=>num(value,0)},
  ];
  const watchChip=$("activity-watch-effort"),watchExplanation=$("activity-watch-explanation");
  let watchKey="",watchHover=false,watchFocus=false,watchPinned=false,watchDismissed=false;
  function showWatchExplanation(){
    const open=Boolean(watchKey&&(watchPinned||(!watchDismissed&&(watchHover||watchFocus))));
    watchExplanation.hidden=!open;
    watchChip.setAttribute("aria-expanded",String(open));
  }
  let watchHoverExit=0;
  watchChip.addEventListener("pointerenter",event=>{
    if(event.pointerType==="touch")return;
    window.clearTimeout(watchHoverExit);
    watchHover=true;watchDismissed=false;showWatchExplanation();
  });
  const leaveWatchHover=()=>{
    window.clearTimeout(watchHoverExit);
    watchHoverExit=window.setTimeout(()=>{watchHover=false;showWatchExplanation()},150);
  };
  watchChip.addEventListener("pointerleave",leaveWatchHover);
  watchExplanation.addEventListener("pointerenter",event=>{
    if(event.pointerType==="touch")return;
    window.clearTimeout(watchHoverExit);
    watchHover=true;showWatchExplanation();
  });
  watchExplanation.addEventListener("pointerleave",leaveWatchHover);
  watchChip.addEventListener("focus",()=>{watchFocus=true;watchDismissed=false;showWatchExplanation()});
  watchChip.addEventListener("blur",()=>{watchFocus=false;watchPinned=false;showWatchExplanation()});
  watchChip.addEventListener("click",()=>{
    if(!watchKey)return;
    watchPinned=!watchPinned;watchDismissed=!watchPinned;showWatchExplanation();
  });
  document.addEventListener("keydown",event=>{
    if(event.key!=="Escape"||watchExplanation.hidden||!watchChip.isConnected||!watchChip.getClientRects().length)return;
    event.preventDefault();event.stopPropagation();
    watchPinned=false;watchDismissed=true;showWatchExplanation();
  },true);
  document.addEventListener("pointerdown",event=>{
    if(!watchPinned||watchChip.contains(event.target)||watchExplanation.contains(event.target))return;
    watchPinned=false;watchDismissed=true;showWatchExplanation();
  },true);
  // A legacy sauna flag can come from the title of a recorded run.
  const runWithSaunaInTitle=activity=>activity.isRun===true&&/sauna/i.test(activity.name)&&activitySport(activity)==="run";
  const saunaActivity=activity=>!runWithSaunaInTitle(activity)&&(Boolean(activity.isSauna)||/sauna/i.test(String(activity.name||"")+" "+String(activity.type||"")));
  const renderActivityCard=(activity={},detail={},message=null,loading=false)=>{
    const isSauna=saunaActivity(activity),isRun=!isSauna&&Boolean(activity.isRun),distance=[detail.distanceMeters,activity.distanceMeters].map(Number).find(value=>Number.isFinite(value)&&value>0),durationSeconds=[detail.durationSeconds,activity.durationSeconds].map(Number).find(value=>Number.isFinite(value)&&value>0),averageHeartRate=detail.averageHeartRate??activity.avgHeartRate,maxHeartRate=detail.maxHeartRate??activity.maxHeartRate,calories=detail.calories??activity.calories,trainingLoad=detail.trainingLoad??activity.trainingLoad,ascent=detail.elevationGain??activity.elevationGain,paceSeconds=activity.paceSecondsPerKm??(distance&&durationSeconds?durationSeconds*1000/distance:null),effect=detail.aerobicTrainingEffect??activity.trainingEffect;
    const kind=isSauna?`<span class="activity-kind sauna">🧖 SAUNA</span>`:isRun?`<span class="activity-kind run">🏃 TRČANJE</span>`:`<span class="activity-kind">${escapeHtml(humanType(activity.type))}</span>`;
    const aerobicEffect=detail.aerobicTrainingEffect??activity.trainingEffect;
    const extras=[aerobicEffect!=null?`Aerobic TE ${num(aerobicEffect,1)}`:"",detail.anaerobicTrainingEffect!=null?`Anaerobic TE ${num(detail.anaerobicTrainingEffect,1)}`:""].filter(Boolean);
    const renderId=++activityRender;
    selectRun(isRun && activity.id ? String(activity.id) : null, activity.type, String(activity.date || "").slice(0,10),
      String(activity.id)===selectedActivityId && selectedActivityDetailOnly);
    const displayed=range(isRun&&!loading?detail.sessionPacePulse:undefined);
    const axis=detail.sessionPacePulse?.traceAligned?{duration:detail.sessionPacePulse.elapsedSeconds,
      selection:displayed?.scope==='selected_range'?[displayed.startSeconds,displayed.endSeconds]:null}:null;
    renderSessionComparison($("session-pace-pulse"),isRun,displayed,String(activity.id),loading);
    const quality = !loading && detail.dataQuality;
    $("activity-data-quality").hidden = !quality;
    if (quality) {
      const timing = quality.timing;
      const source = {stale:"Posljednji poznati dohvat. ",partial:"Djelomičan dohvat. ",unavailable:"Izvor trenutačno nije dostupan. "}[quality.status] || "";
      $("activity-quality-note").textContent = source + (timing.rows
        ? `Puls i brzina zajedno: ${num(quality.pairs["heartRate+speed"].valid)} od ${num(timing.rows)} uzoraka grafa. Dulji razmaci među točkama grafa: ${num(timing.gaps)}. `
        : "Nema vremenskih uzoraka za procjenu. ") + "Graf ima ograničenu rezoluciju. Točan položaj pauza nije potvrđen.";
    }
    $("activity-name").textContent=activity.name||humanType(activity.type)||"Aktivnost";
    $("activity-type").innerHTML=kind+(extras.length?` · ${extras.map(escapeHtml).join(" · ")}`:"");
    $("activity-date").textContent=fmtIsoDay(String(activity.date||"").slice(0,10));
    const localRpe=detail.localRpe||null;
    const draft=rpeDraft && String(activity.id)===rpeDraft.id ? rpeDraft : null;
    rpeOriginal=draft?.original??{
      expectedRpe:localRpe?.rpe??null, expectedNote:localRpe?.note??"",
      expectedDate:String(activity.date||"").slice(0,10)||undefined
    };
    $("activity-rpe").value=draft?.rpe??localRpe?.rpe??"";$("activity-rpe-note").value=draft?.note??localRpe?.note??"";
    $("activity-rpe-save").disabled=!activity.id||loading||savingRpe.has(String(activity.id));
    $("activity-rpe-status").textContent=activity.id?(localRpe?.updatedAt?`Spremljeno · ${fmtDateTime(localRpe.updatedAt)}`:"Procjena se sprema lokalno uz ovu aktivnost."):
      "Odaberi aktivnost za unos procjene.";

    const nativeReview: {watchRpe?:number|null;watchFeel?:number|null}|undefined = detail.garminSelfEvaluation;
    let nativeReviewLine=document.getElementById("activity-garmin-self-evaluation");
    if(!nativeReviewLine){
      nativeReviewLine=document.createElement("p");
      nativeReviewLine.id="activity-garmin-self-evaluation";
      nativeReviewLine.className="quiet";
      $("activity-rpe-status").before(nativeReviewLine);
    }
    const feels: Record<number,string>={0:"😞 Vrlo slabo",25:"🙁 Slabo",50:"😐 Uobičajeno",75:"🙂 Snažno",100:"😄 Vrlo snažno"};
    const rpe=nativeReview?.watchRpe, feel=nativeReview?.watchFeel;
    const nativeLabels=[typeof rpe==="number"&&rpe>=0&&rpe<=10?`Napor ${rpe}/10`:"",
      typeof feel==="number"&&Object.hasOwn(feels,feel)?`Osjećaj: ${feels[feel]}`:""].filter(Boolean);
    nativeReviewLine.textContent=nativeLabels.length?`Garmin · ${nativeLabels.join(" · ")}`:"";
    nativeReviewLine.hidden=loading||nativeLabels.length===0;
    const effort=loading?null:watchEffortInfo(rpe);
    const headerFeel=(!loading&&typeof feel==="number"&&Object.hasOwn(feels,feel)) ? feels[feel] : "";
    const header=$("activity-watch-summary"),headerFeeling=$("activity-watch-feeling");
    const [headerEmoji,...headerFeelWords]=headerFeel.split(" ");
    header.hidden=!effort&&!headerFeel;
    watchChip.hidden=!effort;
    watchChip.textContent=effort?"Napor "+rpe+"/10":"";
    if(effort) watchChip.dataset.tone=effort.tone; else delete watchChip.dataset.tone;
    const watchIdentity=effort?String(activity.id)+":"+rpe:"";
    if(watchKey!==watchIdentity){window.clearTimeout(watchHoverExit);watchKey=watchIdentity;watchPinned=false;watchDismissed=false;watchHover=false;watchFocus=false;}
    $("activity-watch-explanation-title").textContent=effort?effort.name+(effort.description?":":""):"";
    $("activity-watch-explanation-text").textContent=effort?.description??"";
    showWatchExplanation();
    $("activity-watch-separator").hidden=!effort||!headerFeel;
    headerFeeling.hidden=!headerFeel;
    $("activity-watch-emoji").textContent=headerEmoji;
    $("activity-watch-feel-label").textContent=headerFeel?"("+headerFeelWords.join(" ").toLocaleLowerCase("hr-HR")+")":"";

    const gear=detail.gear||{},gearItems=gear.items||[];
    $("activity-gear-items").innerHTML=loading?'<div class="quiet">Dohvaćam Garmin opremu…</div>':!gear.available?`<div class="quiet">${escapeHtml(gear.message||message||"Garminova oprema nije dostupna za ovu aktivnost.")}</div>`:gearItems.length?gearItems.map(item=>{
      const metrics=[item.totalDistanceKm!=null?`${num(item.totalDistanceKm,1)} km ukupno`:"",item.totalActivities!=null?`${num(item.totalActivities)} aktivnosti`:"",item.maximumDistanceKm!=null?`prag ${num(item.maximumDistanceKm,0)} km`:"",item.remainingDistanceKm!=null?`preostalo ${num(item.remainingDistanceKm,0)} km`:"",item.usagePercent!=null?`${num(item.usagePercent,0)}% praga`:""].filter(Boolean);
      return`<div class="gear-item"><div><b>${escapeHtml(item.name||"Oprema")}</b><span>${escapeHtml(item.type||item.status||"Garmin oprema")}</span></div><div class="gear-item-metrics">${metrics.length?metrics.map(value=>`<span>${escapeHtml(value)}</span>`).join(""):'<span>Garmin nije vratio statistiku korištenja.</span>'}</div>${item.usagePercent!=null?`<div class="progress gear-progress"><i style="width:${Math.max(0,Math.min(100,Number(item.usagePercent)||0))}%"></i></div>`:""}</div>`;
    }).join(""):'<div class="quiet">Za ovu aktivnost Garmin nije povezao opremu.</div>';
    const metrics=[];
    if(distance!=null&&(isRun||!isSauna))metrics.push(activityMetric("Udaljenost",`${num(distance/1000,2)} km`));
    if(durationSeconds!=null)metrics.push(activityMetric("Trajanje",duration(durationSeconds,true)));
    if(isRun&&paceSeconds!=null)metrics.push(activityMetric("Prosječni tempo",pace(paceSeconds)));
    if(!isRun&&!isSauna&&distance!=null&&durationSeconds!=null)metrics.push(activityMetric("Prosječna brzina",`${num(distance/durationSeconds*3.6,1)} km/h`));
    if(averageHeartRate!=null)metrics.push(activityMetric("Prosječni puls",`${num(averageHeartRate)} bpm`));
    if(maxHeartRate!=null)metrics.push(activityMetric("Maksimalni puls",`${num(maxHeartRate)} bpm`));
    if(calories!=null)metrics.push(activityMetric("Kalorije",`${num(calories,0)} kcal`));
    if(trainingLoad!=null)metrics.push(activityMetric("Training load",num(trainingLoad,0)));
    if(isRun){
      if(detail.averageCadence??activity.averageCadence)metrics.push(activityMetric("Kadenca",`${num(detail.averageCadence??activity.averageCadence)} spm`));
      if(detail.strideLength??activity.strideLength)metrics.push(activityMetric("Duljina koraka",`${strideMeters(detail.strideLength??activity.strideLength)} m`));
      if(detail.groundContactTime??activity.groundContactTime)metrics.push(activityMetric("Ground contact",`${num(detail.groundContactTime??activity.groundContactTime)} ms`));
      if(detail.averagePower??activity.averagePower)metrics.push(activityMetric("Prosječna snaga",`${num(detail.averagePower??activity.averagePower)} W`));
      if(detail.verticalOscillation??activity.verticalOscillation)metrics.push(activityMetric("Vertical oscillation",`${num(detail.verticalOscillation??activity.verticalOscillation,1)} cm`));
      if(detail.verticalRatio??activity.verticalRatio)metrics.push(activityMetric("Vertical ratio",`${num(detail.verticalRatio??activity.verticalRatio,1)}%`));
    }
    if(!isSauna&&ascent!=null&&Number(ascent)>0)metrics.push(activityMetric("Uspon",`${num(ascent)} m`));
    if(!isSauna&&detail.avgRespirationRate!=null)metrics.push(activityMetric("Disanje",`${num(detail.avgRespirationRate,1)} /min`));
    $("activity-grid").innerHTML=metrics.join("")||'<div class="quiet">Garmin nije vratio metrike za ovu aktivnost.</div>';
    const stamina=[detail.beginPotentialStamina,detail.endPotentialStamina,detail.minAvailableStamina].some(value=>value!=null);
    $("activity-stamina").textContent=isRun&&stamina?`Potential stamina · start ${num(detail.beginPotentialStamina)}% · kraj ${num(detail.endPotentialStamina)}% · minimum ${num(detail.minAvailableStamina)}%${detail.directWorkoutRpe!=null?` · RPE ${num(detail.directWorkoutRpe)}`:""}`:"";
    const workouts=Array.isArray(detail.workouts)?detail.workouts:[];
    const workoutHtml=workouts.map(workout=>`<div class="note"><b>${escapeHtml(workout.name||"Strukturirani trening")}</b>${(workout.steps||[]).map((step,index)=>`<div class="kv"><span>${num(step.index??index+1)} · ${escapeHtml(step.name||step.intensity||"Korak")}</span><b>${escapeHtml(step.durationType||"")} ${step.durationValue==null?"":num(step.durationValue,1)} · ${escapeHtml(step.targetType||"")}${step.targetValue==null?"":` ${num(step.targetValue,1)}`}${step.targetLow!=null||step.targetHigh!=null?` (${num(step.targetLow)}–${num(step.targetHigh)})`:""}</b></div>${step.notes?`<div class="quiet">${escapeHtml(step.notes)}</div>`:""}`).join("")}</div>`).join("");
    const splits=Array.isArray(detail.splits)?detail.splits:[];
    const splitTable=splits.length?`<div class="table-wrap"><table><thead><tr><th>Dio</th><th>Udaljenost</th><th>Vrijeme</th><th>Tempo</th><th>Puls</th></tr></thead><tbody>${splits.map((split,index)=>`<tr><td>${num(split.split??index+1)}</td><td>${split.distanceMeters==null?"—":`${num(Number(split.distanceMeters)/1000,2)} km`}</td><td>${duration(split.durationSeconds,true)}</td><td>${split.paceSecondsPerKm==null?"—":pace(split.paceSecondsPerKm)}</td><td>${split.averageHeartRate==null?"—":`${num(split.averageHeartRate)} bpm`}</td></tr>`).join("")}</tbody></table></div>`:"";
    $("activity-steps").innerHTML=splitTable+workoutHtml||`<div class="note">Garmin nije vratio splitove ni strukturirane korake za ovu aktivnost.</div>`;
    $("activity-steps").closest("details").hidden=isSauna||(!splits.length&&!workouts.length);
    const trace=Array.isArray(detail.trace)?detail.trace:[],traceMetrics=activityTraceMetrics.filter(metric=>(isRun||metric.key!=="paceSecondsPerKm")&&trace.filter(point=>point[metric.key]!=null&&point.elapsedSeconds!=null).length>=2),traceControl=$("activity-trace-metrics");
    if(!loading && traceMetrics.length && !traceMetrics.some(metric=>metric.key===selectedTraceMetric))selectedTraceMetric=traceMetrics.find(metric=>metric.key==="heartRate")?.key||traceMetrics[0]?.key||"heartRate";
    traceControl.hidden=traceMetrics.length<2;
    traceControl.innerHTML=traceMetrics.length>1?traceMetrics.map(metric=>`<button type="button" data-activity-trace-metric="${metric.key}" aria-pressed="${metric.key===selectedTraceMetric}">${metric.label}</button>`).join(""):"";
    traceControl.querySelectorAll("[data-activity-trace-metric]").forEach(button=>button.addEventListener("click",()=>{selectedTraceMetric=button.dataset.activityTraceMetric;renderActivityCard(activity,detail,message,loading)}));
    const selectedMetric=traceMetrics.find(metric=>metric.key===selectedTraceMetric);
    $("activity-chart-title").textContent=selectedMetric?.title||"Tijek aktivnosti";
    $("activity-chart-unit").textContent=selectedMetric?.unit||"proteklo vrijeme";
    if(loading){disposeChartsInside($("activity-hr-chart"));$("activity-hr-chart").innerHTML=`<div class="empty-chart">Učitavam detalje i vremenske uzorke aktivnosti…</div>`;$("activity-chart-note").textContent=""}
    else if(selectedMetric){const metricCount=trace.filter(point=>point[selectedMetric.key]!=null&&point.elapsedSeconds!=null).length,activityId=String(activity.id??selectedActivityId);void chartModule().then(module=>{if(renderId===activityRender&&selectedActivityId===activityId)module.renderActivityMetric("activity-hr-chart",trace,selectedMetric.key,selectedMetric.color,selectedMetric.unit,selectedMetric.format,`${selectedMetric.title} · ${activity.name||humanType(activity.type)}`,axis)});$("activity-chart-note").textContent=`${num(metricCount)} uzoraka · proteklo vrijeme · dostupni Garminovi zapisi.`+(displayed?.scope==='selected_range'&&!axis?' Vremenska os nije potvrđena za označavanje odabira.':'')}
    else{disposeChartsInside($("activity-hr-chart"));$("activity-hr-chart").innerHTML=`<div class="empty-chart">${escapeHtml(message||"Garmin nije vratio dovoljno vremenskih uzoraka za graf ove aktivnosti.")}</div>`;$("activity-chart-note").textContent=""}
  };
  const renderActivityList=(activities,selectedId,activitySource=lastDashboardPayload?.sources?.activities)=>{
    const host=$("activity-list");
    if(activitySource?.ok===false){host.innerHTML=`<div class="quiet activity-source-message">Garminova povijest aktivnosti nije dostupna.${activitySource.message?` ${escapeHtml(activitySource.message)}`:""}</div>`;return;}
    const activityNote=activitySource?.partial?'<div class="quiet activity-source-message">Prikazani su dostupni zapisi; Garminova povijest je djelomična.</div>':"";
    host.innerHTML=activities.length?activityNote+activities.map(activity=>{
      const isSauna=saunaActivity(activity),isRun=!isSauna&&Boolean(activity.isRun),id=String(activity.id??""),dateText=fmtIsoDay(String(activity.date||"").slice(0,10)),name=String(activity.name||humanType(activity.type)),durationText=duration(activity.durationSeconds,true),distance=Number(activity.distanceMeters),meta=[!isSauna&&distance>0?`${num(distance/1000,2)} km`:"",isRun&&activity.paceSecondsPerKm!=null?pace(activity.paceSecondsPerKm):"",durationText!=="—"?durationText:"",activity.avgHeartRate!=null?`HR ${num(activity.avgHeartRate)} bpm`:"",activity.trainingLoad!=null?`Load ${num(activity.trainingLoad,0)}`:""].filter(Boolean).join(" · "),kind=isSauna?'<span class="activity-kind sauna">🧖 SAUNA</span>':isRun?'<span class="activity-kind run">🏃 RUN</span>':`<span class="activity-kind">${escapeHtml(humanType(activity.type))}</span>`;
      return`<button type="button" class="activity-select" data-activity-id="${escapeHtml(id)}" aria-pressed="${id===String(selectedId)}" aria-label="Odaberi ${escapeHtml(name)} · ${escapeHtml(dateText)}"${id?"":" disabled"}><span class="activity-select-date">${escapeHtml(dateText)}</span><span class="activity-select-copy"><span class="activity-select-title">${kind}${escapeHtml(name)}</span><span class="activity-select-meta">${escapeHtml(meta||humanType(activity.type))}</span></span><span class="activity-select-arrow" aria-hidden="true">›</span></button>`;
    }).join(""):`${activityNote}<div class="quiet">${activitySource?.partial?"Nema aktivnosti među dostupnim zapisima; povijest je djelomična.":"Nema zabilježenih aktivnosti u dostupnoj povijesti."}</div>`;
  };
  const scrollToActivityDetails=()=>window.dispatchEvent(new Event('dashboard:scroll-activity'));
  const selectActivity=async(id,scrollIntoView=false,providedActivity=null,detailOnly=null)=>{
    id=String(id||"");const activity=providedActivity||visibleActivities.find(item=>String(item.id)===id);if(!activity||!id)return;
    // Reveal the group before running its lazy renderer, otherwise a first
    // selection from the plan can be overwritten by the default activity.
    if(scrollIntoView)scrollToActivityDetails();
    const activityDisclosure=$("activity-details")?.closest("details.section-disclosure");if(activityDisclosure && scrollIntoView){
      activityDisclosure.open=true;
      // The selected link supplies the activity. Do not fetch the default list row first.
      deferredSections.get(activityDisclosure.id)?.({selectingActivity:true});
    }
    activityController?.abort();const request=new AbortController();activityController=request;
    // Preserve the scoped choice through cached/detail rerenders of that same ID.
    selectedActivityDetailOnly=typeof detailOnly==="boolean" ? detailOnly : id===selectedActivityId&&selectedActivityDetailOnly;
    selectedActivityId=id;selectedRow=activity;renderActivityList(visibleActivities,id);
    document.dispatchEvent(new CustomEvent("analytics:activity-selected",{detail:activity}));
    const cached=activityDetailCache.get(id);
    if(cached){renderActivityCard(cached.activity,cached.detail,cached.message);return;}
    renderActivityCard(activity,{},null,true);
    try{
      const response=await getActivityDetails(id,false,request.signal);if(request.signal.aborted||selectedActivityId!==id)return;
      response.detail={...(response.detail||{}),localRpe:response.localRpe||null};
      activityDetailCache.set(id,response);renderActivityCard(response.activity||activity,response.detail||{},response.message||null);
    }catch(error){
      if(request.signal.aborted||error.name==="AbortError"||selectedActivityId!==id)return;
      renderActivityCard(activity,{},error.message||"Detalje aktivnosti nije moguće učitati.");
    }
    // The chosen anchor follows layout changes until the user scrolls.
  };
  const renderLifeEventPatterns=(eventHistory,payload)=>{
    const host=$("life-event-pattern-results"),target=String(payload?.date||dateInput.value||"").slice(0,10);
    if(!host)return;
    const start=isoShift(target,-27),events=(eventHistory||[]).filter(item=>item?.date>=start&&item?.date<=target&&item?.category),eventDaysByCategory=new Map(),allEventDates=new Set();
    events.forEach(item=>{const eventDate=String(item.date).slice(0,10);allEventDates.add(eventDate);const dates=eventDaysByCategory.get(item.category)||new Set();dates.add(eventDate);eventDaysByCategory.set(item.category,dates)});
    if(!events.length){host.innerHTML='<div class="quiet">Nema zabilježenih događaja u ovom 28-dnevnom prozoru. Oznake će se uspoređivati s Garminovim mjerenjima sljedećih jutara.</div>';return}
    const normalized=payload?.normalized||{},sleep=(normalized.sleep?.history||[]).map(row=>({date:String(row.date||"").slice(0,10),value:row.totalSeconds==null?null:Number(row.totalSeconds)})),trends=(normalized.recoveryTrends||[]).map(row=>({date:String(row.date||"").slice(0,10),hrv:row.hrv==null?null:Number(row.hrv),rhr:row.restingHeartRate==null?null:Number(row.restingHeartRate)}));
    const metrics=[
      {key:"sleep",label:"San",unit:"",rows:sleep,format:value=>duration(value),formatDelta:value=>`${value<0?"−":"+"}${duration(Math.abs(value))}`},
      {key:"hrv",label:"HRV",unit:" ms",rows:trends.map(row=>({date:row.date,value:row.hrv})),format:value=>`${num(value)} ms`,formatDelta:value=>`${value===0?"":""}${value>0?"+":value<0?"−":""}${num(Math.abs(value))} ms`},
      {key:"rhr",label:"Puls u mirovanju",unit:" bpm",rows:trends.map(row=>({date:row.date,value:row.rhr})),format:value=>`${num(value)} bpm`,formatDelta:value=>`${value>0?"+":value<0?"−":""}${num(Math.abs(value))} bpm`},
    ];
    const median=values=>{const sorted=values.filter(Number.isFinite).sort((a,b)=>a-b);if(!sorted.length)return null;const middle=Math.floor(sorted.length/2);return sorted.length%2?sorted[middle]:(sorted[middle-1]+sorted[middle])/2};
    const eventLabel={sauna:"Sauna",illness:"Bolest",travel:"Putovanje",alcohol:"Alkohol",caffeine:"Kofein",stress:"Stres",physical_load:"Fizičko opterećenje",recovery:"Oporavak",other:"Ostalo"};
    const cards=[...eventDaysByCategory.entries()].sort((a,b)=>String(eventLabel[a[0]]||a[0]).localeCompare(String(eventLabel[b[0]]||b[0]),"hr")).map(([category,dates])=>{
      const outcomes=new Set([...dates].map(day=>isoShift(day,1)).filter(day=>day&&day<=target));
      const rows=metrics.map(metric=>{
        const values=new Map(metric.rows.filter(row=>row.date>=start&&row.date<=target&&Number.isFinite(row.value)).map(row=>[row.date,row.value]));
        const exposed=[...outcomes].map(day=>values.get(day)).filter(Number.isFinite),comparison=metric.rows.filter(row=>row.date>=start&&row.date<=target&&Number.isFinite(row.value)&&!allEventDates.has(isoShift(row.date,-1))).map(row=>row.value),left=median(exposed),right=median(comparison);
        const result=exposed.length<3||comparison.length<3?`Premalo mjerenja · ${exposed.length} nakon oznake / ${comparison.length} bez zapisa`:`${metric.format(left)} · ${metric.format(right)} bez zapisa <small>${metric.formatDelta(left-right)} · ${exposed.length} / ${comparison.length} dana</small>`;
        return `<div class="life-event-pattern-metric"><span>${metric.label}</span><b>${result}</b></div>`;
      }).join("");
      return `<article class="life-event-pattern-card"><div class="life-event-pattern-head"><b>${escapeHtml(eventLabel[category]||category)}</b><span>${num(dates.size)} ${dates.size===1?"označen dan":"označena dana"}</span></div>${rows}</article>`;
    });
    host.innerHTML=cards.join("")||'<div class="quiet">Nema događaja za usporedbu.</div>';
  };
  const correlationMetricDefs=[
    {key:"sleepHours",label:"Trajanje sna",unit:"h",color:"#b9a2fa",format:value=>num(value,1)},
    {key:"hrv",label:"HRV",unit:"ms",color:chartColors.cyan,format:value=>num(value,0)},
    {key:"restingHeartRate",label:"Puls u mirovanju",unit:"bpm",color:chartColors.blue,format:value=>num(value,0)},
    {key:"stress",label:"Garmin stres",unit:"razina",color:chartColors.plum,format:value=>num(value,0)},
    {key:"bodyBattery",label:"Body Battery",unit:"bodova",color:"#69d7ef",format:value=>num(value,0)},
    {key:"steps",label:"Koraci",unit:"koraka",color:"#69d7ef",format:value=>num(value,0)},
    {key:"runLoad7d",label:"Trkački load · 7 dana",unit:"load",color:chartColors.slate,format:value=>num(value,1)},
    {key:"skinTemperature",label:"Temperatura kože",unit:"°C od baze",color:chartColors.violet,format:value=>`${value>0?"+":value<0?"−":""}${num(Math.abs(value),2)}`},
    {key:"rpe",label:"Osobni RPE",unit:"ocjena",color:"#69d7ef",format:value=>num(value,0)},
    {key:"fatigue",label:"Osobni umor",unit:"ocjena",color:"#b9a2fa",format:value=>num(value,0)},
    {key:"soreness",label:"Bolnost mišića",unit:"ocjena",color:chartColors.plum,format:value=>num(value,0)},
    {key:"mood",label:"Raspoloženje",unit:"ocjena",color:chartColors.teal,format:value=>num(value,0)},
  ];
  let selectedCorrelationX="sleepHours",selectedCorrelationY="hrv";
  const renderCorrelationEngine=()=>{
    if($("correlation-lab").closest("[hidden],details:not([open])"))return;
    const payload=lastDashboardPayload;if(!payload||payload.date!==dateInput.value)return;
    const n=payload.normalized||{},byDate=new Map();
    const assign=(date,key,raw)=>{const day=String(date||"").slice(0,10),value=raw==null?NaN:Number(raw);if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(value))return;const row=byDate.get(day)||{date:day};row[key]=value;byDate.set(day,row)};
    (n.recoveryTrends||[]).forEach(row=>["hrv","restingHeartRate","stress","bodyBattery","steps"].forEach(key=>assign(row.date,key,row[key])));
    (n.sleep?.history||[]).forEach(row=>assign(row.date,"sleepHours",row.totalSeconds==null?null:Number(row.totalSeconds)/3600));
    (n.training?.dailyLoadTrend||[]).forEach(row=>assign(row.date,"runLoad7d",row.run7d));
    (latestSkinTemperature?.history||[]).forEach(row=>assign(row.date,"skinTemperature",row.deviationC));
    (latestJournalHistory||[]).forEach(row=>["rpe","fatigue","soreness","mood"].forEach(key=>assign(row.date,key,row[key])));
    const rows=[...byDate.values()].sort((a,b)=>a.date.localeCompare(b.date));
    const available=correlationMetricDefs.filter(metric=>rows.filter(row=>row[metric.key]!=null).length>=2);
    const xSelect=$("correlation-x"),ySelect=$("correlation-y"),signature=available.map(metric=>metric.key).join("|");
    if(xSelect.dataset.options!==signature){
      const options=available.map(metric=>`<option value="${metric.key}">${escapeHtml(metric.label)} · ${escapeHtml(metric.unit)}</option>`).join("");
      xSelect.innerHTML=options;ySelect.innerHTML=options;xSelect.dataset.options=signature;ySelect.dataset.options=signature;
    }
    if(!available.length){$("correlation-coefficient").textContent="—";$("correlation-pair-count").textContent="0";$("correlation-strength").textContent="Čeka podatke";$("correlation-note").textContent="Nema povijesnih serija s barem dva mjerenja. Metrike će se pojaviti kada njihovi izvori vrate povijest.";disposeChartsInside($("correlation-chart"));$("correlation-chart").innerHTML='<div class="empty-chart">Nema dovoljno povijesnih mjerenja.</div>';return}
    if(!available.some(metric=>metric.key===selectedCorrelationX))selectedCorrelationX=available.find(metric=>metric.key==="sleepHours")?.key||available[0].key;
    if(!available.some(metric=>metric.key===selectedCorrelationY)||selectedCorrelationY===selectedCorrelationX)selectedCorrelationY=available.find(metric=>metric.key!==selectedCorrelationX)?.key||selectedCorrelationX;
    xSelect.value=selectedCorrelationX;ySelect.value=selectedCorrelationY;
    const xMetric=available.find(metric=>metric.key===selectedCorrelationX),yMetric=available.find(metric=>metric.key===selectedCorrelationY);
    const pairs=rows.filter(row=>row[xMetric.key]!=null&&row[yMetric.key]!=null).map(row=>({date:row.date,x:Number(row[xMetric.key]),y:Number(row[yMetric.key])}));
    $("correlation-pair-count").textContent=num(pairs.length);
    const meanX=pairs.length?pairs.reduce((sum,pair)=>sum+pair.x,0)/pairs.length:0,meanY=pairs.length?pairs.reduce((sum,pair)=>sum+pair.y,0)/pairs.length:0;
    const covariance=pairs.reduce((sum,pair)=>sum+(pair.x-meanX)*(pair.y-meanY),0),varianceX=pairs.reduce((sum,pair)=>sum+(pair.x-meanX)**2,0),varianceY=pairs.reduce((sum,pair)=>sum+(pair.y-meanY)**2,0),denominator=Math.sqrt(varianceX*varianceY),coefficient=pairs.length>=7&&denominator>0?covariance/denominator:null;
    $("correlation-coefficient").textContent=coefficient==null?"—":`${coefficient>0?"+":""}${num(coefficient,2)}`;
    $("correlation-strength").textContent=pairs.length<7?"Premalo podataka":coefficient==null?"Bez varijacije":"Opisna korelacija";
    $("correlation-note").textContent=pairs.length<7?`Za Pearson r potrebno je najmanje 7 zajedničkih dana; pronađeno je ${num(pairs.length)}. Prazni dani nisu nadomješteni.`:coefficient==null?"Pearson r nije izračunat jer jedna od odabranih metrika nema varijaciju u zajedničkim zapisima.":`Pearson r = ${coefficient>0?"+":""}${num(coefficient,2)} na ${num(pairs.length)} zajedničkih dana. Povezanost je opisna i sama po sebi ne pokazuje uzrok.`;
    renderCorrelationScatter("correlation-chart",pairs,{xLabel:xMetric.label,yLabel:yMetric.label,xUnit:xMetric.unit,yUnit:yMetric.unit,xColor:xMetric.color,yColor:yMetric.color,xFormat:xMetric.format,yFormat:yMetric.format,regression:coefficient==null||varianceX===0?null:{slope:covariance/varianceX,intercept:meanY-covariance/varianceX*meanX},sourceLabel:"Garmin Connect + osobni dnevnik"});
  };
  if (!v1) {
    $("correlation-x").addEventListener("change",()=>{selectedCorrelationX=$("correlation-x").value;if(selectedCorrelationX===selectedCorrelationY)selectedCorrelationY=correlationMetricDefs.find(metric=>metric.key!==selectedCorrelationX)?.key||selectedCorrelationY;renderCorrelationEngine()});
    $("correlation-y").addEventListener("change",()=>{selectedCorrelationY=$("correlation-y").value;if(selectedCorrelationY===selectedCorrelationX)selectedCorrelationX=correlationMetricDefs.find(metric=>metric.key!==selectedCorrelationY)?.key||selectedCorrelationX;renderCorrelationEngine()});
  }
  const journalSection=$("daily-check-in");
  let journalDraft=v1 ? null : takeToday('journal-form');
  let journalVersion=null;
  if (!v1) window.addEventListener("overview:check-draft",event=>{
    if(journalDraft?.date===event.detail?.date||$("journal-save").disabled)event.preventDefault();
  });
  window.addEventListener("overview:journal-saved",event=>{
    if(event.detail?.date!==dateInput.value)return;
    journalController?.abort();
    if (v1) checkIn.set(event.detail);
    else renderJournal(event.detail);
  });
  const journalFields=['rpe','fatigue','soreness','mood','notes'];
  if (!v1) $("journal-form").addEventListener("input",()=>{
    journalDraft={date:dateInput.value,version:journalVersion,fields:Object.fromEntries(journalFields.map(key=>[key,$("journal-"+key).value]))};
  });
  if (!v1) captureToday('journal-form',()=>journalDraft?.date===dateInput.value ? journalDraft : null);
  let eventDraft=null;
  if (!v1) $("life-event-form").addEventListener("input",()=>{
    const fields=Object.fromEntries(["time","category","impact","note"].map(key=>[key,$("life-event-"+key).value]));
    eventDraft={date:journalSection.dataset.date,fields};
  });
  const renderJournal=data=>{
    if(data?.date!==dateInput.value)return;
    checkIn.set({date:data.date,entry:data.entry??null,events:data.events??[]});
    if (journalSection.dataset.date !== data.date) {
      $("life-event-form").reset();
      $("life-event-status").textContent="";
      if (eventDraft?.date === data.date) {
        for (const [field,value] of Object.entries(eventDraft.fields)) $("life-event-"+field).value=value;
      }
    }
    journalSection.dataset.date=data.date;
    journalSection.setAttribute("aria-busy","false");
    $("journal-load-error").hidden=true;
    const entry=data?.entry||{},history=data?.history||[],events=data?.events||[];
    latestJournalHistory=history;renderCorrelationEngine();
    $("journal-date-label").textContent=fmtIsoDay(data?.date||dateInput.value);
    const fields=journalDraft?.date===data.date ? journalDraft.fields : entry;
    journalVersion=journalDraft?.date===data.date && 'version' in journalDraft ? journalDraft.version : entry.updatedAt??null;
    for(const key of journalFields)$("journal-"+key).value=fields[key]??"";
    const status=$("journal-status");status.className="journal-status";status.textContent=entry.updatedAt?"Spremljeno lokalno · "+fmtDateTime(entry.updatedAt):"Za ovaj datum nema unosa. Prazno spremanje briše zapis.";
    renderPairLineChart("journal-fatigue-chart",history,"fatigue","soreness",chartColors.blue,chartColors.plum,"Umor","Bolnost","Dnevnička ocjena umora i bolnosti",{sourceLabel:"Dnevnik",unit:"ocjena"});
    renderLineChart("journal-mood-chart",history,"mood",{color:chartColors.teal,height:115,formatValue:x=>num(x,1),ariaLabel:"Dnevnički trend raspoloženja",sourceLabel:"Dnevnik"},"Raspoloženje");
    const recent=history.slice(-7),average=key=>{const values=recent.map(x=>x[key]==null?NaN:Number(x[key])).filter(Number.isFinite);return values.length?values.reduce((a,b)=>a+b,0)/values.length:null;};
    $("journal-rpe-average").textContent=num(average("rpe"),1);$("journal-fatigue-average").textContent=num(average("fatigue"),1);$("journal-soreness-average").textContent=num(average("soreness"),1);$("journal-mood-average").textContent=num(average("mood"),1);
    const eventLabels={sauna:"Sauna",illness:"Bolest",travel:"Putovanje",alcohol:"Alkohol",caffeine:"Kofein",stress:"Stres",physical_load:"Fizičko opterećenje",recovery:"Oporavak",other:"Ostalo"};
    $("life-event-list").innerHTML=events.length?events.map(item=>`<div class="life-event-row"><div><b>${escapeHtml(eventLabels[item.category]||item.category)}${item.time?` · ${escapeHtml(item.time)}`:""}</b><span>Izraženost ${num(item.impact)}/5${item.note?` · ${escapeHtml(item.note)}`:""}</span></div><button type="button" class="life-event-delete" data-event-id="${escapeHtml(item.id)}" aria-label="Ukloni događaj">Ukloni</button></div>`).join(""):'<div class="quiet">Nema zabilježenih događaja za ovaj datum.</div>';
    renderLifeEventPatterns(data?.eventHistory||events,lastDashboardPayload);
  };
  let baseChartAnnotations=[],dashboardChartAnnotations=[];
  const updateChartAnnotations=()=>{
    chartAnnotations = dashboardChartAnnotations;
    if(chartModulePromise) void chartModulePromise.then(module=>module.setChartAnnotations(chartAnnotations));
  };
  const chartDate=value=>{const date=String(value||"").slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(date)?date:null};
  const makeDashboardAnnotations=payload=>{
    const n=payload.normalized||{},training=n.training||{},calendar=training.trainingPatterns?.dailyRunCalendar||[],activityMap=new Map();
    calendar.forEach(day=>(day.sessions||[]).forEach(item=>{if(item?.id!=null){const id=String(item.id);activityMap.set(id,{...item,date:item.date||day.date,isRun:true})}}));
    (n.activities||[]).forEach(item=>{if(item?.id!=null)activityMap.set(String(item.id),item)});
    const byDate=new Map();
    activityMap.forEach((item,id)=>{
      const date=chartDate(item.date);if(!date)return;
      const group=byDate.get(date)||[],distance=Number(item.distanceMeters),parts=[];
      if(Number.isFinite(distance)&&distance>0)parts.push(`${num(distance/1000,1)} km`);
      if(item.durationSeconds!=null)parts.push(duration(item.durationSeconds,true));
      if(item.avgHeartRate!=null)parts.push(`${num(item.avgHeartRate)} bpm`);
      group.push({id,item,name:String(item.name||humanType(item.type))||"Aktivnost",detail:parts.join(" · ")});byDate.set(date,group);
    });
    const activityAnnotations=Array.from(byDate,([date,items])=>({
      id:`activity:${date}:${items.map(item=>item.id).join(",")}`,date,kind:"activity",
      title:items.length===1?`${items[0].item.isSauna&&!runWithSaunaInTitle(items[0].item)?"Sauna":items[0].item.isRun?"Trčanje":"Aktivnost"} · ${items[0].name}`:`${items.length} Garmin aktivnosti`,
      detail:items.map(item=>`${item.name}${item.detail?` · ${item.detail}`:""}`).join("; "),activityIds:items.map(item=>item.id),
    }));
    const eventLabels={sauna:"Sauna",illness:"Bolest",travel:"Putovanje",alcohol:"Alkohol",caffeine:"Kofein",stress:"Stres",physical_load:"Fizičko opterećenje",recovery:"Oporavak",other:"Ostalo"};
    const eventAnnotations=(n.weeklyContext?.lifeEvents||[]).flatMap(item=>{
      const date=chartDate(item.date);if(!date)return[];
      const label=eventLabels[item.category]||String(item.category||"Događaj");
      return [{id:`event:${item.id||`${date}:${item.category}:${item.time||""}`}`,date,kind:"event",title:`${label}${item.time?` · ${item.time}`:""}`,detail:[item.impact!=null?`Izraženost ${item.impact}/5`:"",item.note||""].filter(Boolean).join(" · ")}];
    });
    return [...activityAnnotations,...eventAnnotations];
  };
  function renderOverview(payload) {
    const n=payload.normalized||{}, r=n.recovery||{}, sources=payload.sources||{};
    const today=zagrebToday(),future=payload.date>today;
    let movement=null,insight=null,calories=null;
    $("dashboard-view-overview").toggleAttribute("data-future",future);
    if (v1) {
      if (!future) {
        movement=overviewActivity(payload.date,r,n.dailySummary||{},sources.dailySummaries);
        if (sources.dailySummaries?.ok!==false && (!n.dailySummary?.date || n.dailySummary.date===payload.date))
          calories=calorieBreakdown(n.dailySummary||{},payload.date);
      }
      daily.set({payload,today,movement,calories,insight:null});
      return;
    }
    $("hero-plan-link").hidden=!future;
    $("activity-goals").querySelector(".section-note").textContent=future
      ?"Mjerenja će biti dostupna nakon početka odabranog dana."
      :"Koraci i energija za dan · minute za 7 dana";
    if(future){
      $("today-interpretation").textContent="Plan za "+fmtIsoYearDay(payload.date);
      $("hero-executive-copy").textContent="Mjerenja za ovaj dan tek slijede. Raspored i prognoza prikazuju aktualne podatke.";
      $("hero-hrv-meaning").hidden=true;
      $("hero-weekly-link").hidden=true;
      $("hero-check-in-link").hidden=true;
    }else{
      movement=overviewActivity(payload.date,r,n.dailySummary||{},sources.dailySummaries);
      insight=renderHealthOverview(payload,movement);
      if(sources.dailySummaries?.ok!==false&&(!n.dailySummary?.date||n.dailySummary.date===payload.date))
        calories=calorieBreakdown(n.dailySummary||{},payload.date);
      renderActivityGoals(movement,n.dailySummary||{},payload.date);
      renderTrainingWeek(payload);
    }
    $("range").textContent=fmtIsoYearDay(payload.date);
    const timestamps=Object.entries(sources).filter(([name,item])=>!name.startsWith("runna") && item.ok && item.fetchedAt).map(([,item])=>Date.parse(item.fetchedAt)).filter(Number.isFinite);
    $("last-updated").textContent=timestamps.length ? "Zadnji dohvat · "+new Date(Math.max(...timestamps)).toLocaleString("hr-HR",{day:"numeric",month:"numeric",hour:"2-digit",minute:"2-digit"}) : "";
    $("api-status").innerHTML='<i class="dot"></i>Garmin povezan';$("api-status").className="status";const sourceVals=Object.values(sources).filter(x=>x.configured!==false),good=sourceVals.filter(x=>x.ok&&!x.partial).length;if(!hasGarminSources(payload)){$("api-status").textContent="Garmin trenutačno nije dostupan";$("api-status").className="status error"}renderSourceAvailability(sources);$("data-quality").textContent=`${good}/${sourceVals.length} izvora`;
    renderSchedule(n.runnaSchedule,sources.runnaCalendar?.fetchedAt);
    daily.set({payload,today,movement,calories,insight});
    renderBaseline(n,r,n.sleep||{});
    prepareSection("overview-details",payload,()=>renderOverviewDetails(payload));
  }
  const deferredSections=new Map();
  function prepareSection(id, payload, render) {
    const details=$(id);
    if(!details)return;
    const run=(options)=>{
      if(!details.open || details.closest("[hidden]") || payload.date!==dateInput.value)return;
      deferredSections.delete(id);
      render(options);
    };
    deferredSections.set(id,run);
    run();
  }
  document.addEventListener("toggle",event=>deferredSections.get(event.target.id)?.(),true);
  function renderTraining(payload) {
    const n=payload.normalized||{}, t=n.training||{}, a=n.activity||{}, detail=n.activityDetail||{}, sources=payload.sources||{};
    const load=t.trainingLoad7d;
    prepareSection("weekly-plan-disclosure",payload,()=>{
      renderWeeklyReview(n,payload);

    });
    renderPlanActual(n.planVsActual,sources.activities);
    renderTrainingPatterns(t,sources.activities,payload.date);
    prepareSection("performance-trends-disclosure",payload,()=>renderRunningTrends(t,sources.activities));
    renderPerformance(t,payload.range,sources.activities);
    renderGarminTraining(n.garminTraining,sources.garminTraining,payload.date);
    const activityUnavailable=sources.activities?.ok===false,activityUnconfirmedZero=sources.activities?.partial&&Number(t.runCount7d)===0;$("load-7").textContent=activityUnavailable||activityUnconfirmedZero||load==null?"—":num(load,0);$("load-base").textContent=activityUnavailable||activityUnconfirmedZero||t.trainingLoadPrevious21dWeeklyAverage==null?"—":num(t.trainingLoadPrevious21dWeeklyAverage,0);$("load-ratio").textContent=activityUnavailable||activityUnconfirmedZero||t.acuteChronicRatio==null?"—":num(t.acuteChronicRatio,2);$("load-ring").style.setProperty("--ratio-angle",`${activityUnavailable||activityUnconfirmedZero?0:Math.min(1,Math.max(0,(Number(t.acuteChronicRatio)||0)/2))*360}deg`);$("aerobic-effect").textContent=a.trainingEffect==null?"—":`${num(a.trainingEffect,1)} · ${escapeHtml(a.trainingEffectLabel||"")}`;$("anaerobic-effect").textContent=a.anaerobicEffect==null?"—":num(a.anaerobicEffect,1);
    renderWeeklyHeartRateZones(t,sources.activities,duration);
    prepareSection("gear-activity-disclosure",payload,(options)=>{
      const activities=n.activities||[],activityRows=sources.activities?.ok===false?[]:(activities.length?activities:(a.id?[a]:[])).slice(0,12);
      // Opening the analysis can switch the dashboard to the selected run's
      // local day. Back must keep that ID even with two runs on the same day.
      const keepSelection=activityDay===payload.date || String(selectedRow?.date??"").slice(0,10)===payload.date;
      const priorId=keepSelection ? selectedActivityId : activityResume?.id;
      // A linked reference may be older than the twelve rows in the activity list.
      const linked=takeLinkedRun();
      const choice=linked ?? activityRows.find(row=>String(row.id)===priorId)
        ?? (keepSelection && selectedRow && !visibleActivities.some(row=>String(row.id)===priorId) ? selectedRow : null)
        ?? activityRows[0];
      if(activityResume?.trace)selectedTraceMetric=activityResume.trace;
      const detailOnly=linked ? linked.detailOnly===true : (choice && String(choice.id)===String(activityResume?.id) ? activityResume.detailOnly===true : null);
      activityResume=null;
      activityDay=payload.date;
      activityController?.abort();activityDetailCache.clear();visibleActivities=activityRows;
      if(options?.selectingActivity)return;
      if(choice?.id)void selectActivity(choice.id,false,choice,detailOnly);
      else {
        selectedActivityId=null;selectedRow=null;
        renderActivityList(activityRows,null,sources.activities);
        renderActivityCard({},detail,sources.activities?.ok===false?"Garminova povijest aktivnosti nije dostupna.":null);
      }
    });
      const f=n.fitnessAge||{};$("fitness-age").textContent=f.fitnessAge==null?"—":num(f.fitnessAge,1);$("fitness-achievable").textContent=f.achievableFitnessAge==null?"—":`${num(f.achievableFitnessAge,1)} god.`;$("fitness-updated").textContent=fmtIsoDay(String((sources.fitnessAge?.date)||payload.date));$("fitness-delta").textContent=f.fitnessAge!=null&&f.chronologicalAge!=null?`${Number(f.chronologicalAge)-Number(f.fitnessAge)>0?"−":"+"}${num(Math.abs(f.chronologicalAge-f.fitnessAge),1)} god. u odnosu na kronološku`:"";const components=f.components||{};$("fitness-components").innerHTML=Object.entries(components).filter(([,v])=>!v.stale).map(([k,v])=>`<div class="kv"><span>${escapeHtml(componentLabels[k]||k)}</span><b>${v.value==null?"—":num(v.value,1)}${v.targetValue!=null?` / cilj ${num(v.targetValue,1)}`:""}</b></div>`).join("")||'<div class="note">Garmin nije vratio komponente fitness age procjene.</div>';


  }
  function renderOverviewDetails(payload) {
    const n=payload.normalized||{}, r=n.recovery||{}, s=n.sleep||{}, d=n.sleepDebt||{}, t=n.training||{}, sources=payload.sources||{};
    // Future days can carry a historical Garmin snapshot. Keep the date controls
    // and source list usable without representing those readings as observations.
    const future=payload.date>zagrebToday();
    for (const grid of $("overview-details").querySelectorAll(".lab-recovery-grid, #skin-temperature, #garmin-measurements, #advanced-analytics-disclosure-content")) {
      let note=grid.previousElementSibling;
      if(!note?.classList.contains("overview-future-note")){
        note=document.createElement("p");
        note.className="overview-future-note quiet";
        grid.before(note);
      }
      note.textContent="Za "+fmtIsoYearDay(payload.date)+" još nema mjerenja.";
      note.hidden=!future;
      grid.hidden=future;
    }
    const sleepTime=duration(s.totalSeconds), hrv=r.hrvLastNight, hs=n.healthSnapshot||{};
    const dayCalories=calorieBreakdown(n.dailySummary||{},payload.date);
    prepareSection("advanced-analytics-disclosure",payload,()=>{
      renderMonthlyReview(n,payload);
      renderTrainingBalance(t.trainingBalance,sources.activities);
      renderZoneComparison(t,sources.activities);
      renderDynamics(t,payload.range,sources.activities);
    });
    const debt=d.debtSeconds;
    $("sleep-debt").textContent=debt==null?"—":duration(debt);
    $("debt-source").textContent=`${num(d.daysAvailable)}/${num(d.daysExpected||14)} noći · prozor`;
    $("sleep-debt-context").textContent=debt==null?"Nedostaje osobni Sleep Need za izračun.":debt>0?"Kumulativni manjak nakon uračunatog noćnog sna i Garminovih napova.":"U dostupnom 14-dnevnom prozoru nije ostao manjak.";
    const napCoverage=Number(d.napCoverageDays)||0,napDays=Number(d.napDays)||0,napSeconds=Number(d.napSeconds)||0,napWindow=Number(d.daysExpected)||14;
    $("sleep-debt-nap-note").textContent=napCoverage===0?"Garminovi zapisi o napovima nisu dostupni za ovo razdoblje.":napDays>0?`Uračunati napovi: ${napDays} ${napDays===1?"dan":"dana"} · ${duration(napSeconds)} ukupno (${napCoverage}/${napWindow} noći s podacima).`:`Nema zabilježenih napova (${napCoverage}/${napWindow} noći s podacima).`;
    $("debt-bar").style.width=debt==null?"0%":`${Math.min(100,Number(debt)/(Number(s.sleepTargetMinutes||payload.settings?.sleepTargetMinutes||480)*60)*100)}%`;
    $("sleep-average").textContent=d.average7dSeconds==null?"—":duration(d.average7dSeconds);
    $("sleep-score-average").textContent=d.average7dScore==null?"—":num(d.average7dScore,0);
    const regularity=d.sleepRegularity14d||{},bedtimeSd=regularity.bedtimeSdMinutes,wakeSd=regularity.wakeTimeSdMinutes;
    $("bedtime-variability").textContent=bedtimeSd==null&&wakeSd==null?"—":`±${bedtimeSd==null?"—":num(bedtimeSd,0)} / ±${wakeSd==null?"—":num(wakeSd,0)} min`;
    $("bedtime-variability").title=`Odlazak na spavanje ${num(regularity.bedtimeDays)}/14 noći · buđenje ${num(regularity.wakeTimeDays)}/14 noći`;
    const debtRows=(d.history||[]).map(x=>({date:x.date,debtHours:x.debtAfterSeconds==null?null:Number(x.debtAfterSeconds)/3600}));renderLineChart("debt-history-chart",debtRows,"debtHours",{color:chartColors.slate,height:115,formatValue:x=>num(x,1),unit:" h",ariaLabel:"Kumulativni manjak sna",sourceLabel:"Garmin Sleep Need"},"Sleep debt");
    const sleepRows=(s.history||[]).map(x=>({date:x.date,hours:x.totalSeconds==null?null:Number(x.totalSeconds)/3600}));
    const sleepReference=baselineReference(n.personalRecoveryBaseline?.sleep,3600,1," h");
    renderLineChart("sleep-chart",sleepRows,"hours",{color:"#b9a2fa",height:130,unit:" h",formatValue:x=>num(x,1),referenceLine:sleepReference||undefined,ariaLabel:"Trajanje sna po noći uz osobni medijan prethodnih 28 dana kada ima dovoljno mjerenja",sourceLabel:"Garmin"},"San");
    $("sleep-night").textContent=`${fmtIsoDay(s.date)} · ${sleepTime}`;const stageValues=[s.deepSeconds,s.remSeconds,s.lightSeconds,s.awakeSeconds],stages=stageValues.map(value=>value==null?null:Number(value)),allStagesAvailable=stages.every(value=>value!=null&&Number.isFinite(value)),stageTotal=stages.reduce((x,y)=>x+(y!=null&&Number.isFinite(y)?y:0),0);$("architecture").innerHTML=stages.map(v=>`<i style="width:${allStagesAvailable&&stageTotal&&v!=null?Math.max(0,v)/stageTotal*100:0}%"></i>`).join("");["deep","rem","light","awake"].forEach((id,i)=>$(id).textContent=duration(stages[i]));
    $("hrv").textContent=hrv==null?"—":`${num(hrv)} ms`;$("hrv-status").textContent=r.hrvStatus||"—";$("rhr").textContent=r.restingHeartRate==null?"—":`${num(r.restingHeartRate)} / ${num(r.restingHeartRate7d)} bpm`;$("stress").textContent=r.stressLevel==null?"—":`${num(r.stressLevel)} · odmor ${r.restStressSeconds==null?"—":num(r.restStressSeconds/864)}%`;$("resp-spo2").textContent=`${r.sleepRespiration==null?"—":`${num(r.sleepRespiration,1)} /min`} · ${r.sleepSpO2==null?"—":`${num(r.sleepSpO2)}%`}`;$("day-resp-spo2").textContent=`${r.dailyRespiration==null?"—":`${num(r.dailyRespiration,1)} /min`} · ${r.dailySpO2==null?"—":`${num(r.dailySpO2)}%`}`;$("health-snapshot").textContent=hs.date?`${fmtIsoDay(hs.date)} ${fmtDateTime(hs.time)} · ${num(hs.heartRate)} bpm / ${num(hs.rmssdHrv)} ms / ${num(hs.spo2)}%`:"Nema zdravstvenog sažetka u zadnjih 7 dana";$("steps").textContent=r.steps==null?"—":`${num(r.steps)} / ${num(r.stepGoal)}`;$("calories").textContent=`${r.activeCalories==null?"—":num(r.activeCalories)} / ${r.totalCalories==null?"—":num(r.totalCalories)} kcal`;const hydrationSource=sources.dailySummaries,hydrationValue=r.hydrationMl,hydrationUnavailable=hydrationSource?.ok===false||sources.hydration?.ok===false,hydrationText=hydrationValue!=null?`${num(hydrationValue)} ml`:hydrationUnavailable?"Nije dostupno":hydrationSource?.partial?"Nije zabilježeno · djelomični podaci":"Nije zabilježeno";$("hydration").textContent=`${hydrationText} / ${r.hydrationGoalMl==null?"—":`${num(r.hydrationGoalMl)} ml`}`;$("intensity-minutes").textContent=`${num(r.moderateMinutes7d)} / ${num(r.vigorousMinutes7d)} min`;
    $("calories-label").textContent=dayCalories.isToday?"Aktivne / ukupno procijenjeno kcal":"Aktivne / ukupno kcal";
    $("calories").textContent=`${dayCalories.active==null?"—":num(dayCalories.active)} / ${dayCalories.total==null?"—":num(dayCalories.total)} kcal`;
    const batteryHistory=r.bodyBatteryHistory||{},batteryPoints=batteryHistory.date===payload.date?(batteryHistory.points||[]):[];
    $("body-battery-day-date").textContent=fmtIsoDay(payload.date);
    $("body-battery-start").textContent=batteryHistory.startLevel==null?"—":num(batteryHistory.startLevel,0);
    $("body-battery-latest").textContent=batteryHistory.latestLevel==null?"—":num(batteryHistory.latestLevel,0);
    $("body-battery-min").textContent=batteryHistory.minLevel==null?"—":num(batteryHistory.minLevel,0);
    $("body-battery-max").textContent=batteryHistory.maxLevel==null?"—":num(batteryHistory.maxLevel,0);
    const batteryChart=$("body-battery-day-chart");disposeChartsInside(batteryChart);
    if(batteryPoints.length>=2){
      $("body-battery-day-note").textContent=`Uzorci ${batteryHistory.startTime}–${batteryHistory.latestTime} · ${num(batteryHistory.sampleCount)} zapisa · Garmin charge ${num(r.bodyBatteryCharged)} / drain ${num(r.bodyBatteryDrained)}.`;
      renderIntradayLineChart("body-battery-day-chart",batteryPoints,"level",{color:"#69d7ef",height:155,ariaLabel:`Garmin Body Battery tijekom dana ${payload.date}`,sourceLabel:"Garmin"},"Body Battery");
    }else{
      batteryChart.innerHTML='<div class="empty-chart">'+(batteryPoints.length===1?"Dostupan je jedan uzorak; za krivulju su potrebna barem dva.":"Garminovi vremenski uzorci nisu dostupni za ovaj dan.")+'</div>';
      $("body-battery-day-note").textContent=batteryPoints.length===1?`Dostupan je 1 uzorak u ${batteryHistory.startTime}.`:`Nema mjerenja za taj dan.`;
    }
    if(batteryPoints.length)$("body-battery-day-note").textContent+=batteryFetchNote(batteryHistory);
    const trend=(n.recoveryTrends||[]).slice(-56),sleepTrend=(s.history||[]).map(x=>({date:x.date,hours:x.totalSeconds==null?null:Number(x.totalSeconds)/3600})),baseline=n.personalRecoveryBaseline||{};
    const sleepTrendReference=baselineReference(baseline.sleep,3600,1," h"),hrvReference=baselineReference(baseline.hrv,1,0," ms"),rhrReference=baselineReference(baseline.restingHeartRate,1,0," bpm");
    const recoveryChart=$("recovery-chart");disposeChartsInside(recoveryChart);
    if(trend.length>1){
      const metrics = [
        ["recovery-sleep-chart", "San", "h"],
        ["recovery-hrv-chart", "HRV", "ms"],
        ["recovery-battery-chart", "Body Battery", ""],
        ["recovery-rhr-chart", "Puls u mirovanju", "bpm"],
      ];
      recoveryChart.innerHTML = `<p class="recovery-baseline-note">Isprekidana vodoravna crta označava osobni medijan prethodnih 28 dana kada postoji barem 7 mjerenja.</p>
        <div class="recovery-trend-grid">${metrics.map(([id, title, unit]) =>
          `<section class="recovery-trend-card" aria-labelledby="${id}-title">
             <h4 id="${id}-title">${title}${unit ? ` <small>· ${unit}</small>` : ""}</h4>
             <div id="${id}" class="chart-wrap"></div>
           </section>`).join("")}</div>`;
      renderLineChart("recovery-sleep-chart",sleepTrend,"hours",{color:"#b9a2fa",height:145,unit:" h",formatValue:x=>num(x,1),referenceLine:sleepTrendReference||undefined,ariaLabel:"Trajanje sna i osobni medijan prethodnih 28 dana kada ima dovoljno mjerenja",sourceLabel:"Garmin"},"San");
      renderLineChart("recovery-hrv-chart",trend,"hrv",{color:chartColors.cyan,height:145,unit:" ms",formatValue:x=>num(x,0),referenceLine:hrvReference||undefined,ariaLabel:"HRV i osobni medijan prethodnih 28 dana kada ima dovoljno mjerenja",sourceLabel:"Garmin"},"HRV");
      renderLineChart("recovery-battery-chart",trend,"bodyBattery",{color:"#69d7ef",height:145,formatValue:x=>num(x,0),ariaLabel:"Body Battery tijekom oporavka",sourceLabel:"Garmin"},"Body Battery");
      renderLineChart("recovery-rhr-chart",trend,"restingHeartRate",{color:chartColors.blue,height:145,unit:" bpm",formatValue:x=>num(x,0),referenceLine:rhrReference||undefined,ariaLabel:"Puls u mirovanju i osobni medijan prethodnih 28 dana kada ima dovoljno mjerenja",sourceLabel:"Garmin"},"Puls u mirovanju");
    }else recoveryChart.innerHTML='<div class="empty-chart">Nema dovoljno HRV i sleep povijesti za trend.</div>';
    renderLineChart("stress-trend-chart",trend,"stress",{color:chartColors.plum,height:140,formatValue:x=>num(x,0),ariaLabel:"Garminov dnevni prosječni stres tijekom 56 dana",sourceLabel:"Garmin"},"Dnevni Garmin stress");
    const z=n.heartRateZones||{};$("running-zones-data").innerHTML=z.floors?.length?`<div class="source"><span class="source-name">Metoda</span><span class="source-state ok">${escapeHtml(z.method||"—")}</span></div><div class="source"><span class="source-name">Resting HR</span><span class="source-state">${num(z.restingHeartRate)} bpm</span></div><div class="source"><span class="source-name">Lactate threshold</span><span class="source-state">${num(z.lactateThreshold)} bpm</span></div><div class="source"><span class="source-name">Max HR used</span><span class="source-state">${num(z.maxHeartRate)} bpm</span></div>${z.floors.map((v,i)=>`<div class="source"><span class="source-name">Zona ${i+1} · od</span><span class="source-state">${num(v)} bpm</span></div>`).join("")}`:'<div class="quiet">Garmin zone postavke za trčanje nisu dostupne.</div>';
    const runna=sources.runnaCalendar;$("sources").innerHTML=Object.entries(sources).map(([k,v])=>{const state=k==="runnaCalendar"&&!v.configured?"Nije povezano":v.partial?"Djelomično":v.ok&&v.count===0?"Nema zapisa":v.ok?"Dostupno":"Nije dostupno",cls=k==="runnaCalendar"&&!v.configured||v.partial?"warn":v.ok&&v.count===0?"empty":v.ok?"ok":"bad",count=v.count?` · ${num(v.count)}`:"",updated=v.fetchedAt?` · dohvaćeno ${fmtIsoYearDay(String(v.fetchedAt).slice(0,10))} ${fmtDateTime(v.fetchedAt)}`:"";return`<div class="source"><span class="source-name">${escapeHtml(sourceNames[k]||k)}</span><span class="source-state ${cls}">${state}${count}${updated}</span></div>`}).join("");
    renderCorrelationEngine();
  };
  let activeController=null,journalController=null;
  const loadJournal=async target=>{
    journalController?.abort();
    const controller=new AbortController();
    journalController=controller;
    if (!v1) {
      if(journalSection.dataset.date!==target)journalSection.setAttribute("aria-busy","true");
      $("journal-load-error").hidden=true;
    }
    try{
      const data=await getJournal(target,controller.signal);
      if(controller.signal.aborted || dateInput.value!==target){
        if(journalController===controller && secondaryDates.get("journal")===target)secondaryDates.delete("journal");
        return;
      }
      if(data.date!==target)throw new Error("Datum dnevnika ne odgovara odabranom danu.");
      if (v1) checkIn.set({date:data.date,entry:data.entry??null,events:data.events??[]});
      else renderJournal(data);
    }catch{
      if(journalController===controller && secondaryDates.get("journal")===target)secondaryDates.delete("journal");
      if(controller.signal.aborted || dateInput.value!==target)return;
      if (v1) { checkIn.set(null); return; }
      journalSection.setAttribute("aria-busy","false");
      $("journal-load-error").hidden=false;
    }
  };
  if (!v1) {
    $("journal-retry").onclick=()=>void loadJournal(dateInput.value);
    $("journal-form").addEventListener("submit",async event=>{
      event.preventDefault();const button=$("journal-save"),target=dateInput.value;
      if(journalSection.dataset.date!==target)return;
      const numberInput=id=>$(id).value===""?null:Number($(id).value);
      const payload={date:target,rpe:numberInput("journal-rpe"),fatigue:numberInput("journal-fatigue"),soreness:numberInput("journal-soreness"),mood:numberInput("journal-mood"),notes:$("journal-notes").value};
      button.disabled=true;$("journal-status").className="journal-status";$("journal-status").textContent="Spremam lokalno…";
      if(journalController)journalController.abort();
      try{
        const submitted=journalDraft;
        const data=await saveJournal({...payload,expectedUpdatedAt:journalVersion});
        if(journalDraft===submitted)journalDraft=null;
        else if(journalDraft?.date===target)journalDraft.version=data.entry?.updatedAt??null;
        if(dateInput.value===target)renderJournal(data);else await loadJournal(dateInput.value);
      }catch(error){$("journal-status").className="journal-status error";$("journal-status").textContent=error.message}
      finally{button.disabled=false}
    });
    $("life-event-form").addEventListener("submit",async event=>{
      event.preventDefault();const button=$("life-event-save"),target=dateInput.value;
      if(journalSection.dataset.date!==target)return;
      const submitted=eventDraft;
      button.disabled=true;$("life-event-status").className="journal-status";$("life-event-status").textContent="Spremam događaj…";
      try{
        const data=await saveLifeEvent({date:target,time:$("life-event-time").value||null,category:$("life-event-category").value,impact:Number($("life-event-impact").value),note:$("life-event-note").value});
        if(eventDraft===submitted)eventDraft=null;
        if(dateInput.value!==target)return;
        $("life-event-time").value="";$("life-event-note").value="";renderJournal(data);$("life-event-status").textContent="Događaj je spremljen lokalno.";
      }catch(error){$("life-event-status").className="journal-status error";$("life-event-status").textContent=error.message}
      finally{button.disabled=false}
    });
    $("life-event-list").addEventListener("click",async event=>{
      const button=event.target.closest(".life-event-delete");if(!button)return;
      button.disabled=true;
      try{await deleteLifeEvent(button.dataset.eventId);await loadJournal(dateInput.value)}
      catch(error){$("life-event-status").className="journal-status error";$("life-event-status").textContent=error.message;button.disabled=false}
    });
  }
  $("activity-rpe-form").addEventListener("submit",async event=>{
    event.preventDefault();const id=selectedActivityId,button=$("activity-rpe-save");if(!id||button.disabled||savingRpe.has(id))return;
    const original=rpeOriginal;
    savingRpe.add(id);
    button.disabled=true;$("activity-rpe-status").className="journal-status";$("activity-rpe-status").textContent="Spremam procjenu…";
    try{
      const submitted=rpeDraft;
      const result=await saveActivityRpe(id,{rpe:$("activity-rpe").value===""?null:Number($("activity-rpe").value),note:$("activity-rpe-note").value,...original});
      if(result.activityId!==id||original?.expectedDate&&result.date!==original.expectedDate)throw Error("Provjeri identitet spremljene aktivnosti.");
      if(rpeDraft===submitted)rpeDraft=null;
      else if(rpeDraft?.id===id)rpeDraft.original={expectedDate:result.date,expectedRpe:result.entry?.rpe??null,expectedNote:result.entry?.note??""};
      window.dispatchEvent(new CustomEvent("training:rpe-saved",{detail:result}));
      if(selectedActivityId===id){
        if(rpeDraft?.id===id)$("activity-rpe-status").textContent="Novije izmjene još nisu spremljene.";
        else $("activity-rpe-status").textContent=result.entry?.updatedAt?`Spremljeno · ${fmtDateTime(result.entry.updatedAt)}`:"Procjena je uklonjena.";
      }
    }catch(error){
      if(selectedActivityId===id){$("activity-rpe-status").className="journal-status error";$("activity-rpe-status").textContent=error.message}
    }finally{
      savingRpe.delete(id);
      if(selectedActivityId===id)button.disabled=false;
    }
  });
  const shell=document.querySelector("main.shell");
  const dayNotice=shell.querySelector(".dashboard-day-feedback");
  const dayMessage=dayNotice.querySelector("[role=status]");
  const retryDay=dayNotice.querySelector("button");
  const dashboardPanels=shell.querySelectorAll(".dashboard-view:not(#dashboard-view-nutrition)");
  // Results use their own archive and ECG uses the Garmin profile, independently of daily metrics.
  const renderers={overview:renderOverview,performance:renderTraining,lab:()=>{}};
  const presented=new Map();
  const secondaryDates=new Map();
  const secondaryReadAt=new Map();
  let activeTarget=null;
  function loadSecondary(view, target, force=false) {
    const jobs=[];
    // A masked journal from a closed disclosure cannot satisfy a later return
    // to the same date from the dashboard cache.
    if(secondaryDates.get("journal")!==target)secondaryDates.delete("journal");
    const detailsVisible=!v1 && view==="overview" && $("overview-details").open;
    const concept=$("dashboard-view-overview").hasAttribute("data-concept");
    // Future V1 days show plans, never measured skin temperature.
    if(view==="overview" && (!v1 || target<=zagrebToday()))jobs.push(["skin",loadSkinTemperature]);
    if(view==="performance" || (detailsVisible && $("measurements-disclosure").open))jobs.push(["profile",loadGarminProfile]);
    if((view==="overview" && concept) || (detailsVisible && ($("journal-sources-disclosure").open || $("advanced-analytics-disclosure").open)))jobs.push(["journal",loadJournal]);
    for(const [key,read] of jobs) {
      const ttl=key==="skin"?300_000:key==="profile"?3_600_000:Infinity;
      if(!force && secondaryDates.get(key)===target && Date.now()-secondaryReadAt.get(key)<ttl)continue;
      secondaryReadAt.set(key,Date.now());
      secondaryDates.set(key,target);
      void read(target,force);
    }
  }
  function present(payload) {
    const view=shell.dataset.activeView;
    if(!renderers[view] || payload.date!==dateInput.value)return;
    if(lastDashboardPayload!==payload) {
      lastDashboardPayload=payload;
      if (!v1) latestJournalHistory=journalSection.dataset.date===payload.date?latestJournalHistory:[];
      baseChartAnnotations=makeDashboardAnnotations(payload);
      dashboardChartAnnotations=[...baseChartAnnotations];updateChartAnnotations();
      publishDashboard(payload);
    }
    if(presented.get(view)===payload){
      for(const complete of deferredSections.values())complete();
      // On a cached return an already-rendered activity list has no deferred work.
      if(view==="performance" && !deferredSections.has("gear-activity-disclosure")){
        const linked=takeLinkedRun();
        if(linked)void selectActivity(linked.id,false,linked,linked.detailOnly===true);
      }
      return;
    }
    renderers[view](payload);
    presented.set(view,payload);
    const panel=$("dashboard-view-"+view);
    panel.dataset.renderedDate=payload.date;
  }
  function showDayState(state, message=""){
    if(state)shell.dataset.dayLoad=state;
    else delete shell.dataset.dayLoad;
    dayMessage.textContent=message;
    dayNotice.hidden=!message;
    retryDay.hidden=state!=="error" && state!=="stale";
    if(!v1 && state==="stale"){
      $("api-status").textContent=navigator.onLine?"Posljednji poznati podaci":"Izvan mreže";
      $("api-status").className="status error";
    }
    const busy=["pending","visible","slow"].includes(state);
    for(const panel of dashboardPanels){
      if(panel.id==="dashboard-view-"+shell.dataset.activeView){
        panel.dataset.readyState=busy?"preparing":state==="refreshing"?"refreshing":state==="stale"?"stale":state==="error"?"error":panel.dataset.renderedDate===dateInput.value?"ready":"idle";
      }
      panel.setAttribute("aria-busy", String(busy));
      panel.classList.toggle("day-masked",busy || state==="error");
      panel.classList.toggle("day-placeholder",state==="visible" || state==="slow");
      panel.classList.toggle("day-arrived",state==="arrived");
    }
  }
  // An explicit retry must reach the server even when a failed refresh left a fresh snapshot.
  let requestedRefresh = null;
  function refreshDashboard() {
    if (shell.dataset.activeView === "nutrition" || requestedRefresh) return;
    const control = $("refresh");
    requestedRefresh = (async () => {
      let status;
      try {
        status = await requestSourceRefresh();
      } catch {
        // Uncertain admission must never trigger a second provider request.
        if (shell.dataset.activeView !== "nutrition") void load(false, null, true);
        return;
      }
      if (!status.enabled) {
        // Old local deployment: preserve the existing explicit refresh until
        // the complete server-owned registry and local readers are enabled.
        if (shell.dataset.activeView !== "nutrition" && !syncDashboardDay(true)) void load(true);
        return;
      }
      // Keep current content and any open drafts visible while the server owns
      // the job. The status polls share the same job started by another tab.
      const working = "Osvježavanje...";
      control.textContent = working;
      try { await waitForSourceRefresh(status); } catch { /* Local read can still recover. */ }
      finally { if (control.textContent === working) control.textContent = "Osvjezi podatke"; }
      if (shell.dataset.activeView !== "nutrition") {
        if(document.querySelector("dialog[open], [data-day-saving]")) {
          forgetDaily("dashboard:" + dateInput.value);
          resumeAfterDialog = true;
        } else if(!syncDashboardDay(false)) void load(false, null, true);
      }
    })().finally(() => { requestedRefresh = null; });
  }
  retryDay.onclick=refreshDashboard;
  let unfinishedDashboard=null;
  let labFirstOnly=Boolean(initial.lab && !initial.response);
  let initialLabSettled=false;
  function revealInitialLab(){
    if(!initialLabSettled || !initialGate || !viewIsActive("lab") || !document.getElementById("startup-status"))return;
    window.dispatchEvent(new Event("dashboard:initial-ready"));
    // The usual daily read can now warm the shared cache without holding up Lab.
    requestAnimationFrame(()=>{
      if(labFirstOnly && viewIsActive("lab") && !document.hidden && navigator.onLine &&
          bloodLabRetry.hidden && dateInput.value===initial.date)
        void getDashboard(initial.date).catch(()=>{});
    });
  }
  const load=async(forceRefresh=false, startup=null, recover=false)=>{
    const target=dateInput.value, view=shell.dataset.activeView;
    if(view==="nutrition")return;
    if(labFirstOnly && view==="lab" && !forceRefresh){
      revealInitialLab();
      return;
    }
    labFirstOnly=false;
    const key="dashboard:"+target;
    // Leaving for the diary can cancel the first read. A replacement read for the
    // currently visible day still owns the surviving boot gate, not the canceled read.
    const signalInitialDay=outcome=>{
      if(initialGate && document.getElementById("startup-status") &&
          target===dateInput.value && shell.dataset.activeView!=="nutrition")
        window.dispatchEvent(new Event("dashboard:initial-"+outcome));
    };
    const cached=freshDaily(key);
    // A pending day read is shared, but each newly visible view needs its own sources.
    const sharingDayRead=activeTarget===target && !startup && !forceRefresh;
    const displayed=lastDashboardPayload?.date===target ? lastDashboardPayload : null;
    // A force refresh may already have painted newer readings while its continuation is pending.
    const snapshot=(sharingDayRead || recover) && displayed ? displayed : cached ?? previousDaily(key, 5*60_000) ?? displayed;
    loadSecondary(view,target,forceRefresh && !sharingDayRead);
    if(snapshot) {
      present(snapshot);
      if(sharingDayRead){
        showDayState(shell.dataset.dayLoad ?? null,dayMessage.textContent);
        return;
      }
      showDayState(null);
      if(cached && !forceRefresh && !startup && !recover){signalInitialDay("ready");return;}
    }
    if(sharingDayRead)return;
    activeController?.abort();
    const controller=startup?.controller ?? new AbortController();
    activeController=controller;
    activeTarget=target;
    const changingDay=!snapshot && !(startup && initialGate);
    let showedSkeleton=false, stopFeedback;
    if(changingDay){
      if(!v1 && journalSection.dataset.date!==target){
        journalSection.setAttribute("aria-busy","true");
        $("journal-load-error").hidden=true;
        latestJournalHistory=[];
      }
      showDayState("pending");
      stopFeedback=delayedDayFeedback(controller.signal, phase=>{
        showedSkeleton=true;
        showDayState(phase, phase==="slow" ? "Učitavamo Garminove izvore za odabrani datum." : "");
      });
    }else if(shell.dataset.dayLoad)showDayState(null);
    if(snapshot)showDayState("refreshing","Osvježavam podatke za odabrani dan…");
    const button=$("refresh");
    button.disabled=true;
    if(!v1 && !changingDay && !startup && !recover){
      $("api-status").innerHTML='<i class="dot"></i>Osvježavanje';
      $("api-status").className="status";
    }
    try{
      const first = recover && unfinishedDashboard?.date===target
        ? unfinishedDashboard
        : await (startup?.response ?? getDashboard(target, forceRefresh, controller.signal, undefined, recover));
      let pass=0;
      const publish=payload=>{
        if(controller.signal.aborted || target!==dateInput.value || syncDashboardDay())return false;
        if(payload.date!==target)throw new Error("Datum odgovora ne odgovara odabranom danu.");
        const retained=(snapshot || pass>0) && !hasGarminSources(payload);
        if(shell.dataset.activeView==="nutrition" || retained){
          window.dispatchEvent(new CustomEvent("analytics:archive-updated",{detail:payload}));
        }
        if(shell.dataset.activeView==="nutrition")return false;
        if(retained){
          showDayState("stale","Garmin trenutačno nije dostupan. Prikazani su posljednji podaci za odabrani dan.");
        }else{
          present(payload);
          stopFeedback?.();
          showDayState(showedSkeleton?"arrived":null);
          window.dispatchEvent(new Event("dashboard:content-updated"));
        }
        unfinishedDashboard=payload.continuation || payload.continuationDeferred ? payload : null;
        if(pass++===0)signalInitialDay("ready");
        return true;
      };
      if(!publish(first))return;
      await finishSourceRefresh(first,controller.signal,
        token=>getDashboard(target,false,controller.signal,token,true),publish);
    }catch(error){
      if(controller.signal.aborted || target!==dateInput.value)return;
      if(shell.dataset.activeView==="nutrition")return;
      signalInitialDay("error");
      if(snapshot){showDayState("stale","Osvježavanje nije uspjelo. Prikazani su posljednji podaci za odabrani dan.");return;}
      window.dispatchEvent(new CustomEvent('dashboard:day-error',{detail:target}));
      if(changingDay)showDayState("error","Podaci za odabrani dan nisu dostupni.");
      // The error text below replaces overview content. A cached return must render it again.
      presented.delete("overview");
      if (v1) return;
      $("source-warning")?.setAttribute("hidden","");const offline=!navigator.onLine,message=offline?"Poveži se s kućnim računalom putem Tailscalea pa osvježi.":error.message;$("api-status").textContent=offline?"Izvan mreže":"Pogreška pri učitavanju";$("api-status").className="status error";$("today-interpretation").textContent="Pregled zdravlja nije dostupan";$("hero-executive-copy").textContent=message;$("hero-hrv-meaning").hidden=true;$("hero-weekly-link").hidden=true;$("hero-check-in-link").hidden=true;$("health-overview-title").textContent="Pregled zdravlja nije dostupan";$("health-overview-summary").textContent=message;$("health-overview-coverage").textContent="—";$("health-weekly-trends").innerHTML="";$("training-week-summary").textContent="";$("schedule").innerHTML=`<div class="error">${offline?"Dashboard je izvan mreže.":"Provjeri Garmin ključ i API pristup."}</div>`}
    finally{stopFeedback?.();if(activeController===controller){activeTarget=null;button.disabled=false;button.textContent="Osvježi podatke"}}
  };
  // An archive can span many years. Show the year unless a single surrounding report already identifies it.
  const bloodHistoryDate=new Intl.DateTimeFormat("hr-HR",{weekday:"short",day:"2-digit",month:"2-digit",year:"numeric",timeZone:"UTC"});
  // Archive operation times use the viewer's local clock; choose their calendar day from the same instant.
  // Source report dates are date-only and continue to use fmtBloodDay.
  const fmtBloodEventDay=v=>{
    if(typeof v!=="string"||!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(v))return fmtIsoDay(String(v||"").slice(0,10));
    const instant=new Date(v);
    return Number.isFinite(instant.valueOf())?weekdayDate.format(instant):fmtIsoDay(String(v||"").slice(0,10));
  };
  const parsedBloodDay=v=>{
    if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(v))return null;
    const d=new Date(v+"T12:00:00Z");
    return Number.isFinite(d.valueOf())&&d.toISOString().slice(0,10)===v?d:null;
  };
  const fmtBloodDay=(v,context=null)=>{
    const date=parsedBloodDay(v);
    if(!date)return "Datum nije o\u010ditan";
    return parsedBloodDay(context)?.getUTCFullYear()===date.getUTCFullYear()?fmtIsoDay(v):bloodHistoryDate.format(date);
  };
  let bloodLabAnalysis=null,bloodLabAiConfigured=false,bloodLabBusy=false,bloodLabSaving=false,bloodLabCheckingSelection=false,bloodLabFiles=[];
  // A new reviewed analysis is a new intent. Retrying the same preview is not.
  let bloodLabSaveOperation="";
  const newBloodLabSaveOperation=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,"0")).join("");
  const bloodLabHistory=$("blood-lab-history"),bloodLabReview=$("blood-lab-review"),bloodLabStatus=$("blood-lab-status"),bloodLabAnalyzeButton=$("blood-lab-analyze");
  // Only the most recent user action may publish to the shared Lab notice.
  let bloodNoticeSequence=0,bloodNoticeText=bloodLabStatus.textContent||"",bloodNoticeError=false,bloodDraftDiscarded=false;
  const renderBloodNotice=()=>{
    const warning=bloodDraftDiscarded?"Nespremljeni ispravak više nije otvoren jer je rezultat u međuvremenu izmijenjen ili uklonjen. Provjeri osvježenu arhivu.":"";
    bloodLabStatus.className=bloodNoticeError||bloodDraftDiscarded?"journal-status error":"journal-status";
    bloodLabStatus.textContent=[bloodNoticeText,warning].filter(Boolean).join(" ");
  };
  const beginBloodNotice=()=>{
    const operation=++bloodNoticeSequence;
    if(bloodDraftDiscarded){bloodDraftDiscarded=false;renderBloodNotice()}
    return (message,isError=false)=>{
      if(operation!==bloodNoticeSequence)return;
      bloodNoticeText=message;bloodNoticeError=isError;renderBloodNotice();
    };
  };
  const syncBloodLabControls=()=>{
    const locked=bloodLabBusy||bloodLabSaving||bloodLabCheckingSelection||Boolean(bloodLabAnalysis);
    $("blood-lab-file").disabled=locked;$("blood-lab-consent").disabled=locked;
    $("blood-lab-files").querySelectorAll("button").forEach(button=>{button.disabled=locked});
    bloodLabAnalyzeButton.disabled=locked||!bloodLabAiConfigured||!bloodLabFiles.length||!$("blood-lab-consent").checked;
  };
  const renderBloodLabSelection=()=>{
    $("blood-lab-files").innerHTML=bloodLabFiles.map((file,index)=>`<div class="blood-lab-file-row"><span><b>Nalaz ${index+1}</b><small>${escapeHtml(file.name)} · ${file.size<1024*1024?`${num(file.size/1024,1)} KB`:`${num(file.size/1024/1024,1)} MB`}</small></span><button type="button" data-remove-blood-file="${index}" aria-label="Ukloni nalaz ${index+1}">Ukloni</button></div>`).join("");
    syncBloodLabControls();
  };
  const parseLabNumeric=value=>{
    const raw=String(value??"").trim();
    // A single punctuation mark between digits is decimal, never an implicit
    // thousands separator. Grouped forms require complete, consistent triplets.
    const sign=/^[+\u2212-]/.test(raw)?raw[0]:"",body=sign?raw.slice(1):raw;
    let digits;
    if(/^\d+(?:[.,]\d+)?$/.test(body))digits=body.replace(",",".");
    else if(/^\d{1,3}([ '\u00a0\u202f\u2019])\d{3}(?:\1\d{3})*(?:[.,]\d+)?$/.test(body))
      digits=body.replace(/[ '\u00a0\u202f\u2019]/g,"").replace(",",".");
    else if(/^\d{1,3}(?:\.\d{3})+,\d+$/.test(body)||/^\d{1,3}(?:\.\d{3}){2,}$/.test(body))
      digits=body.replace(/\./g,"").replace(",",".");
    else if(/^\d{1,3}(?:,\d{3})+\.\d+$/.test(body)||/^\d{1,3}(?:,\d{3}){2,}$/.test(body))
      digits=body.replace(/,/g,"");
    else return null;
    const number=Number((sign==="-"||sign==="\u2212"?"-":"")+digits);
    return Number.isFinite(number)?number:null;
  };
  // Keep the original reading and explanations; use the existing notices for a changed review.
  const bloodEditText=value=>String(value??"").trim();
  const bloodStaleNote=(message,stale,editable)=>stale||editable
    ?`<div class="blood-result-stale"${stale?"":" hidden"}>${escapeHtml(message)}</div>`:"";
  const bloodSourceFlagTone=flag=>{
    // A source flag is free text. Only style an entire recognized affirmative label.
    // Negations, local abbreviations and other ambiguous source wording stay neutral.
    const flagLabel=flag.normalize("NFC").toLocaleLowerCase("hr-HR").replace(/\s+/gu," ").replace(/[.!]$/u,"").trim();
    return /^(?:critical(?: (?:high|low|value|result))?|panic(?: value)?|hitno|kritično|kritična vrijednost|kritičan nalaz)$/u.test(flagLabel)?"alert":
      /^(?:high|low|abnormal|visok[oa]?|nizak|nisk[ao]|povišen[ao]?|snižen[ao]?|iznad|ispod|(?:iznad|ispod) (?:referentnog raspona|granice)|(?:above|below) (?:the )?reference (?:interval|range))$/u.test(flagLabel)?"caution":"";
  };
  const renderBloodLabResult=(item,index,editable=false,documents=[],dateContext=null)=>{
    const confidence={high:"AI procjena · visoka sigurnost",medium:"AI procjena · srednja sigurnost",low:"AI procjena · niska sigurnost"}[item.confidence]||"AI procjena · provjeri zapis";
    const flag=String(item.labFlag||"").trim();
    const tag=flag?'<span class="blood-result-tag" data-tone="'+bloodSourceFlagTone(flag)+'">'+escapeHtml(flag)+'</span>':'<span class="blood-result-tag">Bez oznake na nalazu</span>';
    const name=editable?`<input aria-label="Naziv analize ${index+1}" data-blood-index="${index}" data-blood-field="testName" value="${escapeHtml(item.testName)}">`:`<strong>${escapeHtml(item.testName)}</strong>`;
    const value=editable?`<input aria-label="Vrijednost ${escapeHtml(item.testName)}" data-blood-index="${index}" data-blood-field="valueText" value="${escapeHtml(item.valueText)}">`:`<b>${escapeHtml(item.valueText)}${item.unit?` ${escapeHtml(item.unit)}`:""}</b>`;
    const unit=editable?`<input aria-label="Jedinica ${escapeHtml(item.testName)}" data-blood-index="${index}" data-blood-field="unit" value="${escapeHtml(item.unit||"")}" placeholder="Jedinica">`:"";
    const reference=editable?`<input aria-label="Referentni raspon ${escapeHtml(item.testName)}" data-blood-index="${index}" data-blood-field="referenceRange" value="${escapeHtml(item.referenceRange||"")}" placeholder="Raspon nije očitan">`:`<span>Raspon: ${escapeHtml(item.referenceRange||"nije naveden")}</span>`;
    const source=documents.find(doc=>doc.documentNumber===item.sourceDocument),sourceDate=item.reportDate||source?.reportDate,sourceLab=item.laboratory||source?.laboratory;
    const provenance=item.sourceDocument?`<div class="blood-result-source"><b>Nalaz ${num(item.sourceDocument)}</b><span>${sourceDate?escapeHtml(fmtBloodDay(sourceDate,dateContext)):"Datum nije očitan"}${sourceLab?` · ${escapeHtml(sourceLab)}`:""}</span></div>`:"";
    const staleNote=bloodStaleNote("Vrijednost je ispravljena nakon analize. AI objašnjenje odnosi se na raniji prijepis i treba ga ponovno provjeriti.",item.interpretationStale,editable);
    return `<article class="blood-result" data-confidence="${escapeHtml(item.confidence||"low")}">${provenance}<div class="blood-result-top">${name}${tag}</div><div class="blood-result-value">${value}${unit||reference}</div>${editable?`<label class="blood-result-reference">Referentni raspon${reference}</label>`:""}${staleNote}<p>${escapeHtml(item.interpretation||"Nema dodatnog objašnjenja.")}</p><div class="blood-result-meta"><span>${escapeHtml(confidence)}${item.needsReview?" · traži provjeru":""}</span><span>${item.pageNumber?`str. ${num(item.pageNumber)}`:"stranica nije sigurna"}</span></div></article>`;
  };
  const renderBloodLabAnalysis=(analysis,editable=false)=>{
    const documents=analysis.documents||[],multi=documents.length>1,resultCount=(analysis.results||[]).length;
    const dates=[...new Set([...documents.map(doc=>doc.reportDate),...(analysis.results||[]).map(item=>item.reportDate),analysis.reportDate].filter(v=>parsedBloodDay(v)))].sort();
    const dateContext=dates.length&&dates[0].slice(0,4)===dates.at(-1).slice(0,4)?dates[0]:null;
    const when=dates.length>1?`${fmtBloodDay(dates[0])} – ${fmtBloodDay(dates.at(-1),dates[0])}`:dates.length?fmtBloodDay(dates[0]):"Datum nije očitan",lab=analysis.laboratory||(multi?"Više izvornih nalaza":"Laboratorij nije prepoznat");
    const sources=documents.length?`<div class="blood-lab-sources" aria-label="Izvorni nalazi">${documents.map(doc=>`<div class="blood-lab-source"><b>Nalaz ${num(doc.documentNumber)}</b><span>${doc.reportDate?escapeHtml(fmtBloodDay(doc.reportDate,dateContext)):"Datum nije očitan"} · ${escapeHtml(doc.laboratory||"Laboratorij nije očitan")}</span>${doc.note?`<p>${escapeHtml(doc.note)}</p>`:""}</div>`).join("")}</div>`:"";
    const alerts=analysis.explicitAlerts?.length?`<div class="blood-lab-alerts"><b>Oznake iz samog nalaza</b><br>${analysis.explicitAlerts.map(escapeHtml).join(" · ")}</div>`:"";
    const questions=analysis.questionsForClinician?.length?`<div class="blood-lab-questions"><b>Pitanja za liječnika</b><ul>${analysis.questionsForClinician.map(question=>`<li>${escapeHtml(question)}</li>`).join("")}</ul></div>`:"";
    const editNote=editable?'<div class="blood-lab-footnote">Provjeri vrijednosti i raspon prije spremanja. Polja naziva, rezultata, jedinice i raspona možeš ispraviti. Sigurnost je procjena AI-ja, ne potvrda laboratorija.</div>':"";
    const resultMarkup=resultCount?`<div class="blood-lab-results">${analysis.results.map((item,index)=>renderBloodLabResult(item,index,editable,documents,dateContext)).join("")}</div>`:'<div class="blood-lab-empty">Nije moguće izdvojiti sigurne laboratorijske stavke iz odabranih PDF-ova. Nemoj spremati kao nalaz.</div>';
    const controls=editable?`<div class="blood-lab-actions"><button type="button" class="btn" id="blood-lab-save"${resultCount?"":" disabled"}>Spremi provjerene podatke lokalno</button><button type="button" class="btn secondary" id="blood-lab-discard">Odbaci analizu</button></div>`:"";
    return `<div class="blood-lab-summary"><div class="panel-title"><div><h3>${multi?"Zajednička analiza":escapeHtml(when)}</h3><p class="panel-sub">${multi?`${escapeHtml(when)} · PDF dokumenti: ${num(documents.length)} · `:""}${escapeHtml(lab)} · Stavke: ${num(resultCount)}</p></div><span class="badge">AI procjena</span></div><p>${escapeHtml(analysis.overview||"Sažetak nije dostupan.")}</p>${bloodStaleNote("Sažetak je nastao prije korisničkih ispravaka pojedinih rezultata i više se ne mora odnositi na trenutačne vrijednosti.",analysis.overviewStale,editable)}</div>${sources}${alerts}${resultMarkup}${questions}<div class="blood-lab-footnote">${escapeHtml(analysis.limitations||"Očitavanje može pogriješiti. Usporedi ga s izvornim PDF-om i razgovaraj s liječnikom.")}</div>${editNote}${controls}`;
  };
  let bloodLabReports=[];
  let bloodLabComparisonMarkup;
  const bloodLabFilters={query:"",category:"",source:"",status:""};
  // The result row and the timeline must choose the same attributable date.
  const bloodResultDay=(item,analysis)=>{
    const isoDay=raw=>{
      if(typeof raw!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(raw))return "";
      const t=Date.parse(raw+"T12:00:00Z");
      return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===raw?raw:"";
    };
    if(item.reportDate!=null&&item.reportDate!=="")return isoDay(item.reportDate);
    const docs=Array.isArray(analysis.documents)?analysis.documents:[];
    if(item.sourceDocument!=null){
      const matches=docs.filter(doc=>doc.documentNumber===item.sourceDocument);
      if(matches.length!==1)return "";
      const d=matches[0].reportDate;
      if(d!=null&&d!=="")return isoDay(d);
    }
    // A batch-level date cannot identify a particular undated document.
    return docs.length<=1?isoDay(analysis.reportDate):"";
  };
  const bloodResultLaboratory=(item,analysis)=>{
    const own=item.laboratory?.trim();
    if(own)return own;
    const docs=Array.isArray(analysis.documents)?analysis.documents:[];
    if(item.sourceDocument!=null){
      const matches=docs.filter(doc=>doc.documentNumber===item.sourceDocument);
      if(matches.length!==1)return "";
      const source=matches[0].laboratory?.trim();
      if(source)return source;
    }
    // A group-level label cannot identify an unnamed laboratory in a multi-PDF report.
    return docs.length<=1?(analysis.laboratory?.trim()||""): "";
  };
  // PDF transcriptions can encode the same Croatian letter as one code point or base + mark.
  // NFC preserves distinctions such as c vs č; do not strip marks, fold units or alter stored text.
  const bloodTextIdentity=value=>String(value??"").normalize("NFC");
  // Ordinary PDF padding does not create a second archive category. Keep stored text untouched.
  const bloodCategoryKey=value=>bloodTextIdentity(value).trim()||"Ostalo";
  const bloodResultSource=(item,analysis)=>bloodTextIdentity(bloodResultLaboratory(item,analysis))||"Laboratorij nije naveden";
  const bloodNeedsReview=item=>item.userVerified!==true&&Boolean(item.needsReview||item.confidence==="low");
  // Keep the submitted snapshot stable until its PUT and authoritative read settle.
  // A correction and a confirmation each own the same row until their ACK/read settles.
  // Sibling rows, including their unsaved local drafts, remain interactive.
  const pendingBloodRowWrites=new Map();
  const pendingBloodReportDeletes=new Set();
  const bloodRowKey=row=>JSON.stringify([row.dataset.reportId,Number(row.dataset.resultIndex)]);
  const syncBloodCorrection=row=>{
    const operation=pendingBloodRowWrites.get(bloodRowKey(row)),busy=Boolean(operation);
    if(busy)row.setAttribute("aria-busy","true");else row.removeAttribute("aria-busy");
    for(const control of row.querySelectorAll(".blood-result-edit input,.blood-result-edit button,[data-edit-blood-result],[data-confirm-blood-result]")){
      if(busy&&!control.disabled){control.disabled=true;control.dataset.bloodCorrectionLock="1"}
      else if(!busy&&control.dataset.bloodCorrectionLock){control.disabled=false;delete control.dataset.bloodCorrectionLock}
    }
    const save=row.querySelector('.blood-result-edit [type="submit"]');
    if(save)save.textContent=operation==="correct"?"Spremam…":"Spremi ispravak";
    const confirm=row.querySelector("[data-confirm-blood-result]");
    if(confirm){
      const editing=Boolean(row.querySelector(".blood-result-edit:not([hidden])"));
      confirm.disabled=busy||editing;
      confirm.textContent=operation==="confirm"?"Spremam potvrdu…":editing?"Prvo zavrsi ispravak":"Usporedio/la s originalom";
      if(editing)confirm.title="Spremi ispravak ili odaberi Odustani prije potvrde izvornika.";
      else confirm.removeAttribute("title");
    }
  };
  const finishBloodRowWrite=key=>{
    pendingBloodRowWrites.delete(key);
    if(remoteLabPending)queueMicrotask(resumeRemoteLab);
    // A filter or independent archive refresh may have remounted this row during the request.
    for(const shown of bloodLabHistory.querySelectorAll(".saved-blood-result"))
      if(bloodRowKey(shown)===key)syncBloodCorrection(shown);
  };
  const renderSavedBloodLabResult=(report,item,index)=>{
    const analysis=report.analysis||{},lab=bloodResultSource(item,analysis),when=bloodResultDay(item,analysis);
    const flag=String(item.labFlag||"").trim(),verified=item.userVerified===true,stale=item.interpretationStale===true;
    const provenance=`<div class="blood-result-source"><b>${item.sourceDocument?`Nalaz ${num(item.sourceDocument)}`:"Izvor"}</b><span>${when?escapeHtml(fmtBloodDay(when,(analysis.documents?.length||0)<=1?analysis.reportDate:null)):"Datum nije očitan"} · ${escapeHtml(lab)}${item.pageNumber?` · str. ${num(item.pageNumber)}`:""}</span></div>`;
    const history=(item.correctionHistory||[]).filter(row=>row?.action==="corrected");
    const historyHtml=history.length?`<details class="blood-correction-history"><summary>Povijest ispravaka · ${num(history.length)}</summary>${history.map(row=>{
      const before=row.before||{},after=row.after||{},keys=[...new Set([...Object.keys(before),...Object.keys(after)])];
      return `<div class="blood-correction-entry"><b>${escapeHtml(fmtBloodEventDay(row.at))} · ${escapeHtml(fmtDateTime(row.at))}</b>${keys.map(key=>`<span>${escapeHtml(key)}: ${escapeHtml(before[key]??"—")} → ${escapeHtml(after[key]??"—")}</span>`).join("")}</div>`;
    }).join("")}</details>`:"";
    const fields=[
      ["testName","Naziv",item.testName||"",false],["category","Kategorija",item.category||"",false],
      ["valueText","Vrijednost",item.valueText||"",false],["unit","Jedinica",item.unit||"",false],
      ["referenceRange","Referentni raspon",item.referenceRange||"",false],["labFlag","Oznaka laboratorija",item.labFlag||"",false],
    ];
    const form=`<form class="blood-result-edit" data-report-id="${escapeHtml(report.id)}" data-result-index="${index}" hidden><div class="blood-result-edit-grid">${fields.map(([key,label,value])=>`<label>${label}<input data-saved-blood-field="${key}" value="${escapeHtml(value)}" maxlength="${key==="testName"?180:key==="category"?80:key==="valueText"?100:key==="unit"?40:key==="referenceRange"?160:80}"></label>`).join("")}</div><p class="blood-lab-footnote">Ispravak se sprema lokalno. Objašnjenje AI-ja i sažetak označit će se zastarjelima; za novu AI procjenu treba ponovno odabrati nalaz i izričito potvrditi slanje.</p><div class="blood-lab-actions"><button type="submit" class="btn">Spremi ispravak</button><button type="button" class="btn secondary" data-cancel-blood-edit>Odustani</button></div></form>`;
    return `<article class="blood-result saved-blood-result" data-report-id="${escapeHtml(report.id)}" data-result-index="${index}">${provenance}<div class="blood-result-top"><strong>${escapeHtml(item.testName||"Nepoznata pretraga")}</strong>${flag?`<span class="blood-result-tag" data-tone="${bloodSourceFlagTone(flag)}">${escapeHtml(flag)}</span>`:'<span class="blood-result-tag">Laboratorij nije stavio oznaku</span>'}</div><div class="blood-result-value"><b>${escapeHtml(item.valueText||"—")}${item.unit?` ${escapeHtml(item.unit)}`:""}</b><span>Raspon na nalazu: ${escapeHtml(item.referenceRange||"nije naveden")}</span></div>${stale?'<div class="blood-result-stale">AI objašnjenje je zastarjelo nakon ispravka. Nemoj ga tumačiti kao objašnjenje trenutačne vrijednosti.</div>':""}<details class="blood-result-explanation"><summary>Što je očitano i objašnjenje</summary><p>${escapeHtml(item.interpretation||"AI nije dao dodatno objašnjenje.")}</p><div class="blood-result-meta"><span>AI procjena · ${escapeHtml(({high:"visoka",medium:"srednja",low:"niska"})[item.confidence]||"nepoznata")} sigurnost${item.needsReview&&!verified?" · traži provjeru":""}</span><span>${item.pageNumber?`str. ${num(item.pageNumber)}`:"stranica nije sigurna"}</span></div></details><div class="blood-result-user-status">${verified?`Uspoređeno s originalom · ${escapeHtml(fmtBloodEventDay(item.userVerifiedAt))} · ${escapeHtml(fmtDateTime(item.userVerifiedAt))}`:"Nije potvrđeno prema izvorniku"}</div><div class="blood-result-actions"><button type="button" class="btn secondary" data-edit-blood-result>Ispravi očitanje</button>${verified?"":`<button type="button" class="btn secondary" data-confirm-blood-result>Usporedio/la s originalom</button>`}</div>${form}${historyHtml}</article>`;
  };
  // Normalize only search comparisons, never source text or units used for grouping.
  const bloodSearchText=value=>bloodTextIdentity(value).trim().replace(/\s+/gu," ").toLocaleLowerCase("hr-HR");
  const bloodResultMatches=(report,item,query)=>{
    const source=(query||bloodLabFilters.source)?bloodResultSource(item,report.analysis||{}):"";
    if(query&&!bloodSearchText([item.testName,item.valueText,item.unit,item.category,item.referenceRange,item.labFlag,item.interpretation,source,item.reportDate].filter(Boolean).join(" ")).includes(query))return false;
    if(bloodLabFilters.category&&bloodCategoryKey(item.category)!==bloodLabFilters.category)return false;
    if(bloodLabFilters.source&&source!==bloodLabFilters.source)return false;
    if(bloodLabFilters.status==="review"&&!bloodNeedsReview(item))return false;
    if(bloodLabFilters.status==="flagged"&&!String(item.labFlag||"").trim())return false;
    if(bloodLabFilters.status==="stale"&&item.interpretationStale!==true)return false;
    if(bloodLabFilters.status==="verified"&&item.userVerified!==true)return false;
    return true;
  };
  // Archive-wide totals, selector options and longitudinal comparisons have no filter dependency.
  const updateBloodArchiveSummary=allResults=>{
    const categories=[...new Set(allResults.map(({item})=>bloodCategoryKey(item.category)))].sort((a,b)=>a.localeCompare(b,"hr"));
    const sources=[...new Set(allResults.map(({report,item})=>bloodResultSource(item,report.analysis||{})))].sort((a,b)=>a.localeCompare(b,"hr"));
    const documentsTotal=bloodLabReports.reduce((sum,report)=>sum+Math.max(1,report.analysis?.documents?.length||0),0);
    const updateOptions=(id,values,placeholder,key)=>{
      const select=$(id),options=values.map(value=>`<option value="${escapeHtml(value)}">${escapeHtml(value)}</option>`).join("");
      select.innerHTML=`<option value="">${placeholder}</option>${options}`;
      if(!values.includes(bloodLabFilters[key]))bloodLabFilters[key]="";
      select.value=bloodLabFilters[key];
    };
    updateOptions("blood-lab-category-filter",categories,"Sve kategorije","category");
    updateOptions("blood-lab-source-filter",sources,"Svi izvori","source");
    $("blood-lab-count").textContent=`${num(bloodLabReports.length)} analiza`;
    const flagged=allResults.filter(({item})=>String(item.labFlag||"").trim()).length;
    const needsReview=allResults.filter(({item})=>bloodNeedsReview(item)).length;
    const stale=allResults.filter(({item})=>item.interpretationStale===true).length;
    const verified=allResults.filter(({item})=>item.userVerified===true).length;
    $("blood-lab-archive-summary").innerHTML=`<div><b>${num(documentsTotal)}</b><span>izvornih dokumenata</span></div><div><b>${num(allResults.length)}</b><span>rezultata</span></div><div><b>${num(flagged)}</b><span>označeno na nalazu</span></div><div><b>${num(needsReview)}</b><span>traži provjeru</span></div><div><b>${num(stale)}</b><span>AI objašnjenja zastarjela</span></div><div><b>${num(verified)}</b><span>uspoređeno s originalom</span></div>`;
    const comparisonGroups=new Map();
    for(const {report,item} of allResults){
      const name=bloodTextIdentity(item.testName).trim().toLocaleLowerCase("hr-HR"),unit=String(item.unit||"").trim(),lab=bloodTextIdentity(bloodResultLaboratory(item,report.analysis||{})).toLocaleLowerCase("hr-HR"),day=bloodResultDay(item,report.analysis||{});
      // null/blank are unknown, not zero; older structured decimal strings remain readable.
      const raw=item.numericValue;
      const value=typeof raw==="number"?raw:typeof raw==="string"&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw.trim())?Number(raw):NaN;
      if(!name||!unit||!lab||!day||!Number.isFinite(value)||parseLabNumeric(item.valueText)!==value)continue;
      // SI prefixes are case-sensitive; compare exact trimmed unit labels, without conversion.
      const key=JSON.stringify([name,unit,lab]);if(!comparisonGroups.has(key))comparisonGroups.set(key,{name:item.testName,unit:item.unit,lab:bloodResultSource(item,report.analysis||{}),rows:[],reportIds:new Set()});
      const group=comparisonGroups.get(key);group.reportIds.add(report.id);group.rows.push({date:day,value:item.valueText,unit:item.unit,reportId:report.id});
    }
    const comparisons=[...comparisonGroups.values()].filter(group=>group.reportIds.size>1).sort((a,b)=>a.name.localeCompare(b.name,"hr"));
    const comparisonMarkup=comparisons.length?`${comparisons.map(group=>`<details class="blood-history-comparison"><summary><strong>${escapeHtml(group.name)} · ${escapeHtml(group.lab)}</strong><span>${escapeHtml(group.unit)} · ${num(group.rows.length)} rezultata</span></summary><div>${[...group.rows].sort((a,b)=>a.date.localeCompare(b.date)).map(row=>`<span><b>${escapeHtml(fmtBloodDay(row.date))}</b> · ${escapeHtml(row.value)} ${escapeHtml(row.unit)} · ${escapeHtml(group.lab)}</span>`).join("")}</div></details>`).join("")}<p class="blood-lab-footnote">Uključeni su samo rezultati s istim nazivom pretrage, jedinicom i laboratorijem te jasnom brojčanom vrijednošću iz najmanje dvije spremljene analize. Metoda i vrsta uzorka nisu uvijek dostupne; ovo je pregled povijesti, ne zaključak o kliničkoj promjeni.</p>`:'<div class="quiet">Za usporedbu su potrebna najmanje dva brojčana rezultata iste pretrage, jedinice i laboratorija.</div>';
    // Filtering the archive does not change comparisons. Keep their native open state and keyboard focus.
    if(comparisonMarkup!==bloodLabComparisonMarkup){
      $("blood-lab-comparison-list").innerHTML=comparisonMarkup;
      bloodLabComparisonMarkup=comparisonMarkup;
    }
  };
  const renderBloodLabHistory=(reports,removedId="",preserveUnchangedEditors=false)=>{
    // Keep open drafts across archive reads only for unchanged source rows. An updated
    // sibling does not update this row; a changed source, revision or filter wins.
    const retainable=new Map(),retainableForms=new Map();
    // Replacing an archive snapshot is not a disclosure action. Remember existing
    // category choices, including explicit closures. A deliberate search/filter
    // render uses the current reports array and keeps its normal matching defaults.
    const groupStates=new Map();
    if(preserveUnchangedEditors && reports!==bloodLabReports){
      for(const report of bloodLabHistory.querySelectorAll(".blood-report")){
        const choices=new Map();
        for(const group of report.querySelectorAll(".blood-result-group")){
          const label=group.querySelector(":scope > summary > strong")?.textContent;
          if(label!=null)choices.set(label,group.open);
        }
        groupStates.set(report.dataset.reportId,choices);
      }
    }
    const editingField=preserveUnchangedEditors && bloodLabHistory.contains(document.activeElement)
      && document.activeElement.matches("[data-saved-blood-field]") ? document.activeElement : null;
    const caret=editingField?[editingField.selectionStart,editingField.selectionEnd,editingField.selectionDirection]:null;
    if(preserveUnchangedEditors){
      const incoming=new Map(reports.map(report=>[report.id,report]));
      const previous=new Map(bloodLabReports.map(report=>[report.id,report]));
      for(const row of bloodLabHistory.querySelectorAll(".blood-report")){
        const id=row.dataset.reportId,old=previous.get(id),next=incoming.get(id);
        if(!old||!next)continue;
        const forms=row.querySelectorAll(".blood-result-edit:not([hidden])");
        if(!forms.length)continue;
        // A changed search can keep a report while hiding only some of its results.
        // Capture visible per-row editors too, even when the report data itself is identical.
        if(JSON.stringify(old)===JSON.stringify(next))retainable.set(id,row);
        const before=old.analysis,after=next.analysis;
        if(!before||!after||before.results?.length!==after.results?.length||
           JSON.stringify([before.reportDate,before.laboratory,before.documents])!==JSON.stringify([after.reportDate,after.laboratory,after.documents]))continue;
        for(const form of forms){
          const index=Number(form.dataset.resultIndex),prior=before.results?.[index],fresh=after.results?.[index];
          if(prior&&fresh&&JSON.stringify(prior)===JSON.stringify(fresh))
            retainableForms.set(JSON.stringify([id,index]),form);
        }
      }
    }
    const priorCategory=bloodLabFilters.category,priorSource=bloodLabFilters.source;
    const archiveChanged=reports!==bloodLabReports;
    bloodLabReports=reports||[];
    const openReports=new Set([...bloodLabHistory.querySelectorAll(".blood-report[open]")].map(node=>node.dataset.reportId));
    const allResults=bloodLabReports.flatMap(report=>(report.analysis?.results||[]).map((item,index)=>({report,item,index})));
    if(archiveChanged)updateBloodArchiveSummary(allResults);
    const matchedByReport=new Map(),query=bloodSearchText(bloodLabFilters.query);
    let matchCount=0;
    for(const {report,item,index} of allResults){
      if(!bloodResultMatches(report,item,query))continue;
      if(!matchedByReport.has(report))matchedByReport.set(report,[]);
      matchedByReport.get(report).push({item,index});
      matchCount++;
    }
    $("blood-lab-filter-count").textContent=`Prikazano ${num(matchCount)} od ${num(allResults.length)} rezultata.`;
    if(!bloodLabReports.length){bloodLabHistory.innerHTML='<div class="blood-lab-empty">Još nema spremljenih nalaza. Dodaj PDF za analizu.</div>';return}
    // A reconciled delete changes only one record. Keep other open editors and their draft values.
    if(removedId && priorCategory===bloodLabFilters.category && priorSource===bloodLabFilters.source){
      for(const row of bloodLabHistory.querySelectorAll(".blood-report"))if(row.dataset.reportId===removedId)row.remove();
      if(bloodLabHistory.querySelector(".blood-report"))return;
    }
    bloodLabHistory.innerHTML=bloodLabReports.map(report=>{
      const analysis=report.analysis||{},documentCount=analysis.documents?.length||1,results=analysis.results||[];
      // A single, explicitly identified PDF can label its archive entry when the aggregate is absent.
      // Do not infer metadata from a result row or project a conflicting value across the report.
      const doc=analysis.documents?.length===1?analysis.documents[0]:null;
      const single=doc&&results.every(item=>item.sourceDocument===doc.documentNumber)?doc:null;
      const sourceDay=single?.reportDate,sourceLab=single?.laboratory?.trim(),labKey=v=>bloodTextIdentity(v).trim().toLocaleLowerCase("hr-HR");
      const headerDay=analysis.reportDate||(parsedBloodDay(sourceDay)&&results.every(item=>!item.reportDate||item.reportDate===sourceDay)?sourceDay:null);
      const headerLab=analysis.laboratory||(sourceLab&&results.every(item=>!item.laboratory?.trim()||labKey(item.laboratory)===labKey(sourceLab))?sourceLab:null);
      const label=documentCount>1?`Zajednička analiza · ${num(documentCount)} PDF`:headerDay?fmtBloodDay(headerDay):"Datum nije naveden",lab=headerLab||(documentCount>1?"Više izvornih nalaza":"Laboratorij nije naveden"),matched=matchedByReport.get(report)||[];
      if(!matched.length)return "";
      const groups=new Map();for(const row of matched){const key=bloodCategoryKey(row.item.category);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(row)}
      const sourcesHtml=(analysis.documents||[]).map(doc=>`<div class="blood-lab-source"><b>Nalaz ${num(doc.documentNumber)}</b><span>${doc.reportDate?escapeHtml(fmtBloodDay(doc.reportDate,documentCount<=1?analysis.reportDate:null)):"Datum nije očitan"} · ${escapeHtml(doc.laboratory||"Laboratorij nije očitan")}</span>${doc.note?`<p>${escapeHtml(doc.note)}</p>`:""}</div>`).join("");
      const groupHtml=[...groups].map(([category,rows],groupIndex)=>`<details class="blood-result-group" ${groupIndex===0?"open":""}><summary><strong>${escapeHtml(category)}</strong><span class="badge">${num(rows.length)}</span></summary><div class="blood-result-group-list">${rows.map(({item,index})=>renderSavedBloodLabResult(report,item,index)).join("")}</div></details>`).join("");
      const staleOverview=analysis.overviewStale?'<div class="blood-result-stale">Sažetak je zastario jer su izmijenjeni jedan ili više rezultata. Provjeri ga prema trenutačnim vrijednostima.</div>':"";
      return `<details class="blood-report" data-report-id="${escapeHtml(report.id)}" ${openReports.has(report.id)?"open":""}><summary><span class="blood-report-title"><b>${escapeHtml(label)} · ${escapeHtml(lab)}</b><small>${num(matched.length)} od ${num(results.length)} rezultata · spremljeno ${escapeHtml(fmtBloodEventDay(report.createdAt))} · ${escapeHtml(fmtDateTime(report.createdAt))}${analysis.overviewStale?" · sažetak treba provjeriti":""}</small></span><span class="badge">Otvori</span></summary><div class="blood-report-content"><div class="blood-lab-summary"><div class="panel-title"><div><h3>${escapeHtml(label)}</h3><p class="panel-sub">${escapeHtml(lab)} · ${num(documentCount)} izvornih ${documentCount===1?"nalaz":"nalaza"}</p></div><span class="badge">AI procjena</span></div><p>${escapeHtml(analysis.overview||"Sažetak nije dostupan.")}</p>${staleOverview}</div>${sourcesHtml?`<div class="blood-lab-sources" aria-label="Izvorni nalazi">${sourcesHtml}</div>`:""}${analysis.explicitAlerts?.length?`<div class="blood-lab-alerts"><b>Doslovne oznake iz nalaza</b><br>${analysis.explicitAlerts.map(escapeHtml).join(" · ")}</div>`:""}${groupHtml}${analysis.questionsForClinician?.length?`<div class="blood-lab-questions"><b>Pitanja za liječnika</b><ul>${analysis.questionsForClinician.map(value=>`<li>${escapeHtml(value)}</li>`).join("")}</ul></div>`:""}<div class="blood-lab-footnote">${escapeHtml(analysis.limitations||"Provjeri očitanja prema izvornom laboratorijskom nalazu.")}</div><button type="button" class="blood-report-delete" data-delete-blood-report="${escapeHtml(report.id)}" data-blood-report-revision="${escapeHtml(report.revision||"")}">Obriši spremljenu analizu</button></div></details>`;
    }).join("")||'<div class="blood-lab-empty">Nema rezultata. Promijeni filtre.</div>';
    if(retainable.size||retainableForms.size){
      const shown=node=>Array.from(node.querySelectorAll(".saved-blood-result"),row=>row.dataset.resultIndex).join(",");
      for(const row of bloodLabHistory.querySelectorAll(".blood-report")){
        const prior=retainable.get(row.dataset.reportId);
        if(prior && shown(prior)===shown(row)){row.replaceWith(prior);continue}
        for(const form of row.querySelectorAll(".blood-result-edit")){
          const kept=retainableForms.get(JSON.stringify([row.dataset.reportId,Number(form.dataset.resultIndex)]));
          if(kept){
            // Preserve a previously opened category, but do not reopen one the user closed.
            const group=kept.closest(".blood-result-group"),open=group?.open;
            form.closest(".blood-result-group").open=Boolean(open);
            form.replaceWith(kept);
            syncBloodCorrection(kept.closest(".saved-blood-result"));
          }
        }
      }
      if(editingField?.isConnected && caret){
        editingField.focus({preventScroll:true});
        editingField.setSelectionRange(...caret);
      }
    }
    if(groupStates.size){
      for(const report of bloodLabHistory.querySelectorAll(".blood-report")){
        const choices=groupStates.get(report.dataset.reportId);
        if(!choices)continue;
        for(const group of report.querySelectorAll(".blood-result-group")){
          const label=group.querySelector(":scope > summary > strong")?.textContent;
          if(choices.has(label))group.open=choices.get(label);
        }
      }
    }
    // A re-render can replace the original button before its DELETE settles.
    if(pendingBloodReportDeletes.size){
      for(const button of bloodLabHistory.querySelectorAll("[data-delete-blood-report]")){
        if(pendingBloodReportDeletes.has(button.dataset.deleteBloodReport)){button.disabled=true;button.textContent="Brišem…"}
      }
    }
    if(pendingBloodRowWrites.size){
      for(const row of bloodLabHistory.querySelectorAll(".saved-blood-result"))
        if(pendingBloodRowWrites.has(bloodRowKey(row)))syncBloodCorrection(row);
    }
  };
  const bloodLabAvailability=$("blood-lab-availability"),bloodLabRetry=$("blood-lab-retry");
  const pendingArchiveReads=new Set();
  // Order complete archive snapshots independently of the retry/loading UI's request owner.
  let archiveReadGeneration=0,archiveSnapshotSerial=0,appliedArchiveSnapshot=0;
  // The API distinguishes billing limits from temporary throttling. Do not echo raw provider messages.
  const bloodLabQuotaNotice=message=>{
    if(typeof message!=="string")return "";
    if(message.includes("nema raspoloživih API kredita"))return "Za očitanje PDF-a nema raspoloživih API kredita. Prije ponovnog pokušaja potrebno je dopuniti kredite.";
    if(message.includes("limit potrošnje ili kvote"))return "Za očitanje PDF-a dosegnuto je ograničenje potrošnje. Prije ponovnog pokušaja potrebno je provjeriti kvotu.";
    return "";
  };
  const showBloodArchiveAvailability=payload=>{
    bloodLabAiConfigured=payload.aiConfigured;
    bloodLabRetry.hidden=true;
      const state=payload.aiStatus?.state;
      bloodLabAvailability.textContent=!bloodLabAiConfigured || state==="access_error"
        ?"Automatsko očitanje PDF-a trenutačno nije dostupno."
        :state==="checking"?"Očitanje je u tijeku."
        :state==="quota"?(bloodLabQuotaNotice(payload.aiStatus?.message)||"Očitanje je privremeno ograničeno. Pokušaj kasnije.")
        :state==="request_error"||state==="invalid_response"?"Posljednje očitanje nije uspjelo. Možeš pokušati ponovno.":"";
  };
  let remoteLabPending=false;
  const labEditOpen=()=>pendingBloodRowWrites.size || pendingBloodReportDeletes.size ||
    bloodLabHistory.querySelector(".blood-result-edit:not([hidden])");
  function resumeRemoteLab(){
    if(!remoteLabPending || !archiveReadGeneration || !viewIsActive("lab") ||
       document.hidden || !navigator.onLine || pendingArchiveReads.size)return;
    if(labEditOpen()){
      bloodLabAvailability.textContent="Arhiva je izmijenjena u drugoj kartici. Osvjezit ce se nakon ove izmjene.";
      return;
    }
    void loadBloodLabReports(true,"",null,true);
  }
  const loadBloodLabReports=async(preserveUnchangedEditors=true,ownedDelete="",openingRead=null,remote=false)=>{
    remoteLabPending=false;
    const generation=++archiveReadGeneration,ticket=++archiveSnapshotSerial;
    const removedDuringRead=new Set();
    pendingArchiveReads.add(removedDuringRead);
    bloodLabRetry.disabled=true;
    bloodLabAvailability.textContent="Učitavam nalaze…";
    try{
      const payload=await (openingRead ?? getBloodLabReports());
      if(generation!==archiveReadGeneration || ticket<appliedArchiveSnapshot)return;
      // An editor can open while a remote read is in flight. Never replace its draft.
      if(remote && labEditOpen()){remoteLabPending=true;return}
      appliedArchiveSnapshot=ticket;
      // Capture only current unsent edits, once, immediately before accepting this full snapshot.
      // Emitting a warning must neither overwrite newer action feedback nor imply the user's own write failed.
      const dirty=[...bloodLabHistory.querySelectorAll(".blood-result-edit:not([hidden])")].filter(form=>
        form.dataset.reportId!==ownedDelete && !removedDuringRead.has(form.dataset.reportId)
        && !pendingBloodRowWrites.has(bloodRowKey(form))
        && [...form.querySelectorAll("input")].some(input=>input.value!==input.defaultValue));
      renderBloodLabHistory((payload.reports||[]).filter(row=>!removedDuringRead.has(row.id)),"",preserveUnchangedEditors||removedDuringRead.size>0);
      if(dirty.some(form=>!form.isConnected)){bloodDraftDiscarded=true;renderBloodNotice()}
      showBloodArchiveAvailability(payload);
    }catch{
      if(generation!==archiveReadGeneration || ticket<appliedArchiveSnapshot)return;
      bloodLabAiConfigured=false;
      bloodLabAvailability.textContent="Nalaze trenutačno nije moguće učitati.";
      if(!bloodLabReports.length)bloodLabHistory.replaceChildren();
      bloodLabRetry.hidden=false;
      return false; // This specific current full read failed; a superseded read returns no result.
    }finally{
      pendingArchiveReads.delete(removedDuringRead);
      if(generation===archiveReadGeneration){bloodLabRetry.disabled=false;syncBloodLabControls()}
      if(remoteLabPending)queueMicrotask(resumeRemoteLab);
    }
  };
  // WebKit can miss storage notifications until this document first accesses localStorage.
  try { localStorage.getItem(labArchiveRevisionKey); } catch { /* storage disabled */ }
  window.addEventListener("storage",event=>{
    if(event.key!==labArchiveRevisionKey || !event.newValue)return;
    remoteLabPending=true;resumeRemoteLab();
  });
  window.addEventListener("dashboard:navigation",resumeRemoteLab);
  window.addEventListener("online",resumeRemoteLab);
  document.addEventListener("visibilitychange",resumeRemoteLab);
  const reconcileMissingBloodReport=async reportId=>{
    const generation=archiveReadGeneration,ticket=++archiveSnapshotSerial,removedDuringRead=new Set();
    pendingArchiveReads.add(removedDuringRead);
    try{
      const payload=await getBloodLabReports(); // Rejects incomplete, ambiguous or malformed archives.
      if(payload.ok!==true || payload.reports.some(row=>row.id===reportId))return null;
      // A newer accepted full snapshot wins; never reintroduce an older sibling revision.
      if(ticket<appliedArchiveSnapshot)return bloodLabReports.some(row=>row.id===reportId)?null:{warning:""};
      for(const read of pendingArchiveReads)read.add(reportId);
      const drafts=[...bloodLabHistory.querySelectorAll(".blood-result-edit:not([hidden])")].filter(form=>
        form.dataset.reportId!==reportId && [...form.querySelectorAll("input")].some(input=>input.value!==input.defaultValue));
      appliedArchiveSnapshot=ticket;
      renderBloodLabHistory(payload.reports.filter(row=>!removedDuringRead.has(row.id)),"",true);
      if(generation===archiveReadGeneration){showBloodArchiveAvailability(payload);syncBloodLabControls()}
      return {warning:drafts.some(form=>!form.isConnected)
        ?" Otvoreni ispravak drugog rezultata nije spremljen jer je taj rezultat izmijenjen ili uklonjen. Provjeri osvjezenu arhivu.":""};
    }finally{pendingArchiveReads.delete(removedDuringRead)}
  };
  bloodLabRetry.addEventListener("click",()=>void loadBloodLabReports());
  $("blood-lab-file").addEventListener("change",async()=>{
    if(bloodLabBusy||bloodLabCheckingSelection||bloodLabAnalysis)return;
    const added=[...($("blood-lab-file").files||[])];$("blood-lab-file").value="";
    if(!added.length)return;
    const notice=beginBloodNotice();
    const next=[...bloodLabFiles],bytes=new Map();
    const read=async file=>{
      if(!bytes.has(file))bytes.set(file,new Uint8Array(await file.arrayBuffer()));
      return bytes.get(file);
    };
    bloodLabCheckingSelection=true;syncBloodLabControls();
    try{
      for(const file of added){
        if(!file.size||file.size>15*1024*1024||(!/\.pdf$/i.test(file.name)&&file.type!=="application/pdf")){
          notice("Svaki nalaz mora biti PDF do 15 MB i ne smije biti prazan.",true);return;
        }
        // Different folders may contain distinct PDF reports with identical file metadata.
        // A second download may have a different name. Only equal-size PDFs need a local byte comparison.
        let duplicate=false;
        for(const candidate of next){
          if(candidate.size!==file.size)continue;
          if(candidate===file){duplicate=true;break}
          const a=await read(candidate),b=await read(file);
          if(a.length===b.length&&a.every((byte,i)=>byte===b[i])){duplicate=true;break}
        }
        if(!duplicate)next.push(file);else bytes.delete(file);
        if(next.length>10){notice("Možeš dodati najviše 10 PDF nalaza.",true);return}
        if(next.reduce((sum,item)=>sum+item.size,0)>30*1024*1024){notice("Odabrani nalazi zajedno prelaze dopuštenih 30 MB.",true);return}
      }
      bloodLabFiles=next;$("blood-lab-consent").checked=false;renderBloodLabSelection();
      const total=next.reduce((sum,file)=>sum+file.size,0);
      notice(`Odabrano PDF nalaza: ${num(next.length)} · ${num(total/1024/1024,1)} MB ukupno. Potvrdi zajedničku analizu.`);
    }catch{notice("Odabrane PDF nalaze nije moguće pročitati. Ponovno odaberi datoteku.",true)}
    finally{bloodLabCheckingSelection=false;syncBloodLabControls()}
  });
  $("blood-lab-files").addEventListener("click",event=>{
    const button=event.target.closest("[data-remove-blood-file]");if(!button||bloodLabBusy||bloodLabCheckingSelection||bloodLabAnalysis)return;
    const notice=beginBloodNotice();
    bloodLabFiles.splice(Number(button.dataset.removeBloodFile),1);$("blood-lab-consent").checked=false;renderBloodLabSelection();
    notice(bloodLabFiles.length?`Odabrano PDF nalaza: ${num(bloodLabFiles.length)}. Potvrdi slanje AI analizi.`:"Dodaj PDF nalaze za zajedničku analizu.");
  });
  $("blood-lab-consent").addEventListener("change",syncBloodLabControls);
  $("blood-lab-form").addEventListener("submit",async event=>{
    event.preventDefault();if(!bloodLabFiles.length||!$("blood-lab-consent").checked||bloodLabBusy||bloodLabCheckingSelection||bloodLabAnalysis||!bloodLabAiConfigured)return;
    const notice=beginBloodNotice();
    bloodLabAvailability.textContent="";
    bloodLabBusy=true;syncBloodLabControls();bloodLabAnalyzeButton.textContent="Čitam nalaze…";notice(`Šaljem PDF nalaze (${num(bloodLabFiles.length)}) na zajedničku analizu. Izvorne datoteke se ne spremaju.`);
    try{
      const response=await analyzeBloodLabPdfs(bloodLabFiles),analysis=response.analysis;
      // Do not lock the selected PDFs unless the returned analysis can actually be reviewed.
      if(!Array.isArray(analysis?.results)||!analysis.results.every(item=>item&&typeof item.testName==="string"&&typeof item.valueText==="string"))
        throw new Error("Nepotpun odgovor analize.");
      const markup=renderBloodLabAnalysis(analysis,true),operation=newBloodLabSaveOperation();
      bloodLabReview.innerHTML=markup;bloodLabAnalysis=analysis;bloodLabSaveOperation=operation;bloodLabReview.hidden=false;notice(`Očitanje je spremno. Prije spremanja usporedi vrijednosti s PDF nalazima.`);
    }catch(error){
      notice(error.status===503?"Očitanje PDF-a trenutačno nije dostupno."
        :error.status===413?"Datoteke premašuju dopuštenu veličinu."
        :(error.status===502?bloodLabQuotaNotice(error.message):"")||"Očitanje nije uspjelo. Nalazi su još odabrani pa možeš pokušati ponovno.",true);
    }
    finally{bloodLabBusy=false;bloodLabAnalyzeButton.textContent="Analiziraj nalaze zajedno";syncBloodLabControls()}
  });
  bloodLabReview.addEventListener("input",event=>{
    const input=event.target.closest("[data-blood-field]");if(!input||!bloodLabAnalysis)return;
    const row=input.closest(".blood-result"),source=bloodLabAnalysis.results[Number(input.dataset.bloodIndex)];
    if(!row||!source)return;
    // Use the save path's trimmed value comparison without mutating its captured source.
    const edited=[...row.querySelectorAll("[data-blood-field]")].some(field=>bloodEditText(field.value)!==bloodEditText(source[field.dataset.bloodField]));
    row.toggleAttribute("data-blood-draft-changed",edited);
    row.querySelector(".blood-result-stale").hidden=!edited&&!source.interpretationStale;
    bloodLabReview.querySelector(".blood-lab-summary .blood-result-stale").hidden=
      !bloodLabAnalysis.overviewStale&&!bloodLabReview.querySelector("[data-blood-draft-changed]");
  });
  bloodLabReview.addEventListener("click",async event=>{
    if(bloodLabSaving)return;
    if(event.target.closest("#blood-lab-discard")){const notice=beginBloodNotice();bloodLabAnalysis=null;bloodLabSaveOperation="";bloodLabReview.replaceChildren();bloodLabReview.hidden=true;syncBloodLabControls();notice("Analiza odbačena. PDF nalazi nisu spremljeni.");return}
    if(!event.target.closest("#blood-lab-save")||!bloodLabAnalysis)return;
    const notice=beginBloodNotice();
    // Build each save attempt from the original extraction, not a previously rejected attempt.
    const original=bloodLabAnalysis,draft={...original,results:original.results.map(item=>({...item}))};
    bloodLabReview.querySelectorAll("[data-blood-field]").forEach(input=>{
      const item=draft.results[Number(input.dataset.bloodIndex)];if(!item)return;
      const value=bloodEditText(input.value);
      const field=input.dataset.bloodField;
      if(bloodEditText(item[field])!==value){
        if(field==="valueText")item.numericValue=parseLabNumeric(value);
        item[field]=value;item.interpretationStale=true;item.needsReview=true;draft.overviewStale=true;
      }
    });
    // Do not save an analyzer-supplied number that its visible text does not support.
    // Unknown numeric values stay unknown, even when the displayed text looks numeric.
    for(const item of draft.results){
      if(item.numericValue!=null&&parseLabNumeric(item.valueText)!==item.numericValue){
        item.numericValue=null;item.needsReview=true;
      }
    }
    const button=event.target.closest("#blood-lab-save"),idleLabel=button.textContent;
    const draftControls=[...bloodLabReview.querySelectorAll("input,button")];
    bloodLabSaving=true;
    for(const input of draftControls)input.disabled=true;
    button.textContent="Spremam…";
    notice("Spremam analizu u lokalnu arhivu.");
    try{
      const previousSnapshot=appliedArchiveSnapshot;
      const receipt=await saveBloodLabReport(draft,bloodLabSaveOperation);
      bloodLabSaveOperation="";bloodLabAnalysis=null;bloodLabFiles=[];bloodLabReview.replaceChildren();bloodLabReview.hidden=true;$("blood-lab-form").reset();renderBloodLabSelection();
      if(await loadBloodLabReports()===false && previousSnapshot===appliedArchiveSnapshot && !bloodLabReports.some(row=>row.id===receipt.report.id)){
        // The POST is confirmed even if the following archive read is unavailable. Keep its failure notice/retry
        // and existing drafts; a newer successful full snapshot always overrides this single acknowledgement.
        renderBloodLabHistory([receipt.report,...bloodLabReports],"",true);
      }
      notice("Analiza je spremljena bez izvornih PDF-ova.");
    }catch(error){notice(error.message,true)}
    finally{
      bloodLabSaving=false;
      if(bloodLabAnalysis===original){for(const input of draftControls)input.disabled=false;button.textContent=idleLabel}
      syncBloodLabControls();
    }
  });
  const bloodLabFilterControls=[[$("blood-lab-search"),"query"],[$("blood-lab-category-filter"),"category"],[$("blood-lab-source-filter"),"source"],[$("blood-lab-status-filter"),"status"]];
  bloodLabFilterControls.forEach(([control,key])=>control.addEventListener(key==="query"?"input":"change",()=>{bloodLabFilters[key]=control.value;if(appliedArchiveSnapshot>0)renderBloodLabHistory(bloodLabReports,"",true)}));
  const bloodRowConflict=async(error,notice)=>{
    if(error?.status!==409)return false;
    await loadBloodLabReports();
    notice("Rezultat je u međuvremenu izmijenjen. Ništa nije spremljeno. Ponovno provjeri aktualnu vrijednost prije ispravka ili potvrde.",true);
    return true;
  };
  const bloodRowWriteError=async(error,notice,reportId)=>{
    if(await bloodRowConflict(error,notice))return;
    if(error?.status===404){
      // A missing result and a missing report can both be 404. Only the complete,
      // uncached archive can confirm which report actually disappeared.
      try{
        const reconciled=await reconcileMissingBloodReport(reportId);
        if(reconciled){notice("Nalaz je u meduvremenu uklonjen iz arhive. Nista nije spremljeno."+reconciled.warning,true);return}
      }catch{/* Inspection failed. Leave the local draft intact and offer a read-only retry. */}
      bloodLabRetry.hidden=false;
    }
    notice(error.message,true);
  };
  // Apply only the acknowledged row against its same local predecessor before the
  // separate archive refresh. A failed GET must not re-offer a completed action.
  const applyAcknowledgedBloodRow=(id,index,expected,reply)=>{
      const live=bloodLabReports.find(report=>report.id===id);
      const accepted=reply?.report?.id===id?reply.report.analysis?.results?.[index]:null;
      if(live?.analysis?.results?.[index] && (live.analysis.results[index].rowRevision??0)===expected
          && accepted?.rowRevision===expected+1){
        const analysis={...live.analysis,overviewStale:live.analysis.overviewStale||Boolean(reply.report.analysis.overviewStale),
          results:live.analysis.results.map((item,i)=>i===index?accepted:item)};
        // Never attach a whole-report token to a partially acknowledged snapshot.
        const revision=JSON.stringify(analysis)===JSON.stringify(reply.report.analysis)?reply.report.revision:live.revision;
        renderBloodLabHistory(bloodLabReports.map(report=>report===live?{...report,analysis,revision}:report),"",true);
      }
  };
  bloodLabHistory.addEventListener("click",async event=>{
    const edit=event.target.closest("[data-edit-blood-result]"),confirmation=event.target.closest("[data-confirm-blood-result]"),cancel=event.target.closest("[data-cancel-blood-edit]");
    const targetRow=(edit||confirmation||cancel)?.closest(".saved-blood-result");
    if(targetRow&&pendingBloodRowWrites.has(bloodRowKey(targetRow)))return;
    if(edit){const form=edit.closest(".saved-blood-result")?.querySelector(".blood-result-edit");if(form){form.hidden=false;syncBloodCorrection(targetRow);form.querySelector("input")?.focus()}return}
    if(cancel){const form=cancel.closest(".blood-result-edit");if(form){form.reset();form.hidden=true;syncBloodCorrection(targetRow);targetRow.querySelector("[data-edit-blood-result]")?.focus({preventScroll:true})}return}
    if(confirmation){
      // A confirmation applies to the saved value, never an open local correction.
      if(targetRow?.querySelector(".blood-result-edit:not([hidden])"))return;
      const result=confirmation.closest(".saved-blood-result"),reportId=result?.dataset.reportId,index=Number(result?.dataset.resultIndex);if(!reportId||!Number.isInteger(index))return;
      const current=bloodLabReports.find(report=>report.id===reportId)?.analysis?.results?.[index];
      if(!current)return;
      const key=bloodRowKey(result);
      pendingBloodRowWrites.set(key,"confirm");syncBloodCorrection(result);
      const notice=beginBloodNotice();
      try{
        const expected=current.rowRevision??0,reply=await correctBloodLabResult(reportId,index,{confirmAgainstOriginal:true,expectedRevision:expected});
        applyAcknowledgedBloodRow(reportId,index,expected,reply);
        await loadBloodLabReports();notice("Usporedba s izvornikom spremljena je u lokalnom zapisu.")}
      catch(error){await bloodRowWriteError(error,notice,reportId)}
      finally{finishBloodRowWrite(key)}return;
    }
    const button=event.target.closest("[data-delete-blood-report]");if(!button)return;
    const reportId=button.dataset.deleteBloodReport;
    const viewedRevision=button.dataset.bloodReportRevision||undefined;
    if(!reportId||pendingBloodReportDeletes.has(reportId))return;
    pendingBloodReportDeletes.add(reportId);
    const notice=beginBloodNotice();
    button.disabled=true;button.textContent="Brišem…";
    let deleteFailed=false;
    try{
      await deleteBloodLabReport(reportId,viewedRevision);
      notice("Nalaz je uklonjen iz lokalne arhive.");
      for(const read of pendingArchiveReads)read.add(reportId);
      // The server acknowledged this exact deletion. A subsequent archive read
      // can fail or arrive late; neither makes the deleted report editable again.
      // Keep other reports, their open editors and the user's active filters.
      if(bloodLabReports.some(report=>report.id===reportId))
        renderBloodLabHistory(bloodLabReports.filter(report=>report.id!==reportId),reportId,true);
      await loadBloodLabReports(true,reportId);
    }
    catch(error){
      if(error.status===409){
        deleteFailed=true;
        await loadBloodLabReports();
        notice("Nalaz je u međuvremenu izmijenjen i nije obrisan. Provjeri aktualnu arhivu prije ponovnog brisanja.",true);
        return;
      }
      if(error.status===404){
        try{
          const reconciled=await reconcileMissingBloodReport(reportId);
          if(reconciled){notice("Nalaz je vec uklonjen iz arhive."+reconciled.warning,Boolean(reconciled.warning));return}
        }catch{/* Unknown state: keep the row and allow a retry. */}
        if(bloodLabReports.some(report=>report.id===reportId))bloodLabRetry.hidden=false;
      }
      deleteFailed=true;
      notice(error.status===404?"Uklanjanje nije potvrdeno. Osvjezi arhivu i pokusaj ponovno.":error.message,true);
    }finally{
      pendingBloodReportDeletes.delete(reportId);
      if(remoteLabPending)queueMicrotask(resumeRemoteLab);
      for(const current of bloodLabHistory.querySelectorAll("[data-delete-blood-report]")){
        if(current.dataset.deleteBloodReport!==reportId)continue;
        current.disabled=false;current.textContent=deleteFailed?"Brisanje nije uspjelo":"Obriši spremljenu analizu";
      }
    }
  });
  bloodLabHistory.addEventListener("submit",async event=>{
    const form=event.target.closest(".blood-result-edit");if(!form)return;event.preventDefault();
    const row=form.closest(".saved-blood-result"),key=bloodRowKey(form);
    if(!row||pendingBloodRowWrites.has(key))return;
    const notice=beginBloodNotice();
    const report=bloodLabReports.find(row=>row.id===form.dataset.reportId),current=report?.analysis?.results?.[Number(form.dataset.resultIndex)];
    if(!current){notice("Spremljeni rezultat nije pronađen. Osvježi arhivu i pokušaj ponovno.",true);return}
    const changes={};
    for(const input of form.querySelectorAll("[data-saved-blood-field]")){
      const field=input.dataset.savedBloodField,value=bloodEditText(input.value),previous=bloodEditText(current[field]);
      if(value!==previous)changes[field]=["unit","referenceRange","labFlag"].includes(field)&&!value?null:value;
    }
    if(Object.hasOwn(changes,"valueText"))changes.numericValue=parseLabNumeric(changes.valueText);
    if(!Object.keys(changes).length){notice("Nema izmjena za spremanje.");form.hidden=true;syncBloodCorrection(row);row.querySelector("[data-edit-blood-result]")?.focus({preventScroll:true});return}
    pendingBloodRowWrites.set(key,"correct");syncBloodCorrection(row);
    try{
      const index=Number(form.dataset.resultIndex),expected=current.rowRevision??0;
      const reply=await correctBloodLabResult(form.dataset.reportId,index,{...changes,expectedRevision:expected});
      applyAcknowledgedBloodRow(form.dataset.reportId,index,expected,reply);
      notice("Ispravak je spremljen lokalno. AI objašnjenje i sažetak označeni su za ponovnu provjeru.");
      await loadBloodLabReports();
    }catch(error){await bloodRowWriteError(error,notice,form.dataset.reportId)}
    finally{finishBloodRowWrite(key)}
  });
  bloodLabHistory.addEventListener("click",()=>{if(remoteLabPending)queueMicrotask(resumeRemoteLab)});
  // Consume the startup read only during this mount, never on a later visit or retry.
  if(initial.lab && viewIsActive("lab")){
    void loadBloodLabReports(true,"",initial.lab).finally(()=>{
      // Success and the archive's own retry UI are both usable without a daily response.
      initialLabSettled=true;
      if(labFirstOnly)revealInitialLab();
    });
  }else whenDashboardView("lab", () => {
    const section=$("blood-labs");
    if (typeof IntersectionObserver==="undefined") {
      void loadBloodLabReports();
      return;
    }
    const observer=new IntersectionObserver(entries=>{
      if (!entries.some(entry=>entry.isIntersecting)) return;
      observer.disconnect();
      void loadBloodLabReports();
    }, {root:$("app-content"), rootMargin:"160px 0px"});
    observer.observe(section);
  });
  const trainingCalendar=$("training-calendar");
  const weekdays=trainingCalendar.parentElement.querySelector(".calendar-weekdays");
  if(weekdays)weekdays.after(weekdays.cloneNode(true));
  trainingCalendar.addEventListener("focusin",event=>{
    if(event.target.matches(".calendar-day:focus-visible")){
      event.target.scrollIntoView({block:"nearest",inline:"nearest",behavior:"instant"});
    }
  });
  trainingCalendar.addEventListener("click",event=>{
    const button=event.target.closest(".calendar-day");if(!button||button.disabled)return;
    selectedCalendarDate=button.dataset.date;
    trainingCalendar.querySelectorAll(".calendar-day").forEach(dayButton=>{const selected=dayButton===button;dayButton.setAttribute("aria-pressed",String(selected));dayButton.tabIndex=selected?0:-1});
    renderCalendarDayDetail(calendarDaysByDate.get(selectedCalendarDate));
  });
  trainingCalendar.addEventListener("keydown",event=>{
    const button=event.target.closest(".calendar-day");if(!button)return;
    let week=Number(button.dataset.week),weekday=Number(button.dataset.weekday),step=0;
    if(event.key==="ArrowRight"){week+=1;step=1}
    else if(event.key==="ArrowLeft"){week-=1;step=-1}
    else if(event.key==="ArrowDown"){weekday+=1;step=1}
    else if(event.key==="ArrowUp"){weekday-=1;step=-1}
    else if(event.key==="Home"){weekday=0;step=1}
    else if(event.key==="End"){weekday=6;step=-1}
    else return;
    event.preventDefault();
    while(week>=0&&week<13&&weekday>=0&&weekday<7){
      const next=trainingCalendar.querySelector(`.calendar-day[data-week="${week}"][data-weekday="${weekday}"]`);
      if(next&&!next.disabled){next.focus({preventScroll:true});next.click();return}
      if(event.key==="ArrowRight"||event.key==="ArrowLeft")week+=step;
      else weekday+=step;
    }
  });
  $("calendar-day-detail").addEventListener("click",event=>{const button=event.target.closest(".calendar-run-item");if(!button||button.disabled)return;const activity=calendarActivitiesById.get(button.dataset.calendarActivityId);if(activity)void selectActivity(activity.id,true,activity)});
  $("ecg-readings").addEventListener("click",event=>{const button=event.target.closest(".ecg-reading-row");if(button)void selectEcgReading(button.dataset.ecgReadingId)});
  $("activity-list").addEventListener("click",event=>{const button=event.target.closest(".activity-select");if(button&&!button.disabled)void selectActivity(button.dataset.activityId,true,null,false)});
  document.addEventListener('analytics:activity-select',event=>{
    const run=event.detail;
    if(run?.id && shell.dataset.activeView!=="nutrition")void selectActivity(run.id,true,run,run.detailOnly===true);
  });
  document.addEventListener("dashboard-chart-date-select",event=>{
    const detail=event.detail||{},activityId=detail.activityId==null?null:String(detail.activityId);
    if(activityId){
      const activity=calendarActivitiesById.get(activityId)||visibleActivities.find(item=>String(item.id)===activityId);
      if(activity){void selectActivity(activityId,true,activity);return}
    }
    const target=chartDate(detail.date);if(target&&target!==dateInput.value){dateInput.value=target;dateInput.dispatchEvent(new Event("change",{bubbles:true}))}
  });
  onRemoteNutritionChange(key=>{
    if(key.startsWith("dashboard:") && shell.dataset.activeView!=="nutrition")void load(false);
  });
  let resumeAfterDialog=false;
  const refreshVisibleDay = () => {
    if (document.visibilityState !== "visible" || !navigator.onLine || shell.dataset.activeView === "nutrition"
        || !dateInput.value || activeTarget) return;
    if(document.querySelector("dialog[open]")){resumeAfterDialog=true;return;}
    resumeAfterDialog=false;
    const unfinished=unfinishedDashboard?.date===dateInput.value;
    if (unfinished || !freshDaily("dashboard:" + dateInput.value)) void load(false,null,unfinished);
  };
  document.addEventListener("close",()=>{if(resumeAfterDialog)refreshVisibleDay()},true);
  document.addEventListener("visibilitychange", refreshVisibleDay);
  window.addEventListener("online", refreshVisibleDay);
  window.addEventListener("pageshow", event => { if (event.persisted) refreshVisibleDay(); });
  let activeView=shell.dataset.activeView;
  window.addEventListener("dashboard:navigation",()=>{
    if(activeView===shell.dataset.activeView)return;
    activeView=shell.dataset.activeView;
    if(activeView==="nutrition"){
      activeController?.abort();activeTarget=null;
      showDayState(null);
    }else void load(false,null,unfinishedDashboard?.date===dateInput.value && !activeTarget);
  });
  $("refresh").addEventListener("click",refreshDashboard);
  dateInput.addEventListener("change",event=>{
    selectedCalendarDate=null;
    // Keep the outgoing layout in place under the date mask until the new snapshot is ready.
    activeController?.abort();activeTarget=null;
    activityController?.abort();journalController?.abort();
    if(shell.dataset.activeView!=="nutrition")void load(event.detail?.forceRefresh === true);
  });
  function flushVisibleCharts(){for(const id of pendingCharts.keys())flushChart(id)}
  if (!v1) document.addEventListener("toggle",event=>{
    if(event.target.open && shell.dataset.activeView==="overview" &&
        ["overview-details","measurements-disclosure","journal-sources-disclosure","advanced-analytics-disclosure"].includes(event.target.id)){
      loadSecondary("overview",dateInput.value);
    }
    if(event.target.id==="advanced-analytics-disclosure" && event.target.open)renderCorrelationEngine();
    flushVisibleCharts();
  }, true);
  window.addEventListener("resize", flushVisibleCharts);
  window.addEventListener("dashboard:navigation", ()=>{
    if (!v1) renderCorrelationEngine();
    flushVisibleCharts();
  });
  document.getElementById("app-content").addEventListener("focusin",event=>{
    if(observedCharts.get(event.target.id)===event.target)flushChart(event.target.id);
  });
  void load(false,initial);
}
