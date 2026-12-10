import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test('local recovery history follows the selected date and only loads on demand',async({page})=>{
 await mockDashboardApi(page);
 const reads:string[]=[];
 page.on('request',req=>{if(req.url().includes('/recovery-context?'))reads.push(req.url())});
 await page.goto('/');
 const summary=page.locator('#dashboard-view-overview summary').filter({hasText:'Zajednički pregled oporavka'});
 const panel=summary.locator('..');
 await expect(summary).toBeVisible();expect(reads).toHaveLength(0);
 await summary.focus();await summary.press('Enter');
 await expect(panel.getByLabel('Datum mjerenja').locator('option')).toHaveCount(14);
 await panel.getByLabel('Prikaz povijesti').selectOption('28');
 await expect(panel.getByLabel('Datum mjerenja').locator('option')).toHaveCount(28);
 await panel.getByLabel('Datum mjerenja').selectOption({index:4});
 await panel.getByText('Obrasci tijekom 28 dana').click();
 await expect(panel).toContainText('dokumentiranih dana');expect(reads).toHaveLength(2);
 await page.route('**/api/analytics/recovery-context?**',async route=>{
  const response=await route.fetch();
  if(route.request().url().includes('days=14'))await new Promise(r=>setTimeout(r,350));
  await route.fulfill({response}).catch(()=>{});
 });
 await panel.getByLabel('Prikaz povijesti').selectOption('14');
 await panel.getByLabel('Prikaz povijesti').selectOption('28');
 await expect(panel.getByLabel('Datum mjerenja').locator('option')).toHaveCount(28);
 const date=page.locator('#date');
 const original=await date.inputValue();
 const earlier=new Date(original+'T12:00:00Z');earlier.setUTCDate(earlier.getUTCDate()-1);
 await date.fill(earlier.toISOString().slice(0,10));await date.dispatchEvent('change');
 await date.fill(original);await date.dispatchEvent('change');
 await expect(panel.getByLabel('Datum mjerenja')).toHaveValue(original);
 await page.getByRole('tab',{name:'Laboratorij',exact:true}).click();
 await page.locator('#lab-recovery-tab-baseline').click();
 const lab=page.locator('#dashboard-view-lab');
 await lab.getByText('Zajednički pregled oporavka',{exact:true}).click();
 await expect(lab.getByLabel('Datum mjerenja').locator('option')).toHaveCount(14);
});
