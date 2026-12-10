import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test('daily decision is local, voluntary, scoped to the date and ignores older responses',async({page})=>{
 await mockDashboardApi(page);
 const calls:string[]=[];
 await page.route('**/api/analytics/training-decision', async route=>{
   const body=route.request().postDataJSON();calls.push(body.day);
   const res=await route.fetch();
   if(body.feeling==='usual')await new Promise(r=>setTimeout(r,350));
   await route.fulfill({response:res}).catch(()=>{});
 });
 await page.goto('/');
 const box=page.locator('#training-decision');
 const summary=box.locator(':scope > summary');
 await expect(summary).toBeVisible();
 expect(calls).toHaveLength(0);
 await summary.focus();await summary.press('Enter');
 const feel=box.getByLabel('Kako se danas osjećaš?');
 await expect(feel).toBeVisible();
 await feel.selectOption('usual');await feel.selectOption('pain');
 await expect(box).toContainText('Prijavio/la si novu bol.');
 await box.getByLabel('Namjera treninga').selectOption('rest');
 await expect(box).toContainText('Prijavio/la si novu bol.');
 await feel.selectOption('well');await expect(box).toContainText('Planirani odmor.');
 const date=page.locator('#date'),today=await date.inputValue();
 const earlier=new Date(today+'T12:00:00Z');earlier.setUTCDate(earlier.getUTCDate()-1);
 await date.fill(earlier.toISOString().slice(0,10));await date.dispatchEvent('change');
 await expect(box).toContainText('Retrospektivni kontekst');
 await expect(feel).toHaveCount(0);
 await date.fill(today);await date.dispatchEvent('change');
 await expect(box).toContainText('Planirani odmor.');
 await expect(feel).toHaveValue('well');
});

test('a late response for another day cannot replace today on a narrow screen',async({page})=>{
 await page.setViewportSize({width:320,height:740});
 await mockDashboardApi(page);
 let delayDay='',release!:()=>void,started!:()=>void;
 const gate=new Promise<void>(r=>release=r), seen=new Promise<void>(r=>started=r);
 await page.route('**/api/analytics/training-decision',async route=>{
   const d=route.request().postDataJSON().day;
   const res=await route.fetch();
   if(d===delayDay){started();await gate}
   await route.fulfill({response:res}).catch(()=>{});
 });
 await page.goto('/');
 const box=page.locator('#training-decision'), date=page.locator('#date');
 await box.locator(':scope > summary').click();
 await expect(box.getByLabel('Kako se danas osjećaš?')).toBeVisible();
 const today=await date.inputValue(),prior=new Date(today+'T12:00:00Z');
 prior.setUTCDate(prior.getUTCDate()-1);delayDay=prior.toISOString().slice(0,10);
 await date.fill(delayDay);await date.dispatchEvent('change');await seen;
 await date.fill(today);await date.dispatchEvent('change');
 await expect(box.getByLabel('Kako se danas osjećaš?')).toBeVisible();
 release();await expect(box).not.toContainText('Retrospektivni kontekst');
 await box.getByLabel('Kako se danas osjećaš?').selectOption('ill');
 await expect(box).toContainText('Prijavio/la si simptome bolesti.');
 for(const width of [320,360,390,1440]){
   await page.setViewportSize({width,height:740});
   expect(await box.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1);
 }
});
