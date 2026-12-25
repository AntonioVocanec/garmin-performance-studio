import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers: 'block'});

test('each tab imports only its own renderer and reuses it on return', async ({page}) => {
  await mockDashboardApi(page);
  const loaded:string[] = [];
  const writes:string[] = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (path === '/api/source-refresh' && request.method() !== 'GET') writes.push(path);
    const match = /\/assets\/(lab|mount|NutritionShell|DailyMicronutrients|ConsumptionShoppingList)-[\w-]+\.js$/.exec(path);
    if (match) loaded.push(match[1]);
  });
  await page.goto('/#training-load');
  await expect(page.locator('#startup-status')).toHaveCount(0);
  expect(loaded).toEqual([]);
  const tabs = page.locator('.dashboard-tabs [role=tab]');
  for (let pass=0; pass<2; pass++) {
    for (const [id, ready] of [
      ['lab', '#blood-lab-history'],
      ['overview', '#day-studio .v1-card'],
      ['nutrition', '.nutrition[aria-busy=false]'],
      ['performance', '#training-load'],
    ]) {
      const tab = page.locator('#dashboard-tab-'+id);
      await tab.click();
      await expect(tab).toHaveAttribute('aria-selected', 'true');
      await expect(tabs).toHaveCount(4);
      await expect(page.locator('.dashboard-tabs [tabindex="0"]')).toHaveCount(1);
      if (id === 'lab') await expect(page.locator('#blood-lab-history')).toContainText('nema spremljenih nalaza');
      else await expect(page.locator(ready).first()).toBeVisible();
    }
  }
  expect(loaded).toEqual(['lab','mount','NutritionShell']);
  expect(writes).toEqual([]);
});

test('a PDF selected while Lab code is loading stays local and still requires consent', async ({page}) => {
  const {bloodLabUploads} = await mockDashboardApi(page);
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route(/\/assets\/lab-[\w-]+\.js$/, async route => {
    await held;
    await route.continue();
  });
  await page.goto('/#overview-today');
  await expect(page.locator('#startup-status')).toHaveCount(0);
  try {
    await page.locator('#dashboard-tab-lab').click();
    await page.locator('#blood-lab-file').setInputFiles({
      name:'test.pdf', mimeType:'application/pdf', buffer:Buffer.from('%PDF-1.7 synthetic'),
    });
  } finally { release(); }
  await expect(page.locator('.blood-lab-file-row')).toHaveCount(1);
  await expect(page.locator('#blood-lab-consent')).not.toBeChecked();
  await expect(page.locator('#blood-lab-analyze')).toBeDisabled();
  await page.getByRole('button', {name:'Ukloni nalaz 1'}).click();
  await expect(page.locator('.blood-lab-file-row')).toHaveCount(0);
  expect(bloodLabUploads).toEqual([]);
});

test('Lab reconciles a revision written by another tab while its module is loading', async ({page, context}) => {
  await mockDashboardApi(page);
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  let reads = 0;
  await page.route(/\/assets\/lab-[\w-]+\.js$/, async route => {
    await held;
    await route.continue();
  });
  await page.route('**/api/lab-reports', route => {
    reads++;
    return route.fulfill({json:{ok:true, aiConfigured:true, reports:reads === 1 ?
      [{id:'removed', analysis:{results:[]}}] : []}});
  });
  const other = await context.newPage();
  await other.route('**/*', route => route.fulfill({contentType:'text/html', body:'<title>Tab</title>'}));
  await other.goto('/other');
  try {
    await page.goto('/#blood-labs', {waitUntil:'commit'});
    await expect.poll(() => reads).toBe(1);
    await other.evaluate(() => localStorage.setItem('gps:lab-archive-revision', 'second-tab'));
  } finally { release(); }
  await expect(page.locator('#startup-status')).toHaveCount(0);
  await expect(page.locator('#blood-lab-history')).toContainText('nema spremljenih nalaza');
  expect(reads).toBe(2);
});

test('failure of a superseded Overview import cannot block Training after Nutrition', async ({page}) => {
  await mockDashboardApi(page);
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  let requested = false;
  await page.route(/\/assets\/mount-[\w-]+\.js$/, async route => {
    requested = true;
    await held;
    await route.abort();
  });
  await page.goto('/#nutrition-overview');
  await expect(page.locator('#startup-status')).toHaveCount(0);
  try {
    await page.locator('#dashboard-tab-overview').click();
    await expect.poll(() => requested).toBe(true);
    await page.locator('#dashboard-tab-performance').click();
  } finally { release(); }
  await expect(page.locator('#training-load')).toBeVisible();
  await expect(page.locator('#training-calendar .calendar-day').first()).toBeAttached();
  await expect(page.locator('.dashboard-day-feedback')).toBeHidden();
});
