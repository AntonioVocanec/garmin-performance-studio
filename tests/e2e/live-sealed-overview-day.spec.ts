import {test, expect} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';
test.beforeEach(async({context, page, baseURL})=>{
  const origin=new URL(baseURL!).origin
  await context.route('**/*',route=>{
    const req=route.request(), u=new URL(req.url())
    if(u.origin!==origin || req.method()!=='GET' || u.pathname.startsWith('/api/')) return route.abort()
    return route.continue()
  })
  await page.route('**/api/**',route=>route.fulfill({json:{ok:false}}))
})
import {overviewDistance,overviewWindow,instructionLines} from '../../frontend/src/lib/overviewRunna';

const run = {
  title:'🏃 20km Block Long Run • 20km', date:'2026-03-29', allDay:true,
  description:'Long Run • 20km • 1h40m - 2h0m  5km at a conversational pace 10km at 4:50/km 5km at a conversational pace  📲 View in the Runna app:',
  distanceKm:null, distanceStatus:'ambiguous', durationRangeSeconds:[6000,7200],
  runnaUrl:'https://club.runna.com/workout'
};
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
 await mockDashboardApi(page);
 await page.route('**/api/dashboard?**',route=>{
   const date=new URL(route.request().url()).searchParams.get('date')!;
   const payload=dashboardPayload(date);
   Object.assign(payload.normalized.personalRecoveryBaseline.hrv,{position:'below'});
   Object.assign(payload.normalized.runnaSchedule,{
     referenceDate:run.date,nextRun:run,upcomingRuns:[run],plan14d:{runCount:2,distanceCoverage:1,knownDistanceKm:12},plan7d:{runCount:1,distanceCoverage:0,knownDistanceKm:null}
   });
   return route.fulfill({json:payload});
 });
 await page.route('**/api/analytics/training-decision',async route=>{
   const data=await (await route.fetch()).json();
   const review={watchRpe:4,watchFeel:100,checkedAt:Date.now()/1000};
   data.activities=[
     {id:'r',name:'Jutarnje trčanje uz rijeku',isRun:true,distanceMeters:7220,elapsedSeconds:2320,paceSecondsPerKm:321,avgHeartRate:136,calories:438,review},
     {id:'b',name:'Sobni bicikl',type:'indoor_cycling',distanceMeters:9000,elapsedSeconds:1230,averageSpeedMps:7.3,averagePower:156,avgHeartRate:126,calories:150,review:{...review,watchFeel:50}},
     {id:'s',name:'Sauna',isSauna:true,elapsedSeconds:1410,avgHeartRate:90,calories:80,review:{...review,watchFeel:null,watchRpe:null,manualRpe:8}}
   ];
   data.plans=[{title:'7km Easy Run',distanceKm:7,durationMinSeconds:2100,durationMaxSeconds:2400}];
   data.eligibleMetrics=Object.keys(data.metrics);
   data.mode='current'; data.missing=[];
   for(const [k,v,median] of [['hrv',60,85],['restingHeartRate',46,44],['sleepSeconds',24240,25500]] as const){
     data.metrics[k].aligned=true;
     Object.assign(data.metrics[k].reference,{current:v,median28d:median,position:v<median?'below':'within',freshness:'fresh'});
   }
   Object.assign(data.loads[0],{load:109.29,restDays:0,duration:4500});
   await route.fulfill({json:data});
 });
 await page.goto('/#training-plan');
 const box=page.locator('#training-decision'),next=page.locator('#schedule .next-run');
 await expect(box.locator('article')).toHaveCount(3);
 await expect(box.locator('article').last()).not.toContainText(/Garmin|Ručni|8\/10/);
 await expect(box.locator('.assessment')).toContainText('60 ms, ispod tvog raspona (medijan 85 ms)');
 await expect(box.locator('.assessment')).toContainText('6 h 44 min, 21 min kraće');
 await expect(page.locator('#hero-hrv-meaning')).toContainText('Zadnje noći');
 await expect(next.locator('li')).toHaveCount(3);
 await expect(next.locator('li').nth(1)).toHaveText('10km at 4:50/km');
 await expect(next.locator('a')).toHaveAttribute('href',run.runnaUrl);
 await expect(next).not.toContainText(/Tempo upute|nije sigurna|View in the Runna|prema Runna planu/);
 await expect(page.locator('#schedule .plan-window').first()).toContainText('20 km');
 for(const [width,height] of [[320,740],[360,800],[390,844],[430,932],[768,1024],[1366,768],[1920,1080]]){
   await page.setViewportSize({width,height});
   for(const part of [box,next,page.locator('#app-content')]){
     expect(await part.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1);
   }
   if([390,1366].includes(width) && info.project.name==='chromium'){
     for(const [key,section] of [['Trening',box],['Runna',next],['Danas',page.locator('#overview-today')]] as const){
       await section.evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
       await page.screenshot({path:info.outputPath(key+width+'.png')});
     }
   }
 }
});

