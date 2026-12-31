import {analytics} from '../lib/analyticsApi'
import {renderStatusHistory,category} from './statusHistory.js'
import './statusHistory.css'

// Only this detail tool reads the passive history. Date selectors never issue Garmin history requests.
const initialPeriod=7
let panel, period=initialPeriod
const host=()=>document.getElementById('training-status-root')
const visible=p=>p===panel && !p.controller.signal.aborted
function paint(p) {
  if(!visible(p)||!p.rows)return
  const root=host()
  period=Number(root.dataset.period)||period
  const cursor=root.dataset.day===p.day?root.dataset.cursor:null
  const focused=document.activeElement
  const focusKey=root.contains(focused)?focused?.dataset.statusPeriod? '[data-status-period="'+focused.dataset.statusPeriod+'"]':
    focused?.matches('input[type=range]')?'input[type=range]':focused?.dataset.step?'[data-step="'+focused.dataset.step+'"]':null:null
  root.dataset.day=p.day
  renderStatusHistory(root,{date:p.day,history:p.rows,current:p.current},{period,date:cursor})
  if(focusKey)root.querySelector(focusKey)?.focus({preventScroll:true})
}
async function request(p) {
  const root=host()
  if(!p.rows)root.textContent='Učitavam povijest statusa treninga…'
  try {
    const data=await analytics('/training-status-history?days=365&day='+encodeURIComponent(p.day),p.controller.signal)
    if(!visible(p))return
    if(data?.date!==p.day||!Array.isArray(data.observations))throw Error('Invalid response')
    p.rows=data.observations
    paint(p)
  }catch{
    if(!visible(p))return
    root.textContent='Povijest statusa treninga nije učitana. '
    const retry=document.createElement('button')
    retry.type='button';retry.textContent='Pokušaj ponovno';retry.onclick=()=>request(p)
    root.append(retry)
  }
}
function publish(payload) {
  if(!panel||!payload||panel.day!==payload.date)return
  const next=payload.normalized?.garminTraining?.trainingStatus??null
  if(next?.date===panel.current?.date&&category(next)===category(panel.current))return
  panel.current=next
  paint(panel)
}
function close(reset=true) {
  panel?.controller.abort();panel=null
  if(reset){
    period=initialPeriod
    const root=host()
    if(root){delete root.dataset.period;delete root.dataset.day;delete root.dataset.cursor}
  }
}
function open(day,payload) {
  if(!day)return
  if(panel?.day===day){publish(payload);return}
  close(false)
  panel={day,controller:new AbortController(),rows:null,current:null}
  publish(payload)
  void request(panel)
}
function refresh(){
  if(!panel||panel.day!==document.getElementById('date')?.value)return
  panel.controller.abort()
  panel={...panel,controller:new AbortController()}
  void request(panel)
}
export const statusPanel={open,close,publish,refresh}
