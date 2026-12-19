/** Dated projections of Garmin dashboard and the existing read-only training log. */
export const HISTORY_PERIODS=Object.freeze([7,28,90,365])
const dayMs=86400000
const asTime=day=>Date.parse(day+'T00:00:00Z')
export const number=value=>Number.isFinite(value)&&value>=0?value:null
export const validDay=day=>typeof day==='string' && /^\d{4}-\d{2}-\d{2}$/.test(day)
  && Number.isFinite(asTime(day)) && new Date(asTime(day)).toISOString().slice(0,10)===day
export function daysThrough(day,count=28){
  return validDay(day)?Array.from({length:count},(_,i)=>new Date(asTime(day)+(i+1-count)*dayMs).toISOString().slice(0,10)):[]
}

export function focusBands(focus,end){
  const dated=validDay(focus?.date)&&validDay(end)&&focus.date<=end
  const bands=[['aerobicLow','Niski aerobni'],['aerobicHigh','Visoki aerobni'],['anaerobic','Anaerobni']]
    .map(([key,label])=>{
      const raw=dated?focus.bands?.[key]:null
      const load=number(raw?.load),min=number(raw?.targetMin),max=number(raw?.targetMax)
      const target=min!=null&&max!=null&&min<=max?{min,max}:null
      const status=!target||load==null?'unknown':load<min?'below':load>max?'above':'within'
      return {key,label,load,target,status}
    })
  return {date:dated?focus.date:null,feedback:dated?focus.feedback:null,bands}
}

const FOCUS_SHORTAGE={
  AEROBIC_LOW_SHORTAGE:'aerobicLow',LOW_AEROBIC_SHORTAGE:'aerobicLow',
  AEROBIC_HIGH_SHORTAGE:'aerobicHigh',HIGH_AEROBIC_SHORTAGE:'aerobicHigh',
  ANAEROBIC_SHORTAGE:'anaerobic'
}

export function confirmedFocusCue(data,end,source){
  if(!validDay(end)||data?.date!==end||source?.freshness==='stale')return null
  const code=typeof data.feedback==='string'?data.feedback.trim().toUpperCase():''
  if(code==='BALANCED')return 'balanced'
  if(!Object.hasOwn(FOCUS_SHORTAGE,code))return null
  const name=FOCUS_SHORTAGE[code]
  return data.bands?.some(b=>b.key===name&&b.status==='below'&&b.target&&number(b.load)!=null)?name:null
}

export function exerciseDays(end,log,count=28){
  const days=daysThrough(end,HISTORY_PERIODS.includes(count)?count:28), active=new Set(days), byId=new Map(), unsafe=new Set()
  for(const a of Array.isArray(log?.activities)?log.activities:[]){
    if(!a||!active.has(a.date))continue
    const id=typeof a.id==='string'&&a.id.trim()?a.id.trim():Number.isSafeInteger(a.id)?String(a.id):''
    if(!id){if(!a.isSauna)unsafe.add(a.date);continue}
    const entry={id,date:a.date,title:a.name||a.type||'Aktivnost',points:number(a.trainingLoad),sauna:a.isSauna===true}
    const prior=byId.get(id)
    if(!prior){byId.set(id,entry);continue}
    // An identical row is counted once. Conflicting identity/date/eligibility or load is unsafe.
    if(prior.date!==entry.date||prior.sauna!==entry.sauna||
       (prior.points!=null&&entry.points!=null&&prior.points!==entry.points)){
      unsafe.add(prior.date);unsafe.add(a.date)
      prior.conflict=true
    }else if(!prior.conflict&&prior.points==null)prior.points=entry.points
  }
  const byDay=new Map(days.map(date=>[date,[]]))
  for(const a of byId.values())if(!a.sauna)byDay.get(a.date).push({...a,points:a.conflict?null:a.points})
  return days.map(date=>{
    const activities=byDay.get(date),coverage=log?.coverage?.[date]===true
    const complete=coverage&&!unsafe.has(date)&&activities.every(a=>a.points!=null)
    return {date,activities,total:complete?activities.reduce((sum,a)=>sum+a.points,0):null,
      reason:!coverage?'coverage':!complete?'activity':null}
  })
}

// Official Garmin Load Ratio Graph reference; never use these numbers for Acute Load.
export const GARMIN_RATIO_RANGE=Object.freeze({min:.8,max:1.5})
export function classifyGarminRatio(value){
  const n=number(value)
  if(n===null)return null
  return n<GARMIN_RATIO_RANGE.min?'below':n>GARMIN_RATIO_RANGE.max?'above':'within'
}

export function trainingDays(end,log,status,ratioHistory=[],count=28){
  const days=daysThrough(end,HISTORY_PERIODS.includes(count)?count:28), values=new Map(days.map(date=>[date,{date,acute:null,ratio:null}]))
  for(const r of Array.isArray(log?.history)?log.history:[]){
    if(values.has(r?.date)&&number(r.acuteLoad)!=null)values.get(r.date).acute=r.acuteLoad
  }
  for(const record of Array.isArray(ratioHistory)?ratioHistory:[]){
    if(values.has(record?.date))values.get(record.date).ratio=number(record.ratio)
  }
  if(values.has(status?.date)){
    const row=values.get(status.date)
    row.acute=number(status.acuteLoad)??row.acute
    // A dated dashboard value fills the current point while history is unavailable.
    row.ratio=row.ratio??number(status.loadRatio)
  }
  // Existing API supplies chronic boundaries. Not acute boundaries, not ratio thresholds.
  return [...values.values()]
}
