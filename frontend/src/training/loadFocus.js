import {observedChartRows} from './observedChartRows.js'
import {plot,initPlots,choosePlotIndex} from './plots.js'
import {analytics} from '../lib/analyticsApi'
import {zagrebToday} from '../lib/api'
import {esc,num} from './ui.js'
import {daysThrough,focusBands,exerciseDays,trainingDays,validDay,confirmedFocusCue,GARMIN_RATIO_RANGE,classifyGarminRatio,HISTORY_PERIODS} from './loadFocusModel.js'
import {addChronicBands} from './acuteChronicBand.js'
import {createChartDayActivities} from './chartDayActivities.js'
import {createChartDateSteps} from './chartDateSteps.js'
import './loadFocus.css'

const longDate=new Intl.DateTimeFormat('hr-HR',{day:'numeric', month:'long',year:'numeric',timeZone:'UTC'})
const shortDate=new Intl.DateTimeFormat('hr-HR',{day:'numeric', month:'short',timeZone:'UTC'})
const stamp=date=>new Date(date+'T00:00:00Z')
const dateText=date=>longDate.format(stamp(date))
const focusLabels={AEROBIC_HIGH_SHORTAGE:'Nedostaje visoki aerobni load',AEROBIC_LOW_SHORTAGE:'Nedostaje niski aerobni load',
  ANAEROBIC_SHORTAGE:'Nedostaje anaerobni load',BALANCED:'Raspodjela je uravnotežena'}
