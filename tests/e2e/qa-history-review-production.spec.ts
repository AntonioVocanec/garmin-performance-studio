import {expect,test} from '@playwright/test'
import {mockDashboardApi,dashboardPayload} from './fixtures'
const day='2026-12-19'
const passivePaths=new Set(['/api/analytics/training-log','/api/analytics/garmin-load-ratio-history','/api/analytics/run-history-full'])
const urlOf=(s:string)=>new URL(s)
for(const width of [320,390,1366]){
test('production Load Focus days and no obsolete header at '+width,async({context,page,baseURL})=>{
 const origin=urlOf(baseURL!).origin
 await context.route('**/*',r=>{const q=r.request(),u=urlOf(q.url())
  return u.origin===origin&&q.method()==='GET'&&(!u.pathname.startsWith('/api/')||passivePaths.has(u.pathname))?r.continue():r.abort()})
 await page.setViewportSize({width,height:900});await page.clock.setFixedTime(new Date(day+'T15:00:00+01:00'))
 await page.route('**/api/**',r=>r.fulfill({json:{ok:false}}))
 await mockDashboardApi(page)
 await page.route('**/api/dashboard?**', r=>{
   const d=urlOf(r.request().url()).searchParams.get('date')!
   const payload=dashboardPayload(d)
   payload.normalized.garminTraining.trainingStatus.acuteLoad=null as never
   payload.normalized.garminTraining.trainingStatus.loadRatio=null as never
   return r.fulfill({json:payload})
 })
 await page.route(/\/api\/analytics\/(training-log|garmin-load-ratio-history)\?/u,r=>{
   const q=r.request(),u=urlOf(q.url())
   return q.method()==='GET'&&u.origin===origin&&passivePaths.has(u.pathname)&&/^2026-12-(19|18)$/.test(u.searchParams.get('day')||'')?r.continue():r.abort()
 })
 await page.goto('/#lf-panel-training')
 await expect(page.locator('#date')).toHaveValue(day)
 const panel=page.locator('#lf-panel-training')
 const ac=panel.locator('[data-plot="lf-acute-chart"]'),ratio=panel.locator('[data-plot="lf-ratio-chart"]')
 await expect(panel.locator('.lf-band-coverage').first()).toContainText('7 od 7')
 for(const n of [28,90,365]){
  await panel.locator('[data-lf-period="'+n+'"]').click()
  await expect(panel.locator('.lf-band-coverage').first()).toContainText(n+' od '+n)
  await expect(ac.locator('svg .tl-range-area')).toHaveCount(1)
  const counts=async (l:typeof ac)=>l.evaluate(node=>{const p=JSON.parse((node as HTMLDivElement).dataset.chart!);return {
   span:p.labels.length, measured:p.rows[0].data.filter(Number.isFinite).length,
   bound:p.range.days.filter((r:any)=>r&&Number.isFinite(r.min)&&Number.isFinite(r.max)&&r.max>=r.min).length
  }})
  expect(await counts(ac)).toEqual({span:n,measured:n===365?150:n,bound:n})
  expect(await counts(ratio)).toEqual({span:n,measured:28,bound:n})
 }
 await page.goto('/#history-window-control')
 await expect(page.getByText('Trening kroz vrijeme',{exact:true})).toBeVisible()
 await expect(page.locator('#history-window-control')).toHaveCount(0)
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1)
})
test('production agenda unchanged and one-time archive idle at '+width,async({context,page,request,baseURL})=>{
 const origin=urlOf(baseURL!).origin, path='/api/analytics/run-history-full'
 const before=await request.get(path)
 expect(before.status()).toBe(200)
 expect(before.headers()['cache-control']).toBe('private, no-store')
 const b=await before.json();expect([b.state,b.total,b.requestsToday,b.budget]).toEqual(['idle',0,0,48])
 await context.route('**/*',r=>{const q=r.request(),u=urlOf(q.url());return u.origin===origin&&q.method()==='GET'&&(!u.pathname.startsWith('/api/')||u.pathname===path)?r.continue():r.abort()})
 await page.setViewportSize({width,height:900})
 await page.route('**/api/**',r=>urlOf(r.request().url()).pathname===path?r.continue():r.fulfill({json:{ok:false}}))
 await mockDashboardApi(page)
 await page.route('**/api/analytics/run-performance?*',r=>{
   const d=urlOf(r.request().url()).searchParams.get('day')||day
   return r.fulfill({json:{ok:true,day:d,days:28,first:d,start:d,error:{pace:{n:0,value:null},pulse:{n:0,value:null}},saved:[],plan:null,comparisons:[],runs:[]}})
 })
 await page.route('**/api/analytics/run-history',r=>r.fulfill({json:{ok:true,enabled:false,running:false,wait:0,days:90,total:4,done:2,partial:1,deferred:0,limited:false,failures:0}}))
 const seen:string[]=[]
 page.on('request',req=>{if(urlOf(req.url()).pathname===path)seen.push(req.method())})
 await page.goto('/')
 await expect(page.locator('#day-summary')).toBeVisible()
 await page.goto('/#my-performance')
 await page.locator('details.backfill > summary').click()
 const full=page.locator('#my-performance-root details.full')
 await expect(full).toBeVisible();expect(seen).toEqual([])
 await full.locator('> summary').click()
 await expect(full).toContainText('Nije pokrenuta')
 await expect(full.getByRole('button',{name:'Pokreni cjelovitu dopunu'})).toBeVisible()
 expect(seen).toEqual(['GET'])
 await expect(full.getByRole('progressbar')).toHaveCount(0)
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1)
 const untouched=await (await request.get(path)).json()
 expect([untouched.state,untouched.total,untouched.requestsToday]).toEqual(['idle',0,0])
})
}

