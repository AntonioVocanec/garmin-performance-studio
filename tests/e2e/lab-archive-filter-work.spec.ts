import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
test.use({serviceWorkers:'block'});
test('changing only a Lab filter preserves archive-wide summaries and options, while a changed snapshot refreshes them',async({page})=>{
  const api=await mockDashboardApi(page);
  function doc(id:string,name:string){return {id,createdAt:'2024-05-01T10:00:00Z',analysis:{laboratory:'QA lab',reportDate:'2024-05-01',results:[{testName:name,category:name,valueText:'7',numericValue:7,unit:'qa',laboratory:'QA lab',reportDate:'2024-05-01'}]}}}
  api.bloodLabReports.push(doc('1','QA one'),doc('2','QA two'));
  await page.goto('/#blood-labs');
  await expect(page.locator('#blood-lab-history .blood-report')).toHaveCount(2);
  const old=await page.locator('#blood-lab-archive-summary b').first().elementHandle();
  const options=await page.locator('#blood-lab-category-filter option').last().elementHandle();
  await page.locator('#blood-lab-search').fill('QA one');
  await expect(page.locator('#blood-lab-history .blood-report')).toHaveCount(1);
  expect(await old!.evaluate(el=>el.isConnected)).toBe(true);
  expect(await options!.evaluate(el=>el.isConnected)).toBe(true);
  await page.locator('#blood-lab-search').fill('');
  await expect(page.locator('#blood-lab-history .blood-report')).toHaveCount(2);
  const row=page.locator('.blood-report').first();
  await row.locator(':scope > summary').click();page.once('dialog',d=>d.accept());
  await row.locator('[data-delete-blood-report]').click();
  await expect(page.locator('#blood-lab-count')).toContainText('1 analiza');
  await expect(page.locator('#blood-lab-category-filter option')).toHaveCount(2);
});
