import {test, expect} from '@playwright/test';
import {mockDashboardApi, dashboardPayload} from './fixtures';

for (const width of [390, 1366]) test('calendar preserves a measured zero next to an unknown distance at '+width, async ({page})=>{
  const date='2026-10-28';
  await page.setViewportSize({width,height:850});
  await page.clock.setFixedTime(new Date(date+'T12:00Z'));
  await page.route('**/api/**',r=>r.fulfill({status:404,json:{ok:false}}));
  await mockDashboardApi(page);
  await page.route('**/api/dashboard**',r=>{
    const p=dashboardPayload(date);
    const patterns=p.normalized.training.trainingPatterns;
    const day=patterns.dailyRunCalendar.find(v=>v.date===date)!;
    Object.assign(day,{count:2,distanceKm:null,sessions:[
      {id:'zero',name:'A',date,type:'running',isRun:true,distanceMeters:0},
      {id:'missing',name:'B',date,type:'running',isRun:true,distanceMeters:null},
    ]});
    Object.assign(patterns.last28Days,{distanceKm:null,longestRunKm:null,longestRunDate:null});
    return r.fulfill({json:p});
  });
  await page.goto('/#training-patterns');
  await page.locator('#training-calendar [data-date="'+date+'"]').click();
  const detail=page.locator('#calendar-day-detail');
  await expect(detail.locator('[data-calendar-activity-id="zero"] small')).toHaveText(/^0(?:,0{1,2})? km$/);
  await expect(detail.locator('[data-calendar-activity-id="missing"]')).toContainText(/udaljenost nije zabilje/);
  await expect(page.locator('#pattern-distance-28')).toHaveText(/^[—–-]$/);
});