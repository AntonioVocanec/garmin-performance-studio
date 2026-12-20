import {test,expect,type Page,type Locator} from '@playwright/test'
import {readFileSync,readdirSync} from 'node:fs'
import {dashboardPayload,mockDashboardApi} from './fixtures'
const today='2026-12-19', historic='2026-09-11', manual='2026-12-18'
const shift=(day:string,n:number)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10)
const named=(id:string,date:string,name:string)=>({id,date,name,type:'running',isRun:true,isSauna:false,
  startedAt:date+'T09:05:00',distanceMeters:5720,durationSeconds:2000,elevationGain:30,trainingLoad:90,avgHeartRate:130,paceSecondsPerKm:321})
const oldRun=named('81001',historic,'September reference run')
const todayRun=named('81019',today,'Todays unique run')
const manualRun=named('81018',manual,'Manually selected yesterday run')
const rows=[todayRun,manualRun,oldRun]
const source='garmin-connect-sdk-0.3.20-daily'
const localDays=(value:string)=>({date:value,acuteImpactLoadKm:28.2,acuteToleranceKm:40,acuteDistanceKm:25,
  usedPercent:70.5,status:'within',feedback:'MEDIUM_LOAD',history:[]})
async function fixture(page:Page){
 const details:string[]=[], calendar:string[]=[], analysis:string[]=[]
 await page.clock.setFixedTime(new Date(today+'T15:00:00+01:00'))
 await page.route('**/api/**',r=>r.fulfill({json:{ok:false}}))
 await mockDashboardApi(page)
 await page.route('**/api/dashboard?**',r=>{
  const on=new URL(r.request().url()).searchParams.get('date')!
  calendar.push(on)
  const p=dashboardPayload(on)
  Object.assign(p.normalized,{activity:rows.find(x=>x.date===on),activities:rows,activitiesOnDate:rows.filter(x=>x.date===on)})
  Object.assign(p.normalized.garminTraining,{nativeDailyHistoryVersion:1,toleranceHistory:[],runningTolerance:localDays(on)})
  return r.fulfill({json:p})
 })
 await page.route('**/api/analytics/native-performance-history?**',r=>{
  const q=new URL(r.request().url()).searchParams, on=q.get('day')!,metric=q.get('metric')!
  return r.fulfill({json:{ok:true,metric,day:on,from:shift(on,-364),source,scope:'garmin-account',snapshotThrough:today,
     rows:Array.from({length:205},(_,i)=>({date:shift(on,i-204),acuteImpactLoadKm:26,acuteToleranceKm:43,acuteDistanceKm:26}))}})
 })
 await page.route('**/api/analytics/training-log?**', r=>{
  const on=new URL(r.request().url()).searchParams.get('day')!
  return r.fulfill({json:{ok:true,date:on,coverage:{[historic]:true,[today]:true,[manual]:true},activities:rows,history:[]}})
 })
 await page.route(/\/api\/activities\/\d+(?:\?|$)/,r=>{
  const id=new URL(r.request().url()).pathname.split('/').at(-1)!
  details.push(id)
  const activity=rows.find(a=>a.id===id)
  return activity?r.fulfill({json:{ok:true,activity,detail:{},localRpe:null,message:null}}):r.fulfill({status:404,json:{ok:false}})
 })
 await page.route('**/api/analytics/training-nutrition?**',r=>{
  const d=new URL(r.request().url()).searchParams.get('day')!,prev=shift(d,-1)
  analysis.push(d)
  const metric={value:null,knownSum:null,total:0,covered:0,estimated:false}
  const food={date:prev,complete:false,entryCount:0,targets:{},
    metrics:{carbs:{...metric,unit:'g',recorded:metric},kcal:{...metric,unit:'kcal'}}}
  const context={metrics:{sleepSeconds:{reference:{current:null,median28d:null,unit:'s'}}},
    previousTraining:{date:prev,load:null,activityCoverage:false,activityCount:0}}
  const workouts=rows.filter(x=>x.date===d).map(run=>({run,groups:[],mixed:false,verdict:'unavailable'}))
  return r.fulfill({json:{ok:true,date:d,start:shift(d,-6),windowDays:7,food,context,workouts,
    coverage:{completeDays:7,expectedDays:7,selectedDayComplete:true}}})
 })
 return {details,calendar,analysis}
}
const asset=readdirSync('dist/assets').find(x=>/^echarts-[A-Za-z0-9_-]+\.js$/.test(x))!
const vendor=readFileSync('dist/assets/'+asset,'utf8')
const lookup=/(\w+)=\x60_echarts_instance_\x60/.exec(vendor)![1]
const getter=new RegExp('function (\\w+)\\(\\w+\\)\\{return \\w+\\[\\w+\\(\\w+,'+lookup+'\\)\\]\\}').exec(vendor)![1]
const member=new RegExp('\\b'+getter+' as (\\w+)').exec(vendor.slice(vendor.lastIndexOf('export{')))![1]
async function xy(chart:Locator){
 return chart.evaluate(async(host,{asset,member,historic})=>{
  const api=await import('/assets/'+asset), instance=api[member](host), options=instance.getOption()
  const labels=options.xAxis[0].data, index=labels.indexOf(historic)
  if(index<0||typeof options.series[1].data[index]!=='number')throw Error('Missing fixture measured old point')
  const [x,y]=instance.convertToPixel({seriesIndex:1},[historic,options.series[1].data[index]])
  const box=host.getBoundingClientRect();return {x:x+box.left,y:y+box.top}
 },{asset,member,historic})
}
async function scopeOld(page:Page,width:number,current:string){
 const box=page.locator('#running-tolerance'),chart=box.locator('#running-tolerance-chart')
 await expect(chart.locator('canvas')).toBeVisible()
 await box.getByRole('button',{name:'365 dana',exact:true}).click()
 await expect(chart).toHaveAttribute('aria-label',/365 dana/)
 await chart.scrollIntoViewIfNeeded()
 const p=await xy(chart)
 if(width===390)await page.touchscreen.tap(p.x,p.y)
 else await page.mouse.click(p.x,p.y)
 const button=box.locator('.native-tolerance-run-picker').getByRole('button',{name:/September reference run/})
 await expect(button).toBeVisible()
 await button.click()
 await expect(page).toHaveURL(/#activity-details$/)
 await expect(page.locator('#activity-name')).toHaveText(oldRun.name)
 await expect(page.locator('#date')).toHaveValue(current)
}
async function tab(page:Page,hash:string){
 const link=page.locator('a[data-dashboard-view="performance"][href="#'+hash+'"]').first()
 if(await link.isVisible())await link.click()
 else{
  const open=page.locator('#ps-more')
  if(await open.isVisible()){
   await open.click()
   await page.locator('#ps-tools a[href="#'+hash+'"]').click()
  }else await link.evaluate((a:HTMLElement)=>a.click())
 }
}
for(const width of [390,1366])for(const selected of [today,manual])test.describe(width+' retains day '+selected,()=>{
 test.use({hasTouch:width===390})
 test('historical tolerance detail stays local to the activity, while regular Analysis and other tabs retain their date',async({page,context,baseURL})=>{
  const origin=new URL(baseURL!).origin
  await context.route('**/*',r=>{
   const req=r.request(),url=new URL(req.url())
   return url.origin===origin&&req.method()==='GET'&&!url.pathname.startsWith('/api/')?r.continue():r.abort()
  })
  await page.setViewportSize({width,height:880})
  const calls=await fixture(page)
  await page.goto('/#running-tolerance')
  const date=page.locator('#date')
  await expect(date).toHaveValue(today)
  if(selected!==today){
   await date.fill(selected)
   // A repeated date change must not leave the coverage gate stuck on pending.
   await date.dispatchEvent('change')
   await page.evaluate(()=>window.dispatchEvent(new Event('hashchange')))
   await expect(page.locator('#running-tolerance-chart')).toHaveAttribute('aria-label',/7 dana/)
  }
  await scopeOld(page,width,selected)
  expect(calls.details.at(-1)).toBe(oldRun.id)
  await tab(page,'run-analysis')
  await expect(page).toHaveURL(/#run-analysis$/)
  await expect(date).toHaveValue(selected)
  await expect(page.locator('#run-analysis-root .workout')).toContainText(selected===today?todayRun.name:manualRun.name)
  await expect.poll(()=>calls.analysis.at(-1)).toBe(selected)
  expect(calls.calendar).not.toContain(historic)
  expect(calls.analysis).not.toContain(historic)
  await tab(page,'training-load')
  await expect(page.locator('#training-load')).toBeVisible()
  await expect(date).toHaveValue(selected)
  await tab(page,'performance-plan')
  await expect(page.locator('#performance-plan')).toBeVisible()
  await expect(date).toHaveValue(selected)
  await tab(page,'run-analysis')
  await expect(date).toHaveValue(selected)
  await page.locator('#run-analysis-root').locator('select[aria-label^="Odaberi drugo"]').selectOption(oldRun.id)
  await expect(date).toHaveValue(historic)
  await expect(page.locator('#run-analysis-root .workout')).toContainText(oldRun.name)
  await expect.poll(()=>calls.analysis.at(-1)).toBe(historic)
  await tab(page,'training-load')
  await expect(date).toHaveValue(historic)
 })
})
