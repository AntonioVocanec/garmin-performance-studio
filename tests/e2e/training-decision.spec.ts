import {test, expect, chromium} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test('Runna overview reads independently from legacy training selections',async({page})=>{
 await mockDashboardApi(page);
 const calls:string[]=[];
 await page.route('**/api/analytics/training-selection/**',r=>{calls.push(r.request().url());return r.abort()});
 await page.addInitScript(()=>localStorage.setItem('gps-training-decision-v1:'+new Date().toISOString().slice(0,10),JSON.stringify({intent:'rest',feeling:'well'})));
 await page.goto('/#training-plan');
 const box=page.locator('#training-decision');await expect(box).toHaveJSProperty('open',true);
 await expect(box.locator('time').first()).toBeVisible();
 await expect(box.getByLabel('Namjera treninga')).toHaveCount(0);
 expect(calls).toEqual([]);
 await page.goto('/training-offline.html'); await expect(page.getByRole('combobox')).toHaveCount(0);
});

test('a late response for another day cannot replace today on a narrow screen',async({page})=>{
 await page.setViewportSize({width:320,height:740});
 await mockDashboardApi(page);
 let delayDay='',release!:()=>void,started!:()=>void;
 const gate=new Promise<void>(r=>release=r), seen=new Promise<void>(r=>started=r);
 await page.route('**/api/analytics/training-decision',async route=>{
   const d=route.request().postDataJSON().day;
   const res=await route.fetch();
   if(d===delayDay){started();await gate}
   await route.fulfill({response:res}).catch(()=>{});
 });
 await page.goto('/#training-decision');
 const box=page.locator('#training-decision'), date=page.locator('#date');
 await expect(box).toHaveJSProperty('open',true);
 await expect(box.locator('time').first()).toBeVisible();
 const today=await date.inputValue(),prior=new Date(today+'T12:00:00Z');
 prior.setUTCDate(prior.getUTCDate()-1);delayDay=prior.toISOString().slice(0,10);
 await date.fill(delayDay);await date.dispatchEvent('change');await seen;
 await date.fill(today);await date.dispatchEvent('change');
 await expect(box.locator('time').first()).toBeVisible();
 release();await expect(box.locator('.assessment')).toHaveAttribute('data-outcome',/^(?!retrospective).+/);
 await expect(box.getByLabel('Namjera treninga')).toHaveCount(0);
 for(const width of [320,360,390,1440]){
   await page.setViewportSize({width,height:740});
   expect(await box.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1);
 }
});

