import { expect,test } from '@playwright/test';
import { mockDashboardApi } from './fixtures';

test('laboratory prepares the sleeping overview before distant graphs and reports', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await mockDashboardApi(page);
  const archives: string[]=[];
  page.on('request',req=>{
    if(new URL(req.url()).pathname==='/api/lab-reports')archives.push(req.method());
  });
  await page.goto('/#view-lab');
  await expect(page.locator('#debt-history-chart canvas').first()).toBeVisible();
  expect(archives).toEqual([]);
  const sleep=page.locator('#sleep-chart');
  await expect(sleep.locator('canvas')).toHaveCount(0);
  await sleep.focus();
  await expect(sleep.locator('canvas').first()).toBeVisible();
  await expect(sleep).toBeFocused();
  await sleep.press('End');
  await expect(sleep).toHaveAttribute('aria-label',/Odabrano:/);
  await expect(page.locator('#skin-temperature-chart canvas')).toHaveCount(0);
  await page.locator('.navigation-dock').getByRole('link',{name:'Mjerenja',exact:true}).click();
  await page.locator('#skin-temperature-chart').scrollIntoViewIfNeeded();
  await expect(page.locator('#skin-temperature-chart canvas').first()).toBeVisible();
  await page.locator('.navigation-dock').getByRole('link',{name:'Nalazi',exact:true}).click();
  await expect(page.locator('#blood-lab-history')).toContainText('Još nema spremljenih nalaza');
  expect(archives).toEqual(['GET']);
});
