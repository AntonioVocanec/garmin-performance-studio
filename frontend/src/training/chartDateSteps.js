import './chartDateSteps.css'
import {civil} from './nativePerformanceModel.js'

const dateLabel = new Intl.DateTimeFormat('hr-HR',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'})
export function createChartDateSteps(host,{onStep,label='Odabir datuma na grafu'}){
  const row=document.createElement('div')
  row.className='chart-date-steps';row.hidden=true;row.setAttribute('role','group');row.setAttribute('aria-label',label)
  const buttons=[[-1,'‹','Prethodni dan na grafu'],[1,'›','Sljedeći dan na grafu']].map(([step,text,label])=>{
    const button=document.createElement('button')
    button.type='button';button.className='chart-date-step';button.dataset.chartDateStep=String(step)
    button.textContent=text;button.setAttribute('aria-label',label)
    button.onclick=()=>{if(!row.hidden&&!button.disabled)onStep(step)}
    return button
  })
  const readout=document.createElement('p'), date=document.createElement('time'), values=document.createElement('strong')
  readout.className='chart-date-readout'
  readout.setAttribute('aria-live','polite');readout.setAttribute('aria-atomic','true')
  readout.append(date,values);row.append(buttons[0],readout,buttons[1]);host.append(row)
  function hide(){row.hidden=true;buttons.forEach(b=>b.disabled=true)}
  function set({day,previous,next,detail='',active=true}){
    if(!civil(day)||!active){hide();return}
    const focused=document.activeElement, focusPrev=focused===buttons[0],focusNext=focused===buttons[1]
    row.hidden=false
    buttons[0].disabled=!previous;buttons[1].disabled=!next
    if(focusPrev&&!previous&&next)buttons[1].focus({preventScroll:true})
    if(focusNext&&!next&&previous)buttons[0].focus({preventScroll:true})
    if(date.dateTime!==day){date.dateTime=day;date.textContent=dateLabel.format(new Date(day+'T00:00:00Z'))}
    if(values.textContent!==detail)values.textContent=detail
  }
  return {set,hide,destroy:()=>row.remove()}
}
