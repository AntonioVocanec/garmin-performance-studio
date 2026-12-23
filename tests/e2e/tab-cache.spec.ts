import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block'});
for (const fromDiary of [true,false]) {
  test('a tab press warms code only and the click reuses it from '+(fromDiary?'diary':'overview'), async ({page}) => {
    await mockDashboardApi(page);
    const target = fromDiary ? 'overview' : 'nutrition';
    const chunk = fromDiary ? /\/assets\/dashboard-[\w-]+\.js$/ : /\/assets\/NutritionShell-[\w-]+\.js$/;
    const api = fromDiary ? '/api/dashboard' : '/api/nutrition/diary';
    let reads = 0, imports = 0;
    page.on('request', request => {
      if (chunk.test(request.url())) imports++;
      if (new URL(request.url()).pathname === api) reads++;
    });
    await page.goto(fromDiary ? '/#nutrition-diary' : '/#overview-today');
    await expect(page.locator('#startup-status')).toHaveCount(0);
    const tab = page.locator('#dashboard-tab-'+target);
    const rect = await tab.boundingBox();
    if (!rect) throw new Error('Missing target tab');
    await page.mouse.move(rect.x+rect.width/2,rect.y+rect.height/2);
    expect(imports).toBe(0);
    const loaded = page.waitForResponse(chunk);
    await page.mouse.down();
    await loaded;
    await page.mouse.move(2,2);
    await page.mouse.up();
    await expect(tab).toHaveAttribute('aria-selected','false');
    expect(reads).toBe(0);
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected','true');
    await expect.poll(()=>reads).toBe(1);
    expect(imports).toBe(1);
  });
}
