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
    p.normalized.recovery.hrvLastNight=55;
    p.normalized.recoveryTrends=[{date:day,hrv:55}];
    await route.fulfill({json:p});
  });
  await page.goto('/');
  const metric=page.locator('[data-health=hrv]');
  await expect(metric.locator('strong')).toHaveText('55ms');
  await expect(metric).toContainText('Bez osobne baze');
  await metric.click();
  const panel=page.locator('dialog.v1-history');
  await expect(panel.locator('.hx-top')).toContainText('55 ms');
  await expect(panel.locator('[data-hx-key=hrv]')).toHaveAttribute('aria-pressed','true');
});
