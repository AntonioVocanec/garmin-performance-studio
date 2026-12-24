import {test, expect} from '@playwright/test'
import {mockDashboardApi} from './fixtures'
test.use({serviceWorkers:'block',reducedMotion:'reduce'})
const day='2026-12-19'
const shift=(date:string,n:number)=>new Date(Date.parse(date)+n*86400000).toISOString().slice(0,10)
for (const width of [320,390,1366]) test('economy proof, true score date and gap at '+width, async({page})=>{
  await page.setViewportSize({width,height:900});await page.clock.setFixedTime(new Date(day+'T11:00:00Z'))
  await page.route('**/api/**',r=>r.fulfill({json:{ok:false}}))
  await mockDashboardApi(page)
  let reads=0,garmin=0
  await page.route('**/api/garmin-profile**',r=>{
    garmin++
    const date=new URL(r.request().url()).searchParams.get('date')??day
    const history=[-7,-2].map((n,i)=>({date:shift(day,n),score:180+4*i,classification:'ELITE'}))
    return r.fulfill({json:{ok:true,data:{date,runningEconomy:{history}}}})
  })
  await page.route('**/api/analytics/training-log?**', r=>{
    reads++
    const date=new URL(r.request().url()).searchParams.get('day')!
    const coverage=Object.fromEntries(Array.from({length:365},(_,i)=>[shift(date,-i),shift(date,-i)!==shift(day,-4)]))
    const activities=[{id:'run',date:shift(day,-3),type:'running',isRun:true}]
    return r.fulfill({json:{ok:true,date,coverage,activities,history:[]}})
  })
  await page.goto('/#running-economy')
  const root=page.locator('#running-economy-root'), plot=root.locator('.plot')
  // Only 17 Dec is inside the initial 7-day window. Do not construct a
  // chart series or a last-known point from the previous source value.
  await expect(root.locator('.headline time')).toHaveAttribute('datetime',shift(day,-2))
  await expect(root.locator('.stats strong').nth(1)).toContainText('1 / 7')
  await expect(root.locator('.inherited-note')).toHaveCount(0)
  await expect(plot).toHaveCount(0)
  expect(reads).toBe(0)
  await root.getByRole('button',{name:'28 d',exact:true}).click()
  await expect(plot.locator('i')).toHaveCount(2)
  await expect(plot.locator('i[data-inherited-from]')).toHaveCount(0)
  await expect(plot.locator('polyline.carry-line')).toHaveCount(0)
  await expect(plot.locator('polyline.visual-gap-line')).toHaveCSS('stroke-dasharray','none')
  await expect(root.locator('.stats strong').nth(1)).toContainText('2 / 28')
  expect(reads).toBe(0) // no proof fetch from merely opening/ranging the chart
  const initial=garmin
  await root.getByRole('button',{name:'7 d',exact:true}).click()
  expect(garmin).toBe(initial)
  await page.locator('#ps-prev').click()
  await expect(root.locator('.headline time')).toHaveAttribute('datetime','2026-12-17')
  await expect(root.locator('.inherited-note')).toHaveCount(0)
  expect(reads).toBe(0)
  expect(await root.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1)
})
test('without local archive proof no carried point or label', async({page})=>{
  await page.clock.setFixedTime(new Date(day+'T11:00:00Z'))
  await page.route('**/api/**',r=>r.fulfill({json:{ok:false}}));await mockDashboardApi(page)
  await page.route('**/api/analytics/training-log?**',r=>r.fulfill({status:503,json:{detail:'unavailable'}}))
  await page.route('**/api/garmin-profile**',r=>r.fulfill({json:{ok:true,data:{date:day,runningEconomy:{history:[{date:shift(day,-3),score:183},{date:shift(day,-2),score:184}]}}}}))
  await page.goto('/#running-economy')
  const root=page.locator('#running-economy-root')
  await expect(root.locator('.plot i')).toHaveCount(2)
  await expect(root.locator('i[data-inherited-from]')).toHaveCount(0)
  await expect(root.locator('.stats strong').nth(1)).toContainText('2 / 7')
})

