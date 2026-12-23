import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test('Lab filters cannot invent a confirmed empty archive after an unsuccessful initial read',async({page})=>{
 await mockDashboardApi(page);let repaired=false;const ep='/api/lab-reports';
 await page.route('**/api/lab-reports',r=>repaired
   ?r.fulfill({json:{ok:true,aiConfigured:false,reports:[]}})
   :r.fulfill({status:500,json:{ok:false,error:'Synthetic unavailable archive'}}));
 const response=()=>page.waitForResponse(r=>new URL(r.url()).pathname===ep);
 const first=response();await page.goto('/#blood-labs');expect((await first).status()).toBe(500);
 const badge=page.locator('#blood-lab-count'),retry=page.locator('#blood-lab-retry'),search=page.locator('#blood-lab-search'),history=page.locator('#blood-lab-history');
 await expect(retry).toBeVisible();await expect(badge).toHaveText('—');
 await search.fill('Example QA');await page.locator('#blood-lab-status-filter').selectOption('review');await search.fill('');
 await expect(badge).toHaveText('—');await expect(history).not.toContainText('Još nema spremljenih nalaza');await expect(page.locator('#blood-lab-filter-count')).not.toContainText('0 od 0');
 repaired=true;const good=response();await retry.click();expect((await good).status()).toBe(200);
 await expect(badge).toHaveText('0 analiza');await expect(history).toContainText('Još nema spremljenih nalaza');
 await search.fill('Example QA');await expect(page.locator('#blood-lab-filter-count')).toContainText('0 od 0');
});