test('previous-day recovery uses only matching watch ratings and keeps technical details outside the summary',async({page},info)=>{
 await page.setViewportSize({width:390,height:844});
 await mockDashboardApi(page);
 let prior='',reads=0;
 await page.route('**/api/analytics/recovery-context?**',async route=>{
   const data=await (await route.fetch()).json();
   data.rows.forEach((row:any,i:number)=>{
     row.metrics.hrv.reference.position=['below','within','above'][i%3];
     row.metrics.restingHeartRate.reference.position=i%2?'within':'above';
     row.metrics.sleepSeconds.reference.position=i%4?'within':null;
     for(const [key,v] of [['hrv',72],['restingHeartRate',46],['sleepSeconds',25200]] as const)
       Object.assign(row.metrics[key].reference,{current:v,median28d:v,typical:[v*.95,v*1.05]});
   });
   const previous=data.rows.at(-1).previousTraining;
   prior=previous.date;
   Object.assign(previous,{activityCount:1,activityCoverage:true,load:61,durationSeconds:2400,
      activities:[{id:'77',type:'indoor_cycling',duration:2400,rpe:9}]});
   await route.fulfill({json:data});
 });
 await page.route('**/api/analytics/activity-review/77?**',route=>{
   reads++;expect(new URL(route.request().url()).searchParams.get('day')).toBe(prior);
   expect(route.request().method()).toBe('GET');
   return route.fulfill({json:{ok:true,watchRpe:0,watchFeel:75,manualRpe:9}});
 });
 await page.goto('/#health-overview');
 const panel=page.locator('#recovery-root');
 await panel.locator('.cover').click();
 await expect(panel.locator('.day')).toHaveCount(14);
 expect(reads).toBe(0);
 await panel.locator('.preceding summary').click();
 await expect(panel.locator('.prior-workout')).toContainText('0/10');
 await expect(panel.locator('.prior-workout')).toContainText('Snažno');
 await expect(panel).not.toContainText(/9\/10|IQR|Dnevni umor|dohvat/);
 expect(reads).toBe(1);
 await panel.locator('.history').evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
 await page.screenshot({path:info.outputPath('Oporavak390.png')});
 await panel.locator('.day').first().click();
 await expect(panel.locator('.prior-workout')).toHaveCount(0);
});

test('Garmin training status distinguishes unproductive and productive feedback',async({page})=>{
 await mockDashboardApi(page);
 await page.clock.setFixedTime(new Date('2026-03-30T12:00:00Z'));
 let feedback='UNPRODUCTIVE';
 await page.route('**/api/dashboard?**',route=>{
   const date=new URL(route.request().url()).searchParams.get('date')!;
   const payload=dashboardPayload(date);
   payload.normalized.garminTraining.trainingStatus.feedback=feedback;
   return route.fulfill({json:payload});
 });
 await page.goto('/');
 await page.locator('.ov-more > summary').filter({hasText:'Izvještaj, raspored i prognoza'}).click();
 const status=page.locator('#today-training-status');
 await expect(status).toBeVisible();
 const statusColor=()=>status.evaluate(el=>getComputedStyle(el).color);
 await expect(status).toHaveText('Neproduktivan');
 await expect(status).toHaveAttribute('data-tone','watch');
 const cautionColor=await statusColor();
 feedback='PRODUCTIVE';
 await page.locator('#date').fill('2026-03-29');
 await expect(status).toHaveText('Produktivan');
 await expect(status).toHaveAttribute('data-tone','good');
 expect(await statusColor()).not.toBe(cautionColor);
 feedback='UNPRODUCTIVE_HIGH_LOAD';
 await page.locator('#date').fill('2026-03-28');
 await expect(status).toHaveText('Neproduktivan');
 await expect(status).toHaveAttribute('data-tone','watch');
 expect(await statusColor()).toBe(cautionColor);
});

test('weekly imbalance does not imply direction or override missing data',async({page})=>{
 await mockDashboardApi(page);
 let status='UNBALANCED';
 await page.route('**/api/dashboard?**',route=>{
   const date=new URL(route.request().url()).searchParams.get('date')!;
   const payload=dashboardPayload(date);
   payload.normalized.recovery.hrvStatus=status;
   return route.fulfill({json:payload});
 });
 await page.goto('/');
 await page.locator('.ov-more > summary').filter({hasText:'Garminovi dnevni signali'}).click();
 const copy=page.locator('#hero-hrv-meaning');
 await expect(copy).toBeVisible();
 await expect(copy).toContainText('izašao je iz osobnog raspona');
 await expect(copy).not.toContainText(/ispod|iznad/);
 status='LOW';
 await page.locator('#date').fill('2026-03-29');
 await expect(copy).toContainText('znatno je ispod');
 status='';
 await page.locator('#date').fill('2026-03-28');
 await expect(copy).toBeHidden();
});

