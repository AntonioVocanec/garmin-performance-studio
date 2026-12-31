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
    await expect(page.locator('meta[name=theme-color]')).toHaveAttribute('content',light?'#f9f9f9':'#0a0a0a');
    await expect(page.locator('body')).toHaveCSS('background-color',light?'rgb(249, 249, 249)':'rgb(10, 10, 10)');
    await expect(frame).toHaveCSS('filter',light?/invert/:/^none$/);
    // The light layer inverts the frame and leaves the document background untouched.
    await expect(frame).toHaveCSS('background-color',light?'rgb(6, 6, 6)':'rgb(10, 10, 10)');
    const active=page.locator('.navigation-dock .dashboard-tab[aria-selected=true]');
    await expect(active).toHaveCSS('color',light?'rgb(234, 234, 234)':'rgb(250, 250, 250)');
    await expect(active).toHaveCSS('box-shadow',/inset.*-2px|-2px.*inset/);
    expect(await page.locator('#app-content').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  };
  await theme(false);
  const overview=frame.locator('.v1-card').first();
  await expect(overview).toHaveCSS('background-color','rgb(20, 20, 20)');
  await toggle.press('Enter');
  await theme(true);
  await expect(overview).toHaveCSS('background-color','rgb(0, 0, 0)');
  await expect(toggle).toBeFocused();
  await page.locator('#dashboard-tab-performance').click();
  await expect(page.locator('#dashboard-view-performance')).toBeVisible();
  await theme(true);
  const date=page.locator('#date'),summary=page.locator('#ps-summary');
  await expect(date).toHaveCSS('background-color','rgb(18, 18, 18)');
  await expect(summary).toHaveCSS('background-color','rgb(0, 0, 0)');
  await page.reload();
  await theme(true);
  await toggle.click();
  await theme(false);
  await expect(date).toHaveCSS('background-color','rgb(32, 32, 32)');
  await expect(summary).toHaveCSS('background-color','rgb(20, 20, 20)');
  await page.reload();
  await theme(false);
  expect(errors).toEqual([]);
 });
}
