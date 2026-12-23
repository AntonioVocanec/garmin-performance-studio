import {test, expect} from '@playwright/test';
import {mockDashboardApi, dashboardPayload} from './fixtures';
for(const width of [390,1366]) test('conflicting activity dates are not rest or future days '+width,async({page})=>{
  const date='2026-10-28', earlier='2026-10-27';
  await page.setViewportSize({width,height:850});await page.clock.setFixedTime(new Date(date+'T12:00Z'));
  await mockDashboardApi(page);
  await page.route('**/api/dashboard**',r=>{
    const p=dashboardPayload(date);Object.assign(p.sources.activities,{ok:true,partial:true});
    const pattern=p.normalized.training.trainingPatterns;
    for(const day of pattern.dailyRunCalendar) if([date,earlier].includes(day.date))
      Object.assign(day,{count:null,distanceKm:null,conflict:true,sessions:[]});
    Object.assign(pattern.last28Days,{runCount:null,runDays:null,restDays:null,distanceKm:null,longestRunKm:null,longestRunDate:null});
    return r.fulfill({json:p});
  });
  await page.goto('/#training-patterns');
  for(const d of [date,earlier]){
    const cell=page.locator('#training-calendar [data-date="'+d+'"]');await expect(cell).toBeEnabled();
    await expect(cell).toHaveAccessibleName(/nepouzdani zapisi aktivnosti/i);
    await cell.click();await expect(page.locator('#calendar-day-detail .badge')).toHaveText(/nepouzdani zapisi/i);
  }
  await expect(page.locator('#pattern-run-count')).toHaveText('—');
});