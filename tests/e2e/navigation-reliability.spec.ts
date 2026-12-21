import {test, expect, type Page} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

// Route fault injection must reach Playwright rather than the offline service worker.
test.use({serviceWorkers:'block'});

function latch() {
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  return {pending, release};
}

async function selectDate(page: Page, date: string) {
  await page.locator('#date').fill(date);
  await page.locator('#date').dispatchEvent('change');
}

test('date and tab changed during dashboard import mount only the current day', async ({page}) => {
  await mockDashboardApi(page);
  const started = latch(), held = latch();
  await page.route(/\/assets\/dashboard-[^/]+\.js$/, async route => {
    started.release(); await held.pending; await route.continue();
  });
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('/#nutrition-overview');
  await expect(page.locator('.nutrition')).toHaveAttribute('aria-busy','false');
  await page.locator('#dashboard-tab-overview').click();
  await started.pending;
  await page.locator('#dashboard-tab-nutrition').click();
  await selectDate(page,'2026-12-05');
  held.release();
  await expect(page.locator('.nutrition')).toHaveAttribute('aria-busy','false');
  await page.locator('#dashboard-tab-overview').click();
  await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('data-ready-state', /ready|stale/);
  await expect(page.locator('#day-summary [data-health=sleep]')).toBeVisible();
  await expect(page.locator('#date')).toHaveValue('2026-12-05');
  await page.locator('#dashboard-tab-nutrition').click();
  await expect(page.locator('#nutrition-root .nutrition')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('retrying a failed dashboard module starts a new document on today', async ({page}) => {
  await page.clock.setFixedTime(new Date('2026-12-10T12:00:00Z'));
  await mockDashboardApi(page);
  // The stylesheet preload can let the browser retry the module fetch before
  // the actual import. Keep the module unavailable until the retry is shown.
  const moduleUrl = /\/assets\/dashboard-[^/]+\.js$/;
  await page.route(moduleUrl, route => route.abort('failed'));
  await page.goto('/#nutrition-overview');
  await expect(page.locator('.nutrition')).toHaveAttribute('aria-busy','false');
  await selectDate(page,'2026-12-02');
  await page.locator('#dashboard-tab-overview').click();
  await expect(page.locator('.dashboard-day-feedback button')).toBeVisible();
  await page.unroute(moduleUrl);
  await page.locator('.dashboard-day-feedback button').click();
  await expect(page.locator('#startup-status')).toHaveCount(0, {timeout:15000});
  await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('data-ready-state', /ready|stale/);
  await expect(page.locator('#day-summary [data-health=sleep]')).toBeVisible();
  await expect(page.locator('#date')).toHaveValue('2026-12-10');
});

test('closed reports download only when opened and mount just once',async ({page}) => {
  await mockDashboardApi(page);
  const assets: string[] = [];
  page.on('request',req=>assets.push(new URL(req.url()).pathname));
  await page.goto('/#nutrition-overview');
  await expect(page.locator('.nutrition')).toHaveAttribute('aria-busy','false');
  await page.locator('#dashboard-tab-performance').click();
  const comparison=page.locator('.quick-nav [href="#running-comparison"]');
  await expect(comparison).toBeVisible();
  expect(assets.filter(a=>a.includes('/RunComparison-'))).toHaveLength(0);
  await comparison.click();
  const search=page.locator('#run-comparison-root').getByLabel('Naziv trčanja');
  await search.fill('Prvi odabir');
  const comparisonAssets=()=>assets.filter(a=>a.includes('/RunComparison-'));
  await expect.poll(()=>comparisonAssets().filter(a=>a.endsWith('.js')).length).toBe(1);
  await page.locator('#dashboard-tab-overview').click();
  expect(assets.filter(a=>a.includes('/HealthHistory-'))).toHaveLength(0);
  const history=page.locator('dialog.v1-history');
  const hrv=page.locator('.v1 [data-health="hrv"]');
  const openHistory=async()=>{
    const request=page.waitForRequest(r=>r.url().includes('/analytics/health?')&&new URL(r.url()).searchParams.get('metrics')==='hrv');
    await hrv.click();
    await expect(history).toBeVisible();
    const span=history.locator('[data-hx-span="7"]');
    if(await span.getAttribute('aria-pressed')!=='true')await span.click();
    await request;
    await expect(history).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(history).toBeHidden();
  };
  await openHistory();
  await page.locator('#dashboard-tab-performance').click();
  await expect(search).toHaveCount(1);
  await expect(search).toHaveValue('Prvi odabir');
  await page.locator('#dashboard-tab-overview').click();
  await openHistory();
  expect(assets.filter(a=>a.includes('/HealthHistory-'))).toHaveLength(0);
  expect(comparisonAssets()).toHaveLength(new Set(comparisonAssets()).size);
});

test('HTTP timeout on the selected day can be retried in the same tab',async ({page}) => {
  await mockDashboardApi(page);
  await page.goto('/#nutrition-overview');
  await expect(page.locator('.nutrition')).toHaveAttribute('aria-busy','false');
  await page.route('**/api/dashboard**', route=>route.abort('timedout'), {times:1});
  await page.locator('#dashboard-tab-overview').click();
  await page.locator('.dashboard-day-feedback button').click();
  await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('data-ready-state', /ready|stale/);
  await expect(page.locator('#day-summary [data-health=sleep]')).toBeVisible();
  await expect(page.locator('main.shell')).not.toHaveAttribute('data-day-load','error');
});

test('returning to Overview reads the selected day once after its cache expires', async ({page}) => {
  await mockDashboardApi(page);
  await page.clock.setFixedTime(new Date('2026-12-06T12:00:00Z'));
  const reads: string[] = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname === '/api/dashboard') reads.push(url.searchParams.get('date')!);
  });
  await page.goto('/#nutrition-overview');
  await expect(page.locator('.nutrition')).toHaveAttribute('aria-busy','false');
  const date = await page.locator('#date').inputValue();
  const panel = page.locator('#dashboard-view-overview');
  const open = async () => {
    await page.locator('#dashboard-tab-overview').click();
    await expect(panel).toHaveAttribute('data-rendered-date',date);
    await expect(panel).toHaveAttribute('data-ready-state','ready');
    await expect(page.locator('#refresh')).toBeEnabled();
  };
  await open();
  await page.locator('#dashboard-tab-nutrition').click();
  await open();
  expect(reads).toEqual([date]);
  await page.locator('#dashboard-tab-nutrition').click();
  await page.clock.setFixedTime(new Date('2026-12-06T12:01:10Z'));
  const response = page.waitForResponse(r => new URL(r.url()).pathname === '/api/dashboard');
  await open();
  await response;
  await expect(panel).toHaveAttribute('data-ready-state','ready');
  expect(reads).toEqual([date, date]);
});
