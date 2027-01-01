import {test, expect} from '@playwright/test';
import {overviewTraining} from '../../frontend/src/lib/overviewTraining';
import {mockDashboardApi,dashboardPayload} from './fixtures';
test('Training shows the latest local ratio and returning to Overview does not add a competing card',async({page})=>{
  const day='2026-12-23';
  await page.clock.setFixedTime(new Date(day+'T14:00:00+01:00'));
  await mockDashboardApi(page,{expandedOverview:true});
  await page.route('**/api/dashboard?**', r=>{
    const d=new URL(r.request().url()).searchParams.get('date')!;
    const p=dashboardPayload(d);Object.assign(p.normalized,{overviewScope:'a'.repeat(64)});p.normalized.garminTraining.trainingStatus.loadRatio=.81;
    return r.fulfill({json:p});
  });
  const calls:string[]=[];
  await page.route('**/api/analytics/garmin-load-ratio-history?*',r=>{
    const d=new URL(r.request().url()).searchParams.get('day')!;
    calls.push(r.request().method());
    return r.fulfill({json:{ok:true,date:d,state:'idle',daily:true,canStart:true,observations:[{date:d,ratio:1.22}],chronicObservations:[]}});
  });
  await page.goto('/#load-focus-tool');
  const root=page.locator('#load-focus-tool');
  await root.getByRole('tab',{name:'Training Load'}).click();
  await expect(root.locator('[data-plot="lf-ratio-chart"]')).toHaveAttribute('aria-valuetext',/1,22/);
  await page.locator('#dashboard-tab-overview').click();
  await expect(page.locator('#date')).toHaveValue(day);
  await expect(page.locator('[data-card="opterecenje"], #day-load')).toHaveCount(0);
  expect(calls.every(m=>m==='GET')).toBe(true);
});

test('Overview first: changing days does not read the retired load card',async({page})=>{
  const today='2026-12-23';
  await page.clock.setFixedTime(new Date(today+'T14:00:00+01:00'));
  await mockDashboardApi(page,{expandedOverview:true});
  const reads:string[]=[];
  page.on('request',req=>{
    const url=new URL(req.url());
    if(url.pathname.endsWith('/garmin-load-ratio-history')&&url.searchParams.get('selected_only')==='true')reads.push(url.pathname);
  });
  await page.goto('/#view-overview');
  await page.locator('.v1-date [aria-label="Prethodni dan"]').click();
  await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('data-rendered-date','2026-12-22');
  await expect(page.locator('#day-weather')).toBeVisible();
  expect(reads).toEqual([]);
});

test('A measured zero is preserved and an undated or wrong-day ratio is never assigned to the selected day',()=>{
  const day='2026-12-23';
  const p=dashboardPayload(day);
  for(const [date,value,expected] of [[day,0,0],[day,.72,.72],['',.81,null],['2026-12-22',.81,null]] as const){
    Object.assign(p.normalized.garminTraining.trainingStatus,{date,loadRatio:value});
    expect(overviewTraining(p as unknown as Parameters<typeof overviewTraining>[0],day).status.ratio).toBe(expected);
  }
});
