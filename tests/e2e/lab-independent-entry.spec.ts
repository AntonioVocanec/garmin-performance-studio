import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
test.use({serviceWorkers:'block'});

for (const hash of ['blood-labs','view-lab']) {
  test('direct Lab is usable without a daily response and opens Overview on the selected day: '+hash, async ({page})=>{
    const {dashboardDates}=await mockDashboardApi(page);
    const day='2024-06-07'; let allowDay=false; const daily:string[]=[];
    await page.route('**/api/dashboard**',async r=>{
      expect(await page.locator('#startup-status').count()).toBe(0);
      daily.push(new URL(r.request().url()).searchParams.get('date')||'');
      return allowDay?r.fallback():r.fulfill({status:503,json:{ok:false}});
    });
    await page.goto('/#'+hash);
    await expect(page.locator('#blood-lab-history')).toContainText('nema spremljenih nalaza');
    await expect(page.locator('#startup-status')).toHaveCount(0);
    await page.locator('#date').evaluate((input:HTMLInputElement,value)=>{
      input.value=value; input.dispatchEvent(new Event('change',{bubbles:true}));
    },day);
    // A speculative read may run only after the archive became usable, for the opening day.
    expect(daily).not.toContain(day);
    allowDay=true;
    await page.locator('#dashboard-tab-overview').click();
    await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('data-rendered-date',day);
    expect(daily.length).toBeGreaterThan(0);
    expect([...new Set(dashboardDates)]).toEqual([day]);
  });
}

test('Lab releases its gate before the warm read and Overview reuses that read',async({page})=>{
  await mockDashboardApi(page);
  let release!:()=>void;
  const waiting=new Promise<void>(r=>release=r);
  let calls=0, gatePresent=true;
  await page.route('**/api/dashboard?**',async route=>{
    gatePresent=!!await page.locator('#startup-status').count();
    calls++;
    await waiting;
    await route.fallback();
  });
  try {
    await page.goto('/#blood-labs');
    await expect.poll(()=>calls).toBe(1);
    expect(gatePresent).toBe(false);
    await expect(page.locator('#blood-lab-history')).toContainText('nema spremljenih nalaza');
    await page.locator('#dashboard-tab-overview').click();
    release();
    await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('data-ready-state','ready');
    expect(calls).toBe(1);
  }finally{release()}
});
