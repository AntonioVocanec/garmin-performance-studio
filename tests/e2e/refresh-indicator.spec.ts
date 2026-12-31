import {expect, test} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block'});

for(const width of [320,1366]){
 test('refresh status distinguishes schedule, actual progress and blocked state at '+width, async({page})=>{
  await page.setViewportSize({width,height:900});
  await mockDashboardApi(page);
  await page.clock.install({time:new Date('2026-12-26T06:00:00Z')});
  const base={ok:true,enabled:true,pending:false,running:false,completedCycles:1,registered:29,state:'received'};
  let response:any={...base,nextScheduledAt:Date.parse('2026-12-26T06:05:00Z')/1000,lastCycle:{startedAt:'2026-12-26T05:55:00Z',finishedAt:'2026-12-26T05:59:00Z',complete:true}};
  let posts=0,reads=0;
  await page.route(/\/api\/source-refresh\?progress=true$/,r=>{reads++;return r.fulfill({json:response})});
  await page.route('**/api/source-refresh',r=>{if(r.request().method()==='POST')posts++;return r.fulfill({json:response})});
  await page.goto('/');
  const indicator=page.locator('.refresh-indicator');
  await expect(indicator).toHaveAttribute('data-state','scheduled');
  await expect(indicator.getByRole('progressbar')).toHaveAttribute('aria-valuenow','50');
  response={...base,running:true,state:'received',activeCycle:{eligible:20,processed:5},nextScheduledAt:response.nextScheduledAt,lastCycle:response.lastCycle};
  await page.clock.fastForward(16000);
  await expect(indicator).toHaveAttribute('data-state','active');
  await expect(indicator.getByRole('progressbar')).toHaveAttribute('aria-valuenow','25');
  await expect(indicator).toContainText('5 / 20 poslova');
  response={...response,activeCycle:null};
  await page.clock.fastForward(6000);
  await expect(indicator.getByRole('progressbar')).not.toHaveAttribute('aria-valuenow');
  response={...base,running:true,activeCycle:{eligible:20,processed:20},nextScheduledAt:response.nextScheduledAt,lastCycle:response.lastCycle};
  await page.clock.fastForward(6000);
  await expect(indicator.getByRole('progressbar')).toHaveAttribute('aria-valuenow','100');
  await expect(indicator).toContainText(/Zavr.na provjera/);
  const completedAt=await page.evaluate(()=>Date.now()+4000);
  response={...base,completedCycles:2,nextScheduledAt:(completedAt+300000)/1000,lastCycle:{startedAt:new Date(completedAt-300000).toISOString(),finishedAt:new Date(completedAt).toISOString(),eligible:20,complete:true}};
  await page.clock.fastForward(6000);
  await expect(indicator).toHaveAttribute('data-state','complete');
  await expect(indicator.getByRole('progressbar')).toHaveAttribute('aria-valuenow','100');
  await page.clock.fastForward(9000);
  await expect(indicator).toHaveAttribute('data-state','scheduled');
  response={...base,state:'blocked',nextScheduledAt:response.nextScheduledAt,lastCycle:response.lastCycle};
  await page.clock.fastForward(16000);
  await expect(indicator).toHaveAttribute('data-state','blocked');
  await expect(indicator.getByRole('progressbar')).toHaveCount(0);
  await expect(indicator).toContainText(/zaustavljeno/);
  expect(posts).toBe(0);expect(reads).toBeGreaterThanOrEqual(4);
  expect(await indicator.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
 });
}

test('manual refresh reuses its existing polling rather than starting a second status loop',async({page})=>{
 await mockDashboardApi(page);
 await page.clock.install({time:new Date('2026-12-26T06:00:00Z')});
 const base={ok:true,enabled:true,pending:false,running:false,completedCycles:1,registered:29,state:'received'};
 let reads=0,posts=0,manualReads=0;
 let manualResponse:any={...base,pending:true,accepted:true};
 await page.route(/\/api\/source-refresh\?progress=true$/,r=>{reads++;return r.fulfill({json:base})});
 await page.route('**/api/source-refresh',r=>{
   if(r.request().method()==='POST')posts++;else manualReads++;
   return r.fulfill({json:manualResponse});
 });
 await page.goto('/');
 await expect(page.locator('#startup-status')).toHaveCount(0);
 await expect(page.locator('.refresh-indicator')).toHaveAttribute('data-state','idle');
 const count=reads;
 await page.locator('#refresh').evaluate(el=>{el.dispatchEvent(new MouseEvent('click',{bubbles:true}));el.dispatchEvent(new MouseEvent('click',{bubbles:true}));});
 await expect.poll(()=>posts).toBe(1);
 await expect(page.locator('.refresh-indicator')).toHaveAttribute('data-state','active');
 manualResponse={...base,running:true,activeCycle:{eligible:10,processed:2}};
 await page.clock.fastForward(6000);
 await expect.poll(()=>manualReads).toBe(1);
 await expect(page.locator('.refresh-indicator').getByRole('progressbar')).toHaveAttribute('aria-valuenow','20');
 expect(reads).toBe(count);
 manualResponse={...base,completedCycles:2};
 await page.clock.fastForward(6000);
 await expect.poll(()=>manualReads).toBe(2);
 await expect.poll(()=>reads).toBeGreaterThan(count);
 expect(posts).toBe(1);
});
