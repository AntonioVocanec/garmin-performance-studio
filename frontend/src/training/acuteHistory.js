import {plot,initPlots} from './plots.js'
import {addChronicBands} from './acuteChronicBand.js'
import {HISTORY_PERIODS,validDay,trainingDays} from './loadFocusModel.js'

const models=new WeakMap()
const short=new Intl.DateTimeFormat('hr-HR',{day:'numeric',month:'short',timeZone:'UTC'})
const long=new Intl.DateTimeFormat('hr-HR',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'})
const score=new Intl.NumberFormat('hr-HR',{maximumFractionDigits:2})
const stamp=d=>new Date(d+'T00:00:00Z')
const position={below:'Ispod procijenjenog raspona',within:'Unutar procijenjenog raspona',above:'Iznad procijenjenog raspona'}
const el=(tag,text,className)=>Object.assign(document.createElement(tag),{textContent:text,className})
function paint(host,m) {
  const prior=document.activeElement?.dataset?.chronicDays
  const picker=el('div','','timeline-window-switch')
  picker.setAttribute('role','group');picker.setAttribute('aria-label','Razdoblje akutnog opterećenja')
  for(const n of HISTORY_PERIODS){
    const button=el('button',String(n)+' dana','')
    button.type='button';button.dataset.chronicDays=String(n)
    button.setAttribute('aria-pressed',String(m.period===n))
    button.onclick=()=>{m.period=n;paint(host,m);host.querySelector('[data-chronic-days="'+n+'"]')?.focus()}
    picker.append(button)
  }
  const rows=addChronicBands(trainingDays(m.day,m.log,m.status,[],m.period),m.log?.chronicObservations)
  const count=rows.filter(r=>r.band).length, acute=rows.filter(r=>r.acute!=null).length
  const header=el('h4','Training Load · Acute Load','chronic-history-heading')
  const label=el('p','Optimalni raspon · Studio. Procjena iz potvrđenog Garmin Chronic Loada (0,8–1,5×), nije Garminov izvorni raspon.','note')
  const context=el('p',String(count)+'/'+m.period+' dana s potvrđenim Chronic Loadom · '+acute+'/'+m.period+' s potvrđenim Acute Loadom.','note')
  context.setAttribute('role','status')
  const chart=el('div','','chronic-history-chart')
  chart.innerHTML=plot({id:'acute-history-band',labels:rows.map(r=>long.format(stamp(r.date))),
    axisLabels:rows.map(r=>short.format(stamp(r.date))),unit:'bod.',height:172,
    series:[{name:'Garmin Acute Load',color:'#d1f4ff',values:rows.map(r=>r.acute)}],
    band:{name:'Optimalni raspon',color:'#66d888',opacity:.38,curved:true,format:v=>score.format(v),
      values:rows.map(r=>r.band?{...r.band,note:r.bandState?position[r.bandState]:'Nema potvrđenog Acute Loada za usporedbu.'}:null)},
    showEmptyReference:true,avoidAxisLabelOverlap:true})
  const archive=m.log?.chronicSnapshot
  const snapshot=archive?.state==='historical_snapshot'&&validDay(archive.startDate)&&validDay(archive.endDate)?
    el('p','Povijesna snimka: '+long.format(stamp(archive.startDate))+' do '+long.format(stamp(archive.endDate))+'. Ne osvježava se automatski.','note'):null
  host.replaceChildren(header,picker,chart,label,context,...(snapshot?[snapshot]:[]))
  initPlots(host)
  if(prior)host.querySelector('[data-chronic-days="'+prior+'"]')?.focus({preventScroll:true})
}
export function renderChronicHistory(host,day,log,status=null){
  if(!host||!validDay(day))return
  const m=models.get(host)||{period:7}
  Object.assign(m,{day,log:log?.date===day?log:null,status:status?.date===day?status:null})
  models.set(host,m);paint(host,m)
}
