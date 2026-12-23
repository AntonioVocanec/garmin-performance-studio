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

for (const x of [
 {day:'2026-03-29',now:'01:45:00+01:00',start:'03:15:00+02:00',minutes:30},
 {day:'2026-10-25',now:'02:45:00+02:00',start:'02:15:00+01:00',minutes:30},
 {day:'2026-10-25',now:'01:45:00+02:00',start:'02:15:00+01:00',minutes:90},
 {day:'2026-12-22',now:'01:45:00+01:00',start:'02:15:00+01:00',minutes:30}
])test('Summary and Runna share real before-window semantics: '+x.day+' '+x.now,async({page})=>{
 const errors=await openRun(page,x.day,x.day+'T'+x.now,x.day+'T'+x.start);
 const h=page.locator('[data-card="sazetak"] h1');
 await expect(page.locator('.v1-runna')).toContainText('za '+x.minutes+' min.');
 if(x.minutes<=75)await expect(h).toContainText(x.minutes+' min do treninga');
 else await expect(h).not.toContainText('min do treninga');
 expect(errors).toEqual([]);
});

for(const row of [
 {day:'2026-03-29',now:'04:15:00+02:00',case:'wake'},
 {day:'2026-10-25',now:'03:00:00+01:00',case:'after'},
 {day:'2026-12-22',now:'04:15:00+01:00',case:'wake'},
])test('Summary presenter uses elapsed '+row.case+' window: '+row.day,async({page})=>{
 const d=row.day;await page.clock.setFixedTime(new Date(d+'T'+row.now));
 await mockDashboardApi(page,{expandedOverview:true});
 await page.route('**/api/dashboard?**',r=>{
  const date=new URL(r.request().url()).searchParams.get('date')!;const p=dashboardPayload(date);
  const a=row.case==='after'?[{id:'102',type:'cycling',name:'QA ride',date:d+'T01:40:00+02:00',durationSeconds:7200,distanceMeters:30000}]:[];
  Object.assign(p.normalized,{activity:a[0]??null,activities:a,activitiesOnDate:a});
  Object.assign(p.normalized.runnaSchedule,{referenceDate:d,nextRun:null,upcomingRuns:[]});
  Object.assign(p.sources,{activities:{ok:true,count:a.length},sleep:{ok:true,count:1,freshness:'fresh'}});
  if(row.case==='wake'){const end=Date.parse(d+'T'+(d==='2026-12-22'?'03:45:00+01:00':'01:40:00+01:00'));Object.assign(p.normalized.sleep,{date:d,startAt:end-8*3600000,endAt:end})}
  return r.fulfill({json:p});
 });
 await page.route('**/api/analytics/overview-week?**',r=>{
 const start=new URL(r.request().url()).searchParams.get('start')!;
 const days=Array.from({length:7},(_,i)=>{const date=new Date(Date.parse(start+'T12:00Z')+i*86400000).toISOString().slice(0,10);return{date,plans:[],activities:[],planCoverage:'complete',activityCoverage:date>d?'future':'complete'}});
 return r.fulfill({json:{ok:true,start,end:days[6].date,today:d,days,totals:{plannedKm:0,actualKm:0,remainingKm:0,planned:0,completed:0,seconds:0,partial:false}}});
 });
 await page.goto('/#overview-today');
 const l=page.locator('[data-card="sazetak"] .summary-copy > .v1-kicker');
 await expect(l).toContainText(row.case==='after'?/Nakon treninga/:/Nakon bu.enja/);
});
