import { esc, fmt, num, kmNumber, pace } from './ui.js'
import { initPlots, plot } from './plots.js'

export const sports = [
  ['all','Svi sportovi'],
  ['run','Trčanje'],
  ['ride','Biciklizam'],
  ['virtual','Virtualna vožnja'],
  ['walk','Hodanje'],
  ['workout','Vježbanje'],
  ['hike','Planinarenje'],
  ['swim','Plivanje'],
  ['row','Veslanje'],
  ['ski','Skijanje'],
  ['sauna','Sauna']
]
export const metrics = {
  distance: {label:'Udaljenost', unit:'km', color:'var(--ui-blue)', field:'distanceMeters', divider:1000, decimals:1},
  time: {label:'Vrijeme', unit:'', color:'var(--ui-teal)', field:'durationSeconds', divider:1},
  elevation: {label:'Uspon', unit:'m', color:'var(--ui-violet)', field:'elevationGain', divider:1},
  count: {label:'Aktivnosti', unit:'', color:'var(--ui-orange)'}
}
const taxonomy = new Map([
  ['run',['running','trail_running','treadmill_running','track_running','virtual_run','ultra_run','ultra_running','indoor_running']],
  ['ride',['cycling','indoor_cycling','road_biking','mountain_biking','gravel_cycling','cyclocross','bmx',
    'downhill_biking','ebike_fitness','e_bike_fitness','e_bike_mountain','track_cycling','recumbent_cycling']],
  ['virtual',['virtual_cycling','virtual_ride','virtual_biking']],
  ['walk',['walking','casual_walking','speed_walking','indoor_walking','treadmill_walking']],
  ['workout',['workout','training','strength_training','cardio','indoor_cardio','fitness_equipment','hiit','yoga','pilates','breathwork']],
  ['hike',['hiking','mountaineering']],
  ['swim',['lap_swimming','open_water_swimming','swimming']],
  ['row',['rowing','indoor_rowing']],
  ['ski',['cross_country_skiing','alpine_skiing','resort_skiing']]
].flatMap(([key,types])=>types.map(type=>[type,key])))
const shifted = (d,n)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10)
const dated = d=>typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&shifted(d,0)===d
const measure = () => ({total:0, raw:0, recorded:0})
const natural = n=>typeof n==='number'&&Number.isFinite(n)&&n>=0
const blanks = ()=>({distance:measure(),time:measure(),elevation:measure()})
const sportType=a=>String(a.type??'').trim().toLowerCase().replace(/[- ]/g,'_')
// The legacy archive's boolean may have been derived by a substring match.
const sauna = a=>sportType(a)==='sauna'||String(a.name??'').normalize('NFKC').trim().toLowerCase()==='sauna'
export const activitySport = item=>sauna(item)?'sauna':(taxonomy.get(sportType(item))??(item.isRun===true?'run':null))
const matches=(sport,item)=>{
  const kind=activitySport(item)
  return sport==='indexed'||(sport==='all'?kind!=='sauna':sport===kind)
}
const seriesNames = Object.keys(metrics).filter(n=>n!=='count')
const sameActivity=(a,b)=>a.date===b.date&&a.isRun===b.isRun&&a.isSauna===b.isSauna&&a.type===b.type&&
  seriesNames.every(k=>a[metrics[k].field]===b[metrics[k].field])

export function archiveDays(day, range, activities, coverage, sport){
  const calendar=Array.from({length:range},(_,i)=>shifted(day,i+1-range))
  const days=new Map(calendar.map(date=>[date,{date,verified:coverage?.[date]===true,items:[]}]))
  const ids=new Map(), conflicting=new Set()
  for (const activity of activities) {
    if (!activity||!dated(activity.date)||!days.has(activity.date))continue
    const id=activity.id==null?'':String(activity.id).trim()
    if (!id) {
      // The read-only Studio archive normally supplies a stable ID for every row.
      days.get(activity.date).verified=false
      continue
    }
    const before=ids.get(id)
    if (!before)ids.set(id,activity)
    else if (!sameActivity(before,activity)) {
      conflicting.add(id)
      days.get(before.date).verified=false
      days.get(activity.date).verified=false
    }
  }
  for(const [id,activity] of ids)if(!conflicting.has(id)&&matches(sport,activity))days.get(activity.date).items.push(activity)
  return [...days.values()]
}