const FOCUS_EXPLANATIONS={
  aerobicLow:{what:'Garmin bilježi manje niskog aerobnog opterećenja od cilja.',example:'Lagano trčanje ili lagana vožnja bicikla tempom pri kojem možeš razgovarati primjeri su rada u toj kategoriji.'},
  aerobicHigh:{what:'Garmin bilježi manje visokog aerobnog opterećenja od cilja.',example:'Tempo trčanje ili dulja brža vožnja bicikla mogu pridonijeti toj kategoriji.'},
  anaerobic:{what:'Garmin bilježi manje anaerobnog opterećenja od cilja.',example:'Kratki, brzi intervali s oporavkom primjer su rada u toj kategoriji.'},
  balanced:{what:'Garmin trenutačnu raspodjelu opterećenja označava kao uravnoteženu.'}
}
const statusLabels={below:'Ispod cilja',within:'U ciljnom rasponu',above:'Iznad cilja',unknown:'Nije moguće usporediti'}
const unknown='—'
const color={exercise:'#81dfc8',acute:'#d1f4ff',estimate:'#66d888',ratio:'#c9b3ff'}
const bandStates={above:'Iznad optimalnog raspona',within:'Unutar optimalnog raspona',below:'Ispod optimalnog raspona'}
const chronicNumber=new Intl.NumberFormat('hr-HR',{maximumFractionDigits:2})
const ratioStates={above:'Iznad Garminova raspona',within:'Unutar Garminova raspona',below:'Ispod Garminova raspona'}
const ratioBoundFormat=new Intl.NumberFormat('hr-HR',{minimumFractionDigits:1,maximumFractionDigits:1})
let host, compactHost, day, view='focus', archive, status, focus, source, chosen
let archiveState='pending',focusState='pending'
const periods={exercise:7,training:7}
// Keep only deliberate selections across a refresh of the same view. A tab, period
// or dashboard-date change must not leave the previous chart's activity list open.
let explicitDates=Object.create(null)
const dayPickers=new Map()
const stepSlot=key=>'<div data-lf-date-steps="'+key+'"></div>'
const pickerSlot=key=>'<div data-lf-day-slot="'+key+'"></div>'
function disposePickers(){
  for(const picker of dayPickers.values())picker.destroy()
  dayPickers.clear()
}
function bindDayPicker(panel,key,valid){
  const node=panel.querySelector('[data-lf-day-slot="'+key+'"]')
  const picker=createChartDayActivities(node,{mode:'load'})
  dayPickers.set(key,picker)
  const select=date=>{
    if(!validDay(date)||!valid(date)){delete explicitDates[key];picker.reset();return}
    explicitDates[key]=date
    picker.select({anchor:day,day:date,measured:true})
  }
  if(explicitDates[key])select(explicitDates[key])
  return select
}
function bindDateSteps(panel,key,rows,initial,detail,update) {
  const section=panel.querySelector('[data-lf-date-steps="'+key+'"]')
  const plotEl=panel.querySelector('[data-plot="lf-'+key+'-chart"]')
  const label={exercise:'Datum dnevnog zbroja',acute:'Datum akutnog opterećenja',ratio:'Datum omjera opterećenja'}[key]
  let current=initial
  const readout=()=> {
    const row=rows[current]
    steps.set({day:row?.date,detail:row?detail(row):undefined,previous:current>0,next:current<rows.length-1,active:!!row})
  }
  const jump=index=>{
    if(!Number.isInteger(index)||index<0||index>=rows.length)return
    if(!choosePlotIndex(plotEl,index))commit(index)
  }
  const steps=createChartDateSteps(section,{label,onStep:direction=>jump(current+direction)})
  // The committed index is shared by arrows, plot keyboard/touch, and the Exercise
  // date dropdown. A date without a measurement still updates the readout.
  const commit=index=>{
    if(!Number.isInteger(index)||!rows[index])return
    current=index
    readout()
    update(rows[index])
  }
  plotEl?.addEventListener('plot:select',event=>commit(event.detail))
  readout()
  return jump
}
let ratioData, ratioRequest, ratioTimer, ratioNeedsRefresh=true, chosenAcute, chosenRatio
const ratioVisible=()=>!document.hidden&&view==='training'&&validDay(day)&&host?.isConnected&&!host.closest('[hidden]')
const ratioMessages={
  disabled:'Dohvat povijesti je isključen.',
  offline:'Dohvat omjera trenutno nije dostupan.',
  contract_missing:'Trenutačna veza s Garminom ne podržava dohvat povijesti omjera.',
  archive_error:'Privatnu arhivu omjera trenutačno nije moguće pročitati ili spremiti.',
  rate_limited:'Garmin je privremeno ograničio dohvat. Možeš pokušati kasnije.',
  backoff:'Garmin ne odgovara. Pokušaj kasnije.',
  unverified:'Nema očitanja za odabrane dane.',
  running:'Provjeravam Garminova očitanja u pozadini.'
}
function stopRatioPolling(){
  clearTimeout(ratioTimer);ratioTimer=undefined
  ratioRequest?.abort();ratioRequest=undefined
  ratioNeedsRefresh=true
}
const offlineRatio=prior=>({date:day,observations:prior?.date===day?prior.observations:[],
  state:'offline',canStart:false,daily:prior?.date===day?prior.daily:false,
  chronicObservations:prior?.date===day?prior.chronicObservations:[]})
