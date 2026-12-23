import { icon, fmt, weekday, num, kmNumber, signed, esc, time, download } from './ui.js'
import { plot, initPlots, choosePlotIndex } from './plots.js'
import { createChartDateSteps } from './chartDateSteps.js'
import { activityLoadLabel } from './activityArchiveRow.js'
import { renderProgress } from './progress.js'
import { HISTORY_PERIODS, daysThrough, exerciseDays, validDay } from './loadFocusModel.js'
import { addChronicBands } from './acuteChronicBand.js'

const mint = '#87e8cb'
const purple = '#c7b5ff'
const shift = (date, offset) => new Date(Date.parse(date) + offset * 86400000).toISOString().slice(0, 10)
const days = (day, n) => Array.from({length: n}, (_, i) => shift(day, i+1-n))
const dateOf = item => String(item?.date ?? '').slice(0, 10)
const valid = validDay
const value = n => Number.isFinite(n) && n >= 0 ? n : null
const total = values => values.every(Number.isFinite) ? values.reduce((a,b) => a+b, 0) : null
const range = dates => `${fmt(dates[0])} – ${fmt(dates.at(-1))}`
const dayTitle = date => `${weekday(date)}, ${fmt(date)} ${date.slice(0,4)}.`

function measurements({ payload, activities = [], history = [], coverage = {}, chronicObservations = [] }) {
  const day = payload.date
  const activitiesByDay = new Map()
  const recent = activities.filter(a => valid(dateOf(a)) && dateOf(a) <= day && !a.isSauna)
    // The local training-log orders equal-day activities by their actual start,
    // including the two occurrences of 02:xx when the clocks move back.
    // Stable sort preserves that order instead of sorting printed offsets as text.
    .sort((a,b) => dateOf(b).localeCompare(dateOf(a)))
  for (const a of recent) {
    const date = dateOf(a)
    if (!activitiesByDay.has(date)) activitiesByDay.set(date, [])
    activitiesByDay.get(date).push(a)
  }
  const status = payload.normalized?.garminTraining?.trainingStatus
  const byDay = new Map()
  for (const s of [...history, status]) {
    if (!s) continue
    const date = dateOf(s)
    if (valid(date) && date <= day) {
      const current = byDay.get(date)
      byDay.set(date, {
        ...current, ...s,
        acuteLoad: s.acuteLoad ?? current?.acuteLoad,
        chronicLoad: s.chronicLoad ?? current?.chronicLoad
      })
    }
  }
  const archiveDays=daysThrough(day,365)
  const exerciseTotals=new Map(exerciseDays(day,{activities,coverage},365).map(r=>[r.date,r.total]))
  const chronicByDay=new Map(addChronicBands(archiveDays.map(date=>({date})),chronicObservations)
    .map(r=>[r.date,r.chronicLoad]))
  const rows = archiveDays.map(date => {
    const items = activitiesByDay.get(date) || []
    // Archive coverage distinguishes confirmed rest days from an unverified day.
    const known = coverage[date] === true
    const meters = known ? total(items.filter(a => a.isRun).map(a => value(a.distanceMeters))) : null
    return {
      date, km: meters == null ? null : meters/1000,
      runs: known ? items.filter(a => a.isRun).length : null,
      load: known ? total(items.map(a => value(a.trainingLoad))) : null,
      measuredLoad:exerciseTotals.get(date)??null,
      acute: value(byDay.get(date)?.acuteLoad), chronic: chronicByDay.get(date)??value(byDay.get(date)?.chronicLoad)
    }
  })
  return {rows, recent}
}


function weeklySpark(rows) {
  const values=rows.slice(-7).map(row=>row.km)
  if(values.filter(Number.isFinite).length<2)
    return '<svg class="load-summary-spark" viewBox="0 0 180 42" aria-hidden="true"><path d="M4 37H176" class="week-baseline" stroke-dasharray="3 4"/></svg>'
  const max=Math.max(1,...values.filter(Number.isFinite))
  const points=values.map((n,i)=>n==null?null:[5+i*28.3,36-30*n/max])
  const path=[]
  for(const [i,p] of points.entries())if(p)path.push((points[i-1]?'L':'M')+p[0].toFixed(1)+' '+p[1].toFixed(1))
  // A move without a line does not paint a measured, isolated day.
  const markers=points.filter((p,i)=>p&&(i===points.length-1||(!points[i-1]&&!points[i+1])))
  return '<svg class="load-summary-spark" viewBox="0 0 180 42" role="img" aria-label="Dnevni kilometri trčanja za zadnjih sedam dana">'+
    '<path d="M4 37H176" class="week-baseline"/><path d="'+path.join(' ')+'" class="week-line"/>'+
    markers.map(p=>'<circle cx="'+p[0].toFixed(1)+'" cy="'+p[1].toFixed(1)+'" r="3.3"/>').join('')+'</svg>'
}

