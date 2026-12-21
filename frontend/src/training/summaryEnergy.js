import {num} from './ui.js'

const measured = n=>typeof n==='number'&&Number.isFinite(n)&&n>=0
const present = n=>measured(n)?num(n)+' kcal':'—'
const civilDate=new Intl.DateTimeFormat('hr-HR',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'})
const readableDay=day=>civilDate.format(new Date(day+'T12:00:00Z'))
const precedingDay=day=>{
  const date=new Date(day+'T12:00:00Z')
  date.setUTCDate(date.getUTCDate()-1)
  return readableDay(date.toISOString().slice(0,10))
}

// Same estimate as Prehrana's energy_context: today's recorded active kcal
// plus the exact preceding completed day's validated positive resting value.
export function summaryEnergy(payload, day, today){
  const fromDay=!!day&&payload?.date===day
  const summary=fromDay?payload.normalized?.dailySummary:null
  const source=fromDay?payload.sources?.dailySummaries:null
  const sameDate=day<=today&&summary?.date===day&&payload?.ok!==false&&source?.ok===true
  const current=day===today
  const a=sameDate&&measured(summary.activeCalories)?summary.activeCalories:null
  const recordedRest=sameDate&&measured(summary.restingCalories)?summary.restingCalories:null
  const donor=sameDate&&current&&measured(summary.previousDayRestingCalories)&&summary.previousDayRestingCalories>0
    ?summary.previousDayRestingCalories:null
  const r=donor??recordedRest
  const sum=a!==null&&r!==null?a+r:null
  const total=measured(sum)?sum:null
  const notes=[]
  if(a===null&&r===null){
    notes.push(day&&day>today?'Za budući dan nema mjerenja.':fromDay?'Garmin nije dostavio podatke za odabrani dan.':'Čekam podatke za odabrani dan.')
  }else if(donor!==null){
    notes.push('Mirovanje je preuzeto s '+precedingDay(day)+' Aktivne kalorije su današnje, dosad.')
    if(total===null)notes.push('Procjena nije dostupna bez današnjih aktivnih kalorija.')
  }else if(current){
    notes.push('Procjena za cijeli dan nije dostupna bez jučerašnjeg mirovanja.')
  }
  if((a!==null||r!==null)&&(source.partial||source.freshness==='stale'))
    notes.push('Prikazani su dostupni Garminovi podaci.')
  return {a,r,total,notes:notes.join(' '),
    restLabel:current&&donor===null?'Mirovanje dosad':'Mirovanje',
    totalLabel:current?(donor!==null?'Procjena za cijeli dan':total===null?'Procjena nije dostupna':'Izmjereno dosad'):'Ukupno'}
}

export function renderDailySummaryEnergy(payload, day, today){
  const area=document.getElementById('training-load-energy')
  if(!area)return
  const {a,r,total,notes,restLabel,totalLabel}=summaryEnergy(payload,day,today)
  area.querySelector('[data-summary-energy-active]').textContent=present(a)
  area.querySelector('[data-summary-energy-rest]').textContent=present(r)
  area.querySelector('[data-summary-energy-rest-label]').textContent=restLabel
  area.querySelector('[data-summary-energy-total]').textContent=present(total)
  area.querySelector('[data-summary-energy-total-label]').textContent=totalLabel
  area.querySelector('[data-summary-energy-date]').textContent=day?readableDay(day)+' · Garmin'+(day===today?' · dosad':''):'Odabrani dan · Garmin'
  area.querySelector('[data-summary-energy-state]').textContent=notes
}

