import {test} from '@playwright/test';
test.beforeEach(async({context, page, baseURL})=>{
  const origin=new URL(baseURL!).origin
  await context.route('**/*',route=>{
    const req=route.request(), u=new URL(req.url())
    if(u.origin!==origin || req.method()!=='GET' || u.pathname.startsWith('/api/')) return route.abort()
    return route.continue()
  })
  await page.route('**/api/**',route=>route.fulfill({json:{ok:false}}))
})
import {overviewDayScenarios} from './overviewDayScenarios';

overviewDayScenarios();
