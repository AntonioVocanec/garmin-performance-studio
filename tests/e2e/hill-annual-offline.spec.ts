import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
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

test('dated Hill Score takes precedence while activity profiles retain their own window',async({page})=>{
  const end='2026-12-19';
  const date=(n:number)=>new Date(Date.parse(end)-n*86400000).toISOString().slice(0,10);
  await page.clock.setFixedTime(new Date(end+'T12:00:00Z'));
  await mockDashboardApi(page);
  const recent=Array.from({length:90},(_,i)=>({date:date(97-i),score:57,strength:22,endurance:29,vo2:50}));
  const year=Array.from({length:365},(_,i)=>({date:date(364-i),score:i>=354?64:null,strength:i>=354?40:null,endurance:null,vo2:null}));
  await page.route('**/api/analytics/hill-score**',r=>r.fulfill({json:{ok:true,updated:date(8)+'T10:00:00+01:00',
    refreshing:false,progress:null,retryAfter:0,issues:[],message:null,stale:true,snapshot:{start:date(97),end:date(8),days:recent,activities:[]}}}));
  await page.route('**/api/analytics/hill-history?**',r=>r.fulfill({json:{ok:true,contract:'hill-dated-v1',initialized:true,scope:'account',end,days:year}}));
  await page.goto('/#hill-score');
  const panel=page.locator('#hill-score-root');
  await expect(panel.locator('.hill-sync time')).toHaveAttribute('datetime',end);
  await expect(panel.locator('.hill-score b')).toHaveText('64');
  await expect(panel.locator('.hill-sync')).not.toContainText('na čekanju');
  await expect(panel.locator('.hill-history-note')).toContainText('Profili aktivnosti dostupni su do');
  await expect(panel.locator('#hill-personal')).toBeVisible();
  await panel.getByRole('button',{name:'90 dana',exact:true}).click();
  await panel.getByRole('slider',{name:'Odaberi dan na grafu'}).press('End');
  await expect(panel.locator('.hill-result time')).toHaveAttribute('datetime',end);
});
