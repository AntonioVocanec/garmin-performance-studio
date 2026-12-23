import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test('Lab does not announce a zero report count until the first archive read succeeds',async({page})=>{
 await mockDashboardApi(page);
 const ep='/api/lab-reports';let repaired=false;
 await page.route('**/api/lab-reports',r=>repaired
  ?r.fulfill({json:{ok:true,aiConfigured:false,reports:[]}})
  :r.fulfill({status:500,json:{ok:false,error:'Synthetic unavailable archive'}}));
 const response=()=>page.waitForResponse(r=>new URL(r.url()).pathname===ep);
 const first=response();await page.goto('/#blood-labs');expect((await first).status()).toBe(500);
 const badge=page.locator('#blood-lab-count'),retry=page.locator('#blood-lab-retry');
 await expect(retry).toBeVisible();await expect(badge).toBeVisible();await expect(badge).not.toContainText('0 analiza');
 repaired=true;const done=response();await retry.click();expect((await done).status()).toBe(200);
 await expect(badge).toHaveText('0 analiza');await expect(retry).toBeHidden();
});
