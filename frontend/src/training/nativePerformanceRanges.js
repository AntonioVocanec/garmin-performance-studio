import {observedChartRows} from './observedChartRows.js'
import {createChartDateSteps} from './chartDateSteps.js'
import {readChartArchive,peekChartArchive} from './chartDayArchive.js'
import {analytics} from '../lib/analyticsApi'
import {acceptsHistory,chartFields,civil,periods,rangeModel,mergeEnduranceReported} from './nativePerformanceModel.js'
import {archiveActivityKind,archiveActivityStart} from './activityArchiveRow.js'
import {createToleranceRunChooser as createMeasuredRunChooser} from './nativeToleranceActivities.js'

const idFor = {endurance:'endurance-score-chart',tolerance:'running-tolerance-chart'}
const names = {endurance:'Endurance Score',tolerance:'Running Tolerance'}
const dateFmt = new Intl.DateTimeFormat('hr-HR',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'})
const scoreFmt = new Intl.NumberFormat('hr-HR',{maximumFractionDigits:0})
const formatDay = day => dateFmt.format(new Date(day+'T00:00:00Z')).replace(/\.$/,'')
const valuesFmt = new Intl.NumberFormat('hr-HR',{maximumFractionDigits:1})
const tools = Object.fromEntries(Object.keys(names).map(k=>[k,{period:7,day:null,history:null,loading:false,error:false,paint:0,cursor:null,wantsRuns:false,rows:[],jump:null,localReadAt:0}]))
let current=null, nextDashboard=null, charts=null, chartImport=null
const byId=id=>document.getElementById(id)
const drawModules=()=>chartImport ||= import('../lib/charts').then(m=>charts=m).catch(error=>{chartImport=null;throw error})

function showEmpty(host, text) {
  charts?.disposeChartsInside(host)
  const note=document.createElement('div')
  note.className='empty-chart'
  note.textContent=text
  host.replaceChildren(note)
}

const hasPoint=(metric,point)=>chartFields[metric].some(k=>point?.[k]!=null)
function cursorText(metric,row){
  if(!hasPoint(metric,row))return 'Bez Garminova zapisa'
  const value=k=>row[k]==null?'bez zapisa':valuesFmt.format(row[k])+' km'
  if(metric==='endurance')return 'Endurance Score: '+scoreFmt.format(row.score)
  return 'Akutni impact load: '+value('acuteImpactLoadKm')+' · Tolerancija: '+value('acuteToleranceKm')
}
function inspect(metric,point){
  const t=tools[metric], i=t.rows.findIndex(row=>row.date===point?.date)
  if(current!==metric||i<0)return
  if(t.cursor!==point.date)t.wantsRuns=false
  t.cursor=point.date
  t.steps.set({day:point.date,previous:i>0,next:i<t.rows.length-1,detail:cursorText(metric,point)})
  t.runs.restrict(new Set([point.date]))
}
function showActivities(metric,point){
  const t=tools[metric]
  if(current!==metric)return
  t.wantsRuns=Boolean(hasPoint(metric,point)&&point?.date===t.cursor)
  if(!t.wantsRuns){t.runs.clear();return}
  void t.runs.pick(point.date,t.day)
}
function step(metric,delta){
  const t=tools[metric], i=t.rows.findIndex(row=>row.date===t.cursor)
  const point=i>=0?t.rows[i+delta]:null
  if(!point||current!==metric)return
  if(t.jump){t.jump(point.date);return}
  // The text and optional choices do not wait for ECharts or a network reply.
  inspect(metric,point)
  showActivities(metric,point)
}

function initialize(metric,host) {
  const t=tools[metric]
  if (t.group?.isConnected) return
  const wrapper=document.createElement('div')
  wrapper.className='native-performance-controls'
  wrapper.innerHTML='<div class="native-performance-periods" role="group" aria-label="Razdoblje grafikona">'+
    periods.map(n=>'<button type="button" data-native-performance-period="'+n+'">'+n+' dana</button>').join('')+
    '</div><p class="native-performance-coverage" role="status"></p><p class="native-performance-join-note">Puna linija i ispuna spajaju postojeće zapise; dionica bez točke nije novo mjerenje.</p><button hidden class="btn native-performance-retry" type="button">Ponovno učitaj arhivu</button>'
  const trend=document.createElement('div')
  trend.className='native-performance-trend'
  host.before(trend)
  trend.append(wrapper,host)
  t.steps=createChartDateSteps(trend,{onStep:delta=>step(metric,delta),label:'Datum na grafu: '+names[metric]})
  const links=document.createElement('div')
  links.className='native-tolerance-run-picker'
  links.hidden=true
  trend.append(links)
  t.runs=createMeasuredRunChooser(links,{
    // Native charts only load activities on an explicit chart choice (Tolerance
    // additionally warms this cache on entry). Never fetch for a bare date readout.
    peek:peekChartArchive, read:readChartArchive,
    kind:archiveActivityKind,start:archiveActivityStart,
    open:run=>document.dispatchEvent(new CustomEvent('analytics:activity-select',{detail:{...run,detailOnly:true}}))
  })
  t.group=wrapper
  t.buttons=[...wrapper.querySelectorAll('[data-native-performance-period]')]
  t.coverage=wrapper.querySelector('[role=status]')
  t.reported=document.createElement('div')
  t.reported.className='native-performance-reported'
  wrapper.append(t.reported)
  t.retry=wrapper.querySelector('.native-performance-retry')
  t.retry.onclick=()=>load(metric)
  for(const button of t.buttons)button.onclick=()=>{
    t.period=Number(button.dataset.nativePerformancePeriod)
    render(metric)
  }
}

function render(metric) {
  const t=tools[metric], host=byId(idFor[metric])
  if (!host||!civil(t.day)||current!==metric) return
  const mark=++t.paint, day=t.day, n=t.period
  initialize(metric,host)
  for(const button of t.buttons)button.setAttribute('aria-pressed',String(Number(button.dataset.nativePerformancePeriod)===n))
  const live=t.history?.scopeAvailable===false?[]:nextDashboard?.day===day?nextDashboard[metric]:[]
  const rows=metric==='endurance' && t.history?.scopeAvailable===true
    ? mergeEnduranceReported(t.history.rows??[],t.history.mcpReportedScore,day) : t.history?.rows??[]
  const data=rangeModel(metric,day,n,rows,live)
  t.rows=observedChartRows(data.rows,chartFields[metric])
  t.jump=null
  t.runs.restrict(new Set(data.rows.filter(r=>hasPoint(metric,r)).map(r=>r.date)))
  const perLine=Object.values(data.counts??{})
  const context='Garmin Connect · '+data.count+'/'+n+' dana s mjerenjem.'
  const partial=metric==='tolerance'&&perLine.some(x=>x!==data.count)
    ? ' Akutni impact load '+data.counts.acuteImpactLoadKm+'/'+n+'; tolerancija '+data.counts.acuteToleranceKm+'/'+n+'.' : ''
  const first=data.first&&data.count<n?' Prvi potpuni zapis: '+formatDay(data.first)+'.':''
  const snapshot=t.history?.snapshotThrough&&t.history.snapshotThrough<day
    ? ' Arhiva do '+formatDay(t.history.snapshotThrough)+'.':''
  const status=t.loading?' Provjeravam privatnu arhivu.':t.error?' Privatna arhiva nije dostupna.':''
  t.coverage.textContent=context+partial+first+snapshot+status+(t.history?.legacySource==='legacy-local'?' Ranije spremljena izvorna arhiva (legacy); izvorni profil nije potvrden.':'')+(t.history?.scopeAvailable===false?' Lokalni profil nije potvrden.':'')
  t.reported.replaceChildren()
  if(metric==='tolerance'){
    const local=t.history?.mcpReportedKm
    if(local?.day===day && local.source==='garmin-mcp-running-tolerance-daily-reported-km' && local.unit==='km' && local.resolutionKm===0.01 && Array.isArray(local.rows)){
      const rangeStart=data.rows[0]?.date??day
      const rows=local.rows.filter(r=>civil(r.date)&&r.date>=rangeStart&&r.date<=day&&r.source===local.source)
      if(rows.length){
        const detail=document.createElement('details'), title=document.createElement('summary')
        title.textContent='Garmin MCP · lokalni Running Tolerance (km)'
        detail.append(title)
        const format=new Intl.NumberFormat('hr-HR',{maximumFractionDigits:2})
        for(const row of rows.slice().reverse()){
          const p=document.createElement('p')
          const value=k=>typeof row[k]==='number'&&Number.isFinite(row[k])?format.format(row[k])+' km':'bez zapisa'
          p.textContent=formatDay(row.date)+' · Tolerancija '+value('acuteToleranceKm')+' · Akutni impact load '+value('acuteImpactLoadKm')+' · Udaljenost '+value('acuteDistanceKm')
          detail.append(p)
        }
        t.reported.append(detail)
      }
    }
  }
  t.retry.hidden=!t.error||t.loading
  if (!perLine.some(x=>x>0)) {
    t.steps.hide()
    showEmpty(host,t.loading?'Učitavam Garminovu povijest.':'Nema Garminovih zapisa za odabrano razdoblje.')
    return
  }
  const cursorRow=t.rows.find(row=>row.date===t.cursor)??[...t.rows].reverse().find(row=>hasPoint(metric,row))
  if(cursorRow){
    inspect(metric,cursorRow)
    if(t.wantsRuns&&hasPoint(metric,cursorRow)&&!t.runs.isShowing(cursorRow.date))showActivities(metric,cursorRow)
  }
  drawModules().then(m=>{
    if(current!==metric||mark!==t.paint||day!==t.day||!host.isConnected)return
    const heading=names[metric]+' · Garmin · '+n+' dana'
    const runSelection={
      annotations:false,visualBridge:true,
      localCursor:{quantizedMeasuredMarker:n===365?metric:undefined,current:()=>t.cursor,bind:jump=>{if(mark===t.paint)t.jump=jump}},
      onPointInspected:point=>inspect(metric,point),
      onMeasuredPointSelected:point=>showActivities(metric,point)
    }
    if (metric==='endurance') m.renderLineChart(host.id,t.rows,'score',{
      color:'var(--ui-violet)',height:130,formatValue:v=>scoreFmt.format(v),dateKey:'date',ariaLabel:heading,
      sourceLabel:'Garmin Connect',localRange:true,...runSelection
    },names[metric])
    else m.renderPairLineChart(host.id,t.rows,'acuteImpactLoadKm','acuteToleranceKm','var(--ui-violet)','var(--ui-blue)',
      'Akutni impact load · km','Tolerancija · km',heading,{sourceLabel:'Garmin Connect',unit:'km',localRange:true,...runSelection})
  }).catch(()=>{if(mark===t.paint&&current===metric)showEmpty(host,'Grafikon nije moguće prikazati.')})
}

async function load(metric) {
  const t=tools[metric]
  if (!t||current!==metric||!civil(t.day)||t.loading) return
  const controller = new AbortController()
  const day=t.day
  t.controller=controller;t.loading=true;t.error=false
  render(metric)
  try {
    const data=await analytics('/native-performance-history?'+new URLSearchParams({metric,day}),controller.signal)
    if(controller.signal.aborted||t.day!==day)return
    if(!acceptsHistory(data,metric,day))throw new Error('Unconfirmed chart history')
    t.history=data;t.localReadAt=Date.now()
  } catch {
    if(controller.signal.aborted||t.day!==day)return
    t.error=true
  } finally {
    if(t.controller===controller) {
      t.controller=null;t.loading=false
      if(!controller.signal.aborted&&current===metric&&t.day===day)render(metric)
    }
  }
}

function close() {
  const t=tools[current]
  const host=t&&byId(idFor[current])
  current=null
  if(!t)return
  t.paint++
  t.jump=null
  t.runs?.clear(true)
  if(host)charts?.disposeChartsInside(host)
  // Keep the passive history read alive for this anchor when temporarily
  // switching tabs. It cannot paint the hidden chart or a different day.
}

function open(tool,day) {
  const metric=tool==='endurance-score'?'endurance':tool==='running-tolerance'?'tolerance':null
  const entering=current!==metric
  if(entering)close()
  if(!metric||!civil(day)){close();return}
  current=metric
  const t=tools[metric]
  const changed=t.day!==day
  if(t.day!==day){
    t.runs?.clear(true)
    t.controller?.abort()
    t.controller=null;t.loading=false;t.error=false;t.history=null;t.localReadAt=0;t.day=day;t.cursor=null;t.wantsRuns=false;t.rows=[]
  }
  if((!t.history||entering&&Date.now()-t.localReadAt>=60000)&&!t.error&&!t.loading)void load(metric)
  else render(metric)
  // Start history before the slower, independent training archive. Both are
  // local-only and neither holds the readout or date controls.
  if(metric==='tolerance'&&(entering||changed))queueMicrotask(()=>{
    if(current===metric&&t.day===day)void readChartArchive(day).catch(()=>{})
  })
}

function publish(day,data) {
  if (!civil(day)||day!==byId('date')?.value) return
  // Old dashboard caches may have unknown-to-zero or groupMax fallbacks. They are not history.
  const verified=data?.nativeDailyHistoryVersion===1
  nextDashboard={
    day,
    endurance:verified?data.enduranceScore?.history??[]:[],
    tolerance:verified?data.toleranceHistory??[]:[]
  }
  if(current&&day===tools[current].day){
    const t=tools[current]
    if(t.history&&!t.loading&&Date.now()-t.localReadAt>=60000)void load(current)
    else render(current)
  }
}

function refresh(){
  const t=tools[current]
  if(!t||t.day!==byId('date')?.value)return
  t.controller?.abort()
  t.loading=false
  void load(current)
}
export const nativePerformanceRanges = {open,close,publish,refresh}

