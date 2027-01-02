import {readChartArchive} from './chartDayArchive.js'
import './training.css'
import {statusPanel} from './statusPanel.js'
import {nativePerformanceRanges} from './nativePerformanceRanges.js'
import {loadFocusPanel} from './loadFocus.js'
import {enhance} from './coverage.js'
import {rememberEconomyRest} from '../economy/restTrend'
import {schedule as summarySchedule,renderSummary,clearSummary,clearWeekIndicators,planLabel,planState} from './summary.js'
import {archiveActivityKind,archiveActivityRow} from './activityArchiveRow.js'
import {loadSummaryPortal} from './loadSummaryPortal.js'
import {renderDailySummaryEnergy} from './summaryEnergy.js'
import {renderSummaryGoals,setSummaryGoalsActive} from './summaryGoals.js'
import {icon,fmt,weekday,num,time,esc,download} from './ui.js'
import {selectedRun} from '../lib/selectedRun'
import {analytics, dashboardSnapshot, shift} from '../lib/analyticsApi'
import {onRemoteNutritionChange} from '../lib/dailyNutritionCache'
import {zagrebToday} from '../lib/api'
import {getOverviewWeek,weekContext} from '../overview/weekApi'

function measurementLink(a){
  return '<details class="ps-measured"><summary aria-label="Lokalna mjerenja · '+esc(a.name)+' · '+esc(a.date)+'">Lokalna mjerenja</summary><div></div></details>'
}

