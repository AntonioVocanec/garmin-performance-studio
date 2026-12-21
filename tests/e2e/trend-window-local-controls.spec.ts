import {test, expect} from '@playwright/test'
import {dashboardPayload,mockDashboardApi} from './fixtures'
const day='2026-12-19'
const shift=(d:string,n:number)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10)
for (const width of [320,390,1366]) test('period controls do not bleed into Calendar and Health Status at '+width, async({context,page})=>{
 await page.setViewportSize({width,height:840})
 await page.clock.setFixedTime(new Date(day+'T11:00:00Z'))
 await page.route('**/api/**',r=>r.fulfill({json:{ok:false}}))
 await mockDashboardApi(page)
 await page.route('**/api/dashboard?**', r=>{
   const d=new URL(r.request().url()).searchParams.get('date')!
   return r.fulfill({json:dashboardPayload(d)})
 })
 const actualLog=process.env.QA_USE_ACTUAL_DATED_LOG==='1'
 let reads=0
 await page.route('**/api/analytics/training-log?**',r=>{
   const day=new URL(r.request().url()).searchParams.get('day')!
   reads++
   // Existing passive same-machine endpoint only, never Health forecasts or provider refresh.
   if(actualLog) return r.fetch({url:'http://127.0.0.1:8787/api/analytics/training-log?day='+day}).then(response=>r.fulfill({response}))
   const coverage=Object.fromEntries(Array.from({length:365},(_,i)=>[shift(day,-i),true]))
   return r.fulfill({json:{ok:true,date:day,coverage,activities:[],history:[]}})
 })
 await page.goto('/#performance-timeline')
 const timeline=page.locator('#performance-timeline')
 await expect(timeline.locator('[data-performance-window="7"]')).toHaveAttribute('aria-pressed','true')
 await timeline.locator('[data-performance-window="365"]').click()
 await expect(timeline.locator('[data-performance-window="365"]')).toHaveAttribute('aria-pressed','true')
 await expect(page.locator('#date')).toHaveValue(day)
 expect(reads).toBe(1)
 await page.evaluate(()=>location.hash='training-patterns')
 await expect(page.locator('#training-calendar .calendar-week')).toHaveCount(13)
 await expect(page.locator('#date')).toHaveValue(day)
 await expect(page.locator('#training-calendar')).toBeVisible()
 await expect(page.locator('#training-calendar [data-date="'+day+'"]')).toHaveCount(1)
 await page.evaluate(()=>location.hash='health-status')
 const hs=page.locator('#health-status-panel')
 await expect(hs.getByRole('group',{name:'Razdoblje grafa'}).getByRole('button')).toHaveText(['7 noći','28 noći'])
 await expect(hs.getByRole('button',{name:'7 noći',exact:true})).toHaveAttribute('aria-pressed','true')
 await hs.getByRole('button',{name:'28 noći',exact:true}).click()
 await expect(hs.locator('.hs-point')).toHaveCount(28)
 await expect(page.locator('#date')).toHaveValue(day)
 await page.evaluate(()=>location.hash='performance-timeline')
 await expect(timeline.locator('[data-performance-window="365"]')).toHaveAttribute('aria-pressed','true')
 await expect(page.locator('#history-window-control,[data-history-window]')).toHaveCount(0)
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1)
})


