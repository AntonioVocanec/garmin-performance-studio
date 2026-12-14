import {test, expect, chromium} from '@playwright/test';
import {dashboardPayload,mockDashboardApi} from './fixtures';

import {workout} from '../../frontend/src/lib/overviewTraining';

test('Runna overview reads independently from legacy training selections',async({page})=>{
 await mockDashboardApi(page);
 const calls:string[]=[];
 await page.route('**/api/analytics/training-selection/**',r=>{calls.push(r.request().url());return r.abort()});
 await page.addInitScript(()=>localStorage.setItem('gps-training-decision-v1:'+new Date().toISOString().slice(0,10),JSON.stringify({intent:'rest',feeling:'well'})));
 await page.goto('/#training-plan');
 const box=page.locator('#day-runna');
 await expect(page).toHaveURL(/#day-runna$/);
 await expect(box).toContainText('Easy run');
 await expect(box.getByLabel('Namjera treninga')).toHaveCount(0);
 expect(calls).toEqual([]);
 await page.goto('/training-offline.html'); await expect(page.getByRole('combobox')).toHaveCount(0);
});

test('a late response for another day cannot replace today on a narrow screen',async({page})=>{
 await page.setViewportSize({width:320,height:740});
 await mockDashboardApi(page);
 let delayDay='',release!:()=>void,started!:()=>void;
 const gate=new Promise<void>(r=>release=r), seen=new Promise<void>(r=>started=r);
 const selected='2026-12-10';
 await page.clock.setFixedTime(new Date(selected+'T11:00:00Z'));
 let replied!:()=>void;
 const finished=new Promise<void>(r=>replied=r);
 await page.route('**/api/dashboard?**',async route=>{
   const d=new URL(route.request().url()).searchParams.get('date')!;
   const payload=dashboardPayload(d);
   const plan={...payload.normalized.runnaSchedule.nextRun,date:d,title:d===selected?'Rolling 400s':'Old plan'};
   Object.assign(payload.normalized.runnaSchedule,{referenceDate:selected,nextRun:plan,upcomingRuns:[plan]});
   if(d===delayDay){started();await gate}
   await route.fulfill({json:payload}).catch(()=>{});
   if(d===delayDay)replied();
 });
 await page.goto('/#training-decision');
 const box=page.locator('#day-runna'), date=page.locator('#date');
 await expect(box).toContainText('Rolling 400s');
 const today=await date.inputValue(),prior=new Date(today+'T12:00:00Z');
 prior.setUTCDate(prior.getUTCDate()-1);delayDay=prior.toISOString().slice(0,10);
 await date.fill(delayDay);await date.dispatchEvent('change');await seen;
 await date.fill(today);await date.dispatchEvent('change');
 await expect(box).toContainText('Rolling 400s');
 release();await finished;
 await expect(date).toHaveValue(selected);
 await expect(box).toContainText('Rolling 400s');
 await expect(box).not.toContainText('Old plan');
 await expect(box.getByLabel('Namjera treninga')).toHaveCount(0);
 for(const width of [320,360,390,1440]){
   await page.setViewportSize({width,height:740});
   expect(await box.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1);
 }
});

test('open plan summarizes confirmed measurements without technical details', async ({page}) => {
 await mockDashboardApi(page);
 await page.route('**/api/dashboard?**',route=>{
   const d=new URL(route.request().url()).searchParams.get('date')!;
   const p=dashboardPayload(d);
   const plan={...p.normalized.runnaSchedule.nextRun,date:d,title:'Rolling 400s',distanceKm:10.9};
   Object.assign(p.normalized.runnaSchedule,{referenceDate:d,nextRun:plan,upcomingRuns:[plan]});
   Object.assign(p.normalized.recovery,{hrvLastNight:85,restingHeartRate:44});
   p.normalized.sleep.totalSeconds=23340;
   const shift=(days:number)=>new Date(Date.parse(d+'T12:00Z')+days*86400000).toISOString().slice(0,10);
   Object.assign(p.normalized.personalRecoveryBaseline.hrv,{date:d,current:85,median28d:86,
     windowStart:shift(-28),windowEnd:shift(-1),typical:[81,90],sampleStatus:'available'});
   return route.fulfill({json:p});
 });
 await page.goto('/#training-plan');
 const box=page.locator('#day-runna');
 await expect(box).toContainText('Rolling 400s');
 await expect(box).toContainText('10,9');
 const hrv=page.locator('.v1 [data-health="hrv"]');
 await expect(hrv).toContainText('85');
 await hrv.click();
 const history=page.locator('dialog.v1-history');
 await expect(history.locator('.hx-ref')).toContainText('86 ms');
 await expect(history).not.toContainText(/dailySummaries|IQR/);
 await page.keyboard.press('Escape');
 await expect(page.locator('.v1')).toContainText('6 h 29 min');
 await expect(box).not.toContainText(/Namjera treninga|Izvori i prethodni dani|Dostupan je kontekst|IQR|dailySummaries/);
 for (const width of [320,360,390,430,768,1366,1920]) {
   await page.setViewportSize({width,height:840});
   expect(await box.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1);
 }
});

test('dated database updates merge fields and only import missing values',async({request})=>{
 const endpoint='/api/analytics/training-selection/2001-02-03';
 const stamp='2001-02-03T08:30:00+01:00';
 const updates=await Promise.all([
   request.post(endpoint,{data:{intent:'intervals'}}),
   request.post(endpoint,{data:{feeling:'well',reportedAt:stamp}}),
 ]);
 for(const response of updates)expect(response.ok()).toBe(true);
 const imported=await request.post(endpoint,{data:{intent:'rest',feeling:'usual',reportedAt:stamp,importMissing:true}});
 expect(await imported.json()).toMatchObject({intent:'intervals',feeling:'well',reportedAt:stamp});
 expect((await request.post(endpoint,{data:{feeling:'pain'}})).status()).toBe(422);
 await request.post(endpoint,{data:{feeling:'unknown',reportedAt:null}});
 const saved=await request.get(endpoint);
 expect(await saved.json()).toMatchObject({intent:'intervals',feeling:'unknown',reportedAt:null});
});


test('Chrome schedules both edits before close and sends on reconnect without reopening the app',async({request,baseURL})=>{
 // Use a normal browser profile with background networking enabled so Chromium schedules the event itself.
 const context=await chromium.launchPersistentContext('',{baseURL,channel:'chromium',ignoreDefaultArgs:['--disable-background-networking']});
 try{
   const page=context.pages()[0];
   const date='2001-02-04', endpoint='/api/analytics/training-selection/'+date;
   await request.post(endpoint,{data:{intent:'rest',feeling:'unknown',reportedAt:null}});
   await page.goto('/training-offline.html');
   await page.evaluate(async()=>{await navigator.serviceWorker.register('/service-worker.js');await navigator.serviceWorker.ready});
   // Leave the browser process running, with no dashboard document available to do the replay.
   await context.newPage();
   await context.setOffline(true);
   await page.evaluate(()=>Object.defineProperty(navigator,'onLine',{value:true,configurable:true}));
   const stamp='2001-02-04T08:30:00+01:00';
   const result=await page.evaluate(async({date,stamp})=>{
     const first=await window.trainingOutbox.save(date,{intent:'tempo'});
     const second=await window.trainingOutbox.save(date,{feeling:'usual',reportedAt:stamp});
     const registration=await navigator.serviceWorker.ready;
     const sync=(registration as ServiceWorkerRegistration & {sync:{getTags():Promise<string[]>}}).sync;
     return {first,second,tags:await sync.getTags()};
   },{date,stamp});
   expect(result).toEqual({first:true,second:true,tags:['gps-training-selections']});
   expect((await (await request.get(endpoint)).json()).intent).toBe('rest');
   await page.close();
   await context.setOffline(false);
   await expect.poll(async()=>(await (await request.get(endpoint)).json()),{timeout:15000})
     .toMatchObject({intent:'tempo',feeling:'usual',reportedAt:stamp});
 }finally{await context.close()}
});

test('workout summaries preserve elapsed duration, a measured zero and missing power',()=>{
 const run=workout({type:'running',distanceMeters:12140,elapsedSeconds:4100,durationSeconds:4000,paceSecondsPerKm:330,avgHeartRate:140,calories:750});
 expect(run).toMatchObject({km:12.14,seconds:4100,pace:330,heartRate:140,calories:750,power:null});
 const ride=workout({type:'road_biking',distanceMeters:10000,durationSeconds:1800,averagePower:0});
 expect(ride).toMatchObject({km:10,seconds:1800,speed:20,power:0});
 const sauna=workout({name:'Sauna',isSauna:true,elapsedSeconds:900,avgHeartRate:99,calories:114});
 expect(sauna).toMatchObject({seconds:900,heartRate:99,calories:114,canAnalyse:false,power:null});
});
