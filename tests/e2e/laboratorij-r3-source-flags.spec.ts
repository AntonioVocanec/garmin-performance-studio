import { test, expect } from '@playwright/test';
import { mockDashboardApi } from './fixtures';

for (const width of [390, 1366]) test('archive keeps the printed critical flag and neutral wording distinct at '+width, async ({page}) => {
  const values = [['Kritično','alert'], ['High','caution'], ['NOT CRITICAL',''], ['L',''], ['','']];
  const analysis = {reportDate:'2024-02-29', laboratory:'QA', overview:'Synthetic', documents:[],
    results: values.map(([labFlag],i) => ({testName:'QA '+i, category:'QA', valueText:'0',numericValue:0,unit:'u',
      labFlag, interpretation:'Synthetic', confidence:'high', needsReview:false})), questionsForClinician:[],explicitAlerts:[],limitations:'Synthetic only'};
  await page.setViewportSize({width,height:840});
  await mockDashboardApi(page);
  await page.route('**/api/lab-reports',r=>r.fulfill({json:{ok:true,aiConfigured:false,reports:[
    {id:'a'.repeat(32),createdAt:'2024-02-29T12:00:00Z',analysis}]}}));
  await page.goto('/#blood-labs');
  await page.locator('.blood-report > summary').click();
  const badges=page.locator('.saved-blood-result .blood-result-tag');
  await expect(badges).toHaveCount(values.length);
  for(const [i,[word,tone]] of values.entries()) {
    if(word) await expect(badges.nth(i)).toHaveText(word);
    expect.soft(await badges.nth(i).getAttribute('data-tone')||'',word||'blank').toBe(tone);
  }
  expect(new Set(await badges.evaluateAll(els=>els.slice(0,3).map(e=>getComputedStyle(e).color))).size).toBe(3);
});