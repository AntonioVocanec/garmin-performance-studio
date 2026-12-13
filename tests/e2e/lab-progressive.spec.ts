import { expect,test } from '@playwright/test';
import { mockDashboardApi } from './fixtures';

test('overview prepares the sleep summary independently of distant graphs and laboratory reports', async ({page}) => {
  // Open the sleep group in place, keeping the second chart below the
  // preload margin until it receives keyboard focus.
  await page.setViewportSize({width:390,height:540});
  await page.emulateMedia({reducedMotion:'reduce'});
  await mockDashboardApi(page);
  const archives: string[]=[];
  page.on('request',req=>{
    if(new URL(req.url()).pathname==='/api/lab-reports')archives.push(req.method());
  });
  await page.goto('/#overview-details');
  await page.locator('#sleep-disclosure > summary').click();
  await expect(page.locator('#debt-history-chart canvas').first()).toBeVisible();
  expect(archives).toEqual([]);
  const sleep=page.locator('#sleep-chart');
  await expect(sleep).not.toBeInViewport();
  await expect(sleep.locator('canvas')).toHaveCount(0);
  await sleep.focus();
  await expect(sleep.locator('canvas').first()).toBeVisible();
  await expect(sleep).toBeFocused();
  await sleep.press('End');
  await expect(sleep).toHaveAttribute('aria-label',/Odabrano:/);
  await expect(page.locator('#skin-temperature-chart canvas')).toHaveCount(0);
  await page.locator('#lab-measurements > summary').click();
  await page.locator('#skin-temperature-chart').scrollIntoViewIfNeeded();
  await expect(page.locator('#skin-temperature-chart canvas').first()).toBeVisible();
  expect(archives).toEqual([]);
  await page.locator('#dashboard-tab-lab').click();
  await page.locator('.navigation-dock').getByRole('link',{name:'Nalazi',exact:true}).click();
  await expect(page.locator('#blood-lab-history')).toContainText('Još nema spremljenih nalaza');
  expect(archives).toEqual(['GET']);
});