function measurements(a,data){
  const labels={
    trainingEffect:'Aerobni učinak',anaerobicEffect:'Anaerobni učinak',strokes:'Zaveslaji',swolf:'SWOLF',poolLengths:'Duljine',
    lap:'Dionica',length:'Duljina',kind:'Vrsta',intensity:'Intenzitet',workoutStep:'Korak treninga',startMeters:'Od (m)',endMeters:'Do (m)',seconds:'Trajanje (s)',
    avgHeartRate:'Prosječan puls (bpm)',maxHeartRate:'Najviši puls (bpm)',calories:'Energija (kcal)',
    distanceMeters:'Udaljenost (m)',durationSeconds:'Trajanje (s)',elapsedSeconds:'Proteklo (s)',
    watchRpe:'Napor sa sata',watchFeel:'Osjećaj sa sata',avgSpeedMps:'Prosječna brzina (m/s)',
    maxSpeedMps:'Najveća brzina (m/s)',elevationGain:'Uspon (m)',elevationLoss:'Spust (m)',
    cadenceRpm:'Kadenca (okr/min)',maxCadenceRpm:'Najviša kadenca (okr/min)',maxPower:'Najveća snaga (W)',
    km:'Km',elapsed:'Vrijeme (s)',pace:'Tempo (/km)',moving:'U kretanju (/km)',stopped:'Stajanje (s)',
    ascent:'Uspon (m)',head:'Čeoni vjetar',pulse:'Puls (bpm)',power:'Snaga (W)',cadence:'Kadenca (kor/min)',
    strideLength:'Korak (m)',groundContactTime:'Kontakt s tlom (ms)',coverage:'Pokrivenost',pulseCoverage:'Pokrivenost pulsa',
    fromSeconds:'Od (s)',distance:'Udaljenost (m)',speed:'Brzina (m/s)',heartRate:'Puls (bpm)',altitude:'Visina (m)',
    setNumber:'Serija',type:'Vrsta',exercises:'Vježba',weightKg:'Teret (kg)',repetitions:'Ponavljanja',trainingLoad:'Opterećenje'
  }
  const value=(k,v)=>{
    if(v==null)return '—'
    if((k==='pace'||k==='moving')&&Number.isFinite(v))return Math.floor(Math.round(v)/60)+':'+String(Math.round(v)%60).padStart(2,'0')
    if(typeof v==='number')return v.toLocaleString('hr-HR',{maximumFractionDigits:3})
    return esc(v)
  }
  function table(title,rows,keys){
    if(!rows?.length)return ''
    const used=keys.filter(k=>rows.some(r=>r[k]!=null))
    return '<div class="ps-records" tabindex="0" role="region" aria-label="'+esc(title)+'"><table><caption>'+esc(title)+'</caption><thead><tr>'+
      used.map(k=>'<th scope="col">'+labels[k]+'</th>').join('')+'</tr></thead><tbody>'+
      rows.map(r=>'<tr>'+used.map(k=>'<td>'+value(k,r[k])+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'
  }
  const summary={distanceMeters:a.distanceMeters,durationSeconds:a.durationSeconds,avgHeartRate:a.avgHeartRate,
    trainingLoad:a.trainingLoad,elevationGain:a.elevationGain,...data.summary}
  const fields=Object.entries(summary).filter(([k,v])=>v!=null&&Object.hasOwn(labels,k))
  const sets=data.sets?.recordedSets.map(s=>({...s,type:({ACTIVE:'Rad',REST:'Odmor'})[s.type]||s.type,
    exercises:s.exercises?.map(e=>[e.category,e.name].filter(Boolean).join(' · ').replaceAll('_',' ')).join(', ')}))
  const samples=data.track?.bins.map(b=>({fromSeconds:b.fromSeconds,...Object.fromEntries(
    Object.entries(b.metrics).map(([k,m])=>[k,value(k,m.v)+' ('+m.n+')']))}))
  return (fields.length?'<dl>'+fields.map(([k,v])=>'<div><dt>'+labels[k]+'</dt><dd>'+value(k,v)+'</dd></div>').join('')+'</dl>':'')+
    (data.gear?.length?'<p>Oprema · '+data.gear.map(esc).join(', ')+'</p>':'')+
    table('Dionice',data.splits,['lap','length','distanceMeters','durationSeconds','avgHeartRate','maxHeartRate','power','cadence','intensity','workoutStep','swolf','strokes','poolLengths','elevationGain','avgSpeedMps'])+
    table('Strukturirane dionice',data.typedSplits,['lap','kind','distanceMeters','durationSeconds','avgHeartRate','power','cadence','avgSpeedMps'])+
    table('Intervali',data.intervals,['kind','startMeters','endMeters','seconds'])+
    table('Kilometri',data.km,['km','pace','pulse','cadence','strideLength','power','groundContactTime','ascent','elapsed','moving','stopped','coverage','pulseCoverage','head'])+
    table('Serije',sets,['setNumber','type','exercises','durationSeconds','repetitions','weightKg'])+
    (data.sets?.unparsedSets?'<p>Neobrađene serije · '+esc(data.sets.unparsedSets)+'</p>':'')+
    table('Mjerenja svakih 15 s · broj uzoraka u zagradi',samples,['fromSeconds','heartRate','distance','speed','power','cadenceRpm','cadence','altitude'])+
    (samples?.length?'<p>Vrijeme od '+(data.track.startAnchor==='first-recorded-sample'?'prvog uzorka':'početka aktivnosti')+'. Udaljenost prikazuje posljednju vrijednost, ostala mjerenja prosjek intervala.</p>':'')+
    (!samples?.length&&!sets?.length&&!data.km?.length&&!data.splits?.length&&!data.intervals?.length?'<p>Nema dodatnih izmjerenih dionica ili serija u lokalnoj arhivi.</p>':'')
}

function bindMeasurements(root,items){
  root.querySelectorAll('.ps-measured').forEach((panel,index)=>{
    const a=items[index],body=panel.lastElementChild
    let busy=false,loaded=false
    panel.ontoggle=async()=>{
      if(!panel.open||busy||loaded)return
      busy=true
      body.textContent='Učitavam mjerenja…'
      try{
        const res=await fetch('/api/activities/'+encodeURIComponent(a.id)+'/archive',{cache:'no-store'})
        if(!res.ok)throw Error()
        const data=await res.json()
        if(!data.ok||data.id!==String(a.id)||data.date!==a.date)throw Error()
        body.innerHTML=measurements(a,data)
        loaded=true
      }catch{body.textContent='Mjerenja nisu dostupna. Zatvori i ponovno otvori za novi pokušaj.'}
      finally{busy=false}
    }
  })
}

const $ = id => document.getElementById(id)
const tools = {
  'training-load':['activity','Trening'],
  'performance-plan':['calendar'],
  'gear-overview':['shoe'],
  'activity-details':['run','Izvedba'],
  'run-analysis':['route'],
  'training-status':['trend'],
  'vo2-max':['target'],
  'endurance-score':['gauge'],
  'running-tolerance':['activity'],
  'load-focus':['chart'],
  'running-economy':['bolt'],
  'hill-score':['mountain'],
  'my-performance':['gauge'],
  'running-comparison':['compare'],
  'training-trends':['trend'],
  'training-readiness':['heart','Oporavak'],
  'sleep-analysis':['moon'],
  'health-status':['pulse'],
  'pulse-ox-acclimation':['chart'],
  'ecg-exams':['activity']
}
// Only ordinary primary activations belong to the in-app tool chooser.
const nativeLinkGesture = e => e.button !== 0 || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey
const compact = matchMedia('(max-width:1040px)')
let current='training-load', initialized=false, ctx, request, week=0, page=0, activeId
let activeView, nav, railLayout, weekRequest, archiveListDirty=false
const needsOlder = () => current==='activity-details'||current==='performance-plan'
const usesLog = () => activeView==='performance' &&
  ['training-load','performance-plan','activity-details','training-trends','load-focus'].includes(current)

const div=(id,html='')=>{const el=document.createElement('div');el.id=id;el.innerHTML=html;return el}
const repaint=()=>requestAnimationFrame(()=>window.dispatchEvent(new Event('resize')))
const parts=new Map()
function segments(host,items){
  const bar=div('ps-'+host.id+'-menu',items.map(([id,text])=>`<button type="button" data-part="${id}">${text}</button>`).join(''))
  bar.setAttribute('role','group');bar.setAttribute('aria-label','Prikaz alata')
  bar.className='ps-menu'
  host.prepend(bar)
  function show(key){
    for(const [id,,nodes] of items){
      const on=id===key
      bar.querySelector('[data-part="'+id+'"]').setAttribute('aria-pressed',String(on))
      for(const node of nodes.filter(Boolean)){
        node.hidden=!on
        if(node.tagName==='DETAILS')node.open=on
      }
    }
    repaint()
  }
  bar.onclick=e=>{const id=e.target.closest('button')?.dataset.part;if(id)show(id)}
  parts.set(host.id,show)
  show(items[0][0])
}

function createLayout(){
  const view=$('dashboard-view-performance')
  const focus=div('ps-focus',`<button type="button" class="ps-step" aria-pressed="false">${icon('expand',18)}<span>Proširi prikaz</span></button>`)
  document.querySelector('.toolbar').prepend(focus)
  focus.querySelector('button').onclick=()=>{
    const active=view.classList.toggle('ps-wide')
    focus.querySelector('button').setAttribute('aria-pressed',String(active))
    focus.querySelector('span').textContent=active?'Vrati izbornik':'Proširi prikaz'
    repaint()
  }
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&!document.querySelector('dialog[open]')&&view.classList.contains('ps-wide'))focus.querySelector('button').click()
  })
  // The same anchors move between sidebar and mobile dock.
  nav=document.querySelector('.navigation-dock .quick-nav')
  const more=[]
  for(const a of nav.querySelectorAll('a[data-dashboard-view="performance"]')){
    const id=a.hash.slice(1)
    const [glyph,group]=tools[id]
    if(group){
      const heading=document.createElement('h3')
      heading.textContent=group
      heading.className='ps-group'
      a.before(heading)
      more.push(`<h3>${group}</h3>`)
    }
    const label=a.textContent
    a.dataset.psDest=id
    a.innerHTML=icon(glyph,19)+`<span>${esc(label)}</span>`
    more.push(`<a href="#${id}" data-ps-dest="${id}">${a.innerHTML}</a>`)
  }
  view.prepend(div('ps-rail'))
  $('ps-rail').addEventListener('pointerdown',e=>{pressedPointer=e.pointerId},true)
  document.querySelector('.navigation-dock').prepend(div('ps-mobile',`<button type="button" id="ps-more" aria-haspopup="dialog" aria-label="Svi alati">${icon('dots',18)}<span>Više</span></button>`))
  document.body.insertAdjacentHTML('beforeend',`<dialog class="ps-dialog" id="ps-tools" aria-label="Svi alati"><button class="ps-close" aria-label="Zatvori">${icon('close')}</button><nav>${more.join('')}</nav></dialog>`)
  $('ps-more').onclick=()=>$('ps-tools').showModal()
  $('ps-tools').onclick=e=>{
    if(e.target.closest('a') && nativeLinkGesture(e))return
    if(e.target.closest('a,button')||e.target===$('ps-tools'))$('ps-tools').close()
  }
  // The media query can change after the window resize event.
  compact.addEventListener('change',placeNavigation)
  // The dock and the two header rows can resize independently of the window.
  railLayout = new ResizeObserver(()=>{
    if(activeView==='performance' && !compact.matches)placeNavigation()
  })
  window.addEventListener('resize',event=>{
    // Chart repaints emit synthetic resize events, including during pointer input.
    if(event.isTrusted)placeNavigation()
  })
  dateButtons()
  loadFocusPanel.mount($('load-focus-tool'),$('load-focus-summary'))
  loadFocusPanel.selectDay($('date').value)
  loadSummaryPortal.mount()
  const plan=$('performance-plan'), agenda=div('ps-agenda')
  plan.prepend(agenda)
  segments(plan,[['week','Raspored',[agenda]],['calendar','Kalendar i ritam',[$('training-patterns')]],['archive','Plan i izvedba',[$('plan-and-execution')]]])
  segments($('training-trends'),[['progress','Napredak i forma',[$('performance-trends-disclosure')]],['weekly','Tjedni osvrt',[$('weekly-plan-disclosure')]]])
  const archiveBlock=div('ps-archive',`<div class="ps-filters"><label>${icon('search')}<input type="search" placeholder="Pretraži aktivnosti" aria-label="Pretraži aktivnosti"></label>
    <select aria-label="Vrsta aktivnosti"><option value="">Sve aktivnosti</option><option value="run">Trčanja</option><option value="other">Ostali sportovi</option><option value="sauna">Sauna</option></select></div>
    <div id="ps-items"></div>`)
  $('activity-details').prepend(archiveBlock)
  archiveBlock.insertAdjacentHTML('beforebegin','<button id="ps-toggle" aria-expanded="true">Popis aktivnosti</button>')
  $('ps-toggle').onclick=()=>{
    const closed=$('activity-details').classList.toggle('ps-chosen')
    $('ps-toggle').setAttribute('aria-expanded',String(!closed))
    $('ps-toggle').textContent=closed?'Prikaži popis aktivnosti':'Sakrij popis aktivnosti'
  }
  $('activity-details').querySelector('.activity-top').insertAdjacentHTML('afterend',
    `<div id="ps-related" hidden><a href="#running-comparison">${icon('compare')} Usporedi</a></div>`)
  selectedRun.subscribe(run=>{
    $('ps-related').hidden=!run
    if(run)activeId=run.activityId
  })
  archiveBlock.hidden=true
  archiveBlock.oninput=()=>{page=0;list()}
  const gear=$('gear-overview')
  gear.querySelector('.gear-inventory-panel').prepend(div('ps-gear',`<label>${icon('search')}<input type="search" placeholder="Pronađi opremu" aria-label="Pronađi opremu"></label><span role="status"></span>`))
  const tabs=$('gear-tabs')
  tabs.addEventListener('click',event=>{
    const button=event.target.closest('[role=tab]')
    if(button)filterGear(button)
  })
  tabs.addEventListener('keydown',event=>{
    const keys=['ArrowRight','ArrowLeft','Home','End']
    if(!keys.includes(event.key)||event.altKey||event.metaKey||event.ctrlKey)return
    const buttons=[...tabs.querySelectorAll('button:not([hidden])')]
    const i=buttons.indexOf(event.target)
    if(i<0)return
    event.preventDefault()
    const to=event.key==='Home'?0:event.key==='End'?buttons.length-1:
      (i+(event.key==='ArrowRight'?1:-1)+buttons.length)%buttons.length
    filterGear(buttons[to])
    buttons[to].focus()
  })
  $('ps-gear').oninput=()=>filterGear()
  const changed=new MutationObserver(()=>filterGear())
  for(const key of ['active','retired','unknown'])changed.observe($('gear-'+key+'-list'),{childList:true})
  filterGear()
  initialized=true

}
function filterGear(requested){
  const search=$('ps-gear')
  const text=search.querySelector('input').value.trim().toLocaleLowerCase('hr')
  const tabs=$('gear-tabs')
  const sections=[...tabs.querySelectorAll('button')].map(tab=>{
    const panel=$(tab.getAttribute('aria-controls'))
    const cards=[...panel.querySelectorAll('.gear-card')]
    const matches=cards.filter(node=>{
      node.hidden=!!text&&!node.textContent.toLocaleLowerCase('hr').includes(text)
      return !node.hidden
    }).length
    return {tab,panel,matches,total:cards.length}
  })
  search.hidden=!sections.some(group=>group.total)
  // Search all statuses and open the matching tab. Keep an explicit choice on refresh.
  const available=sections.filter(group=>!group.tab.hidden)
  let current=available.find(({tab})=>requested?tab===requested:tab.getAttribute('aria-selected')==='true')
  if(!current || tabs.hidden)current=available[0]
  if(!requested && text && !current.matches)current=available.find(group=>group.matches)||current
  for(const group of sections){
    group.panel.hidden=group!==current
    group.tab.tabIndex=group===current?0:-1
    group.tab.setAttribute('aria-selected',String(group===current))
  }
  search.querySelector('span').textContent=text?'Pronađeno '+current.matches:''
}

