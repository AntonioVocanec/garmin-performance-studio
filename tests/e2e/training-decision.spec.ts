import {test, expect, chromium} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test('daily decision is local, voluntary, scoped to the date and ignores older responses',async({page,browser})=>{
 await page.setViewportSize({width:390,height:844});
 await mockDashboardApi(page,{sharedTrainingDatabase:true});
 const calls:string[]=[];
 await page.route('**/api/analytics/training-decision', async route=>{
   const body=route.request().postDataJSON();calls.push(body.day);
   const res=await route.fetch();
   if(body.feeling==='usual')await new Promise(r=>setTimeout(r,350));
   const payload=await res.json();
   Object.assign(payload.metrics.sleepSeconds.reference,{current:25260,median28d:23340,position:'above'});
   await route.fulfill({response:res,json:payload}).catch(()=>{});
 });
 await page.goto('/');
 const box=page.locator('#training-decision');
 const summary=box.locator(':scope > summary');
 await expect(summary).toBeVisible();
 expect(calls).toHaveLength(0);
 await summary.focus();await summary.press('Enter');
 const feel=box.getByLabel('Kako se danas osjećaš?');
 await expect(feel).toBeVisible();
 await feel.selectOption('usual');await feel.selectOption('pain');
 await expect(box).toContainText('Prijavio/la si novu bol.');
 await box.getByLabel('Namjera treninga').selectOption('rest');
 await expect(box).toContainText('Prijavio/la si novu bol.');
 await feel.selectOption('well');await expect(box).toContainText('Planirani odmor.');
 const date=page.locator('#date'),today=await date.inputValue();
 const earlier=new Date(today+'T12:00:00Z');earlier.setUTCDate(earlier.getUTCDate()-1);
 await date.fill(earlier.toISOString().slice(0,10));await date.dispatchEvent('change');
 await expect(box).toContainText('Retrospektivni kontekst');
 await expect(box).toContainText('dostupna prije treninga');
 await expect(box).toContainText('Osjećaj prije treninga.');
 const sleep=box.locator('.metric-item').filter({hasText:'Trajanje sna'});
 await expect(sleep.locator('.metric-value')).toHaveText('7 h 1 min');
 await expect(sleep.locator('.metric-baseline')).toHaveText('Medijan 6 h 29 min');
 await expect(sleep.locator('.metric-position')).toHaveText('Iznad tvog uobičajenog raspona (IQR)');
 await expect(feel).toHaveCount(0);
 await date.fill(today);await date.dispatchEvent('change');
 await expect(box).toContainText('Planirani odmor.');
 await expect(feel).toHaveValue('well');
 const confirmed=await box.locator('.feeling-status time').getAttribute('datetime');
 const reopened=await browser.newPage();
 await mockDashboardApi(reopened,{sharedTrainingDatabase:true});
 // End the first event stream, then hold the reconnect while the mobile device edits.
 let connections=0, resume!:()=>void;
 const offlineGap=new Promise<void>(resolve=>resume=resolve);
 await reopened.route('**/training-selection/*/events',async route=>{
   if(++connections===1)return route.fulfill({contentType:'text/event-stream',body:'retry: 100\ndata: sync\n\n'});
   await offlineGap;
   return route.continue();
 });
 await reopened.goto('/');
 const restored=reopened.locator('#training-decision');
 await restored.locator(':scope > summary').click();
 await expect(restored.getByLabel('Namjera treninga')).toHaveValue('rest');
 await expect(restored.getByLabel('Kako se danas osjećaš?')).toHaveValue('well');
 await expect(restored.locator('.feeling-status time')).toHaveAttribute('datetime',confirmed!);
 await box.getByLabel('Namjera treninga').selectOption('intervals');
 await expect.poll(()=>connections).toBeGreaterThan(1);
 const streamReady=reopened.waitForResponse(r=>r.url().endsWith('/events') && r.status()===200);
 resume();
 await streamReady;
 await expect(restored.getByLabel('Namjera treninga')).toHaveValue('intervals',{timeout:2000});
 await feel.selectOption('pain');
 await expect(restored.getByLabel('Kako se danas osjećaš?')).toHaveValue('pain',{timeout:2000});
 await expect(restored).toContainText('Prijavio/la si novu bol.');
 const updated=await box.locator('.feeling-status time').getAttribute('datetime');
 await expect(restored.locator('.feeling-status time')).toHaveAttribute('datetime',updated!);
 // Queue an offline edit in the regular form. A desktop edit to the other field survives replay.
 await page.evaluate(()=>navigator.serviceWorker.ready.then(()=>undefined));
 await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
 await page.context().setOffline(true);
 await feel.selectOption('usual');
 await expect(box).toContainText('Spremljeno na uređaju.');
 const offlineStamp=await box.locator('.feeling-status time').getAttribute('datetime');
 await restored.getByLabel('Namjera treninga').selectOption('long');
 await page.goto('/training-offline.html');
 await expect(page.getByLabel('Kako se danas osjećaš?')).toHaveValue('usual');
 await page.context().setOffline(false);
 await expect(restored.getByLabel('Kako se danas osjećaš?')).toHaveValue('usual');
 await expect(restored.getByLabel('Namjera treninga')).toHaveValue('long');
 expect(Date.parse((await restored.locator('.feeling-status time').getAttribute('datetime'))!)).toBe(Date.parse(offlineStamp!));
 // Both fields survive closing the mobile tab and sync when the app is opened again.
 await page.context().setOffline(true);
 await page.getByLabel('Namjera treninga').selectOption('recovery');
 await page.getByLabel('Kako se danas osjećaš?').selectOption('fatigued');
 await expect.poll(()=>page.evaluate(()=>window.trainingOutbox.pending((document.querySelector('#day') as HTMLInputElement).value))).toMatchObject({intent:'recovery',feeling:'fatigued'});
 const mobile=page.context();
 await page.close();
 await mobile.setOffline(false);
 const next=await mobile.newPage();
 await next.goto('/training-offline.html');
 await expect(restored.getByLabel('Namjera treninga')).toHaveValue('recovery');
 await expect(restored.getByLabel('Kako se danas osjećaš?')).toHaveValue('fatigued');
 await reopened.close();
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
 await page.goto('/');
 const box=page.locator('#training-decision'), date=page.locator('#date');
 await box.locator(':scope > summary').click();
 await expect(box.getByLabel('Kako se danas osjećaš?')).toBeVisible();
 const today=await date.inputValue(),prior=new Date(today+'T12:00:00Z');
 prior.setUTCDate(prior.getUTCDate()-1);delayDay=prior.toISOString().slice(0,10);
 await date.fill(delayDay);await date.dispatchEvent('change');await seen;
 await date.fill(today);await date.dispatchEvent('change');
 await expect(box.getByLabel('Kako se danas osjećaš?')).toBeVisible();
 release();await expect(box).not.toContainText('Retrospektivni kontekst');
 await box.getByLabel('Kako se danas osjećaš?').selectOption('ill');
 await expect(box).toContainText('Prijavio/la si simptome bolesti.');
 for(const width of [320,360,390,1440]){
   await page.setViewportSize({width,height:740});
   expect(await box.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1);
 }
});

