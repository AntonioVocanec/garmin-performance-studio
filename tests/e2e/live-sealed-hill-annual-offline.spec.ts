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
for(const width of [320,390,1366])test('Hill past date is genuine, sparse gaps and local 90-day activities stay distinct, '+width,async({page})=>{
  const end='2026-12-19';const date=(n:number)=>new Date(Date.parse(end)-n*86400000).toISOString().slice(0,10);
  await page.setViewportSize({width,height:900});await page.clock.setFixedTime(new Date(end+'T12:00:00Z'));
  await page.route('**/api/**',r=>r.fulfill({json:{ok:false}}));await mockDashboardApi(page);
  const recent=Array.from({length:90},(_,i)=>({date:date(89-i),score:57,strength:22,endurance:29,vo2:50}));
  const year=Array.from({length:365},(_,i)=>({date:date(364-i),score:i===0?48:null,strength:i===0?20:null,endurance:i===0?31:null,vo2:null}));
  let calls=0;
  await page.route('**/api/analytics/hill-score**',r=>r.fulfill({json:{ok:true,updated:'2026-12-19T10:00:00+01:00',refreshing:false,progress:null,retryAfter:0,issues:[],message:null,stale:false,
    snapshot:{start:date(89),end,days:recent,activities:[]}}}));
  await page.route('**/api/analytics/hill-history?**',r=>{++calls;return r.fulfill({json:{ok:true,contract:'hill-dated-v1',initialized:true,scope:'account',end,days:year}});});
  await page.goto('/#hill-score');const root=page.locator('#hill-score-root');
  const menu=root.getByRole('group',{name:'Razdoblje',exact:true});const yr=menu.getByRole('button',{name:'365 dana',exact:true});
  await expect(menu.getByRole('button',{name:'7 dana',exact:true})).toHaveAttribute('aria-pressed','true');await expect(yr).toBeVisible();await yr.click();await expect(root).toContainText('Profili aktivnosti nisu godisnje arhivirani');
  const slider=root.getByRole('slider',{name:'Odaberi dan na grafu'});
  await slider.press('Home');await expect(root.locator('.hill-score b')).toHaveText('48');
  await slider.press('ArrowRight');await expect(root.locator('.hill-score b')).toHaveText('\u2014');
  await slider.press('End');await expect(root.locator('.hill-score b')).toHaveText('57');
  await root.getByRole('button',{name:'Profili za 90 dana',exact:true}).click();
  await expect(menu.getByRole('button',{name:'90 dana',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(root.locator('#hill-personal')).toBeVisible();
  expect(await root.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1);
  expect(calls).toBe(1);
});
test('Hill source outage does not prevent offline historical viewing or imply no activities',async({page})=>{
  const end='2026-12-19';const date=(n:number)=>new Date(Date.parse(end)-n*86400000).toISOString().slice(0,10);
  await page.clock.setFixedTime(new Date(end+'T12:00:00Z'));
  await page.route('**/api/**',r=>r.fulfill({json:{ok:false}}));await mockDashboardApi(page);
  await page.route('**/api/analytics/hill-score**',r=>r.fulfill({status:503,json:{detail:'unavailable'}}));
  await page.route('**/api/analytics/hill-history?**',r=>r.fulfill({json:{ok:true,contract:'hill-dated-v1',initialized:true,scope:'account',end,
     days:Array.from({length:365},(_,i)=>({date:date(364-i),score:i===364?52:null,strength:null,endurance:null,vo2:null}))}}));
  await page.goto('/#hill-score');const root=page.locator('#hill-score-root');
  await expect(root.locator('.hill-score b')).toHaveText('52');await expect(root.getByRole('button',{name:'365 dana',exact:true})).toBeVisible();
  await expect(root).toContainText('Profili pojedinih aktivnosti nisu ucitani.');
  await expect(root.locator('#hill-personal')).toHaveCount(0);
});

