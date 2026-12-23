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
  await page.goto('/#load-focus-tool')
  const box=page.locator('#load-focus-tool')
  await box.getByRole('tab',{name:'Training Load'}).click()
  const panel=box.locator('.lf-acute-panel')
  await expect(panel).toContainText('7 od 7')
  await box.getByRole('button',{name:'365 dana',exact:true}).click()
  await expect(panel).toContainText('365 od 365')
  const slider=panel.locator('[data-plot="lf-acute-chart"]')
  await expect(slider).toHaveAttribute('aria-valuemax','365')
  await expect(panel).toContainText('nije izvorni Garminov raspon')
  await expect(box).not.toContainText('Povijesna snimka')
  await expect(box).not.toContainText('Razdoblje prikaza nije isto')
  await slider.press('Home')
  await expect(slider).toHaveAttribute('aria-valuetext',/Nema Garmin Acute očitanja za usporedbu/)
  expect(await box.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1)
  expect(reads).toBe(1)
  expect(ratios).toBe(1)
})