test('decision groups its plan, recovery measurements and source details', async ({page}, testInfo) => {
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
   payload.metrics.hrv.reference.freshness = 'fresh';
   payload.metrics.restingHeartRate.reference.freshness = 'stale';
   payload.nutrition = {date: '2026-12-09', entries: 14, complete: true, metrics: {kcal: {value: '2929.160927619047619047619047', unit: 'kcal'}}};
   await route.fulfill({response, json: payload});
 });
 await page.goto('/#training-plan');
 const box = page.locator('#training-decision');
 await box.locator(':scope > summary').click();
 await expect(box.getByText('Rolling 400s', {exact: true})).toBeVisible();
 const sleep = box.locator('.metric-item').filter({hasText: 'Trajanje sna'});
 await expect(sleep.locator('.metric-value')).toHaveText('6 h 29 min');
 await expect(sleep.locator('.metric-baseline')).toHaveText('Medijan 6 h 29 min');
 await expect(box.getByText('110,4', {exact: true})).toBeVisible();
 const pulse = box.locator('.metric-item').filter({hasText: 'Puls u mirovanju'});
 await expect(pulse).toContainText('U tvom uobičajenom rasponu (IQR)');
 await expect(pulse).toContainText('41 bpm – 44 bpm');
 const help = box.locator('.range-help');
 await help.locator('summary').focus();
 await page.keyboard.press('Enter');
 await expect(help.getByText(/srednjih 50 %/)).toBeVisible();
 const source = box.locator('.sources');
 const lastSeen = source.getByText(/Posljednji zapis · 10\. 12\. 2026\./);
 await expect(lastSeen).toBeHidden();
 for (const width of [320, 390, 1366]) {
   await page.setViewportSize({width, height: 920});
   expect(await box.evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
   if (width > 320 && testInfo.project.name === 'chromium') {
     await box.screenshot({path: testInfo.outputPath('danasnji-trening-' + width + '.png')});
     if (width === 390) {
       const reread = box.getByRole('button', {name: 'Ponovno pročitaj lokalne zapise'});
       await reread.scrollIntoViewIfNeeded();
       await expect(reread).toBeInViewport({ratio: 1});
       await page.screenshot({path: testInfo.outputPath('danasnji-trening-390-mjerenja.png')});
     }
   }
 }
 await source.getByText('Izvori i prethodni dani', {exact: true}).click();
 await expect(lastSeen).toBeVisible();
 const sources = source.getByRole('region', {name: 'Zdravstvena mjerenja'});
 const stale = sources.getByRole('listitem').filter({hasText: 'Puls u mirovanju'});
 await expect(stale).toContainText('Zastarjeli dohvat');
 await expect(stale).toContainText(/Mjerenje dohvaćeno.*10:00:00/);
 await expect(stale).toContainText(/Posljednji pokušaj.*neuspješan.*19:56:51/);
 await expect(stale).toContainText('Prikazano je prethodno sačuvano mjerenje.');
 const load = source.getByRole('region', {name: 'Prethodno opterećenje'});
 await expect(load.getByRole('listitem').first()).not.toContainText('–');
 await expect(source.getByRole('region', {name: 'Prehrana i dnevnik'})).toContainText(/2[.\s]?929,2 kcal/);
 for (const width of [320, 390, 1366]) {
   await page.setViewportSize({width, height: 980});
   expect(await source.evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
   if (width > 320 && testInfo.project.name === 'chromium') {
     for (const [section, label] of [[sources, 'izvori'], [load, 'opterecenje']] as const) {
       await section.locator('h4').evaluate(e => e.scrollIntoView({block: 'start', behavior: 'instant'}));
       await page.screenshot({path: testInfo.outputPath(label + '-' + width + '.png')});
     }
   }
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