// Do not realign the rail between pointerdown and the browser's click.
let pressedPointer
function releaseRail(e){
  if(e.pointerId===pressedPointer)pressedPointer=undefined
}
window.addEventListener('pointerup',releaseRail,true)
window.addEventListener('pointercancel',releaseRail,true)
window.addEventListener('blur',()=>{pressedPointer=undefined})
function placeNavigation(){
  if(!initialized)return
  const on=activeView==='performance'
  const parent=on ? $(compact.matches?'ps-mobile':'ps-rail') : document.querySelector('.navigation-dock')
  if(nav.parentElement!==parent){
    // Only the desktop rail uses the available height. Watching the shell while
    // the rail is detached can trigger a WebKit resize loop during navigation.
    railLayout.disconnect()
    parent.prepend(nav)
    if(parent.id==='ps-rail'){
      for(const node of document.querySelectorAll('#app-content,.topbar,.refresh-indicator'))railLayout.observe(node)
    }
  }
  nav.setAttribute('aria-label',on?'Alati treninga':'Brza navigacija po dashboardu')
  if(on){
    const rail=$('ps-rail')
    const link=rail.querySelector(`[data-ps-dest="${current}"]`)
    if(!link||pressedPointer!==undefined)return
    const content=$('app-content')
    const top=$('dashboard-view-performance').getBoundingClientRect().top + content.scrollTop
    const available=Math.floor(content.getBoundingClientRect().bottom-top-6)
    if(available>0)rail.style.maxHeight=available+'px'
    const box=link.getBoundingClientRect(),frame=rail.getBoundingClientRect()
    if(box.bottom>frame.bottom-5)rail.scrollTop+=Math.ceil(box.bottom-frame.bottom)+5
    else if(box.top<frame.top+5)rail.scrollTop-=Math.ceil(frame.top-box.top)+5
  }
}

