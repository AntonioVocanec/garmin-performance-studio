import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block'});

test('direct Lab entry starts one archive read before the renderer and retries with a fresh read', async ({page}) => {
  await mockDashboardApi(page);
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route(/\/assets\/dashboard-[^/]+\.js$/, async route => {
    await held;
    await route.continue();
  });
  let calls = 0;
  await page.route('**/api/lab-reports', route => ++calls === 1
    ? route.fulfill({status:503, json:{ok:false}})
    : route.fallback());
  try {
    await page.goto('/#blood-labs', {waitUntil:'commit'});
    await expect.poll(() => calls).toBe(1);
    await expect(page.locator('#startup-status')).toHaveCount(1);
  } finally { release(); }
  await page.locator('#blood-lab-retry').click();
  await expect(page.locator('#blood-lab-history')).toContainText('nema spremljenih nalaza');
  expect(calls).toBe(2);
});

test('opening Lab from Overview loads the archive on demand', async ({page}) => {
  await mockDashboardApi(page);
  let calls = 0;
  page.on('request', request => {
    if (new URL(request.url()).pathname === '/api/lab-reports') calls++;
  });
  await page.goto('/#overview-today');
  await expect(page.locator('#startup-status')).toHaveCount(0);
  expect(calls).toBe(0);
  await page.locator('#dashboard-tab-lab').click();
  await expect(page.locator('#blood-lab-history')).toContainText('nema spremljenih nalaza');
  expect(calls).toBe(1);
});
