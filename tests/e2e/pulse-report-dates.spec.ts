import {test, expect} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';
test.use({serviceWorkers:'block'});
test('Pulse Ox detailed daily readings also end on the last dated observation, not today',async({page})=>{
  const end='2026-12-19',day=(offset:number)=>new Date(Date.parse(end)+offset*86400000).toISOString().slice(0,10);
  await page.clock.setFixedTime(new Date(end+'T15:00:00+01:00'));
  await mockDashboardApi(page);
  await page.route('**/api/dashboard?**',r=>{const p=dashboardPayload(end);
    Object.assign(p.normalized,{dailySummary:{date:end},recoveryTrends:[-6,-4,-1].map(n=>({date:day(n),daySpO2:97}))});
    Object.assign(p.sources,{dailySummaries:{ok:true,count:3}});
    return r.fulfill({json:p});});
  await page.route('**/api/pulse-ox?**',r=>r.fulfill({json:{ok:false}}));
  await page.goto('/#pulse-ox-acclimation');const panel=page.locator('#pulse-ox-root .ox .card');
  const graph=panel.getByRole('slider');await expect(graph).toHaveAttribute('aria-valuemax','6');
  await expect(panel.locator('.stats')).toContainText(/3\s*\/\s*7/);
  await expect(graph).toHaveAttribute('aria-valuetext',/18\. prosinca/);
  await expect(graph.locator('path[data-series=spo2]')).toHaveAttribute('d',/^M[^ML]+L[^ML]+L[^ML]+$/);
  await graph.press('Home');await graph.press('ArrowRight');await expect(panel.locator('.reading')).toContainText('Nema mjerenja SpO₂');
});
