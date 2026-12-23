import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
test.use({serviceWorkers:'block'});
test('interrupted synthetic analysis never saves; returning to Lab preserves explicit retry and saves once', async({page})=>{
  const api=await mockDashboardApi(page);
  let attempts=0, release!:()=>void;
  const wait=new Promise<void>(r=>{release=r});
  await page.route('**/api/lab-reports/analyze', async route=>{
    attempts++;
    if(attempts===1){ await wait; return route.abort('failed'); }
    return route.fallback();
  });
  const button=page.locator('#blood-lab-analyze'),file=page.locator('#blood-lab-file');
  try {
    await page.goto('/#blood-labs');
    await expect(page.locator('#blood-lab-history')).toContainText('nema spremljenih nalaza');
    await file.setInputFiles({name:'QA.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7 synthetic QA\n%%EOF')});
    await page.locator('#blood-lab-consent').check();
    await button.click(); await expect.poll(()=>attempts).toBe(1);
    await page.locator('#dashboard-tab-overview').click();
    await expect(page.locator('#dashboard-view-overview')).toBeVisible();
    release();
    await page.locator('#dashboard-tab-lab').click();
    await expect(button).toBeEnabled();
    await expect(page.locator('#blood-lab-consent')).toBeChecked();
    await expect(page.locator('.blood-lab-file-row')).toHaveCount(1);
    expect(attempts).toBe(1);expect(api.bloodLabWrites).toHaveLength(0);
    await button.click();await expect(page.locator('#blood-lab-review')).toBeVisible();
    expect(attempts).toBe(2);expect(api.bloodLabWrites).toHaveLength(0);
    await page.locator('#blood-lab-save').click();
    await expect(page.locator('#blood-lab-history .blood-report')).toHaveCount(1);
    expect(api.bloodLabWrites).toHaveLength(1);
  } finally {release();}
});
