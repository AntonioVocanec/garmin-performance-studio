import {test, expect} from '@playwright/test'
import {mockDashboardApi} from './fixtures'
for(const width of [320,390,1366]) test('untouched Pregled still opens and switches back on '+width, async({context,page,baseURL})=>{
 const origin=new URL(baseURL!).origin
 await context.route('**/*',route=>{
   const req=route.request(),u=new URL(req.url())
   return u.origin===origin&&req.method()==='GET'&&!u.pathname.startsWith('/api/') ? route.continue() : route.abort()
 })
 await page.setViewportSize({width,height:840})
 await page.route('**/api/**',r=>r.fulfill({json:{ok:false}}))
 await mockDashboardApi(page)
 await page.goto('/')
 await expect(page.locator('#day-summary')).toBeVisible()
 await expect(page.locator('#dashboard-tab-overview')).toBeVisible()
 await page.locator('#dashboard-tab-performance').click()
 await expect(page.locator('#dashboard-view-performance')).toBeVisible()
 await page.locator('#dashboard-tab-overview').click()
 await expect(page.locator('#day-summary')).toBeVisible()
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1)
})

