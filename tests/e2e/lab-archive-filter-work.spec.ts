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

test('closed history labels distinguish laboratories and preserve unit case and zero',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const api=await mockDashboardApi(page);
  const labs=['QA Alfa','QA Beta laboratorij za testiranje dugačkih oznaka'];
  for(const laboratory of labs)for(const unit of ['mU/L','MU/L'])for(const i of [1,0]){
    const reportDate='2026-11-0'+(i+1);
    const item={laboratory,reportDate,testName:'QA zajednički biljeg',valueText:String(i),numericValue:i,unit,referenceRange:'0–'+(laboratory===labs[0]?2:4),labFlag:'QA '+unit};
    api.bloodLabReports.push({id:String(api.bloodLabReports.length+1),createdAt:reportDate+'T10:00:00Z',analysis:{laboratory,reportDate,results:[item]}});
  }
  await page.goto('/#blood-labs');
  await page.locator('#blood-lab-comparisons > summary').click();
  const histories=page.locator('.blood-history-comparison');
  await expect(histories).toHaveCount(4);
  for(const laboratory of labs)for(const unit of ['mU/L','MU/L']){
    const label=histories.locator('summary').filter({hasText:laboratory}).filter({hasText:new RegExp(unit)});
    await expect(label).toHaveCount(1);
    await expect(label).toBeVisible();
    await expect(label).toHaveAccessibleName(new RegExp(laboratory+'.*'+unit));
    await expect(label.locator('..')).toHaveJSProperty('open',false);
    expect(await label.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    await label.press('Enter');
    await expect(label.locator('../div/span')).toHaveText([new RegExp('0 '+unit+'.*'+laboratory),new RegExp('1 '+unit+'.*'+laboratory)]);
    await label.press('Space');
  }
  const reports=page.locator('#blood-lab-history .blood-report');
  await expect(reports).toHaveCount(8);
  for(const laboratory of labs){
    const fromLab=reports.filter({hasText:laboratory});
    await expect(fromLab.locator('.blood-result-value span')).toHaveText(Array(4).fill('Raspon na nalazu: 0–'+(laboratory===labs[0]?2:4)));
    for(const unit of ['mU/L','MU/L'])await expect(fromLab.locator('.blood-result-tag').filter({hasText:new RegExp(unit)})).toHaveCount(2);
  }
  await page.locator('#blood-lab-source-filter').selectOption({label:labs[1]});
  await expect(page.locator('#blood-lab-history .blood-report')).toHaveCount(4);
  await page.locator('#date').fill('2026-11-01');
  await page.locator('#dashboard-tab-overview').click();
  await page.locator('#dashboard-tab-lab').click();
  await expect(histories).toHaveCount(4);
  for(const laboratory of labs)await expect(histories.locator('summary').filter({hasText:laboratory})).toHaveCount(2);
});
