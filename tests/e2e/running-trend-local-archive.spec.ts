import {expect, test} from '@playwright/test';
import {dashboardPayload, mockDashboardApi} from './fixtures';

const today = '2026-12-25';
const shift = (date: string, n: number) => new Date(Date.parse(date) + n * 86400000).toISOString().slice(0, 10);

test('Napredak uses verified local archive even while dashboard acquisition is partial', async ({page}) => {
  await page.clock.setFixedTime(new Date(today+'T12:00:00Z'));
  await mockDashboardApi(page);
  await page.route('**/api/dashboard?**', route => {
    const day = new URL(route.request().url()).searchParams.get('date')!;
    const payload = dashboardPayload(day);
    Object.assign(payload.sources.activities, {ok:true, partial:true, freshness:'stale'});
    return route.fulfill({json:payload});
  });
  await page.route('**/api/analytics/training-log?**', route => {
    const day = new URL(route.request().url()).searchParams.get('day')!;
    const coverage = Object.fromEntries(Array.from({length: day===today?365:90}, (_,i)=>[shift(day,-i),true]));
    const activities = Array.from({length:9}, (_,i)=>({id:String(i+1),name:'Testno trčanje',type:'running',isRun:true,date:shift(day,-i),distanceMeters:10000,durationSeconds:3000,trainingLoad:12}));
    activities.push({id:'100',name:'Ranije trčanje',type:'running',isRun:true,date:shift(day,-100),distanceMeters:10000,durationSeconds:3600,trainingLoad:12});
    return route.fulfill({json:{ok:true,date:day,activities,coverage,history:[]}});
  });
  await page.goto('/#training-trends');
  await expect(page.locator('#run-trend-distance')).toHaveText('7,0 km');
  await expect(page.locator('#run-trend-distance')).toBeVisible();
  await expect(page.locator('#run-trend-frequency')).toHaveText('0,7');
  await expect(page.locator('#run-trend-pace')).toHaveText('5:00/km');
  await expect(page.locator('#run-trend-distance-context')).toContainText('365d');
  await expect(page.locator('#run-trend-note')).toContainText('godišnji prosjek');
  await expect(page.locator('#performance-timeline-chart canvas').first()).toBeVisible();
  await page.locator('#date').fill(shift(today,-1));
  await page.locator('#date').dispatchEvent('change');
  await expect(page.locator('#run-trend-note')).toContainText('90/365');
  await expect(page.locator('#run-trend-distance')).toHaveText('7,0 km');
  await expect(page.locator('#run-trend-distance-context')).not.toContainText('365d');
});