test('open plan summarizes confirmed measurements without technical details', async ({page}, testInfo) => {
 await mockDashboardApi(page);
 await page.route('**/api/analytics/training-decision', async route => {
   const response = await route.fetch();
   const payload = await response.json();
   Object.assign(payload, {
     status: 'context_available', rules: ['documented_context'], alternatives: ['user_choice'], missing: [],
     plans: [{title: 'Rolling 400s', distanceKm: 10.9, durationMinSeconds: 3000, durationMaxSeconds: 3600, lastSeen: '2026-12-10T04:50:01+01:00'}],
   });
   Object.assign(payload.metrics.hrv.reference, {current: 85, median28d: 86, position: 'within'});
   Object.assign(payload.metrics.restingHeartRate.reference, {current: 44, median28d: 43, typical: [41, 44], position: 'within'});
   Object.assign(payload.metrics.sleepSeconds.reference, {current: 23340, median28d: 23340, position: 'within'});
   Object.assign(payload.loads[0], {start: '2026-12-09', end: '2026-12-09', load: 110.35958862304688, recordedActivities: 2});
   Object.assign(payload.metrics.hrv, {source: 'hrv', attemptedAt: '2026-12-10T18:56:51Z', fetchedAt: '2026-12-10T18:56:51Z', attemptStatus: 'available'});
   Object.assign(payload.metrics.restingHeartRate, {source: 'dailySummaries', attemptedAt: '2026-12-10T18:56:51Z', fetchedAt: '2026-12-10T09:00:00Z', attemptStatus: 'failed', retained: true});
   for (const m of Object.values(payload.metrics) as any[])m.aligned=true;
   payload.mode='current';
   payload.eligibleMetrics=['hrv','sleepSeconds'];
   payload.metrics.hrv.reference.freshness = 'fresh';
   payload.metrics.restingHeartRate.reference.freshness = 'stale';
   payload.nutrition = {date: '2026-12-09', entries: 14, complete: true, metrics: {kcal: {value: '2929.160927619047619047619047', unit: 'kcal'}}};
   await route.fulfill({response, json: payload});
 });
 await page.goto('/#training-plan');
 const box = page.locator('#training-decision');
 await expect(box).toHaveJSProperty('open',true);
 await expect(box.getByText('Rolling 400s', {exact: true})).toBeVisible();
 const summary=box.locator('.assessment');
 await expect(summary).toContainText('San je trajao 6 h 29 min, jednako tvom medijanu');
 await expect(summary).toContainText('110,4');
 await expect(summary).toContainText('85 ms, u tvom uobičajenom rasponu (medijan 86 ms)');
 await expect(summary).toContainText('Puls u mirovanju · 44 bpm (medijan 43 bpm)');
 await expect(summary.locator('.notice')).toContainText('Posljednje poznate vrijednosti · Puls u mirovanju');
 await expect(box).not.toContainText(/Izvori i prethodni dani|44 bpm, u tvom|Dostupan je kontekst|IQR|dailySummaries/);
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

test('completed workouts show independent watch ratings without manual input',async({page})=>{
 await mockDashboardApi(page);
 const first={watchRpe:7,watchFeel:75,manualRpe:null,manualFeel:null,checkedAt:Math.floor(Date.now()/1000)};
 const second={...first,watchRpe:null,watchFeel:null};
 await page.route('**/api/analytics/training-decision',async route=>{
  const response=await route.fetch(), data=await response.json();
  data.activities=[{id:'one',name:'Jutarnje trčanje',isRun:true,distanceMeters:12140,elapsedSeconds:4100,durationSeconds:4000,paceSecondsPerKm:330,avgHeartRate:140,calories:750,review:first},{id:'two',name:'Večernja vožnja',type:'road_biking',distanceMeters:10000,durationSeconds:1800,averagePower:0,review:second},{id:'three',name:'Sauna',isSauna:true,elapsedSeconds:900,avgHeartRate:99,calories:114,review:second}];
  await route.fulfill({json:data});
 });
 const reviews:string[]=[];
 page.on('request',req=>{if(req.url().includes('activity-review/'))reviews.push(req.method())});
 await page.goto('/#training-plan');
 const box=page.locator('#training-decision');await expect(box).toHaveJSProperty('open',true);
 const morning=box.locator('article').filter({hasText:'Jutarnje trčanje'});
 const evening=box.locator('article').filter({hasText:'Večernja vožnja'});
 await expect(morning).toContainText('7/10');
 await expect(morning).toContainText('Snažno');
 await expect(morning.locator('.activity-summary span')).toHaveText(['12,14 km','Trajanje 1:08:20','5:30 min/km','140 bpm','750 kcal']);
 await expect(evening.locator('.activity-summary span')).toHaveText(['10 km','Trajanje 30:00','20 km/h','0 W']);
 const sauna=box.locator('article').filter({hasText:'Sauna'});
 await expect(sauna.locator('.activity-summary span')).toHaveText(['Trajanje 15:00','99 bpm','114 kcal']);
 await expect(box).not.toContainText(/Dopuni osvrt|Ručni unos|Nije evidentirano/);
 await expect(sauna.locator('.rating')).toBeEmpty();
 await expect(evening.locator('.rating')).toBeEmpty();
 expect(reviews).toEqual([]);
 await box.getByRole('link',{name:'Otvori aktivnost: Sauna'}).click();
 await expect(page).toHaveURL(/#activity-details$/);
});
