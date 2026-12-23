import { expect,test } from '@playwright/test';
import { mockDashboardApi } from './fixtures';

test('overview prepares the sleep summary independently of distant graphs and laboratory reports', async ({page}) => {
  await page.setViewportSize({width:390,height:540});
  await page.emulateMedia({reducedMotion:'reduce'});
  await mockDashboardApi(page,{expandedOverview:true});
  const reads:string[]=[];
  await page.route('**/api/analytics/health?**',route=>{
    const params=new URL(route.request().url()).searchParams;
    const metric=params.get('metrics')!,start=params.get('start')!,end=params.get('end')!;
    reads.push(metric);
    return route.fulfill({json:{ok:true,start,end,rows:[{date:start,[metric]:metric==='hrv'?72:25200},{date:end,[metric]:metric==='hrv'?63:23400}],
      coverage:{[metric]:{missingDates:[]}}}});
  });
  const archives: string[]=[];
  page.on('request',req=>{
    if(new URL(req.url()).pathname==='/api/lab-reports')archives.push(req.method());
  });
  await page.goto('/#overview-details');
  await page.locator('[data-health="sleep"]').click();
  const dialog=page.locator('dialog.v1-history');
  await expect(dialog.locator('.hx-top')).toContainText('6 h 30 min');
  expect(reads).toEqual([]);
  expect(archives).toEqual([]);
  await dialog.locator('[data-hx-span="7"]').click();
  await expect.poll(()=>reads.length).toBe(1);
  const sleep=dialog.getByRole('slider',{name:'Dan mjerenja'});
  await sleep.press('Home');
  await expect(sleep).toBeFocused();
  await expect(sleep).toHaveAttribute('aria-valuenow','1');
  await sleep.press('End');
  await expect(sleep).toHaveAttribute('aria-valuenow','7');
  await expect(sleep).toHaveAttribute('aria-valuetext',/6 h 30 min/);
  expect(reads).toEqual(['sleepSeconds']);
  await dialog.locator('[data-hx-key="hrv"]').click();
  await expect.poll(()=>reads).toEqual(['sleepSeconds','hrv']);
  await expect(sleep).toBeVisible();
  await page.keyboard.press('Escape');
  expect(archives).toEqual([]);
  await page.locator('#dashboard-tab-lab').click();
  await page.locator('.navigation-dock').getByRole('link',{name:'Nalazi',exact:true}).click();
  await expect(page.locator('#blood-lab-history')).toContainText('Još nema spremljenih nalaza');
  expect(archives).toEqual(['GET']);
});
