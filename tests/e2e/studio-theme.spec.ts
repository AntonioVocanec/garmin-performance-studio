import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block',reducedMotion:'reduce'});

for(const width of [360,1366]){
 test('Svijetla i tamna tema ostaju odabrane nakon prelaska i obnove na '+width,async({page})=>{
  await page.setViewportSize({width,height:900});
  await mockDashboardApi(page,{expandedOverview:true});
  const errors:string[]=[];
  page.on('pageerror',err=>errors.push(err.name));
  await page.route(url=>/^https?:$/.test(url.protocol)&&url.hostname!=='127.0.0.1',r=>r.abort());
  await page.goto('/#overview-today');
  const toggle=page.getByRole('button',{name:'Svijetla tema',exact:true});
  const root=page.locator('html'),frame=page.locator('.app-frame');
  const theme=async(light:boolean)=>{
    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-pressed',String(light));
    await expect(root).toHaveAttribute('data-studio-theme',light?'light':'dark');
    await expect(root).toHaveCSS('color-scheme',light?'light':'dark');
    await expect(frame).toHaveCSS('filter',light?/invert/:/^none$/);
    expect(await page.locator('#app-content').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  };
  await theme(false);
  await toggle.press('Enter');
  await theme(true);
  await expect(toggle).toBeFocused();
  await page.locator('#dashboard-tab-performance').click();
  await expect(page.locator('#dashboard-view-performance')).toBeVisible();
  await theme(true);
  await page.reload();
  await theme(true);
  await toggle.click();
  await theme(false);
  await page.reload();
  await theme(false);
  expect(errors).toEqual([]);
 });
}