function checkRatioVisibility(){
  if(!ratioVisible()){stopRatioPolling();return}
  if(!navigator.onLine){
    stopRatioPolling()
    if(ratioData?.state!=='offline'){ratioData=offlineRatio(ratioData);paint()}
    return
  }
  if((!ratioData||ratioNeedsRefresh)&&!ratioRequest)void readRatios(false)
  else if(ratioData?.state==='running'&&!ratioTimer&&!ratioRequest) scheduleRatio()
}
document.addEventListener('visibilitychange',checkRatioVisibility)
window.addEventListener('offline',checkRatioVisibility)
window.addEventListener('online',checkRatioVisibility)
window.addEventListener('focus',checkRatioVisibility)
function scheduleRatio(delay=4500,dailyOnly=false){
  const requested=day
  if(ratioVisible()&&navigator.onLine)ratioTimer=setTimeout(()=>{
    ratioTimer=undefined
    if(requested===day&&(!dailyOnly||requested===zagrebToday()))void readRatios(false)
  },delay)
}
async function readRatios(start){
  if(!ratioVisible()||!navigator.onLine||ratioRequest)return
  const requested=day,controller=ratioRequest=new AbortController(),prior=ratioData
  ratioNeedsRefresh=false
  clearTimeout(ratioTimer);ratioTimer=undefined
  let poll=false
  try{
    const reply=await analytics('/garmin-load-ratio-history?day='+encodeURIComponent(day),controller.signal,start?{}:undefined)
    if(controller.signal.aborted||requested!==day)return
    if(reply?.date!==day||!Array.isArray(reply.observations))throw Error('Invalid ratio archive')
    // A transient archive error is not proof that confirmed dated readings
    // have disappeared. Keep only the previous same-day projection and
    // expose the error status; a successful empty reply still replaces it.
    ratioData=reply.state==='archive_error'?{...reply,
      observations:prior?.date===requested?prior.observations:[],
      chronicObservations:prior?.date===requested?prior.chronicObservations:[],
      daily:prior?.date===requested?prior.daily:reply.daily
    }:reply
    poll=reply.state==='running'
  }catch{
    if(controller.signal.aborted||requested!==day)return
    ratioData=offlineRatio(prior)
  }finally{
    if(ratioRequest===controller)ratioRequest=undefined
  }
  if(controller.signal.aborted||requested!==day)return
  if(start||prior?.state!==ratioData?.state||prior?.canStart!==ratioData?.canStart
    ||JSON.stringify(prior?.chronicObservations)!==JSON.stringify(ratioData?.chronicObservations)
    ||JSON.stringify(prior?.observations)!==JSON.stringify(ratioData?.observations))paint()
  if(poll)scheduleRatio()
  else if(ratioData?.state==='archive_error'||ratioData?.state==='offline')scheduleRatio(60_000)
  else if(ratioData?.daily&&day===zagrebToday())scheduleRatio(60_000,true)
}

function explainFocus(cue){
  if(!cue)return ''
  const {what,example}=FOCUS_EXPLANATIONS[cue]
  return '<aside class="lf-focus-explanation" data-lf-explanation="'+cue+'"><p class="lf-focus-explanation-source">Objašnjenje aplikacije OTKOR</p>'
    +'<p><strong>Što to znači</strong> '+what+'</p>'
    +(example?'<p><strong>Što može pomoći</strong> '+example+' Ako slijediš plan, pogledaj što je već predviđeno umjesto da dodaješ još jedan trening.</p>':'')
    +'</aside>'
}

const compactFeedback={
  aerobicLow:focusLabels.AEROBIC_LOW_SHORTAGE,aerobicHigh:focusLabels.AEROBIC_HIGH_SHORTAGE,
  anaerobic:focusLabels.ANAEROBIC_SHORTAGE,balanced:focusLabels.BALANCED
}
function tintShortageBadge(badge,cue){
  if(cue==='aerobicLow'||cue==='aerobicHigh'||cue==='anaerobic')badge.dataset.lfTone=cue
  else delete badge.dataset.lfTone
}
function paintSummary(){
  if(!compactHost||!validDay(day))return
  const data=focusBands(focus,day)
  const cue=confirmedFocusCue(data,day,source)
  const badge=compactHost.querySelector('#load-focus-summary-feedback')
  badge.textContent=compactFeedback[cue]??''
  tintShortageBadge(badge,cue)
  badge.hidden=!badge.textContent
  const dateNote=data.date
    ?'Garminov 4-tjedni zbroj · zapis od '+dateText(data.date)
      +(data.date!==day||source?.freshness==='stale'?' · spremljeni zapis':'')
    :focusState==='pending'?'Učitavam Garminov zapis.':'Nema Garminova zapisa za odabrani datum.'
  compactHost.querySelector('[data-lf-summary-note]').textContent=dateNote
  compactHost.querySelector('[data-lf-summary-bands]').innerHTML=data.bands.map(b=>
    '<div data-lf-summary-bucket="'+b.key+'"><dt>'+b.label+'</dt>'
    +'<dd class="lf-summary-value">'+(b.load==null?'—':num(b.load,1))+'</dd>'
    +'<dd class="lf-summary-range">'+(b.target?'Cilj: '+num(b.target.min,1)+'–'+num(b.target.max,1):'Cilj nedostupan')+'</dd></div>'
  ).join('')
}

