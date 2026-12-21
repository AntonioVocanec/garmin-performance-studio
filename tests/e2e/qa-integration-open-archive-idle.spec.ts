import {test, expect} from '@playwright/test'
import {mockDashboardApi} from './fixtures'

for(const width of [320,390,1366])test('compiled Studio and registered queue stay idle before consent at '+width,async({context,page,request,baseURL})=>{
 const origin=new URL(baseURL!).origin
 const path='/api/analytics/run-history-full'
 const before=await request.get(path)
 expect(before.status()).toBe(200)
 expect(before.headers()['cache-control']).toBe('private, no-store')
 expect(before.headers()['access-control-allow-origin']).toBeUndefined()
 const same=await before.json()
 expect(same.state).toBe('idle');expect(same.requestsToday).toBe(0);expect(same.budget).toBe(48)
 const denied=await request.post(path,{data:{action:'start'},headers:{Origin:'https://external.invalid','Sec-Fetch-Site':'same-origin'}})
 expect(denied.status()).toBe(403)
 expect(denied.headers()['cache-control']).toBe('private, no-store')
 expect((await (await request.get(path)).json()).state).toBe('idle')
 await context.route('**/*',route=>{
   const req=route.request(),u=new URL(req.url())
   return u.origin===origin&&req.method()==='GET'&&(!u.pathname.startsWith('/api/')||u.pathname===path)?route.continue():route.abort()
 })
 await page.setViewportSize({width,height:900})
 await page.route('**/api/**',r=>new URL(r.request().url()).pathname===path?r.fallback():r.fulfill({json:{ok:false}}))
 await mockDashboardApi(page)
 await page.route('**/api/analytics/run-performance?*',r=>{
   const d=new URL(r.request().url()).searchParams.get('day')||'2026-12-19'
   return r.fulfill({json:{ok:true,day:d,days:28,first:d,start:d,error:{pace:{n:0,value:null},pulse:{n:0,value:null}},saved:[],plan:null,comparisons:[],runs:[]}})
 })
 await page.route('**/api/analytics/run-history',r=>r.fulfill({json:{ok:true,enabled:false,running:false,wait:0,days:90,total:4,done:2,partial:1,deferred:0,limited:false,failures:0}}))
 const seen:string[]=[]
 page.on('request',req=>{if(new URL(req.url()).pathname===path)seen.push(req.method())})
 await page.goto('/#my-performance')
 await page.locator('details.backfill > summary').click()
 const full=page.locator('#my-performance-root details.full')
 await expect(full).toBeVisible()
 expect(seen).toEqual([])
 await full.locator('> summary').click()
 await expect(full).toContainText('Nije pokrenuta')
 await expect(full.getByRole('button',{name:'Pokreni cjelovitu dopunu'})).toBeVisible()
 expect(seen).toEqual(['GET'])
 await expect(full.getByRole('progressbar')).toHaveCount(0)
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1)
 const after=await (await request.get(path)).json()
 expect([after.state,after.total,after.requestsToday]).toEqual(['idle',0,0])
})

