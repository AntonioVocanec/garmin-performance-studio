import {test, expect} from '@playwright/test'
import {dashboardPayload,mockDashboardApi} from './fixtures'
const day='2026-12-19'
const shift=(on:string,n:number)=>new Date(Date.parse(on)+n*86400000).toISOString().slice(0,10)
for (const width of [320,390,1366]) test('actual asset: fresh Status direct, via Sažetak and after reopening at '+width, async({context,page,baseURL})=>{
 const origin=new URL(baseURL!).origin
 await context.route('**/*',route=>{
   const req=route.request(),u=new URL(req.url())
   return u.origin===origin&&req.method()==='GET'&&!u.pathname.startsWith('/api/') ? route.continue() : route.abort()
 })
 await page.setViewportSize({width,height:840})
 await page.clock.setFixedTime(new Date(day+'T15:00:00+01:00'))
 await page.route('**/api/**',r=>r.fulfill({json:{ok:false}}))
 await mockDashboardApi(page)
 await page.route('**/api/dashboard?**', r=>{
   const d=new URL(r.request().url()).searchParams.get('date')!
   return r.fulfill({json:dashboardPayload(d)})
 })
 await page.route('**/api/analytics/training-status-history?**',r=>{
   const date=new URL(r.request().url()).searchParams.get('day')!
   return r.fulfill({json:{ok:true,date,observations:Array.from({length:365},(_,i)=>({date:shift(date,-i),code:'PRODUCTIVE'}))}})
 })
 await page.goto('/#training-status')
 const root=page.locator('#training-status-root')
 const active=(n:number)=>expect(root.getByRole('button',{name:n+' dana',exact:true})).toHaveAttribute('aria-pressed','true')
 await active(7)
 await root.getByRole('button',{name:'28 dana',exact:true}).click()
 await active(28)
 await page.locator('#ps-prev').click()
 await expect(page.locator('#date')).toHaveValue(shift(day,-1))
 await active(28)
 await page.evaluate(()=>location.hash='training-load')
 const summary=page.locator('#training-load-status')
 await expect(summary.locator('#garmin-training-status')).toContainText('Produktivan')
 await summary.getByRole('link',{name:'Detalji za Training Status'}).click()
 await expect(page).toHaveURL(/#training-status$/)
 await active(7)
 await expect(page.locator('#date')).toHaveValue(shift(day,-1))
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1)
})