function drawFocus(panel){
  const data=focusBands(focus,day)
  const code=typeof data.feedback==='string'?data.feedback.toUpperCase():''
  const feedback=focusLabels[code]||(code?code.replaceAll('_',' '):'Garmin · 4 tjedna')
  const badge=host.querySelector('#garmin-load-focus-feedback')
  const cue=confirmedFocusCue(data,day,source)
  badge.textContent=data.date?feedback:focusState==='pending'?'Garmin · učitavam':'Garmin · nedostupno'
  tintShortageBadge(badge,cue)
  const note=data.date?('Garminov 4-tjedni zbroj · zapis od '+dateText(data.date)
    +(data.date!==day?' (zadnji dostupan za odabrani dan)':'')+(source?.freshness==='stale'?' · spremljeni odgovor':''))
    :focusState==='pending'?'Učitavam Garminov zapis za odabrani datum.':'Za odabrani dan nema pouzdano datiranog Garminova zapisa o raspodjeli.'
  panel.innerHTML='<p class="lf-note">'+esc(note)+'</p>'+explainFocus(cue)
    +'<div id="garmin-load-focus-bands" class="load-focus-bands">'+data.bands.map(b=>{
    const {load,target,label,status}=b
    const scale=Math.max(load??0,target?.max??0,1)*1.12
    const pct=v=>(v/scale*100).toFixed(2)
    const points=load==null?'Nema podatka':num(load,1)+' bodova'
    const range=target?'Cilj: '+num(target.min,1)+'–'+num(target.max,1)+' bodova':'Ciljni raspon nije dostupan'
    return '<div class="load-focus-band" data-key="'+b.key+'" data-state="'+status+'">'
      +'<div class="load-focus-band-head"><b>'+label+'</b><strong>'+points+'</strong></div>'
      +(load!=null||target?'<div class="load-focus-track" aria-hidden="true">'
        +(target?'<i class="load-focus-target" style="left:'+pct(target.min)+'%;width:'+pct(target.max-target.min)+'%"></i>':'')
        +(load==null?'':'<b class="load-focus-marker" style="left:'+pct(load)+'%"></b>')+'</div>':'')
      +'<div class="load-focus-band-foot"><span>'+range+'</span><em>'+statusLabels[status]+'</em></div></div>'
  }).join('')+'</div><p class="lf-note">Točka je broj Garminovih bodova, crtica je Garminov ciljni raspon. Bodovi nisu minute u zonama pulsa.</p>'
  // The three bands are four-week totals, not three daily time series. Use the
  // source snapshot's actual date rather than assigning a workout to a band.
  if(data.date && data.bands.some(b=>b.load!=null)){
    panel.insertAdjacentHTML('beforeend','<button type="button" class="btn lf-focus-day" data-lf-focus-day>Aktivnosti na datum zapisa: '
      +esc(dateText(data.date))+'</button><p class="lf-note">Prikazujemo aktivnosti s opterećenjem na taj dan, ne doprinos pojedinoj četverotjednoj kategoriji.</p>'+pickerSlot('focus'))
    const select=bindDayPicker(panel,'focus',date=>date===data.date)
    panel.querySelector('[data-lf-focus-day]').onclick=()=>select(data.date)
  }else delete explicitDates.focus

}

function renderPlot(id,rows,series,kind,options={}){
  return plot({id,labels:rows.map(r=>dateText(r.date)),axisLabels:rows.map(r=>shortDate.format(stamp(r.date))),
    series,kind,digits:id==='lf-ratio-chart'?2:1,height:195,min:0,tapSelection:true,avoidAxisLabelOverlap:true,notifySelection:id==='lf-exercise-chart',...options})
}
function legend(label,tone){
  return '<p class="lf-legend"><i aria-hidden="true" style="background:'+tone+'"></i>'+label+'</p>'
}
function periodControl(count){
  return '<div class="lf-periods" role="group" aria-label="Razdoblje grafa">'+HISTORY_PERIODS.map(n=>
    '<button type="button" class="btn" data-lf-period="'+n+'" aria-pressed="'+(count===n)+'">'+n+' dana</button>').join('')+'</div>'
}

