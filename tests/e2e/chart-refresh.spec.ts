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
