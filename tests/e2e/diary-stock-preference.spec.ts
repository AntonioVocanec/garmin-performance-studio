import { expect, test } from '@playwright/test';
import { mockDashboardApi } from './fixtures';

test('diary stock switch retains its saved state and reports a conflicting write', async ({page}) => {
  await mockDashboardApi(page);
  // Keep the profile toggle isolated from food-entry tests running on other workers.
  let enabled = false, version = 1, conflict = false;
  await page.route('**/api/nutrition/profile', route =>
    route.fulfill({ json: { ok: true, data: { version, ignoreDiaryStockShortages: enabled } } }));
  await page.route('**/api/nutrition/profile/diary-stock', async route => {
    const body = route.request().postDataJSON();
    expect(route.request().method()).toBe('PUT');
    expect(body.expectedVersion).toBe(version);
    if (conflict) return route.fulfill({ status: 409, json: { detail: 'Profil je u međuvremenu izmijenjen.' } });
    enabled = body.ignoreDiaryStockShortages;
    await route.fulfill({ json: { ok: true, data: { version: ++version, ignoreDiaryStockShortages: enabled } } });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#nutrition-overview');
  const open = page.getByRole('button', { name: 'Profil i ciljevi prehrane' });
  const dialog = page.getByRole('dialog', { name: 'Profil i ciljevi prehrane' });
  const toggle = dialog.getByRole('switch', { name: 'Zanemari upozorenje o preniskim zalihama' });
  await open.click();
  await expect(toggle).not.toBeChecked();
  await toggle.press('Space');
  await expect(toggle).toBeChecked();
  await dialog.getByRole('button', { name: 'Zatvori', exact: true }).click();
  await page.reload();
  await open.click();
  await expect(toggle).toBeChecked();
  conflict = true;
  await toggle.click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(toggle).toBeChecked();
  conflict = false;
  await toggle.click();
  await expect(toggle).not.toBeChecked();
});
