import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

for (const [layout,old,current] of [
  ['klasicni','overview-details','overview-today'],
  ['dan','training-plan','day-runna'],
  ['tijek','activity-goals','day-movement'],
  ['trening','lab-recovery-panel-baseline','day-measurements'],
  ['','weather-summary','day-weather']
]) test('V1.1 • archived links resolve without old tools • '+old, async ({page})=>{
  const errors:string[]=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{
    if (/training-decision|TrainingDecision|WeatherForecast|RecoveryContext|HealthHistory/.test(r.url())) errors.push(r.url());
  });
  await mockDashboardApi(page);
  await page.goto('/?pregled='+layout+'#'+old);
  await expect(page.locator('.v1')).toBeVisible();
  await expect(page).toHaveURL(new RegExp('#'+current+'$'));
  await expect(page.locator('#'+current)).toBeVisible();
  await expect(page.locator('#overview-hero,#activity-goals,#training-plan,#health-overview,#overview-details,#training-decision-root,#recovery-root,#daily-check-in,#data-sources,.ov-more')).toHaveCount(0);
  await page.locator('.v1-all').click();
  await expect(page.locator('.v1-more')).toBeVisible();
  await expect(page.locator('.v1-more a')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.locator('#dashboard-tab-performance').click();
  await expect(page.locator('#dashboard-view-performance')).toBeVisible();
  await page.locator('#dashboard-tab-lab').click();
  await expect(page.locator('#ecg-exams')).toHaveCount(1);
  await page.locator('#dashboard-tab-overview').click();
  await expect(page.locator('#day-summary')).toBeVisible();
  expect(errors).toEqual([]);
});