function sum(days){
  const values=blanks()
  let paceSeconds=0, paceDistance=0, paired=0, count=0, verified=0
  for(const day of days){
    if(day.verified)verified++
    for(const a of day.items){
      count++
      for(const k of seriesNames){
        const {field}=metrics[k]
        const v=a[field]
        if(natural(v)){
          values[k].recorded++
          values[k].raw+=v
        }
      }
      if(natural(a.durationSeconds)&&natural(a.distanceMeters)&&a.distanceMeters>0&&a.durationSeconds>0){
        paceSeconds+=a.durationSeconds
        paceDistance+=a.distanceMeters/1000
        paired++
      }
    }
  }
  const full=verified===days.length
  // Keep the original metric units for subtraction; convert to display units only once.
  for(const k of seriesNames){
    const value=values[k]
    // A zero measured for only part of the window is not a known total.
    // Positive partial subtotals still carry the existing coverage note.
    const incomplete=!full||value.recorded<count
    value.total=value.raw===0&&incomplete?null:value.raw/metrics[k].divider
  }
  values.count={total:full||count>0?count:null,raw:count,recorded:count}
  return {start:days[0].date,end:days.at(-1).date,values,verified,days:days.length,count,full,
    runPace:paceDistance>0?paceSeconds/paceDistance:null,paired}
}

// Exact trailing periods ending at the Studio-selected day. All inputs are
// from the existing 365-day read-only training-log response.
export const progressSpans=[7,28,90,365]
const archiveLimit=365
const distanceFirst=new Set(['run','ride','virtual','walk'])
const choose={sport:'all',metric:'time',selection:null,requestedSport:null,manualMetric:null,span:90}
const calendarWeek=d=>shifted(d,-((new Date(d).getUTCDay()+6)%7))
const emptyDay=date=>({date,verified:false,items:[]})
export function progressData({day,span=90,activities=[],coverage={},sport='all'}){
  if(!dated(day)||!progressSpans.includes(span))return null
  const source=archiveDays(day,Math.min(archiveLimit,Math.max(14,span*2+6)),activities,coverage,sport)
  const byDay=new Map(source.map(entry=>[entry.date,entry]))
  const start=shifted(day,1-span)
  const covered=source.slice(-span)
  const indexed=archiveDays(day,span,activities,coverage,'indexed')
  const detected=new Set(indexed.flatMap(d=>d.items.map(activitySport)))
  const available=sports.filter(([key])=>key==='all'||detected.has(key))
  const verifiedRun=indexed.some(d=>d.verified&&d.items.some(item=>activitySport(item)==='run'))
  function measured(start,length){
    return sum(Array.from({length},(_,i)=>{
      const date=shifted(start,i)
      return byDay.get(date)??emptyDay(date)
    }))
  }
  const spans=new Map()
  for(const entry of covered){
    const bucket=span===7?entry.date:calendarWeek(entry.date)
    const group=spans.get(bucket)??[]
    group.push(entry)
    spans.set(bucket,group)
  }
  const ranges=[...spans.values()].map(group=>{
    const row=sum(group)
    row.previous=measured(shifted(row.start,span===7?-1:-7),row.days)
    row.trailing=measured(shifted(row.end,-6),7)
    // The first and last bins cannot borrow days outside the selected period.
    row.partialWeek=span!==7&&group.length<7
    row.daily=span===7
    return row
  })
  const beforeStart=shifted(start,-span)
  const beforeEnd=shifted(start,-1)
  const totals={now:sum(covered),before:span*2<=archiveLimit?measured(beforeStart,span):null,beforeStart,beforeEnd,span}
  return {ranges,available,verifiedRun,totals}
}

let mounted, context, active
const compact = new Intl.DateTimeFormat('hr-HR',{day:'numeric',month:'short',timeZone:'UTC'})
const compactDate = date=>compact.format(new Date(date))
const dateLabel = row=>row.start===row.end?compactDate(row.end):compactDate(row.start)+' – '+compactDate(row.end)
const announce = row=>dateLabel(row)+' '+row.end.slice(0,4)+'.'
const longDate=new Intl.DateTimeFormat('hr-HR',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'})
const civil=d=>longDate.format(new Date(d))
const spanText=(a,b)=>a===b?civil(a):civil(a)+' – '+civil(b)


function duration(seconds){
  if(seconds>0&&seconds<60)return Math.round(seconds)+' s'
  const minutes=Math.floor(seconds/60)
  const hours=Math.floor(minutes/60), rest=minutes%60
  return hours?(num(hours)+' h'+(rest?' '+rest+' min':'')):num(minutes)+' min'
}
function metricText(key,value){
  if(!natural(value))return '—'
  if(key==='time')return duration(value)
  const {decimals=0,unit}=metrics[key]
  return (key==='distance'?kmNumber(value,decimals):num(value,decimals))+(unit?' '+unit:'')
}
function ticks(key,value){
  return key==='time'?duration(value):key==='distance'?kmNumber(value):num(value,metrics[key].decimals??0)
}

function basis(row,key){
  const count=row.count, val=row.values[key]
  const parts=[]
  if(!row.full)parts.push('Potvrđeno '+row.verified+'/'+row.days+' dana')
  if(val.recorded<count)parts.push('Mjerenje u '+val.recorded+'/'+count+' aktivnosti')
  if(!parts.length&&row.full&&count===0)parts.push('Nema zabilježenih aktivnosti')
  return parts.join(' · ')
}

export function progressSelectionDelta(row,key){
  const prior=row.previous
  const recent=row.values[key].total, before=prior.values[key].total
  const span=row.daily?'prema prethodnom danu':row.days===7?'prema prethodnom tjednu':'prema istim danima prethodnog tjedna'
  if(!fullMetric(row,key)||!fullMetric(prior,key)||!natural(recent)||!natural(before))return 'Nema potpune usporedbe '+span+'.'
  const currentRaw=row.values[key].raw, previousRaw=prior.values[key].raw
  const difference=currentRaw-previousRaw
  // Whole source metres/seconds give exact integer differences. Fractional source
  // readings may differ by a few floating-point ULPs solely because of summation.
  const epsilon=Number.isInteger(currentRaw)&&Number.isInteger(previousRaw)?0:
    Math.min(1e-6,4*Number.EPSILON*Math.max(Math.abs(currentRaw),Math.abs(previousRaw)))
  if(Math.abs(difference)<=epsilon)return 'Bez promjene '+span+'.'
  const magnitude=Math.abs(difference)/(metrics[key].divider??1)
  const resolution=10**-(metrics[key].decimals??0)
  if(magnitude<resolution/2){
    return (difference>0?'Porast':'Pad')+' manji od '+metricText(key,resolution)+' '+span+'.'
  }
  return (difference>0?'+':'−')+metricText(key,magnitude)+' '+span+'.'
}

const comparisonNames={time:'Vrijeme',distance:'Udaljenost',elevation:'Uspon'}
const noData=(row,metric)=>!row||row.values[metric].total==null
const fullMetric=(row,metric)=>!noData(row,metric)&&row.full&&row.values[metric].recorded>=row.count

export function progressInsight(totals,metric){
  if(!totals||!seriesNames.includes(metric))return null
  const {now,before,beforeStart,beforeEnd,span}=totals
  const previous=spanText(beforeStart,beforeEnd)
  const current=spanText(now.start,now.end)
  const title=comparisonNames[metric]
  const currentFull=fullMetric(now,metric)
  const existing=noData(now,metric)?null:now.values[metric].total
  const prefix=existing==null?title+': nedostaju podaci':
    currentFull?title+': '+metricText(metric,existing):existing===0?title+': nema potpunog iznosa':
      title+': najmanje '+metricText(metric,existing)
  const expected=currentFull?'':' · pokrivenost '+now.verified+'/'+now.days+' dana'+
    (now.values[metric].recorded<now.count?' · mjerenje u '+now.values[metric].recorded+'/'+now.count+' aktivnosti':'')
  if(!before){
    return {current,previous,value:prefix+expected,
      detail:'Nema dovoljno povijesnih podataka za usporedbu s prethodnih '+span+' dana.'}
  }
  if(!currentFull||!fullMetric(before,metric)){
    return {current,previous,value:prefix+expected,detail:!currentFull&&!fullMetric(before,metric)?
      'Oba razdoblja nemaju potpuna mjerenja.':!currentFull?'Ovo razdoblje nema potpuna mjerenja.':'Prethodno razdoblje nema potpuna mjerenja.'}
  }
  const prior=before.values[metric].total
  const difference=existing-prior
  if(Math.abs(difference)<=1e-10*Math.max(1,Math.abs(existing),Math.abs(prior)))
    return {current,previous,value:prefix,detail:'Isto kao prethodno razdoblje ('+metricText(metric,prior)+').'}
  if(prior===0)return {current,previous,value:prefix,detail:'U prethodnom razdoblju: '+metricText(metric,0)+'.'}
  const percent=Math.abs(100*difference/prior)
  const direction=difference>0?'više':'manje'
  const detail=percent<.1?'Manje od 0,1 % '+direction:
    new Intl.NumberFormat('hr-HR',{maximumFractionDigits:1}).format(percent)+' % '+direction
  return {current,previous,value:prefix,detail:detail+' nego u prethodnom razdoblju ('+metricText(metric,prior)+').'}
}

function drawInsight(totals){
  const block=mounted.querySelector('.gp-insight')
  const now=block.querySelector('.gp-insight-value')
  const prior=block.querySelector('.gp-insight-compare')
  const dates=block.querySelector('.gp-insight-dates')
  const note=progressInsight(totals,choose.metric)
  block.hidden=!note
  if(!note){now.textContent='';prior.textContent='';dates.textContent='';return}
  block.querySelector('.gp-insight-span').textContent=totals.span+' dana'
  now.textContent=note.value
  prior.textContent=note.detail
  dates.textContent='Trenutačno: '+note.current+' · Prethodno: '+note.previous
}

function sportControl(available){
  const select=mounted.querySelector('.gp-sport')
  const keys=available.map(([key])=>key).join(' ')
  if(select.dataset.options!==keys){
    select.dataset.options=keys
    select.innerHTML=available.map(([key,label])=>'<option value="'+key+'">'+label+'</option>').join('')
  }
  select.value=available.some(([key])=>key===choose.sport)?choose.sport:'all'
  select.disabled=available.length===1
}
let visibleMetrics=seriesNames
function tiles(){
  const list=mounted.querySelector('.gp-metrics')
  const metricsKey=visibleMetrics.join(' ')
  if(list.dataset.metrics!==metricsKey){
    list.dataset.metrics=metricsKey
    list.innerHTML=visibleMetrics.map(key=>'<button type="button" class="gp-metric" data-progress-metric="'+key+
      '" aria-pressed="false" aria-label="'+metrics[key].label+'"><small>'+metrics[key].label+'</small><strong>—</strong></button>').join('')
  }
  return list
}

function renderSelection(row){
  const list=tiles()
  const date=mounted.querySelector('.gp-selected-week')
  const state=mounted.querySelector('.gp-week-state')
  const footer=mounted.querySelector('.gp-coverage')
  const stats=mounted.querySelector('.gp-foot')
  const comparison=mounted.querySelector('.gp-comparison')
  date.textContent=row?announce(row):'Napredak'
  state.textContent=row?.partialWeek?(row.end===context?.payload?.date&&row.days<7?'Tjedan u tijeku':'Dio tjedna')+' · '+row.days+'/7 dana':''
  for(const node of list.querySelectorAll('button')){
    const key=node.dataset.progressMetric
    node.setAttribute('aria-pressed',String(key===choose.metric))
    node.querySelector('strong').textContent=metricText(key,row?.values[key].total)
  }
  if(!row){
    footer.textContent=''
    stats.textContent=''
    comparison.textContent=''
    return
  }
  const cover=basis(row,choose.metric)
  footer.textContent=(cover?cover+'. ':'')+(choose.sport==='sauna'?'Samo odabrani, potvrđeni zapisi saune.':'Zbroj snimljenih podataka bez saune.')
  const past=row.trailing
  const count=metricText('count',row.values.count.total)
  stats.textContent='Aktivnosti: '+count+(choose.sport==='run'&&past.full&&past.runPace!=null ?
    ' · Prosječni tempo trčanja (zadnjih 7 dana): '+pace(past.runPace)+'/km ('+num(past.paired)+'/'+num(past.count)+').' : '')
  comparison.textContent=progressSelectionDelta(row,choose.metric)
}

function repeat(){
  const spec=context?{day:context.payload.date,coverage:context.coverage,activities:context.activities}:null
  if(spec)spec.span=choose.span
  const requested=choose.requestedSport??choose.sport
  let data=spec?progressData({...spec,sport:requested}):null
  const proposed=choose.requestedSport??(data?.verifiedRun?'run':'all')
  choose.sport=data?.available.some(([key])=>key===proposed)?proposed:'all'
  if(data&&requested!==choose.sport)data=progressData({...spec,sport:choose.sport})
  sportControl(data?.available??[sports[0]])
  mounted.dataset.gpSpan=String(choose.span)
  for(const b of mounted.querySelectorAll('[data-progress-span]'))b.setAttribute('aria-pressed',String(Number(b.dataset.progressSpan)===choose.span))
  mounted.querySelector('.gp-period').textContent=choose.span===7?'Zadnjih 7 dana · po danu':'Zadnjih '+choose.span+' dana · po tjednu'

  visibleMetrics=choose.sport==='sauna'?['time']:choose.sport==='all'||!data?seriesNames:
    seriesNames.filter(key=>key==='time'||data.ranges.some(row=>row.values[key].recorded>0))
  const usableChoice=choose.manualMetric?.sport===choose.sport&&visibleMetrics.includes(choose.manualMetric.key)
  choose.metric=usableChoice?choose.manualMetric.key:
    distanceFirst.has(choose.sport)&&visibleMetrics.includes('distance')?'distance':'time'
  drawInsight(data?.totals)
  const chart=mounted.querySelector('#volume-chart')
  const hadChartFocus=chart.contains(document.activeElement)
  if(!data){
    chart.innerHTML='<p class="gp-empty">'+(active==='error'?'Arhiva aktivnosti nije dostupna.':'Učitavam arhivu aktivnosti.')+'</p>'
    renderSelection(null)
    return
  }
  const {ranges}=data
  const chosen=metrics[choose.metric]
  const values=ranges.map(row=>row.full?row.values[choose.metric].total:null)
  const picked=ranges.findIndex(row=>row.end===choose.selection)
  const selected=picked>=0?picked:ranges.length-1
  chart.innerHTML=values.some(natural)?plot({
    id:'weekly-progress',labels:ranges.map(announce),axisLabels:ranges.map(row=>fmt(row.end)),
    series:[{name:chosen.label,color:chosen.color,values}],format:v=>ticks(choose.metric,v),
    unit:chosen.unit,min:0,height:205,kind:'line',notifySelection:true,showDots:true,retainSelection:true,
    inlineSelection:true,straight:true,selectedIndex:selected,avoidAxisLabelOverlap:true
  }):'<p class="gp-empty">Nema potvrđenih mjerenja za graf u odabranom razdoblju.</p>'
  renderSelection(ranges[selected])
  initPlots(mounted)
  const plotNode=chart.querySelector('[data-plot]')
  if(hadChartFocus)plotNode?.focus({preventScroll:true})
  plotNode?.addEventListener('plot:select',event=>{
    const row=ranges[event.detail]
    if(row){choose.selection=row.end;renderSelection(row)}
  })
}

function setup(){
  if(mounted)return
  mounted=document.getElementById('gps-activity-progress')
  if(!mounted)return
  mounted.querySelector('.gp-sport').addEventListener('change',event=>{
    const sport=event.target.value
    if(!sports.some(([k])=>k===sport))return
    if(sport!==choose.sport){
      choose.requestedSport=sport
      choose.manualMetric=null
    }
    repeat()
  })
  mounted.addEventListener('click',event=>{
    const window=event.target.closest('button[data-progress-span]')
    if(window&&mounted.contains(window)){
      const range=Number(window.dataset.progressSpan)
      if(progressSpans.includes(range)&&range!==choose.span){
        choose.span=range
        choose.selection=null
        repeat()
      }
      return
    }
    const control=event.target.closest('button[data-progress-metric]')
    if(!control||!mounted.contains(control))return
    const key=control.dataset.progressMetric
    if(!visibleMetrics.includes(key))return
    choose.manualMetric={sport:choose.sport,key}
    repeat()
  })
}

export function renderProgress(ctx, failed=false){
  setup()
  if(!mounted)return
  if(ctx?.payload?.date!==context?.payload?.date)choose.selection=null
  context=ctx
  active=failed?'error':'loading'
  repeat()
}
