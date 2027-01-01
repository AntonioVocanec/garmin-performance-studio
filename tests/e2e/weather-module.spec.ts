import { expect, test } from '@playwright/test';
import { mockDashboardApi } from './fixtures';

// A service worker could bypass the injected module failure on reload.
test.use({serviceWorkers:'block'});

test('the integrated weather card retries a failed transport by keyboard without a page reload', async ({page}) => {
  await mockDashboardApi(page,{expandedOverview:true});
  const response = {
    days: Array.from({length:7}, (_, i) => ({date: '2026-11-' + (21 + i), code:0, low:0, high:6, rainChance:0})),
    updatedAt:'2026-11-21T08:00:00+01:00', stale:false,
  };
  await page.clock.setFixedTime(new Date(response.updatedAt));
  await page.setViewportSize({width:390, height:844});
  await page.emulateMedia({reducedMotion:'reduce'});
  let attempts=0;
  await page.route('**/api/weather/forecast',route=>{
    attempts++;
    return attempts===1?route.abort():route.fulfill({json:response});
  });
  await page.goto('/#day-weather');
  // The adjacent radar has independent loading and error announcements.
  const card=page.locator('#day-weather .v1-forecast');
  await expect(card.getByRole('status')).toContainText('nije dostupna');
  await expect(page.locator('[data-health=hrv]')).toContainText('64');
  const retry=card.getByRole('button',{name:'Osvježi prognozu'});
  await retry.focus();await page.keyboard.press('Enter');
  await expect(card).toContainText('Dnevni raspon');
  await expect(retry).toHaveCount(0);
  expect(attempts).toBe(2);
});
