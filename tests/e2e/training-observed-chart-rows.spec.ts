import {test, expect} from '@playwright/test'
import {dashboardPayload,mockDashboardApi} from './fixtures'
test.use({serviceWorkers:'block',reducedMotion:'reduce'})
const d='2026-12-24'
const shift=(day:string,n:number)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10)
const chart = async (target: ReturnType<import('@playwright/test').Page['locator']>) => JSON.parse((await target.getAttribute('data-chart'))!)
for(const width of [390,1366]) test('Training chart stops at each measured boundary and keeps coverage '+width,async({page})=>{
 await page.setViewportSize({width,height:840})
 await page.clock.setFixedTime(new Date(d+'T09:00:00+01:00'))
 await page.route('**/api/**',r=>r.fulfill({json:{ok:false}}))
 await mockDashboardApi(page)
 await page.route('**/api/dashboard?**', r=>{
   const on=new URL(r.request().url()).searchParams.get('date')!
   const p=dashboardPayload(on)
   const training=p.normalized.garminTraining
   training.trainingStatus.date=on
   training.trainingStatus.acuteLoad=null as any
   training.trainingStatus.loadRatio=null as any
   return r.fulfill({json:p})
 })
 await page.route('**/api/analytics/training-log?*',r=>r.fulfill({json:{ok:true,date:d,coverage:{},activities:[],history:[{date:shift(d,-3),acuteLoad:100},{date:shift(d,-2),acuteLoad:0}],chronicObservations:[{date:shift(d,-1),sourceDate:shift(d,-1),source:'garmin-primary-chronic-load-v1',primaryDeviceVerified:true,chronicLoad:50}]}}))
 await page.route('**/api/analytics/garmin-load-ratio-history?*',r=>r.fulfill({json:{ok:true,date:d,state:'cached',observations:[{date:shift(d,-4),ratio:.8},{date:shift(d,-2),ratio:0}]}}))
 await page.goto('/#lf-panel-training')
 const training=page.locator('#load-focus-tool').getByRole('tabpanel',{name:'Training Load'})
 const acute=training.locator('[data-plot=lf-acute-chart]'), ratio=training.locator('[data-plot=lf-ratio-chart]')
 await expect(acute).toHaveAttribute('aria-valuemax','6')
 await expect(ratio).toHaveAttribute('aria-valuemax','5')
 expect((await chart(acute)).rows[0].data.slice(-2)).toEqual([0,null])
 expect((await chart(ratio)).rows[0].data.slice(-3)).toEqual([.8,null,0])
 await expect(training.locator('[data-lf-date-steps=acute] time')).toHaveAttribute('datetime',shift(d,-1))
 await expect(training.locator('[data-lf-date-steps=ratio] time')).toHaveAttribute('datetime',shift(d,-2))
 await expect(training.locator('[data-lf-date-steps=ratio] button').last()).toBeDisabled()
 await expect(training.locator('[data-lf-date-steps=acute] button').last()).toBeDisabled()
 await expect(training).toContainText('2 od 7 dana')
 await expect(page.locator('#date')).toHaveValue(d)
})
for(const metric of ['endurance','tolerance'])test('Native '+metric+' cursor cannot inspect an omitted trailing day',async({page})=>{
 await page.setViewportSize({width:390,height:840})
 await page.clock.setFixedTime(new Date(d+'T09:00:00+01:00'))
 await page.route('**/api/**',r=>r.fulfill({json:{ok:false}}))
 await mockDashboardApi(page)
 await page.route('**/api/dashboard?**', r=>{
   const on=new URL(r.request().url()).searchParams.get('date')!
   const p=dashboardPayload(on)
   const training=p.normalized.garminTraining as any
   training.nativeDailyHistoryVersion=1
   training.enduranceScore={date:shift(d,-1),score:7200,history:[]}
   training.runningTolerance=null
   training.toleranceHistory=[]
   return r.fulfill({json:p})
 })
 await page.route('**/api/analytics/native-performance-history?**',r=>r.fulfill({json:{ok:true,metric,day:d,from:shift(d,-364),source:'garmin-connect-sdk-0.3.20-daily',scope:'garmin-account',snapshotThrough:d,rows:metric==='endurance'?[{date:shift(d,-3),score:7100},{date:shift(d,-1),score:7200}]:[{date:shift(d,-3),acuteImpactLoadKm:4},{date:shift(d,-1),acuteToleranceKm:0}]}}))
 const id=metric==='endurance'?'endurance-score':'running-tolerance'
 await page.goto('/#'+id)
 const host=page.locator('#'+id)
 await expect(host.locator('#'+id+'-chart canvas')).toBeVisible()
 const steps=host.locator('.native-performance-trend .chart-date-steps')
 await expect(steps.locator('time')).toHaveAttribute('datetime',shift(d,-1))
 await expect(steps.locator('button').last()).toBeDisabled()
 await steps.locator('button').first().click()
 await expect(steps.locator('time')).toHaveAttribute('datetime',shift(d,-2))
 await expect(steps).toContainText('Bez Garminova zapisa')
 await expect(host.locator('.native-tolerance-run-picker')).toBeHidden()
 await expect(page.locator('#date')).toHaveValue(d)
})
