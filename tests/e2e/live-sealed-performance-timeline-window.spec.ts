import {test, expect} from '@playwright/test'
import {dashboardPayload,mockDashboardApi} from './fixtures'
test.beforeEach(async({context, page, baseURL})=>{
  const origin=new URL(baseURL!).origin
  await context.route('**/*',route=>{
    const req=route.request(), u=new URL(req.url())
    if(u.origin!==origin || req.method()!=='GET' || u.pathname.startsWith('/api/')) return route.abort()
    return route.continue()
  })
  // A page fixture may supply a synthetic mock, but unknown calls never reach live APIs.
  await page.route('**/api/**',route=>route.fulfill({json:{ok:false}}))
})
test.use({serviceWorkers:'block',reducedMotion:'reduce'})
const day='2026-12-19'
const shift=(d:string,n:number)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10)
for(const width of [320,390,1366])test('one independent timeline range at '+width,async({page})=>{
  await page.setViewportSize({width,height:840})
  await page.clock.setFixedTime(new Date(day+'T11:00:00Z'))
  await page.route('**/api/**',r=>r.fulfill({json:{ok:false}}))
  await mockDashboardApi(page)
  await page.route('**/api/dashboard?**', r=>{
    const d=new URL(r.request().url()).searchParams.get('date')!
    return r.fulfill({json:dashboardPayload(d)})
  })
  let reads=0
  await page.route('**/api/analytics/training-log?*',r=>{
    reads++
    const date=new URL(r.request().url()).searchParams.get('day')!
    const days=Array.from({length:365},(_,i)=>shift(date,-i))
    const coverage=Object.fromEntries(days.map((d,i)=>[d,i!==1&&i!==47]))
    const activities=[0,2,27,40,47,364,365].map((n,i)=>({id:String(i),date:shift(date,-n),name:'Fixture',isRun:true,distanceMeters:5000,durationSeconds:1500,trainingLoad:21}))
    return r.fulfill({json:{ok:true,date,coverage,activities,history:[]}})
  })
  await page.goto(width===390?'/#history-window-control':'/#performance-timeline')
  await expect(page).toHaveURL(/#performance-timeline$/)
  await expect(page.locator('#history-window-control,#history-custom-range,[data-history-window]')).toHaveCount(0)
  await expect(page.getByRole('group',{name:'Zajednicko razdoblje grafova'})).toHaveCount(0)
  const timeline=page.locator('#performance-timeline'), chart=timeline.locator('#performance-timeline-chart')
  const picker=timeline.getByRole('group',{name:'Razdoblje treninga kroz vrijeme'})
  const values=timeline.locator('[data-chart-inspector-for=performance-timeline-chart]')
  await expect(picker.locator('button')).toHaveText(['7 dana','28 dana','90 dana','365 dana'])
  await expect(picker.locator('[aria-pressed=true]')).toHaveText('7 dana')
  await expect(timeline.locator('#performance-timeline-context')).toContainText('6/7 dana')
  await expect(values.locator('summary')).toContainText('7 zapisa')
  await values.locator('summary').click()
  await expect(values.locator('tbody tr')).toHaveCount(7)
  const balance=timeline.getByRole('group',{name:'Metrika vremenske crte'})
  await balance.locator('[data-performance-timeline=distance]').click()
  await expect(values.locator('tbody tr').nth(6)).toContainText('5 km')
  await expect(values.locator('tbody tr').nth(5)).toContainText('-')
  await expect(values.locator('tbody tr').nth(3)).toContainText('0 km')
  for(const period of [28,90,365]){
    await picker.getByRole('button',{name:period+' dana',exact:true}).click()
    await balance.locator('[data-performance-timeline=load]').click()
    await expect(values.locator('tbody tr')).toHaveCount(period)
    await balance.getByRole('button',{name:'Tempo',exact:true}).click()
    await expect(picker.locator('[aria-pressed=true]')).toHaveText(period+' dana')
    await expect(values.locator('tbody')).toContainText('5:00 /km')
    await expect(values.locator('tbody tr').last().locator('td').nth(1)).toHaveText('—')
  }
  expect(await timeline.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1)
  await balance.locator('[data-performance-timeline=load]').click()
  await expect(picker.locator('[aria-pressed=true]')).toHaveText('365 dana')
  await expect(values.locator('tbody tr')).toHaveCount(365)
  await expect(timeline.getByLabel('Oznake u grafovima')).toBeVisible()
  expect(reads).toBe(1)
  await page.locator('#ps-prev').click()
  await expect(timeline.locator('#performance-timeline-context')).toContainText('18. 12. 2026')
  await expect(values.locator('summary')).toContainText('365')
  await expect(chart).toBeVisible()
})

