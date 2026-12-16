import { test, expect } from '@playwright/test';
import { mockDashboardApi } from './fixtures';

// Keep the mocked profile routes in Playwright on engines that also register the PWA.
test.use({timezoneId:'America/New_York', serviceWorkers:'block'});

test('daily history keeps calendar gaps and jumps to changes on a narrow screen', async ({page})=>{
  await page.setViewportSize({width:375,height:812});
  await page.clock.setFixedTime(new Date('2026-10-31T12:00:00Z'));
  await mockDashboardApi(page);
  const history = [
    {date:'2026-05-01',score:216}, {date:'2026-10-26',score:212},
    {date:'2026-10-27',score:212}, {date:'2026-10-30',score:207}, {date:'2026-10-31',score:207}
  ];
  await page.route('**/api/garmin-profile**',route=>route.fulfill({json:{ok:true,
    data:{date:'2026-10-31',runningEconomy:{...history.at(-1),classification:'TRAINED',history}}
  }}));
  await page.goto('/#running-economy');
  const root=page.locator('#running-economy-root');
  await expect(root.getByRole('button',{name:'365 d'})).toHaveAttribute('aria-pressed','true');
  await expect(root.locator('.plot i')).toHaveCount(5);
  await expect(root.locator('.plot polyline')).toHaveCount(3);
  const changes=root.locator('.milestones button');
  await expect(changes).toHaveCount(3);
  await changes.nth(1).click();
  await expect(root.locator('.measure strong')).toHaveText('212');
  await root.getByRole('button',{name:'28 d'}).click();
  await expect(root.locator('.measure strong')).toHaveText('207');
  await expect(changes).toHaveCount(2);
  await expect(root.locator('.plot i')).toHaveCount(4);
  await expect(root.locator('.stats strong').first()).toContainText('2,36');
  expect(await root.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
});

test('Running Economy opens in Trening & Load and uses the existing profile', async ({page})=>{
  const errors: string[] = [];
  page.on('pageerror', e=>errors.push(e.message));
  let requests=0;
  page.on('request', req=>{if(req.url().includes('/api/garmin-profile')) requests++});
  await mockDashboardApi(page);
  await page.goto('/#running-economy');
  const root=page.locator('#running-economy-root');
  await expect(page.locator('.quick-nav-links a[href="#run-analysis"] + a[href="#running-economy"]')).toHaveText('Running Economy');
  await expect(page.locator('#dashboard-tab-performance')).toHaveAttribute('aria-selected','true');
  await expect(root.locator('.measure strong')).toHaveText('211');
  await expect(root.locator('.classification')).toHaveText('Utrenirano');
  await expect(page.locator('#running-economy-score')).toHaveText('211');
  const [year, month, day]=(await page.locator('#date').inputValue()).split('-');
  await expect(page.locator('#running-economy-date')).toHaveText(day+'. '+month+'. '+year+'.');
  await root.getByRole('button',{name:'365 d'}).click();
  await root.getByRole('button',{name:'Žene'}).click();
  await root.getByRole('slider',{name:'Primjer ekonomičnosti'}).press('Home');
  await expect(root.locator('li[aria-current]')).toContainText('Elitno');
  await expect(root.locator('.measure strong')).toHaveText('211');
  await expect(root.locator('.classification')).toHaveText('Utrenirano');
  await page.locator('.quick-nav-links a[href="#training-trends"]').click();
  await page.locator('.running-economy-panel a').click();
  await expect(page).toHaveURL(/#running-economy$/);
  await expect(root).toBeInViewport();
  expect(requests).toBe(1);
  expect(errors).toEqual([]);
});

test('one record, unavailable source and empty date never show a stale estimate', async ({page})=>{
  await mockDashboardApi(page);
  await page.route('**/api/garmin-profile**',async route=>{
    const date=new URL(route.request().url()).searchParams.get('date');
    const fail=date==='2025-08-03';
    const empty=date==='2025-08-02';
    const runningEconomy=fail||empty?null:{date,score:210,history:[{date,score:210}]};
    await route.fulfill({json:{ok:true,partial:fail,data:{date,runningEconomy,runningEconomyUnavailable:fail}}});
  });
  await page.goto('/#running-economy');
  const root=page.locator('#running-economy-root');
  await expect(root).toContainText('Za usporedbu treba još jedan zapis');
  await expect(page.locator('#running-economy-change')).toHaveText('—');
  await expect(root.locator('.classification')).toHaveCount(0);
  for (const [date, text] of [['2025-08-03','Dohvat procjena nije uspio'],['2025-08-02','Nema zapisa u odabranom razdoblju']]){
    await page.locator('#date').fill(date);
    // WebKit commits an edited date on blur.
    await page.locator('#date').blur();
    await expect(page.locator('#dashboard-view-performance')).toHaveAttribute('data-rendered-date',date);
    await expect(root).toContainText(text);
    await expect(page.locator('#running-economy-score')).toHaveText('—');
    await expect(root.locator('.measure')).toHaveCount(0);
  }
});
