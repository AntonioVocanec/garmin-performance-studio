import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

// Training intent/feeling controls were removed from the current Runna and
// offline-help UI. A leftover outbox script alone cannot make them user actions.
for (const view of ['training-plan','nutrition-overview'] as const) {
 test('the offline announcement does not advertise a removed editor: '+view, async({page,context})=>{
  test.setTimeout(80000);
  await mockDashboardApi(page);
  await page.goto('/#'+view, {waitUntil:'domcontentloaded'});
  await expect(page.locator('#startup-status')).toHaveCount(0);
  if(view==='training-plan'){
   await expect(page).toHaveURL(/#day-runna$/);
   await expect(page.locator('#day-runna')).toBeVisible();
   await expect(page.locator('#day-runna').getByLabel('Namjera treninga')).toHaveCount(0);
  } else {
   await expect(page.locator('.nutrition')).toHaveAttribute('aria-busy','false');
  }
  const status=page.locator('#connectivity-root [role=status]');
  await expect(status).toHaveCount(0);
  await context.setOffline(true);
  try{
   await expect(status).toBeVisible();
   await expect(status).toContainText(/Nema mrežne veze/i);
   await expect(status).not.toContainText(/namjeru treninga|osjećaj možeš spremiti/i);
  }finally{await context.setOffline(false)}
  await expect(status).toHaveCount(0);
  await expect(page.locator('dialog:modal')).toHaveCount(0);
 });
}
