import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test('patterns only load on disclosure and keep the latest period and date',async({page})=>{
 await mockDashboardApi(page);
 const calls:string[]=[];
 await page.route('**/api/analytics/nutrition-patterns?**',async route=>{
  calls.push(route.request().url());
  const response=await route.fetch();
  if(calls.length===1)await new Promise(r=>setTimeout(r,350));
  const payload=await response.json();
  for(const row of payload.rows){
    Object.assign(row.health.sleepSeconds.reference,{current:23400,median28d:27000,delta:-3600});
  }
  await route.fulfill({response,json:payload}).catch(()=>{});
 });
 await page.goto('/#run-analysis');
 const summary=page.locator('#run-analysis-panel summary').filter({hasText:'Povijest prehrane i oporavka'});
 await expect(summary).toBeVisible();
 expect(calls).toHaveLength(0);
 await summary.focus();await summary.press('Enter');
 const panel=summary.locator('..');
 await panel.getByLabel('Razdoblje evidencije').selectOption('90');
 const dates=panel.getByLabel('Datum oporavka i izvedbe');
 await expect(dates.locator('option')).toHaveCount(90);
 await dates.selectOption({index:2});
 await expect(panel).toContainText('Trajanje sna · 6 h 30 min · osobni medijan 7 h 30 min · odstupanje −1 h 0 min');
 await panel.getByText('Opisne usporedbe unosa').click();
 await expect(panel).toContainText('dokumentiranih dana');
 expect(calls).toHaveLength(2);
 const day=await dates.inputValue();
 const prev=new Date(day+'T12:00:00Z');prev.setUTCDate(prev.getUTCDate()-1);
 await panel.getByRole('link',{name:/Otvori dnevnik za/}).click();
 const previous=prev.toISOString().slice(0,10);
 await expect(page).toHaveURL(/#nutrition-diary$/);
 await expect(page.locator('#date')).toHaveValue(previous);
 await page.getByRole('tab',{name:'Trening & Load',exact:true}).click();
 await page.locator('.navigation-dock a[href="#run-analysis"]').click();
 await expect(summary).toBeVisible();
 if(!await panel.getByLabel('Razdoblje evidencije').isVisible())await summary.click();
 await expect(panel.getByLabel('Razdoblje evidencije')).toHaveValue('90');
 await expect(panel.getByLabel('Datum oporavka i izvedbe').locator('option')).toHaveCount(90);
 await expect(panel.getByLabel('Datum oporavka i izvedbe')).toHaveValue(previous);
 await page.unrouteAll({behavior:'wait'});
});
