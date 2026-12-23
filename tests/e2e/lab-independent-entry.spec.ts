import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
test.use({serviceWorkers:'block'});

for (const hash of ['blood-labs','view-lab']) {
  test('direct Lab is usable without a daily response and opens Overview on the selected day: '+hash, async ({page})=>{
    const {dashboardDates}=await mockDashboardApi(page);
    const day='2024-06-07'; let allowDay=false; const daily:string[]=[];
    await page.route('**/api/dashboard**',r=>{
      daily.push(new URL(r.request().url()).searchParams.get('date')||'');
      return allowDay?r.fallback():r.fulfill({status:503,json:{ok:false}});
    });
    await page.goto('/#'+hash);
    await expect(page.locator('#blood-lab-history')).toContainText('nema spremljenih nalaza');
    await expect(page.locator('#startup-status')).toHaveCount(0);
    await page.locator('#date').evaluate((input:HTMLInputElement,value)=>{
      input.value=value; input.dispatchEvent(new Event('change',{bubbles:true}));
    },day);
    expect(daily).toEqual([]);
    allowDay=true;
    await page.locator('#dashboard-tab-overview').click();
    await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('data-rendered-date',day);
    expect(daily.length).toBeGreaterThan(0);
    expect([...new Set(dashboardDates)]).toEqual([day]);
  });
}