function drawExercise(panel){
  const count=periods.exercise
  const rows=exerciseDays(day,archive,count)
  const selectedAt=rows.findIndex(r=>r.date===chosen)
  const complete=rows.filter(r=>r.total!=null).length
  panel.innerHTML='<h4>Dnevni zbrojevi</h4>'+periodControl(count)
    +'<p class="lf-note">Zbroj Garminovih bodova po aktivnosti u odabranih '+count+' dana (bez saune), ne ponderirani Acute Load.</p>'
    +'<p class="lf-covered" role="status">'+(archiveState==='pending'?'Učitavam arhivu aktivnosti…':archiveState==='failure'?'Arhiva aktivnosti nije dostupna.':'Potvrđeni zbrojevi: '+complete+' od '+rows.length+' dana.')+'</p>'
    +legend('Dnevni zbroj · bodovi',color.exercise)
    +renderPlot('lf-exercise-chart',rows,[{name:'Dnevni zbroj',color:color.exercise,values:rows.map(r=>r.total)}],'bar',
      {selectedIndex:selectedAt>=0?selectedAt:rows.length-1,retainSelection:true})
    +stepSlot('exercise')+'<label class="lf-day-picker">Aktivnosti za odabrani dan <select aria-label="Datum aktivnosti">'
    +rows.slice().reverse().map(r=>'<option value="'+r.date+'">'+dateText(r.date)+'</option>').join('')
    +'</select></label>'+pickerSlot('exercise')+'<div class="lf-activities"></div>'
  const picker=panel.querySelector('select'),list=panel.querySelector('.lf-activities')
  picker.disabled=!rows.length
  picker.value=rows.some(r=>r.date===chosen)?chosen:(rows.at(-1)?.date||'')
  const eligible=date=>rows.some(r=>r.date===date&&r.total!=null)
  const select=bindDayPicker(panel,'exercise',eligible)
  function reveal(explicit=false){
    chosen=picker.value
    if(explicit)select(chosen)
    const r=rows.find(row=>row.date===chosen)
    if(!r)return
    list.innerHTML='<p class="lf-note">'+(r.total==null
      ?r.reason==='coverage'?'Zbroj nije potvrđen: arhiva za taj dan nije potpuna.':'Zbroj nije potvrđen: nedostaju bodovi ili se neki zapisi ne podudaraju.'
      :'Zbroj: '+num(r.total,1)+' bodova.')+'</p>'
      +(r.activities.length?'<details'+(explicitDates.exercise===r.date?'':' open')+'><summary>Pregled bodova po aktivnosti</summary><ul>'+r.activities.map(a=>'<li><span>'+esc(a.title)+'</span><b>'+ (a.points==null?'Nema podatka':num(a.points,1)+' bodova')+'</b></li>').join('')+'</ul></details>'
        :'<p class="lf-note">'+(r.total===0?'Nema zabilježenih treninga.':'Nema dostupnih aktivnosti.')+'</p>')
  }
  const jump=bindDateSteps(panel,'exercise',rows,selectedAt>=0?selectedAt:rows.length-1,
    row=>row.total==null?'Zbroj nije potvrđen':num(row.total,1)+' bodova',
    row=>{picker.value=row.date;reveal(true)})
  picker.onchange=()=>jump(rows.findIndex(row=>row.date===picker.value))
  reveal()
}
function rangeState(row){
  return row?.band?'ready':archiveState==='pending'?'pending':'unavailable'
}