function navigate({detail:{view,hash}}){
  const entering=activeView!=='performance'
  activeView=view
  if(view!=='performance'){
    setSummaryGoalsActive(false)
    statusPanel.close()
    nativePerformanceRanges.close()
    loadFocusPanel.checkRatioVisibility()
  }
  if(view==='performance'&&!initialized)createLayout()
  if(!initialized)return
  if(view!=='performance'){
    // The chooser lives in document.body, outside its owner view.
    if(!entering && $('ps-tools').open)$('ps-tools').close()
    placeNavigation()
    request?.abort()
    weekRequest?.abort()
    return
  }
  syncDate()
  const id=hash.replace(/^#/,'')
  const next=$(id)?.closest('[data-nav-group]')?.dataset.navGroup
  const nextTool=next||'training-load'
  // History may restore a different tool within this same dashboard. Do not
  // leave the previous tool's modal blocking it, or dismiss it on same-tool updates.
  if(nextTool!==current && $('ps-tools').open)$('ps-tools').close()
  if(next&&next!==current&&$('dashboard-view-performance').classList.contains('ps-wide'))$('ps-focus').querySelector('button').click()
  current=nextTool
  setSummaryGoalsActive(current==='training-load')
  placeNavigation()
  if(current==='training-status')statusPanel.open($('date').value,dashboardSnapshot)
  else statusPanel.close()
  if(current==='vo2-max')openVo2()
  if(current==='training-load')loadSummaryPortal.revealFragment(id)
  for(const group of $('dashboard-view-performance').querySelectorAll('[data-nav-group]')){
    const active=group.dataset.navGroup===current
    group.hidden=!active
    if(group.dataset.navGroup==='training-trends'){
      for(const item of group.querySelectorAll(':scope > details'))item.open=active&&!item.hidden
      continue
    }
    const outer=group.querySelector(':scope > details,:scope > section > details.panel')
    if(outer)outer.open=active
  }
  nativePerformanceRanges.open(current,$('date').value)
  if(current==='load-focus')loadFocusPanel.openFragment(id)
  if(['plan-and-execution','training-patterns'].includes(id))parts.get('performance-plan')(id==='training-patterns'?'calendar':'archive')
  if(['weekly-plan-disclosure','weekly-review'].includes(id))parts.get('training-trends')('weekly')
  if(['performance-trends-disclosure','performance-trends','garmin-performance-profile','performance-timeline','daily-training-data'].includes(id))parts.get('training-trends')('progress')
  for(const a of $('ps-tools').querySelectorAll('[data-ps-dest]')){
    if(a.dataset.psDest===current)a.setAttribute('aria-current','page')
    else a.removeAttribute('aria-current')
  }
  loadFocusPanel.checkRatioVisibility()
  if(current==='activity-details' && archiveListDirty && ctx?.date===$('date').value)list()
  if(usesLog() && (entering || !ctx || ctx.payload!==dashboardSnapshot || (needsOlder()&&!ctx.includeOlder)))update(dashboardSnapshot)
  else if(linksDirty)void refreshLinks()
  repaint()
}

function stepButton(field,n,label,disabled=false){
  return `<button type="button" data-ps-${field}="${n}" aria-label="${label}" ${disabled?'disabled':''}>${icon(n===-1?'left':'right')}</button>`
}
function agenda(){
  if(!ctx)return
  const {date}=ctx
  const {plans,notice:planNotice}=ctx.schedule
  const monday=mondayOf(date,week)
  const days=Array.from({length:7},(_,i)=>shift(monday,i))
  const items=plans.filter(p=>days.includes(p.date))
  const km=!planNotice&&items.length&&items.every(p=>Number.isFinite(p.km))?' · '+num(items.reduce((s,p)=>s+p.km,0),1)+' km':''
  $('ps-agenda').innerHTML=`<div class="ps-between"><h2>Runna · ${fmt(monday)} – ${fmt(days[6])} ${days[6].slice(0,4)}.</h2>
  <div class="ps-actions">${stepButton('week',-1,'Prethodni tjedan',week<=-52)}<button data-ps-week="0">Odabrani tjedan</button>${stepButton('week',1,'Sljedeći tjedan',week>=52)}</div></div>
  <p>${items.length?'U planu '+items.length+km:planNotice?'':'Ovaj tjedan nema Runna treninga.'}</p>
  ${planNotice?`<p role="status">${esc(planNotice)}</p>`:''}
  ${days.map(day=>{
    const tasks=items.filter(p=>p.date===day)
    return `<div class="ps-day" ${day===date?'aria-current="date"':''}><span>${weekday(day)} <b>${fmt(day)}</b></span><div>${tasks.map(p=>`<details data-plan-key="${esc(p.key)}"><summary>
      <span>${esc(planLabel(p))}${Number.isFinite(p.km)?' · '+num(p.km,1)+' km':''}</span><small>${planState(p,date)}</small>
      ${icon('chevron',16)}</summary>${p.start?`<p>${esc(p.start)}</p>`:''}
      ${p.description?`<p>${esc(p.description)}</p>`:'<p>Opis nije spremljen u arhivi.</p>'}
      ${p.id?`<a href="#activity-details" data-ps-activity="${esc(p.id)}">Otvori aktivnost ${icon('arrow',16)}</a>`:''}</details>`).join('')||'<span>Bez zapisa u planu</span>'}</div></div>`
  }).join('')}`
}
function list(locate=false){
  if(!ctx?.includeOlder)return
  archiveListDirty=false
  const host=$('ps-archive')
  const available=ctx.archiveRows.length>0
  $('activity-details').classList.toggle('has-log',available)
  host.hidden=!available
  if(!available)return
  const text=host.querySelector('input').value.toLocaleLowerCase('hr').trim()
  const kind=host.querySelector('select').value
  const items=!kind&&!text?ctx.archiveRows:ctx.archiveRows.filter(a=>(!kind||kind===archiveActivityKind(a))&&
    (!text||[a.name,a.type,a.date,fmt(a.date)].join(' ').toLocaleLowerCase('hr').includes(text)))
  if(locate){
    const row=items.findIndex(a=>String(a.id)===String(activeId))
    if(row>=0)page=Math.floor(row/12)
    else if((text||kind)&&ctx.archiveRows.some(a=>String(a.id)===String(activeId))){
      const selected=ctx.archiveRows.find(a=>String(a.id)===String(activeId))
      if(text&&![selected.name,selected.type,selected.date,fmt(selected.date)].join(' ').toLocaleLowerCase('hr').includes(text))host.querySelector('input').value=''
      if(kind&&kind!==archiveActivityKind(selected))host.querySelector('select').value=''
      return list(true)
    }
  }
  page=Math.max(0,Math.min(page,Math.ceil(items.length/12)-1))
  const from=page*12
  $('ps-items').innerHTML=`<div class="ps-between"><span role="status">${items.length?`${from+1}–${Math.min(from+12,items.length)} od ${items.length}`:'Nema rezultata'}</span>
    <div class="ps-actions">${stepButton('page',-1,'Prethodne aktivnosti',!page)}${stepButton('page',1,'Sljedeće aktivnosti',from+12>=items.length)}
    <button data-export aria-label="Izvezi rezultate u CSV">${icon('download',16)}</button></div></div>
    ${items.slice(from,from+12).map(a=>archiveActivityRow(a,String(activeId)===String(a.id))+measurementLink(a)).join('')}`
  bindMeasurements($('ps-items'),items.slice(from,from+12))
  $('ps-items').querySelector('[data-export]').onclick=()=>download('Aktivnosti-'+ctx.date,[['Datum','Naziv','Sport','Metri','Sekunde','Opterećenje','Prosječan puls'],...items.map(a=>[a.date,a.name,a.type,a.distanceMeters,a.durationSeconds,a.trainingLoad,a.avgHeartRate])])
}
function coverageStatus(state,payload){
  const root=$('dashboard-view-performance')
  root.classList.toggle('ps-unverified',!!state)
  // A continuation can arrive while a reader is pressing a control below the charts.
  const reserve = state==='pending' && ctx && ctx.date===payload?.date
    && !$('performance-trends-disclosure')?.hidden && root.querySelector('#training-trends .run-trends-panel')
  root.classList.toggle('ps-rechecking-trends',!!reserve)
  root.querySelectorAll('.ps-verify').forEach(n=>n.remove())
  if(!state)return
  const error=state==='failure'
  for(const id of ['training-load','training-trends','performance-plan','activity-details']){
    const host=id==='training-load'?$('training-load-archive-marker'):$('ps-'+id+'-menu')||$('ps-archive')
    if(!host)continue
    const note=document.createElement('div')
    note.className='ps-verify'
    note.setAttribute('role','status')
    note.textContent=error?'Arhiva nije učitana. Nije moguće potvrditi potpunost podataka. ':'Provjeravam obuhvat arhive…'
    if(error){
      const button=document.createElement('button')
      button.type='button';button.className='btn';button.textContent='Pokušaj ponovno'
      button.onclick=()=>update(payload)
      note.append(button)
    }
    if(id==='training-trends' && reserve)reserve.append(note)
    else host.after(note)
  }
}

const mondayOf=(date,offset)=>shift(date,offset*7-(new Date(date).getUTCDay()+6)%7)
function schedule(data, log){
  if(!data)return {plans:[],notice:'Runna raspored nije dostupan. Osvježi podatke za novi pokušaj.'}
  // Only resolve identities the week API has already matched in this local archive.
  const index=new Map([...(log.olderActivities||[]), ...log.activities].map(a=>[String(a.id),a]))
  const plans=data.days.flatMap(day=>day.plans.map(p=>{
    const link=p.link
    const linked=['matched','confirmed'].includes(link.state) && day.date<=log.date
    const match=linked && index.get(String(link.activityId))
    return {key:p.id,date:day.date,name:p.title,km:p.distanceKm,
      start:p.allDay?'':String(p.start||'').split('T').at(-1).slice(0,5),
      description:p.description,matched:!!match,id:match?match.id:null,
      state:day.date>log.date||linked&&!match?'none':link.state}
  }))
  const incomplete=data.days.some(d=>d.planCoverage!=='complete')
  return {plans,totals:data.totals,today:data.today,notice:incomplete?'Plan za dio tjedna može biti nepotpun ili zastario.':''}
}
let linksDirty=false
window.addEventListener('overview:links-changed',()=>{
  linksDirty=true
  void refreshLinks()
})
async function refreshLinks(){
  const log=ctx
  if(pending||!usesLog()||!log||log.date!==$('date').value)return
  linksDirty=false
  weekRequest?.abort()
  const controller=weekRequest=new AbortController()
  const data=await getOverviewWeek(mondayOf(log.date,0),controller.signal,weekContext(log.payload)).catch(()=>null)
  if(controller!==weekRequest||controller.signal.aborted||log!==ctx)return
  log.selectedWeek=schedule(data,log)
  const card=$('ps-summary').querySelector('.ps-schedule')
  if(card)card.outerHTML=summarySchedule(log.date,log.selectedWeek)
  const expanded=$('ps-agenda').querySelector('details[open]')?.dataset.planKey
  void openWeek(week,expanded,false)
}

async function openWeek(offset,planKey,focus=true){
  if(!ctx)return
  weekRequest?.abort()
  const controller=weekRequest=new AbortController()
  const log=ctx
  week=offset
  if(!week)log.schedule=log.selectedWeek
  else{
    $('ps-agenda').textContent='Učitavam tjedan…'
    const data=await getOverviewWeek(mondayOf(log.date,week),controller.signal,weekContext(log.payload)).catch(()=>null)
    if(controller.signal.aborted||log!==ctx)return
    log.schedule=schedule(data,log)
  }
  agenda()
  if(planKey){
    const row=Array.from($('ps-agenda').querySelectorAll('details')).find(el=>el.dataset.planKey===planKey)
    if(row){
      row.open=true
      if(!focus)return
      // The top-level hash navigation scrolls first. Follow the specific
      // workout in the next frame, including a second plan on the same day.
      requestAnimationFrame(()=>requestAnimationFrame(()=>{
        if(current!=='performance-plan'||!row.isConnected||!row.open)return
        window.dispatchEvent(new Event('dashboard:restore-scroll'))
        const summary=row.querySelector('summary')
        summary.focus({preventScroll:true})
        summary.scrollIntoView({block:'center',behavior:'instant'})
      }))
    }
  }
}

function resetLog(failed=false){
  archiveListDirty=false
  ctx=null
  renderSummaryGoals(null,$('date').value,failed?'error':'loading')
  $('activity-details').classList.remove('has-log')
  $('ps-archive').hidden=true
  clearSummary($('ps-summary'),failed)
  for(const id of ['ps-agenda','ps-items'])$(id).replaceChildren()
}

// The first archive reply can move the native summary between pointerdown and
// pointerup. Let that one short gesture finish before painting the result.
let dailySummaryPress
window.addEventListener('pointerdown',event=>{
  if(current!=='training-trends'||event.button!==0||!event.isPrimary
    ||!event.target.closest?.('#daily-training-data > summary'))return
  dailySummaryPress?.finish()
  let done
  const promise=new Promise(resolve=>{done=resolve}),id=event.pointerId
  const listeners=new AbortController(),summary=event.target.closest('#daily-training-data > summary')
  const details=summary.parentElement,initialOpen=details.open,day=$('date').value
  const finish=release=>{
    if(listeners.signal.aborted)return
    listeners.abort();clearTimeout(fallback)
    if(dailySummaryPress?.id===id)dailySummaryPress=null
    // The dashboard itself can also reflow while the primary pointer is held.
    // Only recover a stationary release displaced off the original summary.
    // A native click that toggled it already, a cancelled gesture, or a new
    // date/page must not toggle the original control.
    const displaced=release?.type==='pointerup' && release.isPrimary && release.button===0
      && !summary.contains(release.target) && Math.hypot(release.clientX-event.clientX,release.clientY-event.clientY)<=5
    setTimeout(()=>{
      if(displaced && current==='training-trends' && $('date').value===day
        && details.isConnected && $('daily-training-data')===details && details.open===initialOpen)details.open=!initialOpen
      done()
    },0)
  }
  const opts={capture:true,passive:true,signal:listeners.signal}
  for(const name of ['pointerup','pointercancel'])window.addEventListener(name,e=>{if(e.pointerId===id)finish(e)},opts)
  window.addEventListener('pointermove',e=>{if(e.pointerId===id&&Math.hypot(e.clientX-event.clientX,e.clientY-event.clientY)>5)finish()},opts)
  for(const name of ['wheel','blur','pagehide','hashchange'])window.addEventListener(name,finish,opts)
  const fallback=setTimeout(finish,5000)
  dailySummaryPress={id,promise,finish}
},{capture:true,passive:true})

let pending
async function update(payload){
  if(!usesLog() || !payload?.date || payload.date!==$('date').value)return
  renderDailySummaryEnergy(payload,$('date').value,zagrebToday())
  const includeOlder=needsOlder()
  if(pending?.payload===payload && (!includeOlder||pending.includeOlder) && !request?.signal.aborted)return
  loadFocusPanel.dashboard(payload)
  request?.abort()
  weekRequest?.abort()
  const controller=request=new AbortController()
  const {signal}=controller
  linksDirty=false
  pending={payload,includeOlder}
  coverageStatus('pending',payload)
  if(ctx?.date!==payload.date){
    page=week=0
    resetLog()
  }
  const matches=()=>!signal.aborted && $('date').value===payload.date
  try{
    const [log,selected]=await Promise.all([
      readChartArchive(payload.date,{refresh:true,includeOlder}),
      getOverviewWeek(mondayOf(payload.date,0),signal,weekContext(payload)).catch(()=>null)
    ])
    if(dailySummaryPress && current==='training-trends')await dailySummaryPress.promise
    if(!matches())return
    if(log.date!==payload.date||!Array.isArray(log.activities)||!log.coverage)throw Error('Arhiva')
    const days=Object.keys(log.coverage).filter(d=>log.coverage[d]===true&&d<=log.date)
    const windows=Object.fromEntries([7,28,35,56,90,365].map(n=>{
      const start=shift(log.date,1-n)
      return [n,days.filter(d=>d>=start).length]
    }))
    loadFocusPanel.history(payload.date,log)
    rememberEconomyRest(log,payload.date)
    const selectedWeek=schedule(selected,log)
    const planKey=ctx?.payload===payload&&!ctx.includeOlder&&includeOlder
      ?$('ps-agenda').querySelector('details[open]')?.dataset.planKey:null
    ctx={...log,includeOlder,archiveRows:log.activities.concat(log.olderActivities||[]),payload,windows,selectedWeek,schedule:selectedWeek}
    renderSummary($('ps-summary'),ctx)
    renderSummaryGoals(ctx,payload.date,'ready')
    if(week||planKey)void openWeek(week,planKey)
    else agenda()
    // Keep source revalidation intact; the archive list is only needed in its own tool.
    archiveListDirty=true
    if(current==='activity-details')list()
    else if(!includeOlder)$('ps-archive').hidden=true
    enhance(ctx)
    window.dispatchEvent(new CustomEvent('training:timeline-archive',{detail:{day:payload.date,log}}))
    coverageStatus(null)
  }catch(error){
    if(!matches())return
    resetLog(true)
    loadFocusPanel.history(payload.date,null)
    window.dispatchEvent(new CustomEvent('training:timeline-archive',{detail:{day:payload.date,log:null}}))
    coverageStatus('failure',payload)
  }finally{
    if(request===controller){
      pending=null
      if(linksDirty)void refreshLinks()
    }
  }
}

function syncDate(){
  const date=$('date').value
  const today=zagrebToday()
  if(ctx?.date!==date)renderSummaryGoals(null,date,'loading')
  renderDailySummaryEnergy(dashboardSnapshot,date,today)
  $('ps-today').disabled=date===today
  $('ps-next').disabled=!date||date>=zagrebToday()
  $('ps-prev').disabled=!date||date<='1900-01-01'
}
function dateButtons(){
  const input=$('date')
  function choose(day){
    if(!day||input.value===day)return
    input.value=day
    input.dispatchEvent(new Event('change',{bubbles:true}))
  }
  input.insertAdjacentHTML('beforebegin',`<button type="button" class="ps-step" id="ps-prev" aria-label="Prethodni dan">${icon('left')}</button>`)
  input.insertAdjacentHTML('afterend',`<button type="button" class="ps-step" id="ps-next" aria-label="Sljedeći dan">${icon('right')}</button>
    <button type="button" class="ps-step" id="ps-today">Danas</button>`)
  $('ps-prev').onclick=()=>choose(shift(input.value,-1))
  $('ps-next').onclick=()=>choose(shift(input.value,1))
  $('ps-today').onclick=()=>choose(zagrebToday())
  input.addEventListener('change',()=>{
    failedDay=null
    loadFocusPanel.selectDay(input.value)
    if(activeView==='performance'&&current==='training-status')statusPanel.open(input.value,null)
    if(activeView==='performance')nativePerformanceRanges.open(current,input.value)
    updateVo2()
    syncDate()
    // A cached dashboard can publish the selected date synchronously before
    // this listener runs. Do not abort the new selection's admitted request.
    const ownsDate=pending?.payload?.date===input.value && request && !request.signal.aborted
    if(!ownsDate)request?.abort()
    weekRequest?.abort()
    if(ctx?.date!==input.value){
      resetLog()
      page=week=0
      activeId=null
      coverageStatus('pending')
    }
  })
}
// The dashboard owns the request. A pending day is settled by its publication or error.
let vo2Mount, vo2Pending, failedDay
function updateVo2(payload=dashboardSnapshot){
  const day=$('date').value
  if(!day||!vo2Mount)return
  vo2Pending?.(null)
  vo2Pending=undefined
  let result
  if(payload?.date===day){
    const value=payload.normalized?.garminTraining?.vo2Max
    const source=payload.sources?.garminTraining
    result=!value&&(source?.ok===false||source?.partial) ? undefined : value??null
  }else if(day!==failedDay){
    result=new Promise(resolve=>{vo2Pending=resolve})
  }
  vo2Mount.then(controller=>{
    if(controller)controller.update(day,result===undefined?Promise.reject():Promise.resolve(result),()=>$('refresh').click())
  })
}
function openVo2(){
  if(!vo2Mount){
    const root=$('vo2-max-root')
    vo2Mount=import('../vo2/dashboard').then(module=>module.mountVo2(root)).catch(()=>{
      vo2Mount=undefined
      const retry=document.createElement('button')
      retry.textContent='Ponovno učitaj VO₂ Max'
      retry.onclick=()=>{root.replaceChildren();openVo2()}
      root.replaceChildren(retry)
    })
  }
  updateVo2()
}
window.addEventListener('dashboard:day-error',e=>{
  failedDay=e.detail
  if(failedDay!==$('date').value)return
  updateVo2(null)
  if(activeView==='performance'&&current==='training-load'&&ctx?.date!==failedDay){
    renderSummaryGoals(null,failedDay,'error')
    clearWeekIndicators($('ps-summary'),true)
  }
})
window.addEventListener('pagehide',e=>{
  if(e.persisted)return
  vo2Pending?.(null)
  vo2Mount?.then(controller=>controller?.destroy())
  vo2Mount=undefined
})

// Direct nutrition entry defers this module until the first dashboard visit.
// Consume the current route once if navigation completed while we were loading.
export function syncTrainingNavigation(){
  if(activeView===undefined)navigate({detail:{view:document.querySelector('main.shell').dataset.activeView,hash:location.hash}})
}
window.addEventListener('dashboard:navigation',navigate,true)
// A local correction may affect only an older observation. The header value
// and the selected date can stay identical while the open chart changes.
onRemoteNutritionChange(key=>{
  if(activeView!=='performance'||document.hidden||key!=='source:'+$('date').value)return
  if(current==='training-status')statusPanel.refresh()
  if(current==='endurance-score'||current==='running-tolerance')nativePerformanceRanges.refresh()
})
window.addEventListener('analytics:dashboard',e=>{failedDay=null;statusPanel.publish(e.detail);updateVo2(e.detail);update(e.detail)})
window.addEventListener('dashboard:scroll-activity',()=>{
  if(current!=='activity-details'&&activeView==='performance')nav.querySelector('[href="#activity-details"]')?.click()
})
document.addEventListener('analytics:activity-selected',e=>{
  activeId=String(e.detail.id)
  if(ctx&&current==='activity-details')list(true)
})
document.addEventListener('analytics:activity-select',()=>{
  if(initialized&&matchMedia('(max-width:860px)').matches&&$('activity-details').classList.contains('has-log')&&
      !$('activity-details').classList.contains('ps-chosen'))$('ps-toggle').click()
})

document.addEventListener('click',e=>{
  if(activeView!=='performance'||!(e.target instanceof Element))return
  const el=e.target.closest('button,a')
  if(!el || (el.tagName==='A' && nativeLinkGesture(e)))return
  const d=el.dataset
  // Use the canonical anchor so date and selected-run handoff stay identical.
  if(el.tagName==='A' && el.closest('#ps-tools')){
    const original=nav.querySelector(`[href="${el.hash}"]`)
    if(original){
      e.preventDefault()
      $('ps-tools').close()
      original.click()
      return
    }
  }
  if(el.closest('#ps-related')&&el.hash==='#running-comparison'&&activeId){
    const runs=(ctx?.activities||[]).filter(a=>a.isRun&&!a.isSauna)
      .sort((a,b)=>b.date.localeCompare(a.date)||String(b.id).localeCompare(String(a.id)))
    const index=runs.findIndex(a=>String(a.id)===String(activeId))
    const target=$('running-comparison')
    target.dataset.referenceRun=String(activeId)
    target.dataset.referenceOffset=String(Math.floor(Math.max(0,index)/50)*50)
  }
  if(el.closest('#ps-summary')&&el.hash==='#performance-plan'&&ctx){
    parts.get('performance-plan')('week')
    void openWeek(0,d.planKey)
  }
  if(d.psWeek&&ctx)void openWeek(Number(d.psWeek)===0?0:week+Number(d.psWeek))
  if(d.psPage&&ctx){
    page+=Number(d.psPage)
    list()
    $('ps-archive').scrollIntoView({block:'nearest'})
    $('ps-items').querySelector(`[data-ps-page="${d.psPage}"]:not(:disabled)`)?.focus({preventScroll:true})
  }
  if(d.psActivity&&ctx){
    const detail=ctx.archiveRows.find(a=>String(a.id)===d.psActivity)
    if(detail)queueMicrotask(()=>document.dispatchEvent(new CustomEvent('analytics:activity-select',{detail})))
  }
},true)
