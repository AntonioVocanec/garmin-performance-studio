import {test, expect} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';

const day='2026-10-25';
const plan=(title:string,start:string,allDay=false)=>({date:day,title,start:day+start,
  allDay,distanceKm:6,description:'Easy run',durationSeconds:1800});
for(const versioned of [true,false]){
  test('Runna repeated hour and unknown time keep the correct schedule order: '+(versioned?'week':'fallback'),async({page})=>{
    const first=plan('First exact','T02:50:00+02:00'),second=plan('Second exact','T02:10:00+01:00');
    const unknown=plan('Unknown offset','T02:30:00'),all=plan('No time','T00:00:00+02:00',true);
    const expected=[all,first,unknown,second];
    await page.clock.setFixedTime(new Date(day+'T11:00:00Z'));await mockDashboardApi(page,{expandedOverview:true});
    await page.route('**/api/dashboard?**',r=>{
      const p=dashboardPayload(day);Object.assign(p.normalized.runnaSchedule,{ok:true,configured:true,
        referenceDate:day,nextRun:second,upcomingRuns:[second,unknown,first,all]});return r.fulfill({json:p});
    });
    await page.route('**/api/analytics/overview-week?**',r=>{
      if(!versioned)return r.fulfill({status:503,json:{ok:false}});
      const start=new URL(r.request().url()).searchParams.get('start')!;
      const plans=expected.map((a,i)=>({...a,id:'id'+i,revision:'r'+i,link:{state:'none',candidates:[],activityId:null,version:0}}));
      const days=Array.from({length:7},(_,i)=>{const date=new Date(Date.parse(start+'T12:00Z')+86400000*i).toISOString().slice(0,10);
        return {date,plans:date===day?plans:[],activities:[],planCoverage:'complete',activityCoverage:'complete'};});
      return r.fulfill({json:{ok:true,start,end:days[6].date,today:day,days,totals:{plannedKm:24,actualKm:0,remainingKm:24,planned:4,completed:0,seconds:0,partial:false}}});
    });
    await page.goto('/');const card=page.locator('.v1-runna');await expect(card.locator('h2')).toHaveText('No time');
    await card.locator('[data-rp=schedule]').click();const options=page.locator('dialog:modal [data-rp-index]');
    await expect(options.locator('b')).toHaveText(expected.map(p=>p.title),{timeout:2000});
    await options.filter({hasText:'Second exact'}).click();await expect(card.locator('h2')).toHaveText('Second exact');
  });
}
