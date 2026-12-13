import {expect, test} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test('all existing detail links stay in Overview and only exams and results use Laboratory', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.emulateMedia({reducedMotion:'reduce'});
  await mockDashboardApi(page);
  const requests:string[] = [];
  page.on('request',req=>requests.push(new URL(req.url()).pathname));
  const labRead = () => requests.filter(path => path.startsWith('/api/lab-reports'));
  const overview = page.locator('#dashboard-view-overview');
  const lab = page.locator('#dashboard-view-lab');
  for (const [hash, selector] of [
    ['lab-recovery-panel-sleep','#sleep-night'],
    ['body-battery-day','#body-battery-latest'],
    ['lab-recovery-panel-stress','#stress-trend-chart'],
    ['lab-recovery-panel-baseline','#health-history-panel > summary'],
    ['daily-check-in','#journal-form'],
    ['skin-temperature','#skin-temperature-current'],
    ['data-sources','#sources .source'],
    ['running-zones','#running-zones-data'],
    ['garmin-measurements','#weight-latest'],
    ['correlation-lab','#correlation-x'],
    ['lab-deep-dive','#monthly-review-grid'],
  ]) {
    await page.goto('/#'+hash);
    await expect(overview).toBeVisible();
    await expect(overview.locator(selector).first()).toBeVisible();
    await expect(page.locator('.quick-nav-links a[href="#overview-details"]')).toHaveAttribute('aria-current','location');
    await expect(lab).toBeHidden();
    expect(await page.locator('#app-content').evaluate(el=>el.scrollWidth-el.clientWidth)).toBe(0);
    if (hash === 'lab-recovery-panel-baseline') {
      await expect(overview.locator('#health-history-panel')).toHaveJSProperty('open',false);
      expect(requests.filter(path=>path.startsWith('/api/analytics/health'))).toEqual([]);
    }
    expect(labRead()).toEqual([]);
  }
  await page.locator('#dashboard-tab-lab').click();
  await expect(lab.locator(':scope > [data-nav-group]')).toHaveCount(2);
  await expect(lab.locator('#blood-labs')).toBeVisible();
  await expect(lab.locator('#ecg-exams')).toBeVisible();
  await expect(lab.locator('#journal-form,#sleep-recovery,#data-sources,#garmin-measurements,#skin-temperature,#correlation-lab')).toHaveCount(0);
  await expect.poll(labRead).toEqual(['/api/lab-reports']);
});

test('closed detail tools defer their reads and only load the currently selected date when reopened', async ({page}) => {
  await mockDashboardApi(page);
  const dates: string[]=[];
  page.on('request',req=>{
    const url=new URL(req.url());
    if(url.pathname==='/api/journal')dates.push(url.searchParams.get('date')!);
  });
  // The classic layout has no visible diary state and can defer this read in full.
  await page.goto('/?pregled=klasicni#overview-details');
  const current=await page.locator('#date').inputValue();
  await expect(page.locator('#overview-details')).toHaveJSProperty('open',true);
  expect(dates).toEqual([]);
  await page.locator('#journal-sources-disclosure > summary').click();
  await expect(page.locator('#daily-check-in')).toHaveAttribute('data-date',current);
  await page.locator('#overview-details > summary').click();
  const previous=new Date(Date.parse(current+'T12:00Z')-86400000).toISOString().slice(0,10);
  await page.locator('#date').fill(previous);
  await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('data-rendered-date',previous);
  await expect(page.locator('#overview-details')).toHaveJSProperty('open',false);
  expect(dates).toEqual([current]);
  await page.locator('#overview-details > summary').click();
  await expect(page.locator('#daily-check-in')).toHaveAttribute('data-date',previous);
  await expect(page.locator('#journal-form')).toBeVisible();
  expect(dates).toEqual([current,previous]);
  // Two date changes while closed can return to a cached dashboard.
  await page.locator('#journal-sources-disclosure > summary').click();
  for (const date of [current,previous]) {
    await page.locator('#date').fill(date);
    await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('data-rendered-date',date);
  }
  await page.locator('#journal-sources-disclosure > summary').click();
  await expect(page.locator('#journal-form')).toBeVisible();
  await expect(page.locator('#daily-check-in')).toHaveAttribute('data-date',previous);
  // The cached form can already be visible before the disclosure's toggle event.
  await expect.poll(()=>dates.slice()).toEqual([current,previous,previous]);
});

