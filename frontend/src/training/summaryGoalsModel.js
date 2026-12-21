import { archiveDays, sports } from './progress.js'

export const goalCap=6
export const goalPeriods={week:'Tjedno',month:'Mjesečno',year:'Godišnje'}
export const goalMetrics={days:'Aktivni dani',count:'Broj aktivnosti',duration:'Vrijeme (h)',distance:'Udaljenost (km)'}
export const goalSports=sports.filter(([key])=>key!=='all'&&key!=='sauna')
const knownSports=new Set(goalSports.map(([key])=>key))
const distanceSports=new Set(['run','ride','virtual','walk','hike','swim','row','ski'])
const timeDay=86400000
const natural=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0
const shift=(date,n)=>new Date(Date.parse(date)+timeDay*n).toISOString().slice(0,10)
const dated=d=>typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&shift(d,0)===d

export function calendarGoalPeriod(day,period){
  if(!dated(day)||!Object.hasOwn(goalPeriods,period))return null
  let start,end
  if(period==='week'){
    start=shift(day,-((new Date(day+'T00:00:00Z').getUTCDay()+6)%7))
    end=shift(start,6)
  }else if(period==='month'){
    start=day.slice(0,7)+'-01'
    const next=new Date(start+'T00:00:00Z')
    next.setUTCMonth(next.getUTCMonth()+1)
    end=shift(next.toISOString().slice(0,10),-1)
  }else{
    start=day.slice(0,4)+'-01-01'
    end=day.slice(0,4)+'-12-31'
  }
  const elapsed=Math.round((Date.parse(day)-Date.parse(start))/timeDay)+1
  const days=Math.round((Date.parse(end)-Date.parse(start))/timeDay)+1
  return {start,end,asOf:day,elapsed,days}
}

export function metricsForSport(sport){
  return knownSports.has(sport)?
    Object.entries(goalMetrics).filter(([metric])=>metric!=='distance'||distanceSports.has(sport)):[]
}

export function validGoal(g,windowDays=null){
  if(!g||typeof g.id!=='string'||!/^[a-zA-Z0-9-]{1,60}$/.test(g.id)||!Object.hasOwn(goalPeriods,g.period)
       ||!metricsForSport(g.sport).some(([kind])=>kind===g.metric))return null
  const target=g.target
  if(!natural(target)||target===0||target>1e6)return null
  if(g.metric==='days'||g.metric==='count'){
    if(!Number.isInteger(target)||(g.metric==='days'&&target>(windowDays??366)))return null
  }else if(Math.abs(target*100-Math.round(target*100))>1e-7)return null
  return {id:g.id,sport:g.sport,period:g.period,metric:g.metric,target}
}

export function parseGoalState(data){
  if(data?.schemaVersion!==1||typeof data.revision!=='string'||!/^(empty|[0-9a-f]{32})$/.test(data.revision)
      ||!Array.isArray(data.goals)||data.goals.length>goalCap||data.revision==='empty'&&data.goals.length>0)return null
  const goals=[],ids=new Set()
  for(const item of data.goals){
    const goal=validGoal(item)
    if(!goal||ids.has(goal.id)||Object.keys(item).length!==5)return null
    goals.push(goal);ids.add(goal.id)
  }
  return {schemaVersion:1,revision:data.revision,goals}
}

// The rough sum is enough except near a goal. For n nonnegative finite terms,
// 2*n*EPSILON*max(sum,target) conservatively bounds input conversion and sum
// roundoff (array lengths make n*EPSILON << 1). The bound only selects a slow
// path; it never declares measurements equal. There we add the shortest decimal
// representation of each native API number exactly, with no fixed unit/rounding.
function measuredDelta(amounts,raw,target){
  const rough=raw-target
  if(amounts.length<2||Math.abs(rough)>2*Number.EPSILON*amounts.length*Math.max(raw,target))return rough
  let scale=0,total=BigInt(0)
  const ten=BigInt(10)
  for(const n of amounts){
    const [digits,power]=String(n).toLowerCase().split('e')
    const [whole,fraction='']=digits.split('.')
    const places=fraction.length-Number(power??0)
    if(places>scale){
      total*=ten**BigInt(places-scale)
      scale=places
    }
    total+=BigInt(whole+fraction)*ten**BigInt(scale-places)
  }
  return Number(String(total-BigInt(target)*ten**BigInt(scale))+'e-'+scale)
}

export function goalProgress(goal,day,log){
  const window=calendarGoalPeriod(day,goal.period)
  if(!window)return null
  const validLog=log?.date===day&&Array.isArray(log.activities)&&log.coverage&&typeof log.coverage==='object'
  const supplement=validLog&&goal.period==='year'&&window.elapsed===366?log.calendarGoalStart:null
  const extra=supplement?.date===window.start&&Array.isArray(supplement.activities)
  const rows=extra?[...log.activities,...supplement.activities.filter(r=>r?.date===window.start)]:log?.activities
  const coverage=extra?{...log.coverage,[window.start]:supplement.verified===true}:log?.coverage
  const covered=validLog?archiveDays(day,window.elapsed,rows,coverage,goal.sport):[]
  const verified=covered.filter(d=>d.verified).length
  const ticks=goal.metric==='days'?Array.from({length:window.days},(_,i)=>{
    const row=covered[i]
    return {date:shift(window.start,i),state:i>=window.elapsed?'later':row?.items.length?'active':row?.verified?'rest':'unknown'}
  }):[]
  const records=covered.flatMap(row=>row.items)
  const metric=goal.metric
  const divider=metric==='distance'?1000:metric==='duration'?3600:1
  const field=metric==='distance'?'distanceMeters':metric==='duration'?'durationSeconds':null
  const amounts=field?records.map(r=>r[field]).filter(natural):[]
  const measured=field?amounts.length:records.length
  const coverageKnown=verified===window.elapsed, any=verified>0||records.length>0
  const incomplete=(!coverageKnown||measured<records.length)
  let raw=null
  if(any){
    if(metric==='days')raw=ticks.filter(t=>t.state==='active').length
    else if(metric==='count')raw=records.length
    else if(measured>0||coverageKnown&&records.length===0)raw=amounts.reduce((sum,value)=>sum+value,0)
  }
  // A verified zero from part of the window is not a verified zero for the whole window.
  // Nonnegative readings still support a truthful positive lower bound.
  const withheldZero=raw===0&&incomplete
  if(withheldZero||raw!==null&&!Number.isFinite(raw))raw=null
  const targetRaw=Math.round(goal.target*divider)
  const delta=raw===null?null:field?measuredDelta(amounts,raw,targetRaw):raw-targetRaw
  // Only right at the rounding boundary can a recomposed amount improve its
  // representation. Preserve the independent sign for values too near to show.
  if(raw!==null&&field&&delta!==raw-targetRaw)raw=targetRaw+delta
  const value=raw===null?null:raw/divider
  return {...window,ticks,verified,measured,activities:records.length,value,withheldZero,
    fraction:raw===null?0:Math.min(1,raw/targetRaw),
    remaining:delta===null?null:Math.max(0,-delta)/divider,
    atTarget:delta===0,reached:delta!==null&&delta>=0,
    state:raw===null?'unknown':incomplete?'partial':delta>=0?'met':'open',
    exceedsCalendar:metric==='days'&&goal.target>window.days}
}

