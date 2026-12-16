import { expect, test } from '@playwright/test';
import { dashboardPayload, mockDashboardApi } from './fixtures';

test.use({serviceWorkers:'block'});

test.beforeEach(async ({page}) => {
  await mockDashboardApi(page);
  await page.route('**/api/pulse-ox**', route => route.fulfill({json:{ok:false}}));
  await page.route('**/api/dashboard**', route => {
    const date = new URL(route.request().url()).searchParams.get('date')!;
    const payload = dashboardPayload(date);
    const failed = date === '2026-03-02';
    Object.assign(payload.sources, {dailySummaries: {ok:!failed}});
    Object.assign(payload.normalized, {
      dailySummary:{date, daySpO2:date === '2026-03-03' ? 94 : 96, daySpO2Latest:99},
      recoveryTrends:[],
    });
    return route.fulfill({json:payload});
  });
});

test('direct link uses the selected dashboard date and clears unavailable data', async ({page}) => {
  await page.goto('/#pulse-ox-acclimation');
  const panel = page.locator('#pulse-ox-panel');
  await expect(page.getByRole('tab', {name:'Trening & Load'})).toHaveAttribute('aria-selected','true');
  await expect(panel).toHaveAttribute('open','');
  const nav = page.locator('.quick-nav-links');
  expect(await nav.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await expect(panel.locator('.stats strong').first()).toHaveText(/96\s*%/);
  await expect(panel.locator('.stats strong').last()).toHaveText(/99\s*%/);
  await page.locator('#date').fill('2026-03-03');
  await page.locator('#date').press('Tab');
  await expect(panel.locator('.reading')).toContainText('94 %');
  await page.locator('#date').fill('2026-03-02');
  await page.locator('#date').press('Tab');
  await expect(panel.locator('[role=status]')).toContainText('nisu dostupni');
  await expect(panel.locator('.empty')).toBeVisible();
  await expect(panel.locator('.stats')).not.toContainText(/99\s*%/);
  await expect(panel.getByRole('slider')).toHaveCount(0);
});

test('hourly source works independently and preserves altitude through oxygen gaps', async ({page}) => {
  await page.route('**/api/dashboard**', route => {
    const date = new URL(route.request().url()).searchParams.get('date')!;
    const payload = dashboardPayload(date);
    Object.assign(payload.sources, {dailySummaries:{ok:false}, spo2:{ok:true}});
    const hours = Array.from({length:24}, (_, hour) => ({
      date, hour, spo2:hour === 4 ? 96 : null, elevation:100+hour, samples:[[0,100+hour]]
    }));
    Object.assign(payload.normalized,{pulseOx:{date,hours,average:96}});
    return route.fulfill({json:payload});
  });
  await page.goto('/#pulse-ox-acclimation');
  const panel = page.locator('#pulse-ox-panel');
  await expect(panel.locator('.reading')).toContainText('96 %');
  await panel.getByRole('slider').press('ArrowRight');
  await expect(panel.locator('.reading')).toContainText('Nema mjerenja SpO₂');
  await expect(panel.locator('.reading')).toContainText('105 m');
  await panel.locator('.samples summary').click();
  await expect(panel.locator('.samples b')).toHaveText('105 m');
  await panel.getByText('7 dana',{exact:true}).click();
  await expect(panel.locator('.empty')).toBeVisible();
});

test('does not round a small change down to no change', async ({page}) => {
  await page.route('**/api/dashboard**', route => {
    const date = new URL(route.request().url()).searchParams.get('date')!;
    const payload = dashboardPayload(date);
    const recoveryTrends = Array.from({length:56}, (_, i) => ({
      date:new Date(Date.parse(date) - i * 86400000).toISOString().slice(0,10),
      daySpO2:i === 0 ? 98 : 97
    }));
    Object.assign(payload.normalized,{recoveryTrends, dailySummary:{date}});
    return route.fulfill({json:payload});
  });
  await page.goto('/#pulse-ox-acclimation');
  const panel = page.locator('#pulse-ox-panel');
  await panel.getByText('28 dana',{exact:true}).click();
  await expect(panel.locator('.change')).toContainText('Porast manji od 0,1 postotnog boda');
});

test('opens on demand and keeps simulated readings separate on mobile', async ({page}) => {
  await page.setViewportSize({width:360,height:800});
  await page.goto('/');
  await page.getByRole('tab',{name:'Trening & Load'}).click();
  const panel = page.locator('#pulse-ox-panel');
  await expect(panel.locator('.ox')).toHaveCount(0);
  await page.locator('.quick-nav a[href="#pulse-ox-acclimation"]').click();
  await expect(panel.locator('.reading')).toContainText('96 %');
  await panel.locator('.hint button').press('Enter');
  await expect(panel.getByRole('group',{name:'Izvor podataka'}).getByText('Simulacija uspona')).toBeFocused();
  await expect(panel.locator('.source')).toBeInViewport();
  await expect(panel.locator('.source')).toContainText('izmišljeni');
  const plot = panel.getByRole('slider');
  await expect(plot).toHaveAttribute('aria-valuemax','24');
  await plot.press('Home');
  for(let i = 0; i < 10; i++) await plot.press('ArrowRight');
  await expect(panel.locator('.reading')).toContainText('Nema mjerenja SpO₂');
  await expect(panel.locator('.reading .alt')).toContainText('m');
  await panel.getByText('Tablica mjerenja').click();
  await expect(panel.locator('tbody tr')).toHaveCount(24);
  await panel.getByText('Moji podaci').click();
  await expect(panel.locator('.reading')).toContainText('96 %');
  await expect(panel.locator('.alt')).toHaveCount(0);
  await panel.getByText('28 dana',{exact:true}).click();
  await expect(panel.locator('tbody tr')).toHaveCount(28);
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
});

test('personal analysis is loaded only on demand and is scoped to the current date', async ({page}) => {
  let reads = 0;
  await page.route('**/api/pulse-ox**', route => {
    const end = new URL(route.request().url()).searchParams.get('date')!;
    if (++reads > 1) return route.fulfill({json:{ok:false}});
    const profiles = Array.from({length:28}, (_,i) => {
      const date = new Date(Date.parse(end)-(27-i)*86400000).toISOString().slice(0,10);
      return {date,average:97,hours:Array.from({length:24}, (_,hour) => ({
        date,hour,spo2:97,elevation:120+i,samples:[0,6,12,18,24].map(t=>[t,120+i])
      }))};
    });
    return route.fulfill({json:{ok:true,profiles,analysis:{end,earlier:[],native:null}}});
  });
  await page.goto('/#view-performance');
  const panel = page.locator('#pulse-ox-panel');
  await expect(panel).toBeAttached();
  expect(reads).toBe(0);
  await page.locator('.quick-nav a[href="#pulse-ox-acclimation"]').click();
  await expect(panel.locator('.metrics strong').last()).toHaveText(/27\s*\/\s*27/);
  await expect(panel.locator('.metrics strong').first()).toHaveText(/97\s*%/);
  await panel.getByRole('checkbox').check();
  await page.setViewportSize({width:360,height:800});
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await panel.getByText('Mjerenja · 28 dana').click();
  await expect(panel.locator('.date-picker option')).toHaveCount(28);
  await panel.getByText('Osobna analiza',{exact:true}).click();
  await expect(panel.getByRole('checkbox')).toBeChecked();
  await page.locator('#date').fill('2026-03-03');
  await page.locator('#date').press('Tab');
  await expect(panel.locator('.reading')).toContainText('94 %');
  await expect(panel.locator('.analysis')).toHaveCount(0);
  expect(reads).toBe(2);
});