function indicators(rows=[],phase='ready') {
  const current=rows.slice(-7), previous=rows.slice(-14,-7)
  const sum=(records,key)=>records.length?total(records.map(row=>row[key])):null
  const km=sum(current,'km'), priorKm=sum(previous,'km')
  const load=sum(current,'load'), priorLoad=sum(previous,'load')
  const count=sum(current,'runs')
  const change=priorKm>0&&km!=null?signed((km/priorKm-1)*100,1):null
  const stat=(classes,label,value,decimals,unit,link)=>'<div class="ps-indicator '+classes+'"><span>'+label+'</span>'+
    '<div class="load-summary-week-value"><span class="load-summary-week-size" aria-hidden="true">9.999'+(decimals?',9':'')+(unit?' <small>'+unit+'</small>':'')+'</span>'+
    '<strong>'+(unit==='km'?esc(kmNumber(value,decimals)):num(value,decimals))+(unit&&value!=null?' <small>'+unit+'</small>':'')+'</strong></div>'+
    (link&&phase==='ready'?'<a class="load-summary-sr-only" href="'+link+'">Detalji: '+label+'</a>':'')+'</div>'
  const note=phase==='loading'?'Ucitavam tjedne pokazatelje.':phase==='error'?'Tjedni pokazatelji nisu dostupni bez provjerene arhive.':
    (change?'<b>'+change+' kilometara</b> prema prethodnih sedam dana. ':km==null?
      'Nema potpune potvrde kilometraze za svih sedam dana. ':priorKm===0?
      (km===0?'U oba razdoblja zabilježeno je 0 km. ':'Prethodnih sedam dana: 0 km. Postotnu promjenu nije moguće izračunati. '):
      'Nema potpune usporedbe kilometraze s prethodnih sedam dana. ')+
    (load==null?'Zbroj opterecenja nije potpun. ':priorLoad!=null?'Prethodnih 7 dana: '+num(priorLoad)+' bod. ':'')+
    'Opterecenje obuhvaca sve sportove bez saune.'
  // Use the same grid stack in all phases. The invisible typography sample's
  // space follows normal line wrapping and zoom, not a held pixel measurement.
  return '<div class="load-summary-week-frame" data-week-phase="'+phase+'"><div class="load-summary-week-recap"><div class="load-summary-indicators">'+
    stat('ps-km','Pretrcano',km,1,'km','#training-load-volume')+
    stat('ps-load','Opterecenje aktivnosti',load,0,'bod.','#lf-panel-exercise')+
    stat('ps-runs','Trcanja',count,0,'','')+'</div>'+weeklySpark(rows)+'</div>'+
    '<div class="load-summary-week-notes">'+
    '<p class="load-summary-week-size" aria-hidden="true">Nema potpune usporedbe kilometraze s prethodnih sedam dana. Prethodnih 7 dana: 9.999.999 bod. Opterecenje obuhvaca sve sportove bez saune.</p>'+
    '<p class="load-summary-week-note" '+(phase==='ready'?'':'role="status"')+'>'+note+'</p></div></div>'
}

function chartState(rows) {
  const garmin = [['acute','Akutno',mint], ['chronic','Kronično',purple]]
    .filter(([key]) => rows.some(row => row[key] != null))
  const note = garmin.length === 2 ? 'Garminov akutni i kronični load.' :
    garmin[0]?.[0] === 'acute' ? 'Garminov akutni load. Za kronični nema dovoljno mjerenja za trend.' :
    'Garminov kronični load. Za akutni nema dovoljno mjerenja za trend.'
  const modes = [
    ...(garmin.length ? [{key:'garmin', label:'Garmin', columns:garmin, note}] : []),
    {key:'load', label:'Dnevni load', columns:[['measuredLoad','Opterećenje',mint]],
      note:'Zbroj Garminovog opterećenja aktivnosti bez saune. Nula označava potvrđen dan bez opterećenja.'},
    {key:'km', label:'Trčanje', columns:[['km','Kilometri trčanja',purple]],
      note:'Ukupna udaljenost trčanja po danu. Nula označava potvrđen dan bez kilometara trčanja.'}
  ]
  return {rows, modes, mode: modes[0], count: 7}
}

