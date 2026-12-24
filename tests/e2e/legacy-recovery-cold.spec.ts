import {test, expect} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';
test.use({serviceWorkers:'block'});
const end='2026-12-19';
const day=(n:number)=>new Date(Date.parse(end)+n*86400000).toISOString().slice(0,10);
test('cold Overview keeps genuine legacy chart points labeled without replacing verified data',async({page})=>{
  await page.clock.setFixedTime(new Date(end+'T15:00:00+01:00'));
  await mockDashboardApi(page,{expandedOverview:true});
  const proof={source:'hrv',profileBound:false,fetchedAt:end+'T14:00:00+01:00'};
  const old=[{date:day(-6),hrv:55,observations:{hrv:proof}},
             {date:day(-4),hrv:57,observations:{hrv:proof}},
             {date:day(-2),hrv:99,observations:{hrv:proof}},
             {date:day(-5),hrv:88,observations:{hrv:{...proof,fetchedAt:'2099-01-01T10:00:00Z'}}},
             {date:day(-3),hrv:89,observations:{hrv:{...proof,fetchedAt:end+'T10:00:00'}}}];
  await page.route('**/api/dashboard?**',r=>{const p=dashboardPayload(end);
    Object.assign(p.normalized.recovery,{hrvLastNight:null});
    p.generatedAt=end+'T12:00:00+01:00';
    Object.assign(p.normalized,{recoveryTrends:[{date:day(-2),hrv:58}],legacyRecoveryTrends:old,legacyChartReadAllowed:true});
    return r.fulfill({json:p});
  });
  await page.route('**/api/analytics/health?**',r=>r.fulfill({json:{ok:true,start:day(-6),end,rows:old,
    coverage:{hrv:{source:'hrv',expectedDays:7,missingDates:[]}}}}));
  await page.goto('/');await page.locator('.v1 [data-health="hrv"]').click();
  const b=page.locator('dialog.v1-history');await b.locator('[data-hx-span="7"]').click();const s=b.locator('.hx-plot');
  await expect(s).toHaveAttribute('aria-valuemax','5');
  await expect(s).toHaveAttribute('aria-valuetext',/58\s*ms/);
  await expect(s.locator('.hx-dot')).toHaveCount(3);
  await s.press('Home');await expect(s).toHaveAttribute('aria-valuetext',/55\s*ms.*ranije spremljeno/);
  await expect(b.locator('.hx-top')).toContainText('profil nije potvrđen');
  await s.press('ArrowRight');await expect(s).toHaveAttribute('aria-valuetext',/nema mjerenja/);
  // Descriptive mean for the confirmed current profile excludes unbound history.
  await expect(b.locator('dl').filter({hasText:'Prosjek'})).toContainText(/58\s*ms/);
});

test('when owner not confirmed, old endpoint cannot republish unbound history to the chart',async({page})=>{
  await page.clock.setFixedTime(new Date(end+'T15:00:00+01:00'));
  await mockDashboardApi(page,{expandedOverview:true});
  const proof={source:'hrv',profileBound:false,fetchedAt:end+'T14:00:00+01:00'};
  const old=[{date:day(-6),hrv:55,observations:{hrv:proof}},
             {date:day(-2),hrv:99,observations:{hrv:proof}}];
  await page.route('**/api/dashboard?**',r=>{const p=dashboardPayload(end);
    p.generatedAt=end+'T12:00:00+01:00';
    Object.assign(p.normalized.recovery,{hrvLastNight:null});
    Object.assign(p.normalized,{recoveryTrends:[],legacyRecoveryTrends:old,legacyChartReadAllowed:false});
    return r.fulfill({json:p});
  });
  await page.route('**/api/analytics/health?**',r=>r.fulfill({json:{ok:true,start:day(-6),end,rows:old,
    coverage:{hrv:{source:'hrv',expectedDays:7,missingDates:[]}}}}));
  await page.goto('/');await page.locator('.v1 [data-health="hrv"]').click();
  const b=page.locator('dialog.v1-history');await b.locator('[data-hx-span="7"]').click();
  await expect(b.locator('.hx-plot')).toHaveCount(0);
  await expect(b.getByText('Za odabrano razdoblje nema mjerenja.')).toBeVisible();
});
