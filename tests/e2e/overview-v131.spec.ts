import {test,expect} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';
import {batteryComparison,coverageLabel,trend} from '../../frontend/src/overview/personal13';
import {reference} from '../../frontend/src/overview/signalsV1';
import type {Snapshot} from '../../frontend/src/overview/day';
import {shift} from '../../frontend/src/lib/analyticsApi';
import {workSummary,type Review} from '../../frontend/src/overview/work131';

const day='2026-12-13';
test.use({serviceWorkers:'block',reducedMotion:'reduce'});
const work=[{number:1,meters:1000,seconds:260,planned:1000,pace:260,target:260},
            {number:2,meters:500,seconds:145,planned:500,pace:290,target:280}];
const result={ok:true,activityId:'1234',day,sourceStatus:'ready',series:{planState:'ready',work}} as Review;

test('V1.3.1 · match the exact activity, verify targets and weight by distance',()=>{
  expect(workSummary(result,'1234',day)).toMatchObject({count:2,hits:1,targets:2,pace:270});
  expect(workSummary(result,'1235',day)).toBeNull();
  expect(workSummary({...result,sourceStatus:'stale'},'1234',day)).toBeNull();
  expect(workSummary({...result,series:{...result.series!,planState:'mismatch'}},'1234',day)?.targets).toBe(0);
});

test('V1.3.1 · sparse history, repeated clock hour and wake comparison',()=>{
  const data=dashboardPayload(day),s={payload:data} as unknown as Snapshot;
  const rows=Array.from({length:8},(_,i)=>({date:shift(day,-i),samples:[[null,41,20],[800,78,300],[809,72,309]]}));
  Object.assign(data.normalized,{overviewBatteryHistory:rows});
  expect(batteryComparison(s,'13:24').ref?.median).toBe(78);
  expect(batteryComparison(s,'13:40').count).toBe(0);
  expect(batteryComparison(s,'05:00',20).ref?.median).toBe(41);
  expect(batteryComparison(s,'13:26',305).count).toBe(7);
  expect(batteryComparison(s,'00:00').count).toBe(0);
});

test('V1.3.1 · conflicting dates, quartile fallback and stale source',()=>{
  const data=dashboardPayload(day),s={payload:data} as unknown as Snapshot;
  const rows=Array.from({length:7},(_,i)=>({date:shift(day,-1-i),hrv:55}));
  Object.assign(data.normalized,{recoveryTrends:rows,personalRecoveryBaseline:{hrv:{
    date:day,windowStart:shift(day,-28),windowEnd:shift(day,-1),sampleDays:14,median28d:55,typical:[51,59]}}});
  expect(reference(s,'hrv')?.percent).toBe(60);
  rows.push({...rows[0],hrv:49});
  expect(trend(s,'hrv',55).count).toBe(6);
  expect(reference(s,'hrv')).toBeNull();
  rows.splice(0,rows.length);
  expect(reference(s,'hrv')?.percent).toBe(50);
  data.sources!.hrv={ok:true,freshness:'stale'};
  expect(reference(s,'hrv')).toBeNull();
  expect(new Set([6,7,14,21].map(coverageLabel)).size).toBe(4);
});

test('V1.3.1 · sparse graph, elapsed time, filtered totals and effort check',async({page})=>{
  await page.clock.setFixedTime(new Date(day+'T14:00:00+01:00'));
  await mockDashboardApi(page,{expandedOverview:true});
  await page.route('**/api/dashboard?**',r=>{
    const p=dashboardPayload(day);
    const wake=Date.parse(day+'T07:00:00+01:00');
    Object.assign(p.normalized.sleep,{date:day,startAt:wake-25200000,endAt:wake});
    Object.assign(p.normalized.recovery,{bodyBatteryHistory:{date:day,points:[{time:'08:00',timestamp:wake+3600000,level:72}]}});
    const entry={id:'21',time:'07:30',sport:'running',name:'Trčanje',ml:600,pulse:150,indoor:false,seconds:3600,sauna:false};
    const history=Array.from({length:7},(_,i)=>({date:shift(day,-1-i),samples:[[480,67,30],[520,74,60]],
      entries:[{...entry,id:String(100+i),pulse:i<3?158:169,ml:650}]}));
    Object.assign(p.normalized,{overviewBatteryHistory:history,overviewSweat:{date:day,entries:[entry,
      {...entry,id:'23',name:'Vožnja',sport:'virtual_ride',ml:null}],ml:600,covered:1,history}});
    return r.fulfill({json:p});
  });
  await page.setViewportSize({width:320,height:820});
  await page.goto('/');
  await page.locator('[data-health="bb"]').click();
  const detail=page.locator('dialog.v1-history');
  await expect(detail).toContainText('Medijan 67');
  await detail.locator('[data-basis=wake]').click();
  await expect(detail).toContainText('Medijan 74');
  await page.keyboard.press('Escape');
  await page.locator('[data-goal="1"]').click();
  const dlg=page.locator('#day-movement dialog[open]');
  await expect(dlg.locator('section')).toContainText('Medijan 3 aktivnosti');
  await dlg.getByRole('button',{name:'Bicikl',exact:true}).click();
  await expect(dlg.locator('[data-loss-coverage]')).toContainText('0/1');
  await expect(dlg.locator('[data-loss-coverage]')).not.toContainText('0 ml');
});

test('V1.3.1 · actual work and target in the linked plan',async({page})=>{
  await page.clock.setFixedTime(new Date(day+'T14:00:00+01:00'));
  await mockDashboardApi(page,{expandedOverview:true});
  const run={id:'1234',name:'Trčanje',type:'running',date:day+'T07:30:00',isRun:true,distanceMeters:5000,durationSeconds:1800};
  const plan={id:'p',revision:'r',date:day,title:'Intervals',description:'2 reps of 1km',distanceKm:5,
    start:null,link:{state:'confirmed',version:1,activityId:run.id,candidates:[run.id]}};
  await page.route('**/api/analytics/overview-week?**',r=>{
    const start=new URL(r.request().url()).searchParams.get('start')!;
    const days=Array.from({length:7},(_,i)=>({date:shift(start,i),plans:shift(start,i)===day?[plan]:[],
      activities:shift(start,i)===day?[run]:[],activityCoverage:'complete',planCoverage:'complete'}));
    return r.fulfill({json:{ok:true,today:day,start,end:days[6].date,days,totals:{plannedKm:5,actualKm:5,completed:1,planned:1,remainingKm:0,seconds:1800,partial:false}}});
  });
  await page.route('**/api/analytics/run-review?**',r=>r.fulfill({json:result}));
  await page.goto('/');
  const summary=page.locator('[data-work-summary]');
  await summary.locator('button').click({timeout:7500});
  await expect(summary).toContainText('4:30 /km');
  await expect(summary).toContainText('1/2');
});