function graph({rows, mode, count, date}) {
  const period = rows.slice(-count)
  const series = mode.columns.map(([key,name,color]) => ({name,color,values:period.map(r => r[key])}))
  const garmin = mode.key === 'garmin'
  const km = mode.key === 'km'
  const sourceCoverage=mode.columns.map(([key,label])=>label+': '+
    period.filter(r=>r[key]!=null).length+' od '+period.length+' dana').join(' · ')
  const legend = series.map(s => `<span><i style="background:${s.color}"></i>${s.name}</span>`).join('')
  const selectedAt=period.findIndex(row=>row.date===date)
  return `<div class="ps-flex ps-legend">
      <div>${legend}</div><span>${range(period.map(r => r.date))}</span>
    </div>
    ${plot({id:'ps-history',labels:period.map(r => dayTitle(r.date)),axisLabels:period.map(r => fmt(r.date)),
      series,kind:garmin?'line':'bar', format:km?v=>kmNumber(v,2):undefined, unit:km?'km':'',height:218,avoidAxisLabelOverlap:true,
      notifySelection:true,retainSelection:true,tapSelection:true,selectedIndex:selectedAt<0?period.length-1:selectedAt})}
    <div data-ps-history-steps></div>
    <p>${mode.note}</p><p class="ps-history-coverage" role="status">${sourceCoverage}. Dani bez potvrđenog mjerenja ostaju prazni.</p>
    <details class="ps-measures"><summary>Tablica mjerenja</summary><div tabindex="0" role="region" aria-label="Dnevne vrijednosti">
      <table><thead><tr><th>Datum</th>${mode.columns.map(([,label])=>`<th>${label}</th>`).join('')}</tr></thead>
      <tbody>${period.slice().reverse().map(r=>`<tr><th>${fmt(r.date)}</th>${mode.columns.map(([k])=>`<td>${km?esc(kmNumber(r[k],2)):num(r[k])}</td>`).join('')}</tr>`).join('')}</tbody></table>
    </div></details>`
}

function wireGraphDates(root,state,slot) {
  const period=state.rows.slice(-state.count)
  const chart=root.querySelector('[data-plot="ps-history"]')
  const host=root.querySelector('[data-ps-history-steps]')
  if(!host||!period.length)return
  let index=period.findIndex(row=>row.date===state.date)
  if(index<0)index=period.length-1
  const steps=createChartDateSteps(host,{label:'Datum dnevnih podataka o treningu',onStep:direction=>{
    const i=index+direction
    if(period[i]&&!choosePlotIndex(chart,i))select(i)
  }})
  function select(i) {
    const row=period[i]
    if(!row)return
    index=i;state.date=row.date;slot.dataset.loadTrendDate=row.date
    const detail=state.mode.columns.map(([key,label])=>row[key]==null?label+': nema očitanja':
      label+': '+(state.mode.key==='km'?kmNumber(row[key],2)+' km':num(row[key]))).join(' · ')
    steps.set({day:row.date,detail,previous:i>0,next:i<period.length-1})
  }
  chart?.addEventListener('plot:select',event=>select(event.detail))
  select(index)
}

export function planState(p,day) {
  if(p.matched) return p.state==='confirmed'?'Ručno potvrđeno':'Automatski povezano'
  if(p.state==='needsReview') return 'Za provjeru'
  if(p.state==='revoked') return 'Veza poništena'
  return p.date>day?'U planu':'Bez poveznice'
}

function chart(state) {
  const controls = (label, key, options, current) => `<div class="ps-options" role="group" aria-label="${label}">
    ${options.map(([id,text]) => `<button type="button" data-ps-${key}="${id}" aria-pressed="${current === id}">${text}</button>`).join('')}
  </div>`
  return `<section class="ps-box ps-chart">
    <div class="ps-flex"><h4>Dnevna mjerenja</h4>
      <button type="button" class="ps-link" data-ps-csv aria-label="Preuzmi prikazani graf kao CSV">${icon('download',16)} CSV</button>
    </div>
    <div class="ps-flex ps-controls">
      ${controls('Podaci grafa','series',state.modes.map(t => [t.key,t.label]),state.mode.key)}
      ${controls('Razdoblje grafa','duration',HISTORY_PERIODS.map(n => [n,n+' dana']),state.count)}
    </div>
    <div class="ps-graph">${graph(state)}</div>
  </section>`
}

// Runna can include the same target at the start and end of the title.
// Only shorten exact duplicates in the view. Keep the original value and workout structure.
export function planLabel(p){
  let name=String(p.name||'').trim().replace(/^🏃[\u200d\ufe0f♂♀]*\s*/u,'')
  if(!Number.isFinite(p.km))return name||'Runna trening'
  const strip=(full,n)=>Number(n.replace(',','.'))===p.km?'':full
  name=name.replace(/\s*[•·]\s*(\d+(?:[.,]\d+)?)\s*km\s*$/i,strip)
  name=name.replace(/^(\d+(?:[.,]\d+)?)\s*km\s+(?=(?:Easy|Long|Recovery|Progressive|Steady|Tempo) Run\b)/i,strip)
  return name.trim()||'Runna trening'
}

export function schedule(day, {plans,notice}) {
  const end = shift(day, (7-new Date(day).getUTCDay())%7)
  const week = days(end,7)
  const items = plans.filter(p => week.includes(p.date)).sort((a,b) =>
    (a.date+(a.start||'')).localeCompare(b.date+(b.start||'')))
  // Preserve the selected-week boundary. An incomplete plan can hide an earlier workout.
  const next = !notice && items.find(p => !p.matched && p.date >= day && p.state === 'none')
  const picked = next?.key != null && String(next.key).trim() ? next : null
  return '<section class="ps-box ps-schedule"><div class="ps-flex"><h4>Runna</h4>'+
    '<a class="ps-link" href="#performance-plan">Plan '+icon('arrow',16)+'</a></div>'+
    (picked?'<a href="#performance-plan" data-plan-key="'+esc(picked.key)+'" class="ps-row"><span class="ps-grow">'+
      '<small>Sljedeći termin · '+weekday(picked.date)+', '+fmt(picked.date)+(picked.start?' · '+esc(picked.start):'')+'</small>'+
      '<b>'+esc(planLabel(picked))+(value(picked.km)==null?'':' · '+num(picked.km,1)+' km')+'</b></span>'+icon('right',16)+'</a>':
      '<p>'+esc(notice||'Nema potvrđenog sljedećeg termina u odabranom tjednu.')+'</p>')+
    '</section>'
}

function recentActivity(item) {
  const loadText = activityLoadLabel(item.trainingLoad)
  const date = dateOf(item)
  const clock = String(item.startedAt || item.date).slice(11,16)
  const sub = [dayTitle(date), /^\d\d:\d\d$/.test(clock) ? clock : '', item.durationSeconds != null ? time(item.durationSeconds) : '']
  const action = item.id != null && item.id !== ''
  const type = String(item.type ?? '').toLowerCase()
  const glyph = item.isRun ? 'run' : type.includes('cycl') ? 'bike' : type.includes('walk') ? 'walk' : 'activity'
  return `<${action ? `a href="#activity-details" data-ps-activity="${esc(item.id)}"` : 'div'} class="ps-row">
    <span class="ps-symbol">${icon(glyph,22)}</span>
    <span class="ps-grow"><b>${esc(item.name || item.type || 'Aktivnost')}</b>
      <small>${sub.filter(Boolean).join(' · ')}</small></span>
    <span class="ps-values">${value(item.distanceMeters) != null ? `<b>${esc(kmNumber(item.distanceMeters/1000,2))} km</b>` : ''}
      ${loadText != null ? `<small>Load ${esc(loadText)}</small>` : ''}</span>
    ${action ? icon('right',16) : ''}
  </${action ? 'a' : 'div'}>`
}

