import {analytics} from '../lib/analyticsApi'
import {activitySport} from './progress.js'
import {civil} from './nativePerformanceModel.js'

// Only local Studio reads, exact archive end, a short memory-only lifetime.
// A date change or closed widget must never redirect another consumer's selection.
const cache=new Map(), pending=new Map(), ttl=120_000, limit=3
const valid=(day,value)=>civil(day)&&value?.ok===true&&value.date===day&&Array.isArray(value.activities)
export function rememberChartArchive(day,log){
  if(!valid(day,log))return null
  // Legacy logs may flag a run solely because its title contains "sauna".
  // Keep the exact sauna title and sport, as in Progress and the activity list.
  const legacyRun=a=>a?.isSauna===true && a.isRun===true && /sauna/i.test(a.name) && activitySport(a)==='run'
  if(log.activities.some(legacyRun))log={...log,activities:log.activities.map(a=>legacyRun(a)?{...a,isSauna:false}:a)}
  cache.delete(day);cache.set(day,{time:Date.now(),log})
  while(cache.size>limit)cache.delete(cache.keys().next().value)
  return log
}
export function peekChartArchive(day){
  const entry=cache.get(day)
  if(!entry)return null
  if(Date.now()-entry.time>=ttl){cache.delete(day);return null}
  return entry.log
}
export function readChartArchive(day,options){
  if(!civil(day))return Promise.reject(Error('Invalid archive day'))
  if(pending.has(day))return pending.get(day).task
  const hit=peekChartArchive(day),before=cache.get(day)
  if(hit&&options?.refresh!==true)return Promise.resolve(hit)
  while(pending.size>=limit){
    const oldest=pending.entries().next().value
    pending.delete(oldest[0]);oldest[1].controller.abort()
  }
  const controller=new AbortController()
  const timer=setTimeout(()=>controller.abort(),15_000)
  // The annual-goal supplement shares this read; ordinary rolling archive data never expands.
  const leapEnd=day.endsWith('-12-31') && new Date(day.slice(0,4)+'-02-29T00:00:00Z').getUTCMonth()===1
  const task=analytics('/training-log?day='+encodeURIComponent(day)+(leapEnd?'&calendarGoalStart=true':''),controller.signal).then(result=>{
    if(controller.signal.aborted||!valid(day,result))throw Error('Unconfirmed training archive')
    // A confirmed navigation payload may have arrived after this request began.
    const newer=cache.get(day)!==before?peekChartArchive(day):null
    return newer??rememberChartArchive(day,result)
  }).finally(()=>{
    clearTimeout(timer)
    if(pending.get(day)?.controller===controller)pending.delete(day)
  })
  pending.set(day,{controller,task})
  return task
}
