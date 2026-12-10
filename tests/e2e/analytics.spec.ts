import {test,expect} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';

test('health history loads a real selected range and exposes gaps and coverage on mobile',async({page})=>{
 await page.setViewportSize({width:390,height:844});await mockDashboardApi(page);
 const ranges:string[]=[];
 await page.route('**/api/analytics/health?**',async route=>{
  const q=new URL(route.request().url()).searchParams;const start=q.get('start')!,end=q.get('end')!,metric=q.get('metrics')!;ranges.push(start);
  await route.fulfill({json:{ok:true,start,end,rows:[{date:start,[metric]:50,observations:{}},{date:end,[metric]:null,observations:{}}],coverage:{[metric]:{label:'HRV',unit:'ms',source:'Synthetic Garmin',days:1,expectedDays:365,fetchedDays:365,availableStart:start,availableEnd:start,missingDates:[],stale:false}}}});
 });
 await page.goto('/');await page.getByRole('tab',{name:'Laboratorij',exact:true}).click();
 await page.locator('#lab-recovery-tab-baseline').click();await page.locator('#health-history-panel > summary').click();
 await page.getByLabel('Razdoblje zdravstvene povijesti').selectOption('365');
 await expect(page.locator('#health-history-panel')).toContainText('1/365 dana s mjerenjem');
 await expect.poll(()=>ranges.length).toBeGreaterThan(0);
 await expect(page.locator('#health-history-panel')).toContainText('prazni dani ostaju prazni');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBeTruthy();
});

test('recovery cards show values and relevant coverage without technical metadata',async({page})=>{
 const fetchedAt='2026-06-02T10:42:15+00:00';
 await mockDashboardApi(page);await page.route('**/api/dashboard**',async route=>{
  const payload=dashboardPayload(new URL(route.request().url()).searchParams.get('date')!) as unknown as {date:string;normalized:Record<string,unknown>};
  const shared={date:payload.date,source:'technicalRecoverySource',fetchedAt,baseline:null,delta:null,partial:false};
  payload.normalized.recoveryContributions={date:payload.date,summary:'2/6 doprinosa ima zapis.',signals:[
   {...shared,key:'hrv',label:'HRV',value:60,unit:'ms',sampleDays:1,expectedDays:1,baselineDays:6,note:'Noćni prosjek.'},
   {...shared,key:'debt',label:'Sleep Debt',value:0,unit:'s',sampleDays:13,expectedDays:14,baselineDays:0,note:'Manjak sna.'},
   {...shared,key:'sleep',label:'San',value:null,unit:'s',sampleDays:0,expectedDays:1,baselineDays:28,baseline:25200,note:'Posljednja noć.'},
  ]};
  await route.fulfill({json:payload});
 });
 await page.goto('/');

 const panel=page.locator('#recovery-contributions');
 const cards=panel.locator('.recovery-contribution');
 await expect(cards.nth(0).locator('summary')).toContainText('Bez osobne usporedbe');
 await expect(cards.nth(1).locator('summary')).toContainText('13/14 dana');
 await expect(cards.nth(0).locator('summary')).toContainText('60 ms');
 await expect(cards.nth(1).locator('summary')).toContainText('0 h 0 min');
 await expect(cards.nth(2).locator('summary')).toContainText('Nema zapisa');
 await expect(cards.nth(0).locator('.contribution-detail')).toBeHidden();
 for (const card of await cards.all()) await card.locator('summary').click();
 await expect(cards.nth(0)).toContainText('60 ms');
 await expect(cards.nth(0)).toContainText('6/28 dana');
 await expect(cards.nth(1)).toContainText('0 h 0 min');
 await expect(cards.nth(1)).toContainText('13/14 dana s podacima');
 await expect(cards.nth(2)).toContainText('Nema zapisa za odabrani dan.');
 await expect(cards.nth(2)).toContainText('Osobni medijan 7 h 0 min · 28/28 dana.');
 await expect(panel).not.toContainText('technicalRecoverySource');
 await expect(panel).not.toContainText(fetchedAt);
 await expect(panel).not.toContainText('Dohvat');
});