export function renderSummary(root, ctx) {
  renderProgress(ctx)
  const {rows, recent} = measurements(ctx)
  const state = chartState(rows)
  const chartSlot = document.querySelector('#daily-training-data [data-load-summary-slot=chart]')
  const selectedMode = chartSlot.dataset.loadTrendMode
  const days = Number(chartSlot.dataset.loadTrendDays)
  state.mode = state.modes.find(mode => mode.key === selectedMode) || state.mode
  if (HISTORY_PERIODS.includes(days)) state.count = days
  const sameDay = chartSlot.dataset.loadTrendAnchor === ctx.payload.date
  if (sameDay) state.date = chartSlot.dataset.loadTrendDate
  // A same-day response may arrive while the reader is using the measurements table.
  const previous = sameDay ? chartSlot.querySelector('.ps-measures') : null
  const focused = previous?.querySelector(':focus')?.tagName
  const left = previous?.querySelector('[role=region]').scrollLeft
  chartSlot.dataset.loadTrendAnchor=ctx.payload.date
  root.querySelector('[data-load-summary-slot=indicators]').innerHTML = indicators(rows)
  chartSlot.innerHTML = chart(state)
  if (previous) {
    const table = chartSlot.querySelector('.ps-measures')
    table.open = previous.open
    if (focused) table.querySelector(focused).focus({preventScroll:true})
    if (left) table.querySelector('[role=region]').scrollLeft = left
  }
  root.querySelector('[data-load-summary-slot=context]').innerHTML = schedule(ctx.payload.date,ctx.selectedWeek)+
    '<section class="ps-box ps-latest"><div class="ps-flex"><h4>Zadnje aktivnosti</h4>'+
      '<a class="ps-link" href="#activity-details">Sve aktivnosti '+icon('arrow',16)+'</a></div>'+
      (recent.slice(0,3).map(recentActivity).join('') || '<p>Do odabranog datuma nema zabilježenih aktivnosti.</p>')+
    '</section>'

  const el = chartSlot.querySelector('.ps-chart')
  if (!el) return
  initPlots(el)
  wireGraphDates(el,state,chartSlot)
  el.addEventListener('click', event => {
    const button = event.target.closest('button')
    if (!button) return
    if (button.hasAttribute('data-ps-csv')) {
      const columns = state.mode.columns
      const title = state.mode.key === 'garmin' ? 'Garmin' : 'Aktivnosti'
      download(`${title}-${state.mode.key}-${ctx.payload.date}-${state.count}d`, [
        ['Datum',...columns.map(([,name]) => name)],
        ...state.rows.slice(-state.count).map(row => [row.date, ...columns.map(([key]) =>
          row[key] == null ? '' : row[key].toLocaleString('hr-HR',{useGrouping:false,maximumFractionDigits:4}))])
      ])
      return
    }
    // Re-selecting the active dataset/period must not rebuild the chart or collapse its table.
    if (button.getAttribute('aria-pressed')==='true') return
    if (button.dataset.psSeries) state.mode = state.modes.find(v => v.key === button.dataset.psSeries)
    else if (button.dataset.psDuration) state.count = Number(button.dataset.psDuration)
    else return
    chartSlot.dataset.loadTrendDays=String(state.count)
    chartSlot.dataset.loadTrendMode=state.mode.key
    for (const option of button.parentElement.querySelectorAll('button')) option.setAttribute('aria-pressed',String(button === option))
    el.querySelector('.ps-graph').innerHTML = graph(state)
    initPlots(el)
    wireGraphDates(el,state,chartSlot)
  })
}

export function clearWeekIndicators(root, failed = false) {
  root.querySelector('[data-load-summary-slot=indicators]').innerHTML = indicators([],failed?'error':'loading')
}

export function clearSummary(root, failed = false) {
  renderProgress(null,failed)
  clearWeekIndicators(root,failed)
  document.querySelector('#daily-training-data [data-load-summary-slot=chart]').innerHTML = failed
    ? '<p class="load-summary-placeholder">Trend nije dostupan bez provjerene arhive.</p>'
    : '<p class="load-summary-placeholder">Učitavam trend…</p>'
  root.querySelector('[data-load-summary-slot=context]').innerHTML = '<div class="load-summary-context-links">'+
    '<a class="ps-link" href="#performance-plan">Runna plan '+icon('arrow',16)+'</a>'+
    '<a class="ps-link" href="#activity-details">Sve aktivnosti '+icon('arrow',16)+'</a></div>'
}
