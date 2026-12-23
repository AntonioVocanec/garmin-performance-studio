import {test, expect, type Page} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';

test.use({serviceWorkers:'block',reducedMotion:'reduce'});
const samples=[
 {day:'2026-03-29',offset:'+01:00',mid:'03:30',end:'04:30',hour:'04:00'},
 {day:'2026-10-25',offset:'+02:00',mid:'02:30',end:'02:30',hour:''},
 {day:'2026-12-22',offset:'+01:00',mid:'02:30',end:'03:30',hour:'03:00'},
];
function forecast(day:string){
 const hours=Array.from({length:24},(_,i)=>({time:day+'T'+String(i).padStart(2,'0')+':00',temp:i,wind:4,rain:0})).filter(h=>!(day==='2026-03-29'&&h.time.endsWith('02:00')));
 if(day==='2026-10-25')hours.splice(3,0,{...hours[2],temp:9});
 const days=Array.from({length:8},(_,i)=>({date:new Date(Date.parse(day+'T12:00Z')+i*86400000).toISOString().slice(0,10),low:-1,high:16,code:1,hours:i?[]:hours}));
 return {days,updatedAt:day+'T00:01:00Z',stale:false};
}
async function openRun(page:Page,day:string,now:string,start:string){
 await page.clock.setFixedTime(new Date(now));
 await mockDashboardApi(page,{expandedOverview:true});
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 const plan={id:'p-'+day,revision:'r1',date:day,title:'QA dvosatno trcanje',description:'Dvosatno lagano trcanje',start:start,allDay:false,distanceKm:16,distanceStatus:'known',durationSeconds:7200,durationRangeSeconds:[7200,7200],intervalDistanceKm:null,runnaUrl:null,lastSeen:day,previousKm:null,archived:false,changed:false,link:{state:'none',version:0,candidates:[],activityId:null}};
 await page.route('**/api/dashboard?**',r=>{
   const d=new URL(r.request().url()).searchParams.get('date')!;const p=dashboardPayload(d);
   Object.assign(p.normalized,{activity:null,activities:[],activitiesOnDate:[]});Object.assign(p.normalized.runnaSchedule,{referenceDate:day,nextRun:plan,upcomingRuns:[plan]});
   return r.fulfill({json:p});
 });
 await page.route('**/api/analytics/overview-week?**',r=>{
  const start=new URL(r.request().url()).searchParams.get('start')!;
  const days=Array.from({length:7},(_,i)=>{const date=new Date(Date.parse(start+'T12:00Z')+i*86400000).toISOString().slice(0,10);return{date,plans:date===day?[plan]:[],activities:[],planCoverage:'complete',activityCoverage:date>day?'future':'complete'}});
  return r.fulfill({json:{ok:true,start,end:days[6].date,today:day,days,totals:{plannedKm:16,actualKm:0,remainingKm:16,planned:1,completed:0,seconds:0,partial:false}}});
 });
 await page.route('**/api/weather/forecast',r=>r.fulfill({json:forecast(day)}));
 await page.goto('/#overview-today');
 await expect(page.locator('.v1-runna h2')).toHaveText(plan.title);return errors;
}
for(const {day,offset,mid,end,hour} of samples)test('Runna: two elapsed hours crossing the Zagreb clock change: '+day,async({page})=>{
 const errors=await openRun(page,day,day+'T00:05:00'+offset,day+'T01:30:00'+offset);
 const panel=page.locator('.v1-runna');
 await panel.locator('[data-rp="weather"]').click();
 const f=page.locator('[data-rp-forecast] .line');await expect(f).toHaveCount(3);
 await expect(f.nth(0).locator('b')).toContainText('01:30');
 await expect(f.nth(1).locator('b')).toContainText(mid); await expect(f.nth(2).locator('b')).toContainText(end);
 if(day==='2026-10-25'){await expect(f.nth(1).locator('b')).toContainText('+02:00');await expect(f.nth(2).locator('b')).toContainText('+01:00')}
 if(hour)await expect(f.nth(2)).toContainText('Prognoza u '+hour);
 else {await expect(f.nth(2)).toContainText('Prognoza za ovaj sat nije dostupna');}
 expect(errors).toEqual([]);

});

for(const row of [
 {day:'2026-03-29',now:'01:45:00+01:00',start:'03:15:00+02:00',minutes:30},
 {day:'2026-10-25',now:'01:45:00+02:00',start:'02:15:00+01:00',minutes:90},
 {day:'2026-12-22',now:'01:45:00+01:00',start:'02:15:00+01:00',minutes:30}
])test('Runna: countdown represents elapsed minutes including the saved offset: '+row.day,async({page})=>{
 const {day,now,start,minutes}=row;const errors=await openRun(page,day,day+'T'+now,day+'T'+start);
 await expect(page.locator('.v1-runna')).toContainText('za '+minutes+' min.');
 expect(errors).toEqual([]);
});
