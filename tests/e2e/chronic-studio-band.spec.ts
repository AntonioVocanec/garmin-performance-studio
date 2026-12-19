import {test, expect} from '@playwright/test'
import {dashboardPayload,mockDashboardApi} from './fixtures'
const day='2026-12-19'
const shift=(d:string,n:number)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10)
for(const width of [320,390,1366]) test('365 measured Chronic days remain independent of missing Acute and ratio '+width,async({page})=>{
  await page.setViewportSize({width,height:840})
  await page.clock.setFixedTime(new Date(day+'T11:00:00Z'))
  await page.route('**/api/**',r=>r.fulfill({json:{ok:false}}))
  await mockDashboardApi(page)
  await page.route('**/api/dashboard?**', r=>{
    const d=new URL(r.request().url()).searchParams.get('date')!
    return r.fulfill({json:dashboardPayload(d)})
  })
  let reads=0,ratios=0
  await page.route('**/api/analytics/garmin-load-ratio-history**',r=>{ratios++;return r.fulfill({json:{ok:false}})})
  await page.route('**/api/analytics/training-log?**',r=>{
    const date=new URL(r.request().url()).searchParams.get('day')!
    reads++
    const dates=Array.from({length:365},(_,i)=>shift(date,i-364))
    const chronicObservations=dates.map((d,i)=>({date:d,sourceDate:d,source:'garmin-primary-chronic-load-v1',
      primaryDeviceVerified:true,chronicLoad:350+i%14}))
    const history=dates.slice(-150).map((d,i)=>({date:d,acuteLoad:500+i%17}))
    return r.fulfill({json:{ok:true,date,coverage:{},activities:[],history,chronicObservations,
      chronicSnapshot:{state:'historical_snapshot',startDate:dates[0],endDate:date,confirmedDays:365}}})
  })
  await page.goto('/#training-chronic-history')
  const box=page.locator('#training-chronic-history')
  await expect(box.getByRole('status')).toContainText('7/7')
  await box.getByRole('button',{name:'365 dana'}).click()
  await expect(box.getByRole('status')).toHaveText(/365\/365.*150\/365/)
  await expect(box.getByRole('slider')).toHaveAttribute('aria-valuemax','365')
  await expect(box).toContainText('nije Garminov izvorni raspon')
  await expect(box).toContainText('Ne osvježava se automatski')
  await box.getByRole('slider').press('Home')
  await expect(box.getByRole('slider')).toHaveAttribute('aria-valuetext',/Nema potvrđenog Acute Loada/)
  expect(await box.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1)
  expect(reads).toBe(1)
  expect(ratios).toBe(0)
})
