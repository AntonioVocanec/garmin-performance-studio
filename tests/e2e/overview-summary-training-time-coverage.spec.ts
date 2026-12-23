
import {expect, test} from '@playwright/test';import {dashboardPayload,mockDashboardApi} from './fixtures';
test.use({serviceWorkers:'block',reducedMotion:'reduce'});
for(const [missing,partial] of [[true,false],[false,false],[false,true]] as const)test('After-training summary distinguishes recorded duration subtotal from a complete total '+missing+'/'+partial,async({page})=>{
 const day='2026-12-22';await page.clock.setFixedTime(new Date(day+'T16:30:00+01:00'));
 await mockDashboardApi(page,{expandedOverview:true});
 await page.route('**/api/dashboard?**',r=>{
  const date=new URL(r.request().url()).searchParams.get('date')!;const p=dashboardPayload(date);
  const a=[{id:'102',type:'cycling',name:'QA ride',date:day+'T15:45:00',distanceMeters:10000,durationSeconds:1800},
  {id:'101',type:'cycling',name:'QA ride B',date:day+'T13:00:00',distanceMeters:6500,durationSeconds:missing?null:1200}];
  Object.assign(p.normalized,{activity:a[0],activities:a,activitiesOnDate:a,overviewSweat:{date,ml:650,covered:2,entries:a.map(q=>({id:q.id,name:q.name,ml:325,sauna:false,time:q.date.slice(11,16)}))}});
  Object.assign(p.normalized.runnaSchedule,{referenceDate:day,nextRun:null,upcomingRuns:[]});
  Object.assign(p.sources,{activities:{ok:true,count:2,partial}});
  return r.fulfill({json:p});
 });
 await page.route('**/api/analytics/overview-week?**',r=>{
 const start=new URL(r.request().url()).searchParams.get('start')!;
 const days=Array.from({length:7},(_,i)=>{const date=new Date(Date.parse(start+'T12:00Z')+i*86400000).toISOString().slice(0,10);return{date,plans:[],activities:[],planCoverage:'complete',activityCoverage:date>day?'future':'complete'}});
 return r.fulfill({json:{ok:true,start,end:days[6].date,today:day,days,totals:{plannedKm:0,actualKm:0,remainingKm:0,planned:0,completed:0,seconds:0,partial:false}}});
 });
 await page.goto('/#overview-today');
 const summary=page.locator('[data-card="sazetak"] .summary-copy');
 await expect(summary.locator('.v1-kicker')).toContainText('Nakon treninga');await expect(summary.locator('h1')).toContainText('2');
 const line=summary.locator(':scope > p').first();await expect(line).toContainText('650');
 if(missing){await expect(line).toHaveText(new RegExp('(?:najmanje|≥)\\s*'+(missing?30:50)+' min treninga','i'))}
 else {await expect(line).toContainText('50 min treninga');if(partial)await expect(line).toContainText('nepotpuni');await expect(line).not.toContainText(/(?:najmanje|≥)\s*\d+ min treninga/i)}
});
