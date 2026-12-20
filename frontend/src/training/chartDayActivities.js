import {civil} from './nativePerformanceModel.js'
import {archiveActivityStart} from './activityArchiveRow.js'
import {activitySport} from './progress.js'
import {readChartArchive,peekChartArchive} from './chartDayArchive.js'
import './chartDayActivities.css'

const hr=new Intl.DateTimeFormat('hr-HR',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'})
const km=new Intl.NumberFormat('hr-HR',{maximumFractionDigits:2})
const idOf=v=>(typeof v==='string'||typeof v==='number'&&Number.isSafeInteger(v))&&/^[1-9]\d{0,19}$/.test(String(v))?String(v):null
const validLoad=x=>typeof x==='number'&&Number.isFinite(x)&&x>0
const isMode=m=>['running','hill-run','load'].includes(m)
const clockOf=a=>archiveActivityStart(a).clock??''
const distanceOf=a=>Number.isFinite(a.distanceMeters)&&a.distanceMeters>0?km.format(a.distanceMeters/1000)+' km':null
const clashesWithDay=a=>typeof a.startedAt==='string'&&(
  civil(a.startedAt)?a.startedAt!==a.date:/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(a.startedAt)&&!clockOf(a))

export function eligibleChartDay(log,anchor,day,mode,evidenceIds){
  const empty={rows:[],complete:false,incomplete:false}
  if(!civil(anchor)||!civil(day)||day>anchor||!isMode(mode)||log?.ok!==true||log.date!==anchor||!Array.isArray(log.activities))return empty
  const allowed=evidenceIds===undefined?null:new Set((Array.isArray(evidenceIds)?evidenceIds:[]).map(idOf).filter(Boolean))
  const seen=new Map(), conflicts=new Set()
  let incomplete=false
  const loadMode=mode==='load'
  const eligible=a=>loadMode?validLoad(a.trainingLoad)&&a.isSauna!==true&&activitySport(a)!=='sauna':activitySport(a)==='run'
  for(const a of log.activities){
    if(!a||typeof a!=='object'||!civil(a.date)){incomplete=true;continue}
    const id=idOf(a.id)
    if(a.date===day&&(!allowed||allowed.has(id))){
      if(!id&&eligible(a))incomplete=true
      if(loadMode&&a.isSauna!==true&&activitySport(a)!=='sauna'&&(typeof a.trainingLoad!=='number'||!Number.isFinite(a.trainingLoad)||a.trainingLoad<0))incomplete=true
    }
    if(!id||allowed&&!allowed.has(id))continue
    if(clashesWithDay(a)){conflicts.add(id);if(a.date===day)incomplete=true}
    const prior=seen.get(id)
    if(prior&&(a.date!==prior.date||activitySport(a)!==activitySport(prior)||loadMode&&(a.trainingLoad!==prior.trainingLoad||(a.isSauna===true)!==(prior.isSauna===true))||
      a.startedAt&&prior.startedAt&&a.startedAt!==prior.startedAt)){
      conflicts.add(id)
      if(a.date===day||prior.date===day)incomplete=true
    }
    if(!prior)seen.set(id,a)
  }
  const rows=[...seen].filter(([id,a])=>!conflicts.has(id)&&a.date===day&&eligible(a)).map(([id,a])=>({...a,id}))
  rows.sort((a,b)=>(clockOf(a)||'99').localeCompare(clockOf(b)||'99')||a.id.localeCompare(b.id,'en',{numeric:true}))
  return {rows,complete:log.coverage?.[day]===true&&!incomplete,incomplete}
}

export function createChartDayActivities(host,{mode}){
  if(!isMode(mode))throw Error('Unknown activity filter')
  let version=0,key=null,dead=false
  const box=document.createElement('section')
  box.className='chart-day-activities';box.dataset.chartDayActivities=mode
  box.hidden=true;host.append(box)
  const isLoad=mode==='load'
  const heading=document.createElement('p'),note=document.createElement('p')
  heading.className='chart-day-label';note.className='chart-day-status';note.setAttribute('role','status');note.setAttribute('aria-atomic','true')
  box.append(heading,note)
  function clearList(){box.querySelector('.chart-day-list')?.remove()}
  function reset(){++version;key=null;box.hidden=true;clearList();heading.textContent='';note.textContent=''}
  function paint(sel,state,log=null){
    if(dead||key!==sel)return
    box.hidden=false;clearList()
    heading.textContent=(isLoad?'Aktivnosti':'Trčanja')+' · '+hr.format(new Date(sel.day+'T00:00:00Z'))
    if(state==='loading'){note.textContent='Učitavam aktivnosti za odabrani datum…';return}
    if(state==='error'){note.textContent='Lokalna arhiva nije dostupna. ';const retry=document.createElement('button');retry.type='button';retry.textContent='Pokušaj ponovno';retry.onclick=()=>select(sel);note.append(retry);return}
    const data=eligibleChartDay(log,sel.anchor,sel.day,mode,sel.evidenceIds)
    if(!data.rows.length){
      note.textContent=data.complete?(isLoad?'Nema aktivnosti sa zabilježenim pozitivnim opterećenjem na taj datum.':'Nema zabilježenih trčanja taj dan.'):
        'Za taj datum nema dovoljno potvrđenih podataka u arhivi.'
      return
    }
    const parts=[]
    if(isLoad)parts.push('Aktivnosti sa zabilježenim opterećenjem toga dana; nisu pojedinačno pripisane promjeni pokazatelja.')
    if(mode==='hill-run')parts.push('Trčanja toga dana; pojedinačni doprinos Hill Scoreu nije potvrđen.')
    if(!data.complete)parts.push('Arhiva za taj dan nije potpuna.')
    if(data.rows.length>1)parts.push(isLoad?'Odaberi aktivnost.':'Odaberi trčanje.')
    note.textContent=parts.join(' ')
    const list=document.createElement('ul');list.className='chart-day-list'
    data.rows.forEach((a,i)=>{
      const item=document.createElement('li'),btn=document.createElement('button')
      const name=String(a.name??'').trim()||(isLoad?'aktivnost':'trčanje')
      const distance=distanceOf(a)
      const clock=clockOf(a)
      const duplicate=data.rows.filter(b=>String(b.name??'').trim()===String(a.name??'').trim()&&clockOf(b)===clock&&distanceOf(b)===distance).length>1
      btn.type='button';btn.className='chart-day-activity'
      btn.textContent=['Otvori '+name,clock||null,distance,duplicate?'zapis '+(i+1):null].filter(Boolean).join(' · ')
      btn.onclick=()=>{if(!dead&&key===sel)document.dispatchEvent(new CustomEvent('analytics:activity-select',{detail:{...a,detailOnly:true}}))}
      item.append(btn);list.append(item)
    })
    box.append(list)
  }
  async function select({anchor,day,measured,evidenceIds}){
    if(dead)return
    if(!civil(day)||!civil(anchor)||day>anchor||measured!==true){reset();return}
    const turn=++version,sel=key={anchor,day,measured,evidenceIds}
    const hit=peekChartArchive(anchor)
    if(hit){paint(sel,'ready',hit);return}
    paint(sel,'loading')
    try{const log=await readChartArchive(anchor);if(turn===version)paint(sel,'ready',log)}
    catch{if(turn===version)paint(sel,'error')}
  }
  function destroy(){reset();dead=true;box.remove()}
  return {select,reset,destroy}
}
