import {test, expect} from '@playwright/test';
import {mockDashboardApi, dashboardPayload} from './fixtures';

for(const scenario of [
  {date:'2026-10-25', first:'T02:45:00+02:00', last:' 02:15:00+01:00'},
  {date:'2026-12-13', first:'T07:10:01', last:' 07:10:58'},
  {date:'2026-12-13', first:'', last:' 00:01:00'},
  {date:'2026-12-13', first:'T08:30:00+01:00', last:' 09:00:00'},
])test('Overview last-run action follows the recorded start: '+scenario.date+scenario.first+' vs '+scenario.last,async({page})=>{
  const {date,first,last}=scenario;
  await page.clock.setFixedTime(new Date(date+'T20:00:00Z'));
  await mockDashboardApi(page,{expandedOverview:true});
  await page.route('**/api/dashboard**',r=>{
    const p=dashboardPayload(date);
    const runs=[first,last].map((s,i)=>({id:i?'1910':'710',date:date+s,type:'running',name:i?'Last run':'First run',
      isRun:true,distanceMeters:1000,durationSeconds:360,avgHeartRate:i?153:108}));
    Object.assign(p.normalized,{activity:runs[1],activities:runs,activitiesOnDate:runs});
    p.sources!.activities={ok:true,count:2};
    return r.fulfill({json:p});
  });
  await page.goto('/');
  const link=page.getByRole('link',{name:/Analiziraj zadnje tr/});
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute('href',/activity=1910&/);
});

test('unresolved autumn start stays in its wall-clock position; permutations do not change the resolved last run',async({page})=>{
  const date='2026-10-25';
  await page.clock.setFixedTime(new Date(date+'T20:00:00Z'));
  await mockDashboardApi(page,{expandedOverview:true});
  const all=['T02:45:00+02:00',' 02:15:00+01:00','T02:35:00'].map((start,i)=>({id:String(i+1),name:'Run '+i,
    type:'running',isRun:true,date:date+start,distanceMeters:1000,durationSeconds:360}));
  let order=[0,1,2], unknownLatest=false;
  await page.route('**/api/dashboard**',r=>{
    const p=dashboardPayload(date), a=order.map(i=>unknownLatest&&i===2?{...all[i],date:date+'T02:55:00'}:all[i]);
    // A legacy, unordered payload without the backend's corroborating projection head.
    Object.assign(p.normalized,{activity:null,activities:a,activitiesOnDate:a});
    p.sources!.activities={ok:true,count:a.length};return r.fulfill({json:p});
  });
  const link=page.getByRole('link',{name:/Analiziraj zadnje tr/});
  for(const permutation of [[0,1,2],[1,2,0],[2,1,0]]) {
    order=permutation;
    await page.goto('/');await expect(link).toHaveAttribute('href',/activity=2&/);
  }
  unknownLatest=true;
  await page.goto('/');await expect(link).toHaveAttribute('href',/activity=3&/);
});


for(const [date,id,other] of [['2026-07-12',710,1910],['2026-12-13',1910,710]] as const) {
 test('archive host projected order wins over browser clock, including non-run head '+date,async({page})=>{
  await page.clock.setFixedTime(new Date(date+'T20:00:00Z'));await mockDashboardApi(page,{expandedOverview:true});
  await page.route('**/api/dashboard**',r=>{
   const p=dashboardPayload(date);
   const item=(n:number)=>({id:n,name:'Synthetic '+n,date:date+(n===710?'T08:15:00':n===1910?' 07:00:00Z':'T18:00:00'),type:n===9921?'cycling':'running',isRun:n!==9921,distanceMeters:1000,durationSeconds:360});
   const byHost=[item(9921),item(id),item(other)];
   Object.assign(p.normalized,{activity:byHost[0],activities:byHost,activitiesOnDate:byHost});
   p.sources!.activities={ok:true,count:3};return r.fulfill({json:p});
  });
  await page.goto('/');await expect(page.getByRole('link',{name:/Analiziraj zadnje tr/})).toHaveAttribute('href',new RegExp('activity='+id+'&'));
 });
}
