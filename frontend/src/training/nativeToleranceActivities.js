import {civil} from './nativePerformanceModel.js'

const hr = new Intl.DateTimeFormat('hr-HR',{day:'numeric', month:'long', year:'numeric', timeZone:'UTC'})
const km = new Intl.NumberFormat('hr-HR',{maximumFractionDigits:2})
const dateLabel = day => hr.format(new Date(day+'T00:00:00Z'))
const idFor = value => (typeof value==='number' && Number.isSafeInteger(value) || typeof value==='string')
  && /^[1-9]\d{0,19}$/.test(String(value)) ? String(value) : null

export function selectToleranceRuns(log,anchor,day,kind){
  if(!civil(anchor)||!civil(day)||day>anchor||log?.ok!==true||log.date!==anchor||!Array.isArray(log.activities)){
    return {runs:[],confirmed:false,blocked:false}
  }
  const matches=new Map(), conflict=new Set()
  let blocked=false
  for(const item of log.activities){
    if(!item||typeof item!=='object')continue
    const type=kind(item)
    const id=idFor(item.id)
    if(!id){
      if(item.date===day&&type==='run')blocked=true
      continue
    }
    const previous=matches.get(id)
    if(previous&&(item.date!==previous.date||type!==kind(previous)||
        item.startedAt&&previous.startedAt&&item.startedAt!==previous.startedAt)){
      conflict.add(id)
      if(item.date===day&&type==='run'||previous.date===day&&kind(previous)==='run')blocked=true
    }
    matches.set(id,previous??item)
  }
  const runs=[...matches].filter(([id,item])=>!conflict.has(id)&&item.date===day&&kind(item)==='run')
    .map(([id,item])=>({...item,id}))
  return {runs,confirmed:log.coverage?.[day]===true&&!blocked,blocked}
}

export function createToleranceRunChooser(host,{read,kind,start,open,peek}){
  let picked=null, anchor=null, pending=null, payload=null, state='idle'
  const label=document.createElement('p'),status=document.createElement('p')
  label.className='native-tolerance-selected';status.className='native-tolerance-run-note'
  status.setAttribute('role','status');status.setAttribute('aria-atomic','true');host.append(label,status)
  function render(){
    host.hidden=!picked
    while(host.children.length>2)host.lastElementChild.remove()
    if(!picked){label.textContent='';status.textContent='';return}
    label.textContent='Trčanja · '+dateLabel(picked)
    if(state==='loading'){status.textContent='Tražim zabilježena trčanja u lokalnoj arhivi.';return}
    if(state==='error'){status.textContent='Lokalna arhiva trčanja nije dostupna.';
      if(peek){const retry=document.createElement('button');retry.type='button';retry.className='native-tolerance-run-action';
        retry.textContent='Pokušaj ponovno';retry.onclick=()=>pick(picked,anchor);host.append(retry)}
      return}
    const {runs,confirmed,blocked}=selectToleranceRuns(payload,anchor,picked,kind)
    if(!runs.length){
      status.textContent=blocked?'Arhiva ima zapis, ali poveznica za taj dan nije potvrđena.':
        confirmed?'Nema zabilježenih trčanja taj dan.':'Nema potvrđenog zapisa o trčanju za taj dan.'
      return
    }
    status.textContent=runs.length===1
      ? (confirmed?'':'Prikazujem potvrđeni zapis iz nepotpune arhive.')
      : (confirmed?'Odaberi trčanje.':'Odaberi zabilježeno trčanje. Arhiva nije potpuna.')
    const list=document.createElement('ul')
    list.className='native-tolerance-run-actions'
    runs.forEach((run,i)=>{
      const item=document.createElement('li')
      const button=document.createElement('button')
      button.type='button'
      button.className='native-tolerance-run-action'
      const name=String(run.name??'').trim()||'Trčanje'
      const clock=start(run).clock
      const distance=Number.isFinite(run.distanceMeters)&&run.distanceMeters>0?km.format(run.distanceMeters/1000)+' km':null
      const repeated=runs.filter(r=>String(r.name??'').trim()===String(run.name??'').trim()).length>1
      button.textContent=['Otvori '+name,clock,distance,!clock&&repeated?'zapis '+(i+1):null].filter(Boolean).join(' · ')
      button.onclick=()=>open(run)
      item.append(button);list.append(item)
    })
    host.append(list)
  }
  function clear(dropCache=false){
    picked=null
    if(dropCache){pending?.abort();pending=null;payload=null;anchor=null;state='idle'}
    render()
  }
  async function pick(day,through){
    if(!civil(day)||!civil(through)||day>through){clear();return}
    const newAnchor=anchor!==through
    if(newAnchor)clear(true)
    picked=day
    anchor=through
    if(peek){payload=peek(through);if(payload)state='ready'}
    if(payload||pending){render();return}
    const controller=new AbortController()
    pending=controller
    state='loading'
    render()
    try {
      const result=await read(through,controller.signal)
      if(controller.signal.aborted||anchor!==through||pending!==controller)return
      if(result?.ok!==true||result.date!==through||!Array.isArray(result.activities))throw Error('Unconfirmed training archive')
      payload=result
      state='ready'
    }catch{
      if(controller.signal.aborted||anchor!==through||pending!==controller)return
      state='error'
    }finally{
      if(pending===controller){pending=null;render()}
    }
  }
  return {pick,clear,isShowing:day=>picked===day,restrict:days=>{if(picked&&!days.has(picked))clear()}}
}