test('V1 summary and details share one journal read for the selected date', async ({page}) => {
  await mockDashboardApi(page);
  const dates:string[]=[];
  page.on('request',req=>{
    const url=new URL(req.url());
    if(url.pathname==='/api/journal')dates.push(url.searchParams.get('date')!);
  });
  await page.goto('/');
  const current=await page.locator('#date').inputValue();
  await expect(page.locator('#v1-write')).toBeVisible();
  await expect(page.locator('#overview-details')).toHaveJSProperty('open',false);
  await expect(page.locator('#daily-check-in')).toHaveAttribute('data-date',current);
  await page.locator('.quick-nav-links a[href="#overview-details"]').click();
  await page.locator('#journal-sources-disclosure > summary').click();
  await expect(page.locator('#journal-form')).toBeVisible();
  expect(dates).toEqual([current]);
  await page.locator('#overview-details > summary').click();
  const previous=new Date(Date.parse(current+'T12:00Z')-86400000).toISOString().slice(0,10);
  await page.locator('#date').fill(previous);
  await expect(page.locator('#daily-check-in')).toHaveAttribute('data-date',previous);
  await page.locator('#overview-details > summary').click();
  await expect(page.locator('#journal-form')).toBeVisible();
  expect(dates).toEqual([current,previous]);
});

test('open detail tools never display a future snapshot as a measurement', async ({page}) => {
  await mockDashboardApi(page);
  await page.goto('/#body-battery-day');
  const date=page.locator('#date'), original=await date.inputValue();
  await expect(page.locator('#body-battery-latest')).toBeVisible();
  await date.fill('2099-12-31');
  await expect(page.locator('#lab-recovery-panel-recovery .overview-future-note')).toBeVisible();
  await expect(page.locator('#body-battery-latest')).toBeHidden();
  await page.locator('#lab-recovery-tab-sleep').click();
  await expect(page.locator('#sleep-night')).toBeHidden();
  await date.fill(original);
  await expect(page.locator('#sleep-night')).toBeVisible();
  await expect(page.locator('#lab-recovery-panel-sleep .overview-future-note')).toBeHidden();
});

for (const mode of ['dan','tijek','trening']) {
  test('the '+mode+' concept opens its details without visiting Laboratory', async ({page}) => {
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.setViewportSize({width:320,height:760});
    await mockDashboardApi(page);
    const labReads: string[]=[];
    page.on('request',req=>{
      if (new URL(req.url()).pathname.startsWith('/api/lab-reports')) labReads.push(req.url());
    });
    await page.goto('/?pregled='+mode);
    const concept=page.locator('#day-studio');
    const today=page.locator('.navigation-dock a[href="#overview-today"]');
    const overview=page.locator('#dashboard-view-overview');
    await expect(overview).toHaveAttribute('data-concept',mode);
    for (const [hash, selector] of [
      ['lab-recovery-panel-sleep','#sleep-night'],
      ['body-battery-day','#body-battery-latest'],
      ['lab-recovery-panel-baseline','#baseline-hrv'],
      ['daily-check-in','#journal-form'],
      ['skin-temperature','#skin-temperature-current'],
      ['data-sources','#sources .source'],
    ]) {
      if (hash === 'skin-temperature') await concept.getByRole('button',{name:'Oporavak', exact:true}).click();
      await concept.locator('a[href="#'+hash+'"]:visible').first().click();
      await expect(overview.locator(selector).first()).toBeVisible();
      await expect(page.locator('#dashboard-tab-overview')).toHaveAttribute('aria-selected','true');
      await expect(page.locator('#dashboard-tab-lab')).toHaveAttribute('aria-selected','false');
      await today.click();
      await expect(concept.locator('.ov-controls .ov-switch')).toBeInViewport();
    }
    expect(labReads).toEqual([]);
  });
}
