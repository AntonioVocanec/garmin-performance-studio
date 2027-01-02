import {test, expect} from '@playwright/test';
import {dashboardPayload,mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block'});
for (const width of [390,1366]) for (const mode of ['unavailable','dated','current','undated']) {
  test(`Fitness Age displays only confirmed source date ${mode} ${width}`,async({page})=>{
    const selected='2026-12-25';
    await page.setViewportSize({width,height:900});
    await page.clock.setFixedTime(new Date(selected+'T11:00:00+01:00'));
    await mockDashboardApi(page);
    await page.route('**/api/dashboard?**',route=>{
      const p=dashboardPayload(selected);
      (p.sources as any).fitnessAge={ok:mode!=='unavailable',...(mode==='dated'?{date:'2026-12-23'}:mode==='current'?{date:selected}:{})};
      p.normalized.fitnessAge=mode==='unavailable'?{}:{fitnessAge:25.25,chronologicalAge:30};
      return route.fulfill({json:p});
    });
    await page.goto('/#garmin-performance-profile');
    await expect(page.locator('#fitness-age')).toBeVisible();
    if(mode==='unavailable')await expect(page.locator('#fitness-age')).toHaveText('—');
    else {await expect(page.locator('#fitness-age')).toHaveText('25');await expect(page.locator('#fitness-delta')).toContainText('−5 god.');}
    const stamp=page.locator('#fitness-updated');
    if(mode==='dated'){
      await expect(stamp).toContainText('23');
      await expect(stamp).toContainText('Još nema današnjeg mjerenja.');
    } else if(mode==='current'){
      await expect(stamp).toContainText('25');
      await expect(stamp).not.toContainText('Još nema');
    }
    else await expect(page.locator('#fitness-updated')).toHaveText('—');
  });
}