function rangeDetails(row){
  const state=rangeState(row)
  const coverageReason=archiveState==='failure'?'Arhiva mjerenja nije dostupna.'
    :'Nema potvrđenog Garmin Chronic Loada za ovaj datum.'
  const summary=state==='ready'
    ?'<strong>'+chronicNumber.format(row.band.min)+' – '+chronicNumber.format(row.band.max)+' bodova</strong>'
      +(row.bandState
        ?'<span class="lf-band-position">'+bandStates[row.bandState]+'</span>'
        :'<span class="lf-band-position">Nedovoljno podataka · nema Garmin Acute očitanja</span>')
    :'<span>'+ (state==='pending'?'Učitavam arhivu mjerenja.':'Optimalni raspon za Acute Load nije dostupan. '+coverageReason)+'</span>'
  return '<span class="lf-estimate-day">'+(row?dateText(row.date):'')+'</span>'+summary
}

function rangeSection(row,covered,total){
  const coverage='<p class="lf-note lf-band-coverage">Potvrđeni Garmin Chronic Load: '+covered+' od '+total+' dana.</p>'
  return '<div class="lf-estimate" data-range-state="'+rangeState(row)+'">'
    +'<p class="lf-legend lf-band-legend"><i aria-hidden="true"></i><strong>Optimalni raspon · OTKOR</strong></p>'
    +'<p class="lf-estimate-source">Procjena prema Garmin Chronic Loadu (×0,8 i ×1,5), nije izvorni Garminov raspon.</p>'
    +'<p class="lf-estimate-summary" aria-live="polite">'+rangeDetails(row)+'</p>'+coverage+'</div>'
}

