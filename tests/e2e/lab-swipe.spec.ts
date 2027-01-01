import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { dashboardPayload, mockDashboardApi } from './fixtures';

async function openSleepChart(page: Page) {
  await mockDashboardApi(page,{expandedOverview:true});
  await page.route('**/api/dashboard**', async route => {
    const date = new URL(route.request().url()).searchParams.get('date')!;
    const payload = dashboardPayload(date);
    const baseline = payload.normalized.personalRecoveryBaseline;
    Object.assign(baseline.sleep, {
      method: 'prior28-median-q7-v1', minimumDays: 7, expectedDays: 28,
      date,typical:[23400,27000],
      windowStart:new Date(Date.parse(date)-28*86400000).toISOString().slice(0,10),
      windowEnd:new Date(Date.parse(date)-86400000).toISOString().slice(0,10),
    });
    await route.fulfill({ json: payload });
  });
  await page.goto('/#lab-recovery-panel-sleep');
  await expect(page.locator('#sleep-analysis')).toBeVisible();
  await page.locator('#dashboard-tab-overview').click();
  await page.route('**/api/analytics/health?**',route=>{
    const params=new URL(route.request().url()).searchParams;
    const start=params.get('start'),end=params.get('end');
    return route.fulfill({json:{ok:true,start,end,rows:[{date:start,sleepSeconds:25200},{date:end,sleepSeconds:23400}],coverage:{sleepSeconds:{missingDates:[]}}}});
  });
  await page.locator('[data-health=sleep]').click();
  const dialog=page.locator('dialog.v1-history');
  await dialog.locator('[data-hx-span="7"]').click();
  await expect(dialog.getByRole('slider',{name:'Dan mjerenja'})).toBeVisible();
  const label=dialog.locator('.hx-ref');
  await expect(label).toContainText('Osobni medijan');
  await expect(label).toContainText('7 h');
  await expect(label).toBeVisible();
  await label.evaluate(el => el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }));
  await expect(label).toBeInViewport({ratio: 1});
  return label;
}

async function swipe(session: CDPSession, x: number, y: number, dx: number, dy: number) {
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let step = 1; step <= 8; step++) {
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchMove', touchPoints: [{ x: x + dx * step / 8, y: y + dy * step / 8 }],
    });
  }
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

test('the full sleep reference fits its chart card on narrow screens', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const label = await openSleepChart(page);
  for (const width of [320, 360, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await label.evaluate(el => {
      const card = el.closest('dialog')!.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(el);
      return Array.from(range.getClientRects()).every(line => line.left >= card.left && line.right <= card.right);
    })).toBe(true);
    expect(await page.locator('#app-content').evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
  }
});

test('swiping the sleep panel keeps it aligned while content and subnavigation still scroll', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Touch input uses the Chromium DevTools protocol.');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const label = await openSleepChart(page);
  const root = page.locator('dialog.v1-history');
  const touch = await page.context().newCDPSession(page);
  const chartY = async () => {
    await expect(label).toBeInViewport({ratio: 1});
    const box = (await label.boundingBox())!;
    return box.y + box.height / 2;
  };
  await page.addStyleTag({content:'dialog.v1-history {max-height:430px!important}'});
  await label.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await swipe(touch, 300, await chartY(), -230, 0);
  expect(await root.evaluate(el => el.scrollLeft)).toBe(0);
  const top = await root.evaluate(el => el.scrollTop);
  await swipe(touch, 220, await chartY(), -15, -140);
  await expect.poll(() => root.evaluate(el => el.scrollTop)).toBeGreaterThan(top);
  await expect(root.locator('[data-hx-key=sleep]')).toHaveAttribute('aria-pressed','true');
  await page.keyboard.press('Escape');
  await expect(root).toBeHidden();
  const strip = page.locator('.navigation-dock .quick-nav-links');
  // Enlarge the five Overview shortcuts so the strip actually overflows.
  await page.addStyleTag({content:'.quick-nav-links a {min-width:120px!important}'});
  await expect.poll(() => strip.evaluate(el => el.scrollWidth-el.clientWidth)).toBeGreaterThan(0);
  const nav = (await strip.boundingBox())!;
  const [left, range] = await strip.evaluate(el => [el.scrollLeft, el.scrollWidth-el.clientWidth]);
  // The selected shortcut can already be aligned at the right edge.
  const fromEnd = left > range/2;
  await swipe(touch, fromEnd ? 60 : 300, nav.y + nav.height / 2, fromEnd ? 230 : -230, 0);
  await expect.poll(() => strip.evaluate(el => el.scrollLeft).then(x => fromEnd ? left-x : x-left)).toBeGreaterThan(0);
  await expect(page.locator('#dashboard-tab-overview')).toHaveAttribute('aria-selected', 'true');
  expect(await page.locator('#app-content').evaluate(el => el.scrollLeft)).toBe(0);
});
