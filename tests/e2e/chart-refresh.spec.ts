import { expect,test } from '@playwright/test';
import {dashboardPayload,mockDashboardApi} from './fixtures';

test('date changes leave hidden charts untouched and publish the latest context when opened', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  const day='2026-11-01';
  await page.clock.setFixedTime(new Date(day+'T11:00:00Z'));
  await mockDashboardApi(page);
  const reads:string[]=[];
  await page.route('**/api/analytics/training-log?*',route=>{
    const date=new URL(route.request().url()).searchParams.get('day')!;
    reads.push(date);
    const coverage=Object.fromEntries(Array.from({length:365},(_,i)=>[new Date(Date.parse(date)-i*86400000).toISOString().slice(0,10),true]));
    const activities=[{id:'4001',date,name:'Testni zapis',isRun:true,distanceMeters:5000,durationSeconds:1600,trainingLoad:12}];
    return route.fulfill({json:{ok:true,date,coverage,activities,history:[]}});
  });
  await page.route('**/api/dashboard?**',async route=>{
    const date=new URL(route.request().url()).searchParams.get('date')!;
    const response=dashboardPayload(date);
    Object.assign(response.normalized,{
      weeklyContext:{...response.normalized.weeklyContext,
        lifeEvents:[{id:'date-specific',date:'2026-10-30',category:'sauna',note:'Zapis '+date}]},
    });
    await route.fulfill({json:response});
  });
  // The retired sleep panel is no longer reachable. Use an active ECharts
  // tool with the same dated life-event annotations and accessible inspector.
  await page.goto('/#performance-timeline');
  const chart=page.locator('#performance-timeline-chart');
  await chart.scrollIntoViewIfNeeded();
  await expect(chart.locator('canvas').first()).toBeVisible();
  const original=await chart.getAttribute('_echarts_instance_');
  expect(original).toBeTruthy();
  await page.locator('#dashboard-tab-overview').click();
  await expect(chart).toHaveAttribute('_echarts_instance_', original!);
  for(const date of ['2026-10-31','2026-10-30']){
    await page.locator('#date').fill(date);
    await page.locator('#date').dispatchEvent('change');
    await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('data-rendered-date',date);
    await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    await expect(chart).toHaveAttribute('_echarts_instance_', original!);
    expect(reads).toEqual([day]);
  }
  await page.locator('#dashboard-tab-performance').click();
  await expect(chart.locator('canvas')).toBeVisible();
  await expect.poll(()=>reads).toEqual([day,'2026-10-30']);
  await chart.scrollIntoViewIfNeeded();
  const inspector=page.locator('[data-chart-inspector-for="performance-timeline-chart"]');
  await inspector.locator('summary').click();
  await expect(inspector.locator('tbody')).toContainText('Zapis 2026-10-30');
  await expect(inspector.locator('tbody')).not.toContainText('Zapis 2026-10-31');
});

test('confirmed activity load cards stay visible even when the dashboard source is partial',async({page})=>{
 const date='2026-12-25',shift=(n:number)=>new Date(Date.parse(date)-n*86400000).toISOString().slice(0,10);
 await page.clock.setFixedTime(new Date(date+'T11:00:00+01:00'));
 await mockDashboardApi(page);
 await page.route('**/api/dashboard?**', r=>{
  const d=dashboardPayload(date);Object.assign(d.sources.activities,{ok:true,partial:true});
  Object.assign(d.normalized.training,{allActivityLoad7d:9999,otherSportLoad7d:9999,allActivityLoadPrevious21dWeeklyAverage:9999});
  return r.fulfill({json:d});
 });
 await page.route('**/api/analytics/training-log?*',r=>{
  const coverage=Object.fromEntries(Array.from({length:365},(_,i)=>[shift(i),true]));
  const activities=[{id:'100',date,name:'Run',isRun:true,distanceMeters:5000,durationSeconds:1500,trainingLoad:100},{id:'101',date:shift(1),name:'Bike',isRun:false,distanceMeters:10000,durationSeconds:2000,trainingLoad:25},{id:'102',date:shift(7),name:'Run',isRun:true,distanceMeters:10000,durationSeconds:3000,trainingLoad:90}];
  return r.fulfill({json:{ok:true,date,coverage,activities,history:[]}});
 });
 await page.goto('/#performance-timeline');await expect(page.locator('#performance-timeline-context')).toContainText('7/7');
 await expect(page.locator('#all-load-7')).toHaveText('125');await expect(page.locator('#other-load-7')).toHaveText('25');await expect(page.locator('#all-load-base')).toHaveText('30');
 await page.locator('#all-load-7').evaluate(el=>el.textContent='—');await expect(page.locator('#all-load-7')).toHaveText('125');
});