function drawTraining(panel){
  const count=periods.training
  const source=trainingDays(day,archive,status,ratioData?.observations,count)
  const historical=addChronicBands(source,archive?.chronicObservations)
  const rows=ratioData?.chronicObservations?.length
    ?addChronicBands(source,ratioData.chronicObservations).map((row,i)=>row.band?row:historical[i])
    :historical
  const acute=rows.filter(r=>r.acute!=null).length,ratios=rows.filter(r=>r.ratio!=null)
  const covered=rows.filter(r=>r.band).length
  const acuteRows=observedChartRows(rows,['acute','chronicLoad'])
  const ratioRows=observedChartRows(rows,['ratio'])
  const selectedAt=acuteRows.findIndex(r=>r.date===chosenAcute)
  const selectedIndex=selectedAt<0?acuteRows.length-1:selectedAt
  const ratioAt=ratioRows.findIndex(r=>r.date===chosenRatio)
  const ratioIndex=ratioAt<0?ratioRows.length-1:ratioAt
  const estimate={name:'Optimalni raspon',color:color.estimate,opacity:.38,curved:true,
    format:n=>chronicNumber.format(n),
    values:acuteRows.map(r=>r.band?{...r.band,note:'Garmin Chronic Load: '+chronicNumber.format(r.chronicLoad)+' bodova. '+
      (r.bandState?bandStates[r.bandState]+' prema procjeni aplikacije OTKOR.':'Nema Garmin Acute očitanja za usporedbu.')}:null)}
  const ratioReference={name:'Garminov referentni raspon',color:color.estimate,opacity:.24,
    format:n=>ratioBoundFormat.format(n),values:ratioRows.map(r=>({...GARMIN_RATIO_RANGE,note:ratioStates[classifyGarminRatio(r.ratio)]??''}))}
  const ratioLabel=row=>ratioStates[classifyGarminRatio(row?.ratio)]??'Za odabrani dan nema očitanja'
  panel.innerHTML=periodControl(count)
    +'<div class="lf-training"><section class="lf-acute-panel"><h4>Akutno opterećenje · Acute Load</h4>'
    +legend('Garmin Acute Load ('+acute+'/'+rows.length+') · bodovi',color.acute)
    +rangeSection(acuteRows[selectedIndex],covered,rows.length)
    +renderPlot('lf-acute-chart',acuteRows,[{name:'Garmin Acute Load',color:color.acute,values:acuteRows.map(r=>r.acute)}],'line',
      {band:estimate,connectMissing:true,showDots:count<=90,showEmptyReference:true,selectedIndex,retainSelection:true,notifySelection:true})+stepSlot('acute')+pickerSlot('acute')+'</section>'
    +'<section><h4>Omjer opterećenja · Load Ratio</h4><p class="lf-note">'
    +(ratios.length===1?'Dostupno jedno očitanje, '+dateText(ratios[0].date).replace(/\.$/,'')+'.':ratios.length?'Dostupno: '+ratios.length+' od '+rows.length+' dana.':'Nema datiranog očitanja za ovo razdoblje.')
    +'</p>'
    +legend('Garmin Load Ratio · bez jedinice',color.ratio)
    +'<div class="lf-estimate lf-ratio-reference"><p class="lf-legend lf-band-legend"><i aria-hidden="true"></i>'
    +'<strong>Garminov referentni raspon · 0,8–1,5</strong></p>'
    +'<p class="lf-estimate-summary" data-lf-ratio-summary aria-live="polite">'+esc(ratioLabel(ratioRows[ratioIndex]))+'</p></div>'
    +renderPlot('lf-ratio-chart',ratioRows,[{name:'Garmin Load Ratio',color:color.ratio,values:ratioRows.map(r=>r.ratio)}],'line',
      {band:ratioReference,connectMissing:true,showDots:count<=90,showEmptyReference:true,
        notifySelection:true,retainSelection:true,selectedIndex:ratioIndex})+stepSlot('ratio')+pickerSlot('ratio')
    +'<div class="lf-ratio-history"><p class="lf-note" role="status">'+esc(ratioMessages[ratioData?.state]??'')+'</p>'
    +(ratioData?.canStart?'<button type="button" class="btn" data-ratio-refresh>Dohvati povijest omjera</button>':'')
    +(['backoff','rate_limited','offline'].includes(ratioData?.state)?'<button type="button" class="btn" data-ratio-poll>Provjeri dostupnost</button>':'')+'</div></section></div>'
  const selectAcute=bindDayPicker(panel,'acute',date=>acuteRows.some(r=>r.date===date&&r.acute!=null))
  const selectRatio=bindDayPicker(panel,'ratio',date=>ratioRows.some(r=>r.date===date&&r.ratio!=null))
  const ratioSummary=panel.querySelector('[data-lf-ratio-summary]')
  bindDateSteps(panel,'ratio',ratioRows,ratioIndex,
    row=>row.ratio==null?'Nema očitanja':Number(row.ratio).toLocaleString('hr-HR',{minimumFractionDigits:2,maximumFractionDigits:2}),
    row=>{
      chosenRatio=row.date
      selectRatio(row.date)
      ratioSummary.textContent=ratioLabel(row)
    })
  const estimatePanel=panel.querySelector('[data-range-state]')
  bindDateSteps(panel,'acute',acuteRows,selectedIndex,
    row=>row.acute==null?'Nema očitanja':num(row.acute,1)+' bodova',
    row=>{
      chosenAcute=row.date
      selectAcute(row.date)
      estimatePanel.dataset.rangeState=rangeState(row)
      estimatePanel.querySelector('.lf-estimate-summary').innerHTML=rangeDetails(row)
    })
  const button=panel.querySelector('[data-ratio-refresh]')
  if(button)button.onclick=()=>{button.disabled=true;void readRatios(true)}
  const poll=panel.querySelector('[data-ratio-poll]')
  if(poll)poll.onclick=()=>void readRatios(false)
}

