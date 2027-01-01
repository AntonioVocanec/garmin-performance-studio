import {expect, test} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

// Historical aliases deliberately resolve to active V1 sections. No obsolete layout is enabled.
test('all existing detail links stay in Overview and only reports use Laboratory', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({reducedMotion:'reduce'});
  await mockDashboardApi(page);
  const requests:string[]=[];
  page.on('request',req=>requests.push(new URL(req.url()).pathname));
  const labRead=()=>requests.filter(path=>path.startsWith('/api/lab-reports'));
  const overview=page.locator('#dashboard-view-overview'), lab=page.locator('#dashboard-view-lab');
  for(const [hash,section] of [
    ['day-measurements','day-movement'],['body-battery-day','day-flow'],
    ['lab-recovery-panel-stress','day-movement'],['lab-recovery-panel-baseline','day-movement'],
    ['daily-check-in','overview-today'],['skin-temperature','day-movement'],
    ['data-sources','overview-today'],['running-zones','day-movement'],
    ['garmin-measurements','day-movement'],['correlation-lab','overview-today'],['lab-deep-dive','overview-today']
  ]){
    await page.goto('/#'+hash);
    await expect(overview).toBeVisible();
    await expect(overview.locator('#'+section)).toBeInViewport();
    await expect(page.locator('#dashboard-tab-overview')).toHaveAttribute('aria-selected','true');
    await expect(lab).toBeHidden();
    expect(await page.locator('#app-content').evaluate(el=>el.scrollWidth-el.clientWidth)).toBe(0);
    expect(requests.filter(path=>path==='/api/analytics/health')).toEqual([]);
    expect(labRead()).toEqual([]);
  }
  await page.goto('/#lab-recovery-panel-sleep');
  await expect(page.locator('#sleep-analysis')).toBeInViewport();
  await expect(page.locator('#dashboard-tab-performance')).toHaveAttribute('aria-selected','true');
  await page.locator('#dashboard-tab-lab').click();
  await expect(lab.locator(':scope > [data-nav-group]')).toHaveCount(1);
  await expect(lab.locator('#blood-labs')).toBeVisible();
  await expect(lab.locator('#ecg-exams,#journal-form,#sleep-recovery,#data-sources,#garmin-measurements,#skin-temperature,#correlation-lab')).toHaveCount(0);
  await expect.poll(labRead).toEqual(['/api/lab-reports']);
});

test('V1 history never reads closed graphs and only reads the selected day on reopen', async ({page}) => {
  await mockDashboardApi(page);
  const dates:string[]=[];
  await page.route('**/api/analytics/health?**',route=>{
    const params=new URL(route.request().url()).searchParams;
    const start=params.get('start')!,end=params.get('end')!;
    dates.push(end);
    return route.fulfill({json:{ok:true,start,end,rows:[{date:end,sleepSeconds:23400}],coverage:{sleepSeconds:{missingDates:[]}}}});
  });
  await page.goto('/?pregled=klasicni#overview-details');
  const summary=page.locator('[data-health=sleep]'), date=page.locator('#date');
  const dialog=page.locator('dialog.v1-history');
  await expect(summary).toBeVisible();
  const current=await date.inputValue();
  const previous=new Date(Date.parse(current)-86400000).toISOString().slice(0,10);
  async function history(day:string){
    await summary.click();
    await dialog.locator('[data-hx-span="7"]').click();
    await expect(dialog.getByRole('slider',{name:'Dan mjerenja'})).toBeVisible();
    expect(dates.at(-1)).toBe(day);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  }
  expect(dates).toEqual([]);
  await history(current);
  for(const d of [previous,current,previous]){
    await page.locator('.v1-date').getByRole('button',{name:d===current?'Sljedeći dan':'Prethodni dan'}).click();
    await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('data-rendered-date',d);
    await expect(dialog).toBeHidden();
    expect(dates).toEqual([current]);
  }
  await history(previous);
  expect(dates).toEqual([current,previous]);
});

test('V1 summary reads the selected journal once and the editor checks its current revision on demand',async({page})=>{
  await mockDashboardApi(page);
  const dates:string[]=[];
  await page.route('**/api/journal?**',route=>{
    const date=new URL(route.request().url()).searchParams.get('date')!;
    dates.push(date);
    return route.fulfill({json:{ok:true,date,entry:{date,mood:3,notes:'QA '+date,updatedAt:date+'T10:00:00Z'},history:[],events:[],eventHistory:[]}});
  });
  await page.goto('/');
  const button=page.locator('#v1-write');
  await expect(button).toBeVisible();
  const current=await page.locator('#date').inputValue();
  const previous=new Date(Date.parse(current)-86400000).toISOString().slice(0,10);
  for(const day of [current,previous]){
    if(day!==current)await page.locator('.v1-date [aria-label="Prethodni dan"]').click();
    await expect.poll(()=>dates.filter(d=>d===day).length).toBe(1);
    await button.click();
    await expect(page.locator('#v1-note')).toHaveValue('QA '+day);
    await page.keyboard.press('Escape');
  }
  expect(dates).toEqual([current,current,previous,previous]);
});

test('open detail tools never display a future snapshot as a measurement', async ({page})=>{
  await mockDashboardApi(page,{expandedOverview:true});
  await page.goto('/#body-battery-day');
  const date=page.locator('#date'), original=await date.inputValue();
  const sleep=page.locator('[data-health=sleep]');
  await expect(sleep).toContainText('6 h 30 min');
  await expect(page.locator('#day-flow')).toBeVisible();
  await date.fill('2099-12-31');
  await expect(page.locator('#day-summary')).toContainText('Pogled unaprijed');
  await expect(page.locator('#day-flow')).toContainText('Raspored dana');
  await expect(page.locator('#day-flow [data-activity]')).toHaveCount(0);
  await expect(page.locator('#day-movement')).toBeHidden();
  await expect(sleep).toBeHidden();
  await date.fill(original);
  await expect(sleep).toContainText('6 h 30 min');
  await expect(page.locator('#day-flow')).toBeVisible();
});

for (const mode of ['dan','tijek','trening']) {
  test('legacy '+mode+' opens V1 details without visiting Laboratory', async ({page})=>{
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.setViewportSize({width:320,height:760});
    await mockDashboardApi(page);
    const labReads:string[]=[];
    page.on('request',req=>{if(new URL(req.url()).pathname.startsWith('/api/lab-reports'))labReads.push(req.url())});
    await page.goto('/?pregled='+mode);
    const overview=page.locator('#dashboard-view-overview');
    await expect(overview.locator('#day-summary')).toBeVisible();
    await expect(overview).not.toHaveAttribute('data-concept',mode);
    for(const key of ['sleep','bb','hrv']){
      const trigger=overview.locator('[data-health='+key+']');
      await trigger.click();
      const dialog=page.locator('dialog.v1-history');
      await expect(dialog.locator('[data-hx-key='+key+']')).toHaveAttribute('aria-pressed','true');
      await page.keyboard.press('Escape');
      await expect(trigger).toBeFocused();
    }
    await overview.locator('#v1-write').click();
    await expect(page.locator('#v1-note')).toBeVisible();
    await page.keyboard.press('Escape');
    await overview.locator('#v13-about').click();
    await expect(page.locator('[data-archive-status]')).toBeVisible();
    await expect(page.locator('#dashboard-tab-overview')).toHaveAttribute('aria-selected','true');
    await expect(page.locator('#dashboard-tab-lab')).toHaveAttribute('aria-selected','false');
    expect(labReads).toEqual([]);
  });
}
