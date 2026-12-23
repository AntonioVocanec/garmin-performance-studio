import {test, expect, type Page} from '@playwright/test';
import {dashboardPayload as payloadFor, mockDashboardApi} from './fixtures';

function dashboardPayload(day:string){
  const p=payloadFor(day);
  // Scalar fallback is legitimate only when Garmin did not supply a dated curve.
  Reflect.deleteProperty(p.normalized.recovery,'bodyBatteryHistory');
  return p;
}

async function showDailySignals(page:Page) {
  await expect(page.locator('#day-summary h1')).toBeVisible();
  await expect(page.locator('#day-summary [data-health=bb] strong')).toBeVisible();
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
  const battery = page.locator('#day-summary [data-health=bb] strong');
  await expect(battery).toHaveText('70/100');
  await page.locator('#refresh').click();
  await expect(page.locator('main.shell')).toHaveAttribute('data-day-load','stale');
  await expect(page.locator('.dashboard-day-feedback')).toContainText('Prikazani su posljednji podaci za odabrani dan');
  await expect(battery).toHaveText('70/100');
  await page.locator('.dashboard-day-feedback button').click();
  await expect(battery).toHaveText('68/100');
  await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('data-ready-state','ready');
  await expect(page.locator('.dashboard-day-feedback')).toBeHidden();
  expect(reads).toEqual(['normal','1','1']);
});

test('returning to a cached day after a failed date change restores the whole overview', async ({page}) => {
  await mockDashboardApi(page);
  const dashboardDates:string[]=[];
  await page.route('**/api/dashboard?**',route=>{
    const d=new URL(route.request().url()).searchParams.get('date')!;
    dashboardDates.push(d);
    return route.fulfill({json:dashboardPayload(d)});
  });
  await page.clock.setFixedTime(new Date('2026-12-09T12:00:00Z'));
  await page.route('**/api/dashboard?date=2026-12-08', route =>
    route.fulfill({status:503, json:{ok:false, error:'Nedostupno'}}));
  await page.goto('/');
  await showDailySignals(page);
  await expect(page.locator('#day-summary [data-health=bb] strong')).toHaveText('70/100');
  const title = page.locator('#day-summary [data-health=sleep]');
  const before = await title.innerText();
  const summary=page.locator('#day-summary h1');
  const summaryBefore=await summary.innerText();
  await page.locator('.v1-date [aria-label="Prethodni dan"]').click();
  await expect(page.locator('main.shell')).toHaveAttribute('data-day-load','error');
  await page.locator('#date').evaluate(node=>{
    (node as HTMLInputElement).value='2026-12-09';
    node.dispatchEvent(new Event('change',{bubbles:true}));
  });
  await expect(title).toBeVisible();
  await expect(title).toHaveText(before);
  await expect(summary).toBeVisible();
  await expect(summary).toHaveText(summaryBefore);
  await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('data-ready-state','ready');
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
  const battery = page.locator('#day-summary [data-health=bb] strong');
  try {
    await page.goto('/');
    await showDailySignals(page);
    await expect(battery).toHaveText('70/100');
    await page.locator('#refresh').click();
    await expect(battery).toHaveText('65/100');
    await expect.poll(()=>reads).toBe(3);
    await page.locator('#dashboard-tab-'+tab).click();
    if(tab==='nutrition')await expect(page.locator('.nutrition-day')).toBeVisible();
    await page.locator('#dashboard-tab-overview').click();
    await expect(battery).toBeVisible();
    await expect(battery).toHaveText('65/100');
  } finally { release(); }
  await expect(battery).toHaveText('64/100');
  expect(reads).toBe(tab==='nutrition'?4:3);
});

for (const [link, target] of [
  ['nutrition-retired', 'nutrition-overview'],
  ['nutrit%69on-diary', 'nutrition-diary'],
]) {
  test('nutrition startup resolves #' + link + ' without opening the overview', async ({page}) => {
    const {dashboardDates} = await mockDashboardApi(page);
    const diaryDates:string[]=[];
    await page.route('**/api/nutrition/profile',r=>r.fulfill({json:{ok:true,data:{version:1}}}));
    await page.route('**/api/nutrition/diary?**',r=>{
      const date=new URL(r.request().url()).searchParams.get('date')!;
      diaryDates.push(date);
      return r.fulfill({json:{ok:true,data:{date,complete:false,entries:[],nutrients:{},targets:{calories:2000}}}});
    });
    await page.goto('/#' + link);
    await expect(page.locator('#startup-status')).toHaveCount(0);
    await expect(page.locator('#dashboard-tab-nutrition')).toHaveAttribute('aria-selected','true');
    await expect(page.locator('.nutrition-day')).toBeVisible();
    expect(new URL(page.url()).hash).toBe('#' + target);
    expect(dashboardDates).toEqual([]);
    expect(diaryDates).toEqual([await page.locator('#date').inputValue()]);
  });
}

test('overview skips layout of inactive panels before navigation initializes',async({page})=>{
  await mockDashboardApi(page);
  await page.route('**/api/dashboard?**',route=>route.fulfill({json:dashboardPayload(new URL(route.request().url()).searchParams.get('date')!)}));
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
  await expect(page.locator('#day-summary [data-health=bb] strong')).toBeVisible();
  await expect(page.locator('#day-summary [data-health=bb] strong')).toHaveText('70/100');
});
