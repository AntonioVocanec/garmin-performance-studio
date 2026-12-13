import { expect, test } from '@playwright/test';
import { mockDashboardApi } from './fixtures';

// A service worker could bypass the injected module failure on reload.
test.use({serviceWorkers:'block'});

test('a failed weather module exposes a keyboard retry on the summary and restores the forecast', async ({page}) => {
  await mockDashboardApi(page);
  const response = {
    days: Array.from({length:7}, (_, i) => ({date: '2026-11-' + (21 + i), code:0, low:0, high:6, rainChance:0})),
    updatedAt:'2026-11-21T08:00:00+01:00', stale:false,
  };
  await page.clock.setFixedTime(new Date(response.updatedAt));
  await page.setViewportSize({width:390, height:844});
  await page.emulateMedia({reducedMotion:'reduce'});
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let attempts = 0;
  await page.route(/\/assets\/WeatherForecast-[^/]+\.js$/, async route => {
    if (++attempts > 1) return route.continue();
    await gate;
    await route.abort('failed');
  });
  await page.route('**/api/weather/forecast', route => route.fulfill({json:response}));
  const toggle = page.locator('#weather-toggle');
  const summary = page.locator('#weather-summary');
  try {
    await page.goto('/', {waitUntil:'domcontentloaded'});
    await expect(page.locator('#day-weather')).toContainText('Učitavam prognozu');
    await expect(page.locator('.hero-main h1')).toContainText('Sleep Debt');
    await expect(toggle).toBeDisabled();
  } finally { release(); }
  await expect(page.locator('#day-weather')).toContainText('Prikaz prognoze nije se učitao.');
  await page.locator('#day-weather a[href="#weather-summary"]').click();
  await expect(toggle).toBeVisible();
  await expect(summary.getByRole('status')).toHaveText('Prikaz prognoze nije se učitao.');
  await expect(page.locator('#training-weather')).toBeHidden();
  await expect(toggle).toHaveAccessibleName('Ponovno učitaj stranicu');
  await expect(toggle).toHaveAccessibleDescription('Prikaz prognoze nije se učitao.');
  await expect(toggle).not.toHaveAttribute('aria-expanded');
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#weather-summary$/);
  await expect(toggle).toHaveAccessibleName('Otvori prognozu za 7 dana');
  await expect(toggle).toBeEnabled();
  await expect(toggle).toBeInViewport();
  expect(attempts).toBe(2);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded','true');
  await expect(page.locator('.forecast .day')).toHaveCount(7);
  await expect(page.locator('#day-weather a[href="#weather-summary"]')).toHaveCount(0);
});
