import {test, expect, type Page} from '@playwright/test';
import {dashboardPayload, mockDashboardApi} from './fixtures';

async function showDailySignals(page:Page) {
  await expect(page.locator('#day-summary h1')).toBeVisible();
  await page.locator('.ov-more > summary').filter({hasText:'Garminovi dnevni signali'}).click();
  await expect(page.locator('#today-energy')).toBeVisible();
}

test('retry after a failed manual refresh bypasses the still-fresh day snapshot', async ({page}) => {
  await mockDashboardApi(page);
  const reads: string[] = [];
  await page.route('**/api/dashboard?**', route => {
    const query = new URL(route.request().url()).searchParams;
    reads.push(query.get('force') ?? 'normal');
    if (reads.length === 2) return route.fulfill({status:503, json:{ok:false, error:'Nedostupno'}});
    const payload = dashboardPayload(query.get('date')!);
    if (reads.length > 2) payload.normalized.recovery.bodyBattery = 68;
    return route.fulfill({json:payload});
  });
  await page.goto('/');
  await showDailySignals(page);
  const battery = page.locator('#today-energy');
  await expect(battery).toHaveText('70');
  await page.locator('#refresh').click();
  await expect(page.locator('main.shell')).toHaveAttribute('data-day-load','stale');
  await expect(page.locator('#api-status')).toHaveText('Posljednji poznati podaci');
  await expect(battery).toHaveText('70');
  await page.locator('.dashboard-day-feedback button').click();
  await expect(battery).toHaveText('68');
  await expect(page.locator('#api-status')).toHaveText('Garmin povezan');
  await expect(page.locator('.dashboard-day-feedback')).toBeHidden();
  expect(reads).toEqual(['normal','1','1']);
});

test('returning to a cached day after a failed date change restores the whole overview', async ({page}) => {
  const {dashboardDates} = await mockDashboardApi(page);
  await page.clock.setFixedTime(new Date('2026-12-09T12:00:00Z'));
  await page.route('**/api/dashboard?date=2026-12-08', route =>
    route.fulfill({status:503, json:{ok:false, error:'Nedostupno'}}));
  await page.goto('/');
  await showDailySignals(page);
  await expect(page.locator('#today-energy')).toHaveText('70');
  const title = page.locator('#today-interpretation');
  const before = await title.innerText();
  const summary=page.locator('#day-summary h1');
  const summaryBefore=await summary.innerText();
  await page.locator('#date').fill('2026-12-08');
  await expect(page.locator('main.shell')).toHaveAttribute('data-day-load','error');
  await page.locator('#date').fill('2026-12-09');
  await expect(title).toBeVisible();
  await expect(title).toHaveText(before);
  await expect(summary).toBeVisible();
  await expect(summary).toHaveText(summaryBefore);
  await expect(page.locator('#api-status')).toHaveText('Garmin povezan');
  expect(dashboardDates).toEqual(['2026-12-09']);
});

for(const tab of ['lab','nutrition']) test('keeps new readings across '+tab+' during a forced continuation', async ({page}) => {
  await mockDashboardApi(page);
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  let reads = 0;
  await page.route('**/api/dashboard?**', async route => {
    reads++;
    const query = new URL(route.request().url()).searchParams;
    const payload = dashboardPayload(query.get('date')!);
    if (query.has('continuation')) {
      await pending;
      payload.normalized.recovery.bodyBattery = 64;
    } else if (query.has('force')) {
      payload.normalized.recovery.bodyBattery = 65;
      Object.assign(payload, {continuation:'b'.repeat(32)});
    }
    await route.fulfill({json:payload});
  });
  const battery = page.locator('#today-energy');
  try {
    await page.goto('/');
    await showDailySignals(page);
    await expect(battery).toHaveText('70');
    await page.locator('#refresh').click();
    await expect(battery).toHaveText('65');
    await expect.poll(()=>reads).toBe(3);
    await page.locator('#dashboard-tab-'+tab).click();
    if(tab==='nutrition')await expect(page.locator('.nutrition-day')).toBeVisible();
    await page.locator('#dashboard-tab-overview').click();
    await expect(battery).toBeVisible();
    await expect(battery).toHaveText('65');
  } finally { release(); }
  await expect(battery).toHaveText('64');
  expect(reads).toBe(tab==='nutrition'?4:3);
});

for (const [link, target] of [
  ['nutrition-retired', 'nutrition-overview'],
  ['nutrit%69on-diary', 'nutrition-diary'],
]) {
  test('nutrition startup resolves #' + link + ' without opening the overview', async ({page}) => {
    const {dashboardDates} = await mockDashboardApi(page);
    await page.goto('/#' + link);
    await expect(page.locator('#startup-status')).toHaveCount(0);
    await expect(page.locator('#dashboard-tab-nutrition')).toHaveAttribute('aria-selected','true');
    await expect(page.locator('.nutrition-day')).toBeVisible();
    expect(new URL(page.url()).hash).toBe('#' + target);
    expect(dashboardDates).toEqual([]);
  });
}

test('overview skips layout of inactive panels before navigation initializes',async({page})=>{
  await mockDashboardApi(page);
  let release!:()=>void;
  const pending=new Promise<void>(resolve=>{release=resolve});
  await page.route(/\/assets\/main-[^/]+\.js$/,async route=>{
    await pending;
    await route.continue();
  });
  try {
    await page.goto('/',{waitUntil:'commit'});
    await expect(page.locator('#startup-status .startup-content')).toBeVisible();
    await expect(page.locator('main.shell')).toHaveCSS('display','none');
  } finally {release()}
  await showDailySignals(page);
  await expect(page.locator('#today-energy')).toBeVisible();
  await expect(page.locator('#today-energy')).toHaveText('70');
});
