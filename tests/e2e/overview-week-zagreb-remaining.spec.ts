import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
import {shift} from '../../frontend/src/lib/analyticsApi';
for(const [day,now,startAt,expected] of [
 ['2026-10-25','02:45:00+02:00','02:15:00+01:00','8 km'],
 ['2026-10-25','02:15:00+01:00','02:45:00+02:00','0 km'],
 ['2026-10-25','02:15:00+02:00','02:45:00','\u2014'],
 ['2026-12-22','13:00:00+01:00','13:30:00+01:00','8 km'],
 ['2026-12-22','13:30:00+01:00','13:30:00+01:00','8 km'],
 ['2026-12-22','13:31:00+01:00','13:30:00+01:00','0 km'],
 ['2026-12-22','13:31:00+01:00','','8 km']])
test('weekly remaining appointments respect absolute planned instants: '+day+'/'+now+'/'+startAt,async({page})=>{
 await page.clock.setFixedTime(new Date(day+'T'+now));await mockDashboardApi(page,{expandedOverview:true});
 await page.route('**/api/analytics/overview-week?**',r=>{const start=new URL(r.request().url()).searchParams.get('start')!;
 const plan={id:'p',revision:'r',date:day,title:'QA eight km',description:'Easy Run',distanceKm:8,start:startAt?day+'T'+startAt:null,allDay:!startAt,link:{state:'none',version:1,activityId:null,candidates:[]}};
 const days=Array.from({length:7},(_,i)=>{const d=shift(start,i);return{date:d,plans:d===day?[plan]:[],activities:[],planCoverage:'complete',activityCoverage:d>day?'future':'complete'}});return r.fulfill({json:{ok:true,start,end:days[6].date,today:day,days,totals:{plannedKm:8,actualKm:0,remainingKm:8,planned:1,completed:0,seconds:0,partial:false}}})});
 await page.goto('/');const totals=page.locator('[data-v13-totals]');await expect(totals).toBeVisible();await expect(totals).toContainText('Preostali termini');await expect(totals).toContainText('Preostali termini · '+expected);
});
