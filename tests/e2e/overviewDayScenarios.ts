import {test, expect} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';
import {overviewDistance,overviewWindow,instructionLines} from '../../frontend/src/lib/overviewRunna';

const run = {
  title:'🏃 20km Block Long Run • 20km', date:'2026-03-29', allDay:true,
  description:'Long Run • 20km • 1h40m - 2h0m  5km at a conversational pace 10km at 4:50/km 5km at a conversational pace  📲 View in the Runna app:',
  distanceKm:null, distanceStatus:'ambiguous', durationRangeSeconds:[6000,7200],
  runnaUrl:'https://club.runna.com/workout'
};
export function overviewDayScenarios(){
test('Runna confirms totals independently from interval sizes and bounds coverage',()=>{
 expect(overviewDistance(run)).toBe(20);
 expect(overviewDistance({...run,title:'Repeats • 2km'})).toBeNull();
 expect(overviewDistance({...run,description:'5km at 4:50/km 10km easy'})).toBeNull();
 expect(overviewDistance({...run,distanceKm:21})).toBe(21);
 expect(instructionLines(run,true)).toEqual(['5km at a conversational pace','10km at 4:50/km','5km at a conversational pace']);
 expect(instructionLines({...run,description:'6 x 400m at 4:10/km, 60s rest'},false)).toEqual(['6 x 400m at 4:10/km, 60s rest']);
 const partial={distanceCoverage:0,runCount:2,knownDistanceKm:null};
 expect(overviewWindow(partial,[run],'2026-03-22','2026-03-28')).toEqual(partial);
 expect(overviewWindow(partial,[run],'2026-03-29','2026-04-04')).toEqual({runCount:2,knownDistanceKm:20,distanceCoverage:1});
});

test('open training and segmented instructions fit narrow and wide layouts',async({page},info)=>{
 await page.clock.setFixedTime(new Date(run.date+'T12:00:00Z'));
 await mockDashboardApi(page,{expandedOverview:true});
 await page.route('**/api/dashboard?**',route=>{
   const payload=dashboardPayload(run.date);
   Object.assign(payload.normalized.runnaSchedule,{referenceDate:run.date,nextRun:run,upcomingRuns:[run]});
   Object.assign(payload.normalized.sleep,{totalSeconds:24240});
   Object.assign(payload.normalized.recovery,{hrvLastNight:60});
   for(const [key,current,median28d] of [['hrv',60,85],['sleep',24240,25500]] as const)
     Object.assign(payload.normalized.personalRecoveryBaseline[key],{date:run.date,current,median28d,
       windowStart:'2026-03-01',windowEnd:'2026-03-28',typical:[median28d*.96,median28d*1.04]});
   return route.fulfill({json:payload});
 });
 await page.route('**/api/analytics/overview-week?**',r=>r.fulfill({status:503,json:{ok:false}}));
 await page.goto('/#training-plan');
 const box=page.locator('#day-summary'), next=page.locator('#day-runna .v1-runna');
 await expect(box.locator('[data-health=hrv]')).toContainText('60');
 await box.locator('[data-health=hrv]').click();
 const history=page.locator('dialog.v1-history');
 await expect(history.locator('.hx-ref')).toContainText('85 ms');
 await expect(history.locator('.hx-top')).toContainText('25 ms od medijana');
 await history.locator('[data-hx-key=sleep]').click();
 await expect(history.locator('.hx-top')).toContainText('6 h 44 min');
 await expect(history.locator('.hx-top')).toContainText('21 min kraće');
 await page.keyboard.press('Escape');
 const steps=next.getByRole('list',{name:'Upute Runna'}).getByRole('listitem');
 await expect(steps).toHaveCount(3);
 await expect(steps.nth(1)).toContainText('10km at 4:50/km');
 await expect(next).toContainText('20 km');
 await expect(next).not.toContainText(/Tempo upute|nije sigurna|View in the Runna|prema Runna planu/);
 await next.locator('[data-rp=details]').click();
 await expect(page.locator('dialog[open] a[href^="https://club.runna.com"]')).toHaveAttribute('href',run.runnaUrl);
 await page.keyboard.press('Escape');
 for(const [width,height] of [[320,740],[360,800],[390,844],[430,932],[768,1024],[1366,768],[1920,1080]]){
   await page.setViewportSize({width,height});
   for(const part of [box,next,page.locator('#app-content')]){
     await expect(part).toBeVisible();
     expect(await part.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1);
   }
   if([390,1366].includes(width) && info.project.name==='chromium')
     await next.screenshot({path:info.outputPath('Runna'+width+'.png')});
 }
});

test('previous-day recovery and watch ratings are scoped to the selected day and activity',async({page})=>{
 await page.clock.setFixedTime(new Date('2026-12-11T12:00:00Z'));
 await page.setViewportSize({width:390,height:844});
 await mockDashboardApi(page,{expandedOverview:true});
 const prior='2026-12-10', reads:string[]=[];
 await page.route('**/api/analytics/overview-week?**',route=>{
   const start=new URL(route.request().url()).searchParams.get('start')!;
   const days=Array.from({length:7},(_,i)=>({date:new Date(Date.parse(start)+i*86400000).toISOString().slice(0,10),activities:[],plans:[],activityCoverage:'complete',planCoverage:'complete'}));
   return route.fulfill({json:{ok:true,start,end:days[6].date,days,today:'2026-12-11',totals:{partial:false}}});
 });
 await page.route('**/api/analytics/health?**',route=>{
   const query=new URL(route.request().url()).searchParams;
   const start=query.get('start'),end=query.get('end');
   reads.push(end!);
   return route.fulfill({json:{ok:true,start,end,rows:[{date:end,hrv:72,restingHeartRate:46,sleepSeconds:25200,bodyBattery:55}],coverage:{}}});
 });
 await page.route(/\/api\/activities\/1002(?:\?|$)/,route=>{
   reads.push('1002');
   return route.fulfill({json:{ok:true,activity:{id:'1002',date:prior+'T10:00:00',type:'indoor_cycling',name:'Indoor Cycling'},
     detail:{garminSelfEvaluation:{watchRpe:0,watchFeel:75}},localRpe:{rpe:9,note:'QA'}}});
 });
 await page.goto('/#health-overview');
 const summary=page.locator('#day-summary');
 await expect(summary).toBeVisible();
 await expect(summary).not.toContainText(/9\/10|IQR|Dnevni umor/);
 expect(reads).toEqual([]);
 await page.locator('[data-wk-day][data-date="'+prior+'"]').click();
 const sheet=page.locator('dialog[open]');
 await expect(sheet).toContainText('72 ms');
 await expect(sheet).toContainText('7 h');
 expect(reads).toEqual([prior]);
 await sheet.locator('[data-wk-open]').click();
 await expect(page.locator('#date')).toHaveValue(prior);
 await page.locator('#day-flow [data-activity="1002"][href="#activity-details"]').click();
 await expect(page.locator('#activity-watch-effort')).toHaveText('Napor 0/10');
 await expect(page.locator('#activity-watch-feeling')).toContainText(/snažno/i);
 await expect(page.locator('#activity-watch-summary')).not.toContainText('9/10');
 await expect(page.locator('#activity-rpe')).toHaveValue('9');
 expect(reads).toEqual([prior,'1002']);
});

test('Garmin training status distinguishes unproductive and productive feedback',async({page})=>{
 await mockDashboardApi(page,{expandedOverview:true});
 await page.clock.setFixedTime(new Date('2026-03-30T12:00:00Z'));
 let feedback='UNPRODUCTIVE';
 await page.route('**/api/dashboard?**',route=>{
   const date=new URL(route.request().url()).searchParams.get('date')!;
   const payload=dashboardPayload(date);
   payload.normalized.garminTraining.trainingStatus.feedback=feedback;
   return route.fulfill({json:payload});
 });
 await page.goto('/#day-load');
 const status=page.locator('#day-load h2').first();
 await expect(status).toBeVisible();
 await expect(status).toHaveText('Neproduktivan');
 feedback='PRODUCTIVE';
 await page.locator('.v1-date [aria-label="Prethodni dan"]').click();
 await expect(status).toHaveText('Produktivan');
 feedback='UNPRODUCTIVE_HIGH_LOAD';
 await page.locator('.v1-date [aria-label="Prethodni dan"]').click();
 await expect(status).toHaveText('Neproduktivan');
});

test('weekly HRV status cannot infer a reference or override missing measurements',async({page})=>{
 await mockDashboardApi(page);
 await page.clock.setFixedTime(new Date('2026-03-30T12:00:00Z'));
 let status='UNBALANCED';
 await page.route('**/api/dashboard?**',route=>{
   const date=new URL(route.request().url()).searchParams.get('date')!;
   const payload=dashboardPayload(date);
   Object.assign(payload.normalized.recovery,{hrvStatus:status,hrvLastNight:status?64:null});
   Object.assign(payload.normalized,{recoveryTrends:[]});
   if(status==='LOW')Object.assign(payload.normalized.personalRecoveryBaseline.hrv,{date,windowStart:'2026-03-01',windowEnd:'2026-03-28',typical:[70,90],median28d:80});
   return route.fulfill({json:payload});
 });
 await page.goto('/');
 const copy=page.locator('#day-summary [data-health=hrv]');
 await expect(copy).toBeVisible();
 await expect(copy).toContainText('Bez osobne baze');
 await expect(copy).not.toContainText(/ispod|iznad|od medijana/);
 status='LOW';
 await page.locator('.v1-date [aria-label="Prethodni dan"]').click();
 await expect(copy).toContainText('−16 ms od medijana');
 status='';
 await page.locator('.v1-date [aria-label="Prethodni dan"]').click();
 await expect(copy.locator('strong')).toHaveText('—');
 await expect(copy).not.toContainText(/ispod|iznad|od medijana/);
});
}
