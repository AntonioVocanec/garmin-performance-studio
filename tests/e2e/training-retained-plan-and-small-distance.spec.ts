import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
test.use({serviceWorkers:'block',reducedMotion:'reduce'});
for(const width of [390,1366])for(const kind of ['oldplan','distance'])test('retained plan link and measured distances: '+kind+' '+width,async({page})=>{
 test.setTimeout(110000);const end='2026-12-19',old='2025-12-15',now='2026-12-14';
 await page.setViewportSize({width,height:900});await page.clock.setFixedTime(new Date(end+'T11:00:00Z'));await mockDashboardApi(page);
 const day=(start:string,n:number)=>new Date(Date.parse(start)+n*86400000).toISOString().slice(0,10);
 const row=(id:string,date:string,meters:number)=>({id,date,name:'Retained '+id,type:'running',isRun:true,isSauna:false,distanceMeters:meters,durationSeconds:meters*.3,trainingLoad:44});
 const log={ok:true,date:end,activities:[row('5813',end,40),row('5814',day(end,-1),2.5),row('5815',day(end,-2),0),row('5812',now,6000)],olderActivities:[row('5811','2025-12-19',6000)],history:[],coverage:{[end]:true,[day(end,-1)]:true,[day(end,-2)]:true,[now]:true}};
 const week=(start:string,title:string,id:string,date:string)=>({ok:true,start,today:end,totals:{},days:Array.from({length:7},(_,i)=>({date:day(start,i),activities:[],planCoverage:'complete',plans:day(start,i)===date?[{id:'p'+id,title,date,start:date+'T08:30',description:'Fixture',distanceKm:6,link:{state:'matched',activityId:id}}]:[]}))});
 await page.route('**/api/analytics/training-log?*',r=>r.fulfill({json:log}));
 if(kind==='oldplan'){
  const recent=week(now,'R58 recent 6 km','5812',now), older=week(old,'R58 historical 6 km','5811','2025-12-19');
  const oldPlans=older.days.find(d=>d.plans.length)!.plans;
  for(const [id,title,state,activityId] of [['control-a','Withdrawn evidence','revoked','5811'],['control-b','Not retained','matched','999999']]){
    oldPlans.push({...oldPlans[0],id,title,link:{state,activityId}});
  }
  const knownOld=older.days.flatMap((d:any)=>d.plans).find((p:any)=>p.title==='R58 historical 6 km');const knownCurrent=recent.days.flatMap((d:any)=>d.plans).find((p:any)=>p.title==='R58 recent 6 km');
  expect(knownOld?.link.activityId).toBe('5811');expect(knownCurrent?.link.activityId).toBe('5812');expect(log.olderActivities.some((a:any)=>a.id==='5811')).toBe(true);
  await page.route('**/api/analytics/overview-week?*',r=>{const start=new URL(r.request().url()).searchParams.get('start')!;
   const empty=Array.from({length:7},(_,i)=>({date:new Date(Date.parse(start)+i*86400000).toISOString().slice(0,10),activities:[],planCoverage:'complete',plans:[]}));
   return r.fulfill({json:start===old?older:start===now?recent:{ok:true,start,today:end,days:empty,totals:{}}})
  });
  await page.goto('/#performance-plan');const agenda=page.locator('#ps-agenda');const item=(s:string)=>agenda.locator('details').filter({hasText:s});
  const fresh=item('R58 recent');await expect(fresh).toContainText(/povezano|potvr[dđ]eno/i);await expect(fresh.locator('[data-ps-activity]')).toHaveAttribute('data-ps-activity','5812');
  for(let i=1;i<=52;i++){
   const start=new Date(Date.parse(now)-i*7*86400000).toISOString().slice(0,10);const request=page.waitForResponse(r=>r.url().includes('overview-week?start='+start),{timeout:8000});
   await agenda.locator('[data-ps-week="-1"]').click();await request;await expect(agenda.locator('.ps-day')).toHaveCount(7);
  }
  await expect(item('Withdrawn evidence').locator('[data-ps-activity]')).toHaveCount(0);
  await expect(item('Not retained').locator('[data-ps-activity]')).toHaveCount(0);
  await expect(item('Withdrawn evidence')).toContainText(/poni/i);
  await expect(item('Not retained')).toContainText('Bez poveznice');
  const historic=item('R58 historical');await expect(historic).toBeVisible();await historic.locator('summary').press('Enter');
  await expect(historic).toContainText(/povezano|potvr[dđ]eno/i);const link=historic.locator('a[data-ps-activity]');await expect(link).toHaveAttribute('data-ps-activity','5811');await link.click();await expect(page.locator('#activity-details')).toBeVisible();
 }else{
  await page.goto('/#performance-timeline');const tl=page.locator('#performance-timeline');await tl.locator('[data-performance-timeline=distance]').click();
  const values=tl.locator('[data-chart-inspector-for=performance-timeline-chart]');await values.locator('summary').click();
  const rows=values.locator('tbody tr');await expect(rows).toHaveCount(7);
  await expect(rows.nth(6)).toContainText(/0,04 km/);await expect(rows.nth(5)).toContainText(/<\s*0,01 km/);
  await expect(rows.nth(4)).toContainText(/0(?:,0)? km/);await expect(rows.nth(3).locator('td').nth(1)).toHaveText(/^[-\u2013\u2014]$/);
  const picker=tl.locator('#performance-timeline-date-steps');await expect(picker.locator('[data-timeline-value]')).toContainText(/0,04/);
 }
});
