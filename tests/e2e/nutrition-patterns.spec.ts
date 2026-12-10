import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test('patterns only load on disclosure and keep the latest period and date',async({page})=>{
 await mockDashboardApi(page);
 const calls:string[]=[];
 await page.route('**/api/analytics/nutrition-patterns?**',async route=>{
  calls.push(route.request().url());
  const response=await route.fetch();
  if(calls.length===1)await new Promise(r=>setTimeout(r,350));
  await route.fulfill({response}).catch(()=>{});
 });
 await page.goto('/#nutrition-trends');
 const summary=page.locator('summary').filter({hasText:'Prehrana, oporavak i izvedba'});
 await expect(summary).toBeVisible();
 expect(calls).toHaveLength(0);
 await summary.focus();await summary.press('Enter');
 const panel=summary.locator('..');
 await panel.getByLabel('Razdoblje evidencije').selectOption('90');
 const dates=panel.getByLabel('Datum oporavka i izvedbe');
 await expect(dates.locator('option')).toHaveCount(90);
 await dates.selectOption({index:2});
 await panel.getByText('Opisne usporedbe unosa').click();
 await expect(panel).toContainText('dokumentiranih dana');
 expect(calls).toHaveLength(2);
 const day=await dates.inputValue();
 const prev=new Date(day+'T12:00:00Z');prev.setUTCDate(prev.getUTCDate()-1);
 await panel.getByRole('link',{name:/Otvori dnevnik za/}).click();
 await expect(page.locator('#date')).toHaveValue(prev.toISOString().slice(0,10));
 await page.locator('.nutrition-subnav a[href="#nutrition-trends"]').click();
 if(!await panel.getByLabel('Razdoblje evidencije').isVisible())await summary.click();
 await expect(panel.getByLabel('Razdoblje evidencije')).toHaveValue('90');
 await expect(panel.getByLabel('Datum oporavka i izvedbe').locator('option')).toHaveCount(90);
 await page.unrouteAll({behavior:'wait'});
});
