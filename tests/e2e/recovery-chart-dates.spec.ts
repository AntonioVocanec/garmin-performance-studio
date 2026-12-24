import {test, expect} from '@playwright/test';
import {mockDashboardApi, dashboardPayload} from './fixtures';
test.use({serviceWorkers:'block'});
const end='2026-12-19';
const day=(offset:number)=>new Date(Date.parse(end)+offset*86400000).toISOString().slice(0,10);
test('Pulse Ox ends on the last dated sample, joins an interior gap and keeps true coverage',async({page})=>{
  await page.clock.setFixedTime(new Date(end+'T15:00:00+01:00'));
  await mockDashboardApi(page);
  await page.route('**/api/pulse-ox?**', r=>r.fulfill({json:{ok:false}}));
  await page.route('**/api/analytics/health?**',r=>r.fulfill({json:{ok:true,start:day(-6),end,
    rows:[-6,-4,-1].map((n,i)=>({date:day(n),daySpO2:[96,96,98][i],observations:{daySpO2:{source:'dailySummaries'}}})),
    coverage:{daySpO2:{source:'dailySummaries',expectedDays:7}}}}));
  await page.goto('/#view-performance');await page.locator('.quick-nav [href="#pulse-ox-acclimation"]').click();
  const b=page.locator('.ox-daily-archive'),s=b.getByRole('slider');
  await expect(b.locator('[data-daily-coverage]')).toContainText('3 / 7');
  await expect(s).toHaveAttribute('aria-valuemax','6');
  await expect(b.locator('.daily-value')).toContainText('18. prosinca 2026.');
  await expect(b.locator('path[data-series=spo2]')).toHaveAttribute('d',/^M[^ML]+L[^ML]+L[^ML]+$/);
  await s.press('Home');await s.press('ArrowRight');await expect(b.locator('.daily-value')).toContainText('Nema mjerenja');
});
test('Pregled HRV ends at last actual date, preserves equal values, and never gives the interior gap a point',async({page})=>{
  await page.clock.setFixedTime(new Date(end+'T15:00:00+01:00'));
  await mockDashboardApi(page,{expandedOverview:true});
  const rows=[-6,-4,-2].map((n,i)=>({date:day(n),hrv:[55,55,58][i]}));
  await page.route('**/api/dashboard?**',r=>{const p=dashboardPayload(end);
    Object.assign(p.normalized.recovery,{hrvLastNight:null});Object.assign(p.normalized,{recoveryTrends:rows});
    return r.fulfill({json:p});});
  await page.route('**/api/analytics/health?**',r=>r.fulfill({json:{ok:true,start:day(-6),end,rows,
    coverage:{hrv:{source:'hrv',expectedDays:7,missingDates:[]}}}}));
  await page.goto('/');const card=page.locator('.v1 [data-health="hrv"]');await card.click();
  const b=page.locator('dialog.v1-history');await b.locator('[data-hx-span="7"]').click();const s=b.locator('.hx-plot');
  await expect(s).toHaveAttribute('aria-valuemax','5');
  await expect(s).toHaveAttribute('aria-valuetext',/58\s*ms/);
  await expect(s.locator('path[stroke-linejoin=round]')).toHaveAttribute('d',/^M[^ML]+L[^ML]+L[^ML]+$/);
  await expect(s.locator('.hx-dot')).toHaveCount(3);
  await s.press('Home');await s.press('ArrowRight');await expect(s).toHaveAttribute('aria-valuetext',/nema mjerenja/);
});
