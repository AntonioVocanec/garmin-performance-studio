import {test, expect} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';

test('one prior night preserves the reading in the overview and its details',async({page})=>{
  await mockDashboardApi(page);
  await page.route('**/api/dashboard**',async route=>{
    const day=new URL(route.request().url()).searchParams.get('date')!;
    const p=dashboardPayload(day);
    const ref={current:55,median28d:null,delta:null,sampleDays:1,expectedDays:28,minimumDays:7,
      windowStart:'2026-10-24',windowEnd:'2026-11-20',sampleStatus:'insufficient',method:'prior28-median-q7-v1'};
    Object.assign(p.normalized.personalRecoveryBaseline.hrv,ref);
    await route.fulfill({json:p});
  });
  await page.goto('/');
  await page.locator('.ov-more > summary').filter({hasText:'Garminovi dnevni signali'}).click();
  await expect(page.locator('#today-hrv')).toBeVisible();
  await expect(page.locator('#today-hrv')).toHaveText('55 ms');
  await expect(page.locator('#today-hrv-context')).toContainText('1 od potrebnih 7');
  await page.locator('#daily-signals a[href="#lab-recovery-panel-baseline"]').first().click();
  await expect(page.locator('#baseline-hrv')).toContainText('55 ms');
  await expect(page.locator('#baseline-hrv-delta')).toContainText('1 od potrebnih 7');
});
