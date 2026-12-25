import {test,expect} from '@playwright/test';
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
test.use({serviceWorkers:'block',reducedMotion:'reduce'});
for(const width of [320,390,1366]) test('VO2 offline-only annual, no invented points, '+width,async({page})=>{
  const target='2026-12-19';
  const date=(n:number)=>new Date(Date.parse(target)-n*86400000).toISOString().slice(0,10);
  await page.setViewportSize({width,height:900});await page.clock.setFixedTime(new Date(target+'T12:00:00Z'));
  await page.route('**/api/**',r=>r.fulfill({json:{ok:false}}));
  await mockDashboardApi(page);
  await page.route('**/api/dashboard?**',async r=>{
    const {dashboardPayload}=await import('./fixtures');
    const day=new URL(r.request().url()).searchParams.get('date')!;
    const p=dashboardPayload(day);p.normalized.garminTraining.vo2Max=null as never;
    await r.fulfill({json:p});
  });
  let calls=0;
  await page.route('**/api/analytics/vo2-history?**',r=>{
    ++calls;
    const day=new URL(r.request().url()).searchParams.get('day')!;
    if(day!==target)return r.fulfill({status:503,json:{detail:'unavailable'}});
    return r.fulfill({json:{sport:'running',scope:'account-sport',source:'local-dated-archive',initialized:true,windowStart:date(364),windowEnd:target,windowDays:365,dataDays:4,date:date(0),watchValue:57,
    history:Array.from({length:365},(_,i)=>({date:date(364-i),value:[0,1,100,364].includes(i)?57:null}))}});
  });
  await page.goto('/#vo2-max');const root=page.locator('#vo2-max-root');
  const yr=root.getByRole('button',{name:'365 dana',exact:true});await expect(root.getByRole('button',{name:'7 dana',exact:true})).toHaveAttribute('aria-pressed','true');await expect(yr).toBeEnabled();await yr.click();
  await expect(root).toContainText('4/365 dana');await expect(yr).toHaveAttribute('aria-pressed','true');
  await expect(root.locator('svg.vo-data line[data-join="adjacent"]')).toHaveCount(1);
  await expect(root.locator('svg.vo-data line[data-join="visual-gap"]')).toHaveCount(2);
  await expect(root.locator('svg.vo-data polygon[data-vo-area]')).toHaveCount(3);
  await expect(root.locator('circle[data-observed]')).toHaveCount(4);
  await expect(root.locator('svg.vo-data line[stroke-dasharray]')).toHaveCount(0);
  await root.getByRole('button',{name:'Svi dani',exact:true}).click();await expect(root.locator('tbody tr')).toHaveCount(365);
  await expect(root.locator('tbody tr:first-child')).toContainText('57');await expect(root.locator('tbody tr:nth-child(2)')).toContainText('Bez zapisa');
  expect(await root.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1);
  await root.getByRole('button',{name:'28 dana',exact:true}).click();await expect(root.locator('tbody tr')).toHaveCount(28);
  expect(calls).toBe(1);
});

test('absent archive preserves a valid 90-day dashboard, does not claim a year',async({page})=>{
  await page.setViewportSize({width:390,height:900});
  await page.route('**/api/**',r=>r.fulfill({json:{ok:false}}));
  await mockDashboardApi(page);
  await page.route('**/api/analytics/vo2-history?**',r=>r.fulfill({status:503,json:{detail:'unavailable'}}));
  await page.goto('/#vo2-max');
  const root=page.locator('#vo2-max-root');
  await expect(root.getByRole('button',{name:'365 dana',exact:true})).toBeDisabled();
  await expect(root.locator('.vo-value')).toContainText('59,6');
  await expect(root.getByRole('button',{name:'7 dana',exact:true})).toHaveAttribute('aria-pressed','true');
});
