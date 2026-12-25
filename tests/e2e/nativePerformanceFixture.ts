import type {Page} from '@playwright/test'
import {dashboardPayload,mockDashboardApi} from './fixtures'

const day='2026-12-19'
const shift=(on:string,n:number)=>new Date(Date.parse(on)+n*86400000).toISOString().slice(0,10)
const toolFor={endurance:'endurance-score',tolerance:'running-tolerance'} as const
const source='garmin-connect-sdk-0.3.20-daily'
type Metric='endurance'|'tolerance'
function data(metric:Metric,on:string){
 const coverage=metric==='endurance'?365:205
 const rows=Array.from({length:coverage},(_,i)=>{
  const date=shift(day,i+1-coverage)
  return metric==='endurance'?{date,score:6850+(i%21)*10}:{date,acuteImpactLoadKm:i===0?0:25+i%18,acuteToleranceKm:40+i%11}
 }).filter(r=>r.date<=on&&r.date>=shift(on,-364))
 return {ok:true,metric,day:on,from:shift(on,-364),source,scope:'garmin-account',snapshotThrough:day,rows}
}
async function fixture(page:Page,verified=true){
 await mockDashboardApi(page)
 await page.clock.setFixedTime(new Date(day+'T15:00:00+01:00'))
 await page.route('**/api/dashboard?**', r=>{
  const on=new URL(r.request().url()).searchParams.get('date')!
  const p=dashboardPayload(on)
  if(verified)(p.normalized.garminTraining as any).nativeDailyHistoryVersion=1
  p.normalized.garminTraining.enduranceScore={date:on,score:7011,periodAverage:6950,periodMax:7090,
   classification:{key:'trained',label:'Utreniran'},history:[{date:on,score:7011}]}
  p.normalized.garminTraining.runningTolerance={date:on,acuteImpactLoadKm:28.2,acuteToleranceKm:38,acuteDistanceKm:25,
   usedPercent:74.21,status:'within',feedback:'MEDIUM_LOAD',history:[]}
  return r.fulfill({json:p})
 })
}

export {day, shift, toolFor, data, fixture, type Metric}
