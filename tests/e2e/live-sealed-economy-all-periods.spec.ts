import { test, expect } from '@playwright/test';
import {mockDashboardApi} from './fixtures';
test.beforeEach(async({context, page, baseURL})=>{
  const origin=new URL(baseURL!).origin
  await context.route('**/*',route=>{
    const req=route.request(), u=new URL(req.url())
    if(u.origin!==origin || req.method()!=='GET' || u.pathname.startsWith('/api/')) return route.abort()
    return route.continue()
  })
  await page.route('**/api/**',route=>route.fulfill({json:{ok:false}}))
})
test.use({serviceWorkers:'block', reducedMotion:'reduce'});
for (const width of [320,390,1366]) test('economy calendar ranges, sparse and neighboring tools on '+width,async ({page})=>{
  const target='2026-12-19';
  const date=(n:number)=>new Date(Date.parse(target)-n*86400000).toISOString().slice(0,10);
  const ages=[365,364,90,89,28,27,7,6,0,-1];
  await page.setViewportSize({width,height:900});
  await page.clock.setFixedTime(new Date(target+'T12:00:00Z'));
  await page.route('**/api/**',route=>route.fulfill({status:200,json:{ok:false}}));
  await mockDashboardApi(page);
  await page.route('**/api/garmin-profile**',route=>route.fulfill({json:{ok:true,data:{date:target,runningEconomy:{
    history:ages.map(n=>({date:date(n),score:210+n/100}))
  }}}}));
  await page.goto('/#running-economy');
  const root=page.locator('#running-economy-root');
  const group=root.getByRole('group',{name:'Razdoblje prikaza'});
  await expect(group.getByRole('button')).toHaveCount(4);await expect(group.getByRole('button',{name:'7 d',exact:true})).toHaveAttribute('aria-pressed','true');
  for(const n of [7,28,90,365,7]){
    const b=group.getByRole('button',{name:n+' d',exact:true});await b.click();
    await expect(b).toHaveAttribute('aria-pressed','true');
    const included=ages.filter(a=>a>=0&&a<n);
    await expect(root.locator('.plot i')).toHaveCount(included.length);
    await expect(root.locator('.stats strong').nth(1)).toContainText(included.length+' / '+n);
    await root.locator('.plot').press('Home');
    await expect(root.locator('.headline time')).toHaveAttribute('datetime',date(n-1));
    expect(await root.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1);
  }
  await page.evaluate(()=>location.hash='training-trends');
  await expect(page.locator('#garmin-performance-profile .race-predictions-panel')).toBeVisible();
  await page.evaluate(()=>location.hash='running-economy');
  await expect(group.getByRole('button',{name:'7 d',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#date')).toHaveValue(target);
});

