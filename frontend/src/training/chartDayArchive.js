import {chartReadTime,chartReadIsFresh} from './chartCacheAge.ts'
import {analytics} from '../lib/analyticsApi'
import {activitySport} from './progress.js'
import {civil} from './nativePerformanceModel.js'

// Only local Studio reads, exact archive end, a short memory-only lifetime.
// A date change or closed widget must never redirect another consumer's selection.
const cache=new Map(), pending=new Map(), limit=3
const valid=(day,value)=>civil(day)&&value?.ok===true&&value.date===day&&Array.isArray(value.activities)
export function rememberChartArchive(day,log,full=true){
  if(!valid(day,log))return null
  // Legacy logs may flag a run solely because its title contains "sauna".
  // Keep the exact sauna title and sport, as in Progress and the activity list.
  const legacyRun=a=>a?.isSauna===true && a.isRun===true && /sauna/i.test(a.name) && activitySport(a)==='run'
  if(log.activities.some(legacyRun))log={...log,activities:log.activities.map(a=>legacyRun(a)?{...a,isSauna:false}:a)}
  // A full result also satisfies charts. A chart cannot replace a full result.
  const key=full?day:day+'/year'
  if(full)cache.delete(day+'/year')
  cache.delete(key);cache.set(key,{time:chartReadTime(),log})
  while(cache.size>limit)cache.delete(cache.keys().next().value)
  return log
}
export function peekChartArchive(day,full=false){
  const key=full||!cache.has(day+'/year')?day:day+'/year'
  const entry=cache.get(key)
  if(!entry)return null
  if(!chartReadIsFresh(entry.time)){cache.delete(key);return null}
  return entry.log
}
export function readChartArchive(day,options){
  if(!civil(day))return Promise.reject(Error('Invalid archive day'))
  const full=options?.includeOlder===true,key=full?day:day+'/year'
  const active=pending.get(day)??pending.get(key)
  if(active)return active.task
  const hit=peekChartArchive(day,full),before=cache.get(day)
  if(hit&&options?.refresh!==true)return Promise.resolve(hit)
  while(pending.size>=limit){
    const oldest=pending.entries().next().value
    pending.delete(oldest[0]);oldest[1].controller.abort()
  }
  const controller=new AbortController()
  const timer=setTimeout(()=>controller.abort(),15_000)
  // The annual-goal supplement shares this read; ordinary rolling archive data never expands.
  const leapEnd=day.endsWith('-12-31') && new Date(day.slice(0,4)+'-02-29T00:00:00Z').getUTCMonth()===1
  const task=analytics('/training-log?day='+encodeURIComponent(day)+(leapEnd?'&calendarGoalStart=true':'')+(full?'':'&includeOlder=false'),controller.signal).then(result=>{
    if(controller.signal.aborted||!valid(day,result))throw Error('Unconfirmed training archive')
    // A confirmed navigation payload may have arrived after this request began.
    const newer=cache.get(day)!==before?peekChartArchive(day,true):null
    return newer??rememberChartArchive(day,result,full)
  }).finally(()=>{
    clearTimeout(timer)
    if(pending.get(key)?.controller===controller)pending.delete(key)
  })
  pending.set(key,{controller,task})
  return task
}
