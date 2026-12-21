/** Studio-only estimate from earlier observed daily Garmin Acute Load.
 * Does not use Load Ratio, chronic load, dashboard today's point or future days.
 */
import {daysThrough, validDay, number} from './loadFocusModel.js'

export const ACUTE_LOOKBACK=21
export const ACUTE_MIN_DAYS=14
export const ACUTE_RECENT_DAYS=7
export const ACUTE_MIN_RECENT_DAYS=4
const SMOOTH_DAYS=9
const UPDATE=.24

function dailyArchive(history,end){
  const values=new Map(),conflicts=new Set()
  for(const entry of Array.isArray(history)?history:[]){
    if(!validDay(entry?.date)||entry.date>=end)continue
    const load=number(entry.acuteLoad)
    if(load===null||load>Number.MAX_SAFE_INTEGER)continue
    if(values.has(entry.date)&&values.get(entry.date)!==load)conflicts.add(entry.date)
    else values.set(entry.date,load)
  }
  for(const date of conflicts)values.delete(date)
  return values
}

function median(values){
  const sorted=[...values].sort((a,b)=>a-b),mid=Math.floor(sorted.length/2)
  return sorted.length%2?sorted[mid]:(sorted[mid-1]+sorted[mid])/2
}

function dailyProfile(day,history){
  const dates=daysThrough(day,ACUTE_LOOKBACK+1).slice(0,-1)
  const readings=dates.map(date=>history.get(date))
  const prior=readings.filter(v=>v!==undefined)
  const recent=readings.slice(-ACUTE_RECENT_DAYS).filter(v=>v!==undefined)
  if(prior.length<ACUTE_MIN_DAYS||recent.length<ACUTE_MIN_RECENT_DAYS)return null

  const base=median(prior)
  // Two robust snapshots: recent movement matters, but it does not replace the longer context.
  const center=.75*base+.25*median(recent)
  const spread=median(prior.map(value=>Math.abs(value-base)))
  // Relative headroom follows the load level. Bounded robust variation adds detail
  // without allowing one anomalous effort to expand the band's scale.
  const half=Math.max(8,center*.17+Math.min(.6*spread,center*.05))
  return {center,half,count:prior.length,recent:recent.length}
}

function estimate(day,history,profileCache){
  let state=null,latest=null
  for(const end of daysThrough(day,SMOOTH_DAYS)){
    if(!profileCache.has(end))profileCache.set(end,dailyProfile(end,history))
    latest=profileCache.get(end)
    // Never use smoothing to revive a day whose own preceding window was incomplete.
    if(!latest){state=null;continue}
    state=state
      ?{center:state.center+(latest.center-state.center)*UPDATE,half:state.half+(latest.half-state.half)*UPDATE}
      :{center:latest.center,half:latest.half}
  }
  if(!state||!latest)return null
  return {
    min:Math.max(0,Math.floor(state.center-state.half)),
    max:Math.min(Number.MAX_SAFE_INTEGER,Math.ceil(state.center+state.half)),
    center:state.center,count:latest.count,recent:latest.recent
  }
}

export function estimateAcuteBand(day,history){
  if(!validDay(day))return null
  return estimate(day,dailyArchive(history,day),new Map())
}

export function classifyAcuteBand(acute,band){
  const value=number(acute)
  return !band||value===null?null:value<band.min?'below':value>band.max?'above':'within'
}

export function addAcuteBands(rows,history){
  if(!rows.length)return rows
  const values=dailyArchive(history,rows.at(-1).date),profiles=new Map()
  return rows.map(row=>{
    const band=estimate(row.date,values,profiles)
    return {...row,band,bandState:classifyAcuteBand(row.acute,band)}
  })
}