test('nutrition performance shows the prior diary and pulse at a similar pace on mobile and desktop',async({page})=>{
 await mockDashboardApi(page);
 await page.route('**/api/analytics/nutrition-recovery?**',route=>{
   const date=new URL(route.request().url()).searchParams.get('end')!;
   const diary={date:'2026-10-31',complete:false,nutrients:{kcal:'2100',carbs:'230',protein:'110',fiber:'30'},
     comparableNutrients:{carbs:'210'},carbComparison:'exact',targets:{calories:'2000',carbs:'250',protein:'120',fiber:'30'}};
   const row={date,before:diary,diary:{...diary,date},nextDate:'2026-11-02',nextPending:false,sleepBefore:21600,load:45,
     activityCoverage:true,workouts:[{id:'1',name:'Lagano trčanje',isRun:true,pace:345,pulse:130,rpe:3,
       referencePace:355,referenceCount:2,paceDelta:-10,load:40,pulseReference:136,pulseDelta:-6,
       pulseMatches:[{id:'2',date:'2026-10-25',pace:346,pulse:136,before:{...diary,date:'2026-10-24'}}]},
       {id:'3',name:'Sobni bicikl',isRun:false,pace:null,pulse:90,rpe:null,load:5,pulseMatches:[]}],
     next:{restingHeartRate:{value:52,delta:4,baselineDays:7},hrv:null,sleepSeconds:{value:25200}}};
   return route.fulfill({json:{ok:true,rows:[row],micronutrientsBefore:[]}});
 });
 await page.route('**/api/nutrition/trends/expenditure?**',route=>route.fulfill({json:{status:'available',history:[]}}));
 await page.setViewportSize({width:320,height:820});
 await page.goto('/');await page.locator('#date').fill('2026-11-01');await page.getByRole('tab',{name:'Prehrana',exact:true}).click();
 await page.getByRole('link',{name:'Trendovi',exact:true}).click();
 const panel=page.locator('#nutrition-training-context');
 const summary=panel.locator(':scope > summary');
 const food=panel.getByRole('heading',{name:'Prehrana prethodnog dana'});
 await expect(food).toBeVisible();
 await summary.press('Enter');
 await expect(food).toBeHidden();
 await summary.press('Enter');
 await expect(food).toBeVisible();
 await expect(panel).toContainText('6 otk./min niži nego na jednom usporedivom trčanju');
 await expect(panel).toContainText('Dnevnik nije potvrđen kao potpun.');
 await expect(panel).toContainText('210 / 250 g');
 await expect(panel).toContainText('10 s/km brži od medijana usporedivih trčanja');
 await expect(panel).toContainText('Trening 1. stu 2026. · usporedba s prethodnih 7 dana (25. lis 2026. – 31. lis 2026.)');
 await expect(panel).toContainText('puls je bio 6 otk./min niži');
 await panel.getByText('Usporediva trčanja (1)',{exact:true}).click();
 await expect(panel).toContainText('Prehrana 24. lis 2026. · 2.100 kcal');
 await panel.getByText('Opterećenje po aktivnosti',{exact:true}).click();
 await expect(panel.getByText('Sobni bicikl',{exact:true}).last()).toBeVisible();
 await panel.getByRole('combobox',{name:'Odaberi trening',exact:true}).selectOption('3');
 await expect(panel.getByText('Usporediva trčanja (1)',{exact:true})).toHaveCount(0);
 await expect(panel.getByRole('heading',{name:'Sljedeće jutro'})).toHaveCount(0);
 await expect(panel).not.toContainText('San prije treninga');
 expect(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
 await page.setViewportSize({width:1440,height:950});
 await expect(panel.getByRole('heading',{name:'Izvedba sljedećeg dana'})).toBeVisible();
});

test('running comparison selects two runs and preserves unverified route warning',async({page})=>{
 await mockDashboardApi(page);const runs=[{id:'101',date:'2026-11-01',name:'Synthetic loop A',strideLength:1.2,type:'running',distanceMeters:5000,durationSeconds:1800,paceSecondsPerKm:360,avgHeartRate:120,elevationGain:20,trace:[]},{id:'102',date:'2026-11-02',name:'Synthetic loop B',type:'running',distanceMeters:5000,durationSeconds:1700,paceSecondsPerKm:340,avgHeartRate:null,elevationGain:25,trace:[]}];
 await page.route('**/api/analytics/activities?**',r=>r.fulfill({json:{ok:true,items:runs,total:2,suggestions:[]}}));
 await page.route('**/api/analytics/running-comparison',r=>r.fulfill({json:{ok:true,runs,routeStatus:'Ruta nije provjerena',warnings:['Vremenski uvjeti i podloga nisu poznati.']}}));
 await page.goto('/');await page.getByRole('tab',{name:'Trening & Load',exact:true}).click();await page.locator('#performance-trends-disclosure > summary').click();await page.locator('#running-comparison > summary').click();
 await page.locator('#compare-run-101').check();await page.locator('#compare-run-102').check();await page.getByRole('button',{name:'Usporedi trčanja',exact:true}).click();
 await expect(page.locator('#running-comparison')).toContainText('1,20 m');
 await expect(page.locator('#running-comparison')).toContainText('Ruta nije provjerena');await expect(page.locator('#running-comparison')).toContainText('Vremenski uvjeti i podloga nisu poznati.');
});

test('training response keeps same and next day fatigue apart with incomplete RPE',async({page})=>{
 const days:string[]=[];
 page.on('request',req=>{
   const url=new URL(req.url());
   if(url.pathname==='/api/analytics/training-response')days.push(url.searchParams.get('end')!);
 });
 await mockDashboardApi(page);await page.route('**/api/analytics/training-response?**',r=>r.fulfill({json:{ok:true,rows:[{id:'101',date:'2026-11-01',name:'Synthetic run',type:'running',sportGroup:'running',durationSeconds:1800,trainingLoad:30,rpe:null,nextDate:'2026-11-02',sameDayFatigue:{fatigue:2},nextDayFatigue:{fatigue:7},activitiesOnDay:2,dayCoverage:true}],groups:[{sport:'running',label:'Trčanje',activities:1,rated:0,medianRpe:null}],sports:{running:'Trčanje'},rated:0,total:1,note:'Umor je dnevni zapis.'}}));
 await page.goto('/');await page.getByRole('tab',{name:'Trening & Load',exact:true}).click();await page.locator('#weekly-plan-disclosure > summary').click();await page.locator('#training-response > summary').click();
 await expect(page.locator('#training-response')).toContainText('0/1 aktivnosti');await expect(page.locator('#training-response')).toContainText('2 aktivnosti tog dana');await expect(page.locator('#training-response')).toContainText('7 / 10');await expect(page.locator('#training-response')).toContainText('Dopuni RPE');
 await page.getByRole('tab',{name:'Prehrana',exact:true}).click();
 await page.locator('#date').fill('2026-10-28');
 await expect(page.getByRole('button',{name:'Dodaj unos · Ručak'})).toBeVisible();
 expect(days).not.toContain('2026-10-28');
 await page.getByRole('tab',{name:'Trening & Load',exact:true}).click();
 await expect.poll(()=>days.filter(day=>day==='2026-10-28').length).toBe(1);

});

test('analytics HTTP contracts reject oversized ranges and duplicate IDs without external calls',async({request})=>{
 const range='start=2000-01-01&end=2000-01-01';
 expect((await request.get(`/api/analytics/health?${range}`)).status()).toBe(200);
 expect((await request.get(`/api/analytics/health?${range}&metrics=unknown`)).status()).toBe(422);
 expect((await request.post('/api/analytics/health/fetch',{data:{start:'2000-01-01',end:'2000-01-15',metrics:['hrv']}})).status()).toBe(422);
 expect((await request.post('/api/analytics/running-comparison',{data:{activityIds:['1','1']}})).status()).toBe(422);
 expect((await request.get(`/api/analytics/nutrition-training?${range}`)).status()).toBe(200);
 const recovery=await request.get(`/api/analytics/nutrition-recovery?${range}`);
 expect(recovery.status()).toBe(200);
 expect((await recovery.json()).rows[0].before.date).toBe('1999-12-31');
 expect((await request.get('/api/analytics/nutrition-recovery?start=2000-01-01&end=2001-01-01')).status()).toBe(422);
 expect((await request.get(`/api/analytics/training-response?${range}`)).status()).toBe(200);
});

test('late health history responses cannot overwrite a newer range',async({page})=>{
 await mockDashboardApi(page);await page.route('**/api/analytics/health?**',async route=>{
  const q=new URL(route.request().url()).searchParams,start=q.get('start')!,end=q.get('end')!,metric=q.get('metrics')!;
  const count=Math.round((Date.parse(end)-Date.parse(start))/86400000)+1;
  await new Promise(resolve=>setTimeout(resolve,count===365?20:250));
  await route.fulfill({json:{ok:true,start,end,rows:[{date:start,[metric]:60,observations:{}}],coverage:{[metric]:{label:'HRV',unit:'ms',source:'Synthetic',days:1,expectedDays:count,fetchedDays:count,missingDates:[],availableStart:start,availableEnd:start,stale:false}}}}).catch(()=>{});
 });
 await page.goto('/');await page.getByRole('tab',{name:'Laboratorij',exact:true}).click();await page.locator('#lab-recovery-tab-baseline').click();await page.locator('#health-history-panel > summary').click();
 await page.getByLabel('Razdoblje zdravstvene povijesti').selectOption('90');await page.getByLabel('Razdoblje zdravstvene povijesti').selectOption('365');
 await expect(page.locator('#health-history-panel')).toContainText('1/365 dana s mjerenjem');await page.waitForTimeout(350);await expect(page.locator('#health-history-panel')).toContainText('1/365 dana s mjerenjem');
});

test('nutrition performance stays on the selected day when the Trendovi range changes',async({page})=>{
 await mockDashboardApi(page);
 const endDay='2026-11-14', beforeDay='2026-11-13';
 const requests:string[]=[];
 const diary={date:beforeDay,complete:true,nutrients:{kcal:'2200',protein:'110',fiber:'30'},
   comparableNutrients:{carbs:'210'},carbComparison:'exact',targets:{calories:'2000',carbs:'250',protein:'120',fiber:'30'}};
 const row={date:endDay,before:diary,load:50,activityCoverage:true,workouts:[{id:'1',name:'Odabrano trčanje',
   isRun:true,pace:350,pulse:132,rpe:null,referencePace:355,referenceCount:2,paceDelta:-5}]};
 const history=[{date:beforeDay,totalCalories:2500,provisional:false}];
 await page.route('**/api/nutrition/energy?**',route=>route.fulfill({json:{ok:true,data:{status:'available',date:endDay,history:[]}}}));
 await page.route('**/api/nutrition/trends/expenditure?**',route=>route.fulfill({json:{ok:true,data:{status:'available',history}}}));
 await page.route('**/api/nutrition/trends/weight?**',route=>route.fulfill({json:{ok:true,data:{status:'available',history:[]}}}));
 await page.route('**/api/nutrition/analytics?**',route=>route.fulfill({json:{ok:true,data:[]}}));
 await page.route('**/api/analytics/nutrition-recovery?**',route=>{
   requests.push(new URL(route.request().url()).search);
   return route.fulfill({json:{ok:true,rows:[row],micronutrientsBefore:[]}});
 });
 await page.setViewportSize({width:390,height:844});
 await page.goto('/');
 await page.locator('#date').fill(endDay);
 await page.getByRole('tab',{name:'Prehrana',exact:true}).click();
 await page.getByRole('link',{name:'Trendovi',exact:true}).click();
 const panel=page.locator('#nutrition-training-context');
 await expect(panel).toContainText('13. stu 2026.');
 await expect(panel).toContainText('14. stu 2026.');
 const balance=panel.getByText('Procijenjena bilanca',{exact:true}).locator('..');
 await expect(balance).toContainText('−300 kcal');
 const changed=page.waitForResponse(response=>response.url().includes('/api/nutrition/analytics?'));
 await page.getByRole('button',{name:'3 mjeseca',exact:true}).click();
 await changed;
 await expect(panel).toContainText('Odabrano trčanje');
 await expect(panel).toContainText('5 s/km brži');
 await expect(balance).toContainText('−300 kcal');
 await expect(panel.getByRole('button',{name:'Usporedi slične treninge'})).toHaveCount(0);
 expect(requests).toEqual(['?start=2026-11-14&end=2026-11-14']);
});