function paint(){
  if(!host||!validDay(day))return
  const panel=host.querySelector('[data-lf-panel="'+view+'"]')
  const previous=document.activeElement
  const priorStep=previous?.closest('[data-lf-date-steps]')
  const stepIndex=priorStep?[...priorStep.querySelectorAll('.chart-date-step')].indexOf(previous):-1
  const restore=panel.contains(previous)?previous.getAttribute('data-plot')||
    (previous.tagName==='SELECT'?'select':null)||
    (previous.hasAttribute('data-lf-period')?'period:'+previous.dataset.lfPeriod:null):null
  disposePickers()
  if(view==='focus')drawFocus(panel)
  else if(view==='exercise')drawExercise(panel)
  else drawTraining(panel)
  host.dataset.day=day
  host.querySelector('.lf-date').textContent='Zaključno s datumom '+dateText(day)
  initPlots(panel)
  if(restore)panel.querySelector(restore==='select'?'select':restore.startsWith('period:')
    ?'[data-lf-period="'+restore.slice(7)+'"]':'[data-plot="'+restore+'"]')?.focus({preventScroll:true})
  if(stepIndex>=0&&priorStep)panel.querySelector('[data-lf-date-steps="'+priorStep.dataset.lfDateSteps+'"]')
    ?.querySelectorAll('.chart-date-step')[stepIndex]?.focus({preventScroll:true})
}
function choose(next,focusTab){
  if(view!==next)explicitDates=Object.create(null)
  view=next
  for(const tab of host.querySelectorAll('[data-lf-tab]')){
    const active=tab.dataset.lfTab===view
    tab.setAttribute('aria-selected',String(active));tab.tabIndex=active?0:-1
    if(active&&focusTab)tab.focus()
  }
  for(const panel of host.querySelectorAll('[data-lf-panel]'))panel.hidden=panel.dataset.lfPanel!==view
  host.querySelector('#garmin-load-focus-feedback').hidden=view!=='focus'
  paint()
  checkRatioVisibility()
}
function mount(next,summary){
  if(host===next&&compactHost===summary)return
  disposePickers();explicitDates=Object.create(null)
  host=next;compactHost=summary
  paintSummary()
  if(!host)return
  host.addEventListener('click',event=>{
    const button=event.target.closest('[data-lf-period]')
    if(!button||!Object.hasOwn(periods,view)||!button.closest('[data-lf-panel="'+view+'"]'))return
    const n=Number(button.dataset.lfPeriod)
    if(!HISTORY_PERIODS.includes(n)||periods[view]===n)return
    explicitDates=Object.create(null)
    periods[view]=n
    paint()
  })
  const bar=host.querySelector('[role=tablist]'),tabs=[...bar.querySelectorAll('[data-lf-tab]')]
  bar.addEventListener('click',event=>{
    const tab=event.target.closest('[data-lf-tab]')
    if(tab)choose(tab.dataset.lfTab,false)
  })
  bar.addEventListener('keydown',event=>{
    const i=tabs.indexOf(event.target)
    if(i<0)return
    const n=tabs.length
    const idx=({ArrowLeft:(i+n-1)%n,ArrowRight:(i+1)%n,Home:0,End:n-1})[event.key]
    if(idx!=null){event.preventDefault();choose(tabs[idx].dataset.lfTab,true)}
  })
  choose(view,false)
}
function selectDay(next){
  if(!validDay(next)||next===day)return
  stopRatioPolling();ratioData=null
  explicitDates=Object.create(null)
  day=next;archive=null;status=null;focus=null;source=null;chosen=null;chosenAcute=null;chosenRatio=null
  archiveState='pending';focusState='pending';paint();paintSummary()
  checkRatioVisibility()
}
function dashboard(payload){
  selectDay(payload.date)
  if(payload.date!==day)return
  const current=payload.normalized?.garminTraining
  status=current?.trainingStatus??null
  focus=current?.loadFocus??null
  source=payload.sources?.garminTraining
  focusState='ready'
  paint()
  paintSummary()
}
function history(date,value){
  if(date!==day)return
  archive=value
  archiveState=value?'ready':'failure'
  paint()
}
function openFragment(id){
  const suffix=/^lf-(?:tab|panel)-(focus|exercise|training)$/.exec(id)?.[1]
  const to=id==='garmin-load-focus-feedback'||id==='garmin-load-focus-bands'?'focus':suffix
  if(host&&to&&to!==view)choose(to,false)
}
export const loadFocusPanel={mount,selectDay,dashboard,history,checkRatioVisibility,openFragment}
