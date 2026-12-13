import { expect,test } from '@playwright/test';
import { dashboardPayload, mockDashboardApi } from './fixtures';

test('date changes leave hidden charts untouched and publish the latest context when opened', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await mockDashboardApi(page);
  await page.route('**/api/dashboard?**',async route=>{
    const date=new URL(route.request().url()).searchParams.get('date')!;
    const response=dashboardPayload(date);
    Object.assign(response.normalized,{
      weeklyContext:{...response.normalized.weeklyContext,
        lifeEvents:[{id:'date-specific',date:'2026-10-30',category:'sauna',note:'Zapis '+date}]},
    });
    await route.fulfill({json:response});
  });
  await page.goto('/#lab-recovery-panel-sleep');
  const chart=page.locator('#sleep-chart');
  await chart.scrollIntoViewIfNeeded();
  await expect(chart.locator('canvas').first()).toBeVisible();
  const original=await chart.getAttribute('_echarts_instance_');
  await page.locator('#overview-details > summary').click();
  for(const date of ['2026-10-31','2026-10-30']){
    await page.locator('#date').fill(date);
    await page.locator('#date').dispatchEvent('change');
    await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('data-rendered-date',date);
    await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    await expect(chart).toHaveAttribute('_echarts_instance_', original!);
  }
  await page.locator('#overview-details > summary').click();
  await chart.scrollIntoViewIfNeeded();
  const inspector=page.locator('[data-chart-inspector-for="sleep-chart"]');
  await inspector.locator('summary').click();
  await expect(inspector.locator('tbody')).toContainText('Zapis 2026-10-30');
  await expect(inspector.locator('tbody')).not.toContainText('Zapis 2026-10-31');
});
