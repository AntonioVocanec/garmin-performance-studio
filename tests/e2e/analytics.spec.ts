import {compareRuns,runTab} from './run-navigation';
import {test,expect,type Page} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

async function openHealthHistory(page:Page){
 await page.goto('/');
 await page.locator('.v1 [data-health="hrv"]').click();
 const dialog=page.locator('dialog.v1-history');
 await expect(dialog).toBeVisible();
 return dialog;
}

test('health history uses dated HRV, exposes gaps and preserves keyboard access on mobile',async({page})=>{
 await page.setViewportSize({width:390,height:844});await mockDashboardApi(page);
 const spans:number[]=[];
 await page.route('**/api/analytics/health?**',async route=>{
  const q=new URL(route.request().url()).searchParams;
  const start=q.get('start')!,end=q.get('end')!,metric=q.get('metrics')!;
  spans.push(1+(Date.parse(end)-Date.parse(start))/86400000);
  await route.fulfill({json:{ok:true,start,end,rows:[{date:start,[metric]:50},{date:end,[metric]:63}],
    coverage:{[metric]:{missingDates:[beforeDay(end)]}}}});
 });
 const dialog=await openHealthHistory(page);
 await dialog.locator('[data-hx-span="90"]').click();
 await expect(dialog).toContainText('Za 1 od 90 dana');
 expect(spans).toContain(90);
 const plot=dialog.locator('.hx-plot');
 await plot.press('Home');await expect(dialog.locator('.hx-top')).toContainText('50 ms');
 await plot.press('ArrowRight');await expect(dialog.locator('.hx-top')).toContainText('Nema mjerenja');
 await expect(dialog.locator('[data-hx-refresh]')).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBeTruthy();
});
function beforeDay(day:string){return new Date(Date.parse(day+'T12:00Z')-86400000).toISOString().slice(0,10)}

test('overview presents daily signals once and opens visual ranges on demand',async({page})=>{
 let calls=0;
 await mockDashboardApi(page);
 await page.route('**/api/analytics/health?**',route=>{
  calls++;
  const q=new URL(route.request().url()).searchParams;
  return route.fulfill({json:{ok:true,start:q.get('start'),end:q.get('end'),rows:[],coverage:{hrv:{missingDates:[]}}}});
 });
 await page.goto('/');
 const overview=page.locator('#dashboard-view-overview');
 const measures=overview.locator('.v1-metrics [data-health]:visible');
 await expect(measures).toHaveCount(6);
 expect(await measures.evaluateAll(nodes=>new Set(nodes.map(n=>n.getAttribute('data-health'))).size)).toBe(6);
 await expect(overview.locator('#daily-signals,#recovery-contributions')).toHaveCount(0);
 await expect(overview.locator('.v1-metrics [data-health="hrv"]')).toHaveCount(1);
 expect(calls).toBe(0);
 await overview.locator('[data-health="hrv"]').click();
 const dlg=overview.locator('dialog.v1-history');
 await expect(dlg).toBeVisible();
 await expect(dlg.locator('[data-hx-span]')).toHaveCount(4);
 await dlg.locator('[data-hx-span="28"]').click();
 await expect.poll(()=>calls).toBeGreaterThan(0);
 await page.keyboard.press('Escape');
 await expect(dlg).toBeHidden();
});

function trainingNutritionFixture(day:string, options:{missing?:boolean;mixed?:boolean;slower?:boolean;recordedCarbs?:{value:string;entries:number;comparable:number}}={}){
 const before = new Date(day+'T12:00Z');
 before.setUTCDate(before.getUTCDate()-1);
 const metric=(value:string|null,unit:string)=>({value,knownSum:value,unit,covered:value===null?0:1,total:1,estimated:false});
 const raw=options.recordedCarbs;
 const carbs={...metric(options.missing||raw?null:'210','g'),
   ...(raw?{total:raw.entries,covered:raw.comparable,knownSum:raw.comparable?'0':null,estimated:raw.comparable>0}:{}),
   recorded:{...metric(options.missing?null:raw?.value??'210','g'),covered:raw?.entries??(options.missing?0:1)}};
 const food={date:before.toISOString().slice(0,10),complete:!options.missing,entryCount:raw?.entries??1,
   metrics:{kcal:metric('2200','kcal'),carbs},
   contributions:{carbs:[{name:'Zobene pahuljice',meal:'breakfast',carbs:'48',kcal:'310',estimated:false,carbsEstimated:false}],kcal:[]}};
 const context={metrics:{sleepSeconds:{reference:{current:25200,median28d:25800,unit:'s'}}},
   previousTraining:{date:food.date,load:40,activityCoverage:true,activityCount:1}};
 const run={id:'101',name:'Odabrano trčanje',date:day,type:'running',isRun:true,
   paceSecondsPerKm:options.slower?374:350,avgHeartRate:132,rpe:3};
 const nutrition={
   kcal:{current:food.metrics.kcal,reference:2000,delta:options.missing?null:200,availableDays:3,referenceDays:4,estimatedDays:0,reason:null as string|null},
   carbs:{current:food.metrics.carbs,reference:raw?null:170,delta:options.missing||raw?null:40,
     availableDays:raw?0:2,referenceDays:4,estimatedDays:raw?0:1,reason:(raw?'incomplete_current_nutrient':null) as string|null}};
 const comparison={metric:'paceSecondsPerKm',count:4,distinctDates:3,current:run.paceSecondsPerKm,reference:362,
   contextComparison:{load:{reference:55,knownDates:3,totalDates:3,delta:-15},sleepSeconds:{reference:29880,knownDates:3,totalDates:3,delta:-4680}},
   delta:options.slower?12:-12,unit:'s/km',status:'available',mad:2,notable:true,nutrition,references:[
    {run:{...run,id:'102',name:'Ranije slično trčanje',paceSecondsPerKm:362},food,context}
   ]};
 const pulse={...comparison,metric:'avgHeartRate',current:132,reference:128,delta:options.mixed?4:null,unit:'bpm',
   notable:!!options.mixed,status:options.mixed?'available':'noReference',count:options.mixed?3:0,
   distinctDates:options.mixed?3:0,references:[]};
 return {ok:true,date:day,start:food.date,windowDays:7,food,context,coverage:{completeDays:5,expectedDays:7,selectedDayComplete:true},
   workouts:[{run,groups:[comparison,pulse],mixed:!!options.mixed,method:'prior7-run-match-v1'},
     {run:{...run,id:'103',name:'Drugo trčanje',avgHeartRate:null},groups:[{...comparison,delta:null,count:0,distinctDates:0,
       notable:false,status:'noReference',references:[]},{...pulse,delta:null,count:0,distinctDates:0,notable:false,status:'missingCurrent'}],mixed:false}]};
}

const runPanel = (page:Page) => page.locator('#dashboard-view-performance section#run-analysis #run-analysis-panel');

async function openRunAnalysis(page:Page){
 await page.getByRole('tab',{name:'Trening & Load',exact:true}).click();
 await page.locator('.quick-nav-links').getByRole('link',{name:'Analiza trčanja',exact:true}).click();
 await expect(page).toHaveURL(/#run-analysis$/);
}

test('training nutrition labels the result and keeps reference nutrition and selections together',async({page},info)=>{
 await mockDashboardApi(page);
 const calls:string[]=[];
 await page.route('**/api/analytics/training-nutrition?**',route=>{
   const day=new URL(route.request().url()).searchParams.get('day')!;
   calls.push(day);
   return route.fulfill({json:trainingNutritionFixture(day,day==='2026-11-01'?{mixed:true}:{slower:true,missing:true})});
 });
 await page.setViewportSize({width:320,height:820});
 await page.goto('/');await page.locator('#date').fill('2026-11-01');await page.locator('#date').press('Tab');
 await openRunAnalysis(page);
 const panel=runPanel(page);
 await compareRuns(panel,'similar');
 await expect(panel).toContainText('Mješovit rezultat');
 await expect(panel).toContainText('Osjetno brži · 12 s/km');
 await expect(panel).toContainText('Osjetno viši · 4 bpm');
 await expect(panel).toContainText('2 od 4 dnevnika');
 await expect(panel).toContainText('San uoči trčanja · 01. 11. 7 h 0 min');
 await expect(panel).toContainText('1 h 18 min manje od medijana');
 await expect(panel).toContainText('Potpuni dnevnici prije sličnih trčanja · 2/4');
 await expect(panel.getByRole('complementary',{name:'Zajedničko tumačenje'})).not.toContainText('40 g više od medijana');
 expect(await panel.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
 await panel.evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
 await page.screenshot({path:info.outputPath('training-320.png'),animations:'disabled'});
 await panel.getByText('Referentna trčanja, dnevnik i pokrivenost',{exact:true}).click();
 await expect(panel.getByRole('link',{name:'Ranije slično trčanje'})).toBeVisible();
 await expect(panel).toContainText('Zobene pahuljice · 48 g');
 await expect(panel).toContainText('15 manje od medijana');
 await expect(panel).toContainText('Trajanje sna · 7 h 0 min · osobni medijan 7 h 10 min');
 const select=panel.getByRole('combobox',{name:'Odaberi trčanje',exact:true});
 await select.selectOption('103');
 await compareRuns(panel,'similar');
 await expect(panel).toContainText('Nedostaje aktualno mjerenje');
 await expect(panel).toContainText('Nema prihvaćenih referenci');
 await runTab(panel,'Pregled');
 await panel.getByRole('link',{name:'Detalji aktivnosti'}).click();
 await expect(page).toHaveURL(/#activity-details$/);
 await page.goBack();
 await expect(select).toHaveValue('103');
 await expect(page.locator('#date')).toHaveValue('2026-11-01');
 await page.setViewportSize({width:1440,height:950});
 await page.locator('#date').fill('2026-11-02');await page.locator('#date').press('Tab');
 await compareRuns(panel,'similar');
 await expect(panel).toContainText('Osjetno sporiji · 12 s/km');
 await expect(panel).not.toContainText('Mješovit rezultat');
 await expect(panel.getByRole('link',{name:'Otvori prethodni dnevnik'})).toBeVisible();
 await panel.getByRole('link',{name:'Otvori prethodni dnevnik'}).click();
 await expect(page.locator('#date')).toHaveValue('2026-11-01');
 expect(calls.filter(day=>day==='2026-11-02')).toHaveLength(1);
});

test('run analysis retains recorded carbohydrates when the comparison lacks coverage',async({page},info)=>{
 await page.setViewportSize({width:390,height:844});
 await mockDashboardApi(page);
 const days={
  '2026-07-08':{value:'309.8',entries:9,comparable:1},
  '2026-07-09':{value:'436',entries:14,comparable:0}
 };
 await page.route('**/api/nutrition/diary?**',route=>{
  const date=new URL(route.request().url()).searchParams.get('date')!;
  const nutrients={kcal:'2929.2',protein:'126',carbs:days[date as keyof typeof days]?.value??null,fiber:'24',fat:'80'};
  return route.fulfill({json:{ok:true,data:{date,complete:true,entries:[],nutrients,
   targets:{calories:3226,carbs:444},comparableNutrients:{...nutrients,carbs:null}}}});
 });
 await page.route('**/api/analytics/training-nutrition?**',route=>{
  const day=new URL(route.request().url()).searchParams.get('day')!;
  const previous=day==='2026-07-09'?'2026-07-08':'2026-07-09';
  return route.fulfill({json:trainingNutritionFixture(day,{recordedCarbs:days[previous]})});
 });
 await page.goto('/');
 const input=page.locator('#date');
 const panel=runPanel(page);
 for(const [runDay,display,coverage,previous] of [
  ['2026-07-09','309,8','9 od 9','2026-07-08'],
  ['2026-07-10','436','14 od 14','2026-07-09']
 ]){
  await openRunAnalysis(page);
  await input.fill(runDay);
  await input.press('Tab');
  await compareRuns(panel,'similar');
  await expect(panel).toContainText('Medijan prema dnevnicima '+display+' g · 1 od 1 dnevnika');
  await expect(panel).toContainText('Ugljikohidrati upisani u '+coverage+' unosa.');
  await expect(panel).toContainText('Izvori mogu različito računati vlakna.');
  await expect(panel).not.toContainText('Najmanje 0 g');
  await expect(panel).not.toContainText('više od medijana dostupnih dnevnika');
  const link=panel.getByRole('link',{name:'Otvori prethodni dnevnik'});
  await link.scrollIntoViewIfNeeded();
  await page.screenshot({path:info.outputPath(runDay+'-mobilni.png')});
  await link.click();
  await expect(input).toHaveValue(previous);
  await expect(page.getByRole('article',{name:'Energija'}).locator('.macro.carbs strong')).toHaveText(display.split(',')[0]+' / 444 g');
 }
});

test('nutrition result ignores a delayed selection and provides mobile and desktop evidence',async({page},info)=>{
 await mockDashboardApi(page);
 const screenshots=process.env.QA_REVIEW_DIR;
 const cases=[
  {day:'2026-11-11',name:'brze',label:'Osjetno brži · 12 s/km',options:{}},
  {day:'2026-11-12',name:'sporije',label:'Osjetno sporiji · 12 s/km',options:{slower:true,missing:true}},
  {day:'2026-11-13',name:'mjesovito',label:'Mješovit rezultat',options:{mixed:true}}
 ];
 let release!:()=>void;
 const wait=new Promise<void>(resolve=>{release=resolve});
 let held=false;
 await page.route('**/api/analytics/training-nutrition?**',async route=>{
  const day=new URL(route.request().url()).searchParams.get('day')!;
  if(day==='2026-11-10'){
   held=true;await wait;
   await route.fulfill({json:trainingNutritionFixture(day,{slower:true})}).catch(()=>{});
  }else{
   const fixture=trainingNutritionFixture(day,cases.find(c=>c.day===day)?.options);
   if(day==='2026-11-12')fixture.workouts[0].groups[0].nutrition.carbs.reason='unconfirmed_current_diary';
   await route.fulfill({json:fixture});
  }
 });
 const dateInput=page.locator('#date');
 const change=async(day:string)=>{await dateInput.fill(day);await dateInput.press('Tab');};
 const panel=runPanel(page);
 await page.goto('/');
 await change('2026-11-10');
 await openRunAnalysis(page);
 await expect.poll(()=>held).toBe(true);
 try{
  await change(cases[0].day);
  await compareRuns(panel,'similar');
  await expect(panel).toContainText(cases[0].label);
 }finally{release();}
 await expect(panel.getByText(/^2026-11-10 · .*min\/km/)).toHaveCount(0);
 for(const [width,height] of [[390,844],[1366,960]]){
  await page.setViewportSize({width,height});
  for(const entry of cases){
   await change(entry.day);
   await compareRuns(panel,'similar');
   await expect(panel).toContainText(entry.label);
   if(entry.name==='sporije')await expect(panel).toContainText('Prethodni dnevnik još nije potvrđen.');
   if(screenshots&&info.project.name==='chromium'){
    await panel.evaluate(ref=>ref.scrollIntoView({block:'start',behavior:'instant'}));
    await page.screenshot({path:screenshots+'/'+entry.name+'-'+width+'.png'});
   }
  }
  await panel.getByRole('combobox',{name:'Odaberi trčanje',exact:true}).selectOption('103');
  await compareRuns(panel,'similar');
  await expect(panel).toContainText('Nedostaje aktualno mjerenje');
  if(screenshots&&info.project.name==='chromium'){
   await panel.evaluate(ref=>ref.scrollIntoView({block:'start',behavior:'instant'}));
   await page.screenshot({path:screenshots+'/nedostupno-'+width+'.png'});
  }
 }
});

test.describe('Trening & Load V3',()=>{
 // These two scenarios intercept analytics requests at page level.
 test.use({serviceWorkers:'block',reducedMotion:'reduce'});

 test('running comparison selects two runs and preserves unverified route warning',async({page})=>{
  await mockDashboardApi(page);const runs=[{id:'101',date:'2026-11-01',name:'Synthetic loop A',strideLength:1.2,type:'running',distanceMeters:5000,durationSeconds:1800,paceSecondsPerKm:360,avgHeartRate:120,elevationGain:20,trace:[]},{id:'102',date:'2026-11-02',name:'Synthetic loop B',type:'running',distanceMeters:5000,durationSeconds:1700,paceSecondsPerKm:340,avgHeartRate:null,elevationGain:25,trace:[]}];
  await page.route('**/api/analytics/activities?**',r=>r.fulfill({json:{ok:true,items:runs,total:2,suggestions:[]}}));
  await page.route('**/api/analytics/running-comparison',r=>r.fulfill({json:{ok:true,runs,routeStatus:'Ruta nije provjerena',warnings:['Vremenski uvjeti i podloga nisu poznati.']}}));
  await page.goto('/');await page.getByRole('tab',{name:'Trening & Load',exact:true}).click();await page.locator('.quick-nav [href="#running-comparison"]').click();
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
  await page.goto('/');await page.getByRole('tab',{name:'Trening & Load',exact:true}).click();await page.locator('.quick-nav [href="#training-trends"]').click();await page.locator('#ps-training-trends-menu [data-part=weekly]').click();await page.locator('#training-response > summary').click();
  await expect(page.locator('#training-response')).toContainText('0/1 aktivnosti');await expect(page.locator('#training-response')).toContainText('2 aktivnosti tog dana');await expect(page.locator('#training-response')).toContainText('7 / 10');await expect(page.locator('#training-response')).toContainText('Dopuni RPE');
  await page.getByRole('tab',{name:'Prehrana',exact:true}).click();
  await page.locator('#date').fill('2026-10-28');
  await expect(page.getByRole('button',{name:'Dodaj unos · Ručak'})).toBeVisible();
  expect(days).not.toContain('2026-10-28');
  await page.getByRole('tab',{name:'Trening & Load',exact:true}).click();
  await expect.poll(()=>days.filter(day=>day==='2026-10-28').length).toBe(1);

 });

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
 await mockDashboardApi(page);
 let release!:()=>void;
 const wait=new Promise<void>(resolve=>release=resolve);
 await page.route('**/api/analytics/health?**',async route=>{
  const q=new URL(route.request().url()).searchParams,start=q.get('start')!,end=q.get('end')!,metric=q.get('metrics')!;
  const count=1+(Date.parse(end)-Date.parse(start))/86400000;
  if(count===28)await wait;
  await route.fulfill({json:{ok:true,start,end,rows:[{date:start,[metric]:count===90?66:44}],coverage:{[metric]:{missingDates:[]}}}}).catch(()=>{});
 });
 const dlg=await openHealthHistory(page);
 const slow=page.waitForRequest(r=>{
   const q=new URL(r.url()).searchParams;
   return r.url().includes('/analytics/health?')&&Date.parse(q.get('end')!)-Date.parse(q.get('start')!)===27*86400000;
 });
 await dlg.locator('[data-hx-span="28"]').click();await slow;
 await dlg.locator('[data-hx-span="90"]').click();
 await expect(dlg.locator('.hx-plot')).toHaveAttribute('aria-valuemax','90');
 release();
 await dlg.locator('.hx-plot').press('Home');
 await expect(dlg.locator('.hx-top')).toContainText('66 ms');
 await expect(dlg.locator('[data-hx-span="90"]')).toHaveAttribute('aria-pressed','true');
});

test('nutrition trends leave run analysis unloaded and preserve its date when the range changes',async({page})=>{
 await mockDashboardApi(page);
 const endDay='2026-11-14';
 const requests:string[]=[];
 const patterns:string[]=[];
 page.on('request',req=>{
   if(new URL(req.url()).pathname==='/api/analytics/nutrition-patterns')patterns.push(req.url());
 });
 await page.route('**/api/nutrition/trends/expenditure?**',route=>route.fulfill({json:{ok:true,data:{status:'available',history:[]}}}));
 await page.route('**/api/nutrition/trends/weight?**',route=>route.fulfill({json:{ok:true,data:{status:'available',history:[]}}}));
 await page.route('**/api/nutrition/analytics?**',route=>route.fulfill({json:{ok:true,data:[]}}));
 await page.route('**/api/analytics/training-nutrition?**',route=>{
   requests.push(new URL(route.request().url()).search);
   return route.fulfill({json:trainingNutritionFixture(endDay)});
 });
 await page.setViewportSize({width:390,height:844});
 await page.goto('/#nutrition-trends');
 await expect(page.getByRole('tab',{name:'Prehrana',exact:true})).toHaveAttribute('aria-selected','true');
 await page.locator('#date').fill(endDay);
 const nutrition=page.locator('#dashboard-view-nutrition');
 await expect(nutrition.getByRole('button',{name:'3 mjeseca',exact:true})).toBeVisible();
 await expect(nutrition.locator('#nutrition-training-context, #run-analysis, #run-analysis-panel')).toHaveCount(0);
 await expect(nutrition).not.toContainText(/Prehrana oko treninga|Analiza trčanja/);
 await expect(page.locator('#run-analysis-panel')).toBeHidden();
 expect(requests).toEqual([]);
 const changed=page.waitForResponse(response=>response.url().includes('/api/nutrition/analytics?'));
 await page.getByRole('button',{name:'3 mjeseca',exact:true}).click();
 await changed;
 await expect(page.locator('#date')).toHaveValue(endDay);
 expect(requests).toEqual([]);
 expect(patterns).toEqual([]);
 await openRunAnalysis(page);
 const panel=runPanel(page);
 await runTab(panel,'Pokazatelji');
 await expect(panel.locator('.intake summary')).toContainText('13. 11.');
 await compareRuns(panel,'similar');
 await expect(panel).toContainText('Odabrano trčanje');
 await expect(panel).toContainText('Osjetno brži · 12 s/km');
 expect(requests).toEqual(['?day=2026-11-14&window=auto']);
 expect(patterns).toEqual([]);
});

test('the retired nutrition training address opens the visible analysis after Activities',async({page})=>{
 await mockDashboardApi(page);
 const calls:string[]=[];
 await page.route('**/api/analytics/training-nutrition?**',route=>{
   const day=new URL(route.request().url()).searchParams.get('day')!;
   calls.push(day);
   return route.fulfill({json:trainingNutritionFixture(day)});
 });
 await page.goto('/#nutrition-training-context');
 await expect(page).toHaveURL(/#run-analysis$/);
 await expect(page.getByRole('tab',{name:'Trening & Load',exact:true})).toHaveAttribute('aria-selected','true');
 const link=page.locator('.quick-nav-links a[href="#activity-details"] + a[href="#run-analysis"]');
 await expect(link).toHaveText('Analiza trčanja');
 await expect(link).toHaveAttribute('aria-current','location');
 const section=page.locator('#dashboard-view-performance section#run-analysis');
 await expect(section.getByText('Analiza trčanja',{exact:true})).toBeVisible();
 await expect(runPanel(page).getByRole('combobox',{name:'Odaberi trčanje'})).toBeInViewport();
 await compareRuns(runPanel(page),'similar');
 await expect(runPanel(page).getByLabel('Usporedno razdoblje')).toBeVisible();
 expect(calls).toEqual([await page.locator('#date').inputValue()]);
});

test('fuel context keeps newest window, a single source without misleading goal percentages',async({page},info)=>{
 await mockDashboardApi(page);
 const calls:string[]=[];
 let release=()=>{};
 const pending=new Promise<void>(resolve=>{release=resolve});
 await page.route('**/api/analytics/training-nutrition?**',async route=>{
  const params=new URL(route.request().url()).searchParams;
  const value=params.get('window')!;
  calls.push(value);
  const day=params.get('day')!;
  const result=trainingNutritionFixture(day,{recordedCarbs:{value:'324.1',entries:11,comparable:1}});
  Object.assign(result.food,{targets:{carbs:437}});
  Object.assign(result.food.metrics.carbs,{knownSum:'0.8'});
  const selected=result.workouts[0];
  Object.assign(selected.run,{review:{rpe:3,rpeSource:'Garmin',feel:100,feelSource:'Garmin'},
   plan:{status:'matched',intent:'easy',title:'Easy Run'}});
  Object.assign(selected,{windowDays:value==='auto'?28:Number(value),verdict:'similar',mixed:false});
  for(const g of selected.groups){
   Object.assign(g,{notable:false,delta:g.metric==='avgHeartRate'?-1:2.5,reference:g.metric==='avgHeartRate'?133:347.5,count:1,distinctDates:1,
    carbBasis:'recordedCarbs',threshold:g.metric==='avgHeartRate'?3:5,samePurpose:1});
   Object.assign(g.nutrition,{recordedCarbs:{...g.nutrition.carbs,delta:14.1,reference:310,availableDays:1,
     referenceDays:1,reason:null,basis:'recorded'}});
  }
  if(value==='56')await pending;
  await route.fulfill({json:result}).catch(()=>{});
 });
 await page.route('**/api/analytics/nutrition-patterns?**',async route=>{
  const response=await route.fetch();
  const data=await response.json();
  data.performancePatterns=[{metric:'paceSecondsPerKm',nutrient:'recordedCarbs',runDays:14,nutritionDays:12,
   contextDays:10,pairs:5,spanDays:21,direction:'lowerAfterHigher',counts:{lowerAfterHigher:4,neutral:1,higherAfterHigher:0},
   evidence:[{day:'2026-12-10',prior:'2026-12-03',intake:310,priorIntake:245,delta:-6}]}];
  await route.fulfill({json:data});
 });
 await page.goto('/#run-analysis');
 const panel=runPanel(page);
 const period=panel.getByLabel('Usporedno razdoblje');
 await expect(panel).toContainText('Vrlo snažno');
 await expect(panel).toContainText('3/10');
 await expect(panel).toContainText('Lagano trčanje');
 await compareRuns(panel,'similar');
 await expect(panel).toContainText('prethodnih 28 dana');
 await expect(panel).not.toContainText('Mješovit rezultat');
 await expect(panel.getByRole('complementary',{name:'Zajedničko tumačenje'})).toHaveCount(1);
 await expect(panel).toContainText('Potpuni dnevnici prije sličnih trčanja · 1/1');
 await expect(panel).not.toContainText('0,8 g');
 await expect(panel).not.toContainText('% prema dnevniku');
 await expect(panel).not.toContainText('74 %');
 await expect(panel.getByText(/Medijan prema dnevnicima/)).toHaveCount(1);
 await runTab(panel,'Pokazatelji');
 await panel.locator('.intake > summary').click();
 await expect(panel).toContainText('EU · 1/11');
 await expect(panel.locator('.intake')).not.toContainText('74 %');
 await compareRuns(panel,'similar');
 await period.selectOption('7');
 await expect(panel).toContainText('prethodnih 7 dana');
 try{
  await period.selectOption('56');
  await expect.poll(()=>calls.includes('56')).toBe(true);
  await period.selectOption('84');
  await expect(panel).toContainText('prethodnih 84 dana');
 }finally{release()}
 await expect(period).toHaveValue('84');
 await panel.getByRole('button',{name:'Obrasci prehrane'}).click();
 await expect(page).toHaveURL(/#nutrition-trends$/);
 const history=page.locator('#nutrition-root .nutrition-details');
 await expect(history).toContainText('brži tempo u 4 od 5 parova');
 await history.getByText('Upareni treninzi',{exact:true}).click();
 await expect(history).toContainText('245 → 310 g');
 for(const width of [320,360,390,430,768,1366,1920]){
  await page.setViewportSize({width,height:900});
  expect(await history.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
  if(width===390||width===1366){
   await history.evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
   await page.screenshot({path:info.outputPath('fuel-'+width+'.png')});
  }
 }
 expect(calls).toEqual(['auto','7','56','84']);
 await page.unrouteAll({behavior:'wait'});
});

for (const width of [390,1366]) test('R52 sport selection stays named when its last activity is outside shorter period '+width,async({page})=>{
 await page.setViewportSize({width,height:900});await page.clock.setFixedTime(new Date('2026-04-17T10:00:00Z'));await mockDashboardApi(page);
 await page.route('**/api/analytics/training-response?**', r=>{
   const args=new URL(r.request().url()).searchParams;
   const wide=args.get('start')==='2026-01-18';
   const template={type:'running',sportGroup:'running',durationSeconds:600,trainingLoad:10,rpe:null,nextDate:'2026-04-04',sameDayFatigue:null,nextDayFatigue:null,activitiesOnDay:1,dayCoverage:true};
   const listed=[{...template,id:'904',name:'Correction witness',date:'2026-04-03'},...(wide?[{...template,id:'921',type:'lap_swimming',sportGroup:'swimming',name:'R52 swimming February',date:'2026-02-13'}]:[])];
   const filter=args.get('sport');const rows=listed.filter(row=>!filter||row.sportGroup===filter);
   return r.fulfill({json:{ok:true, rows, groups:[],sports:wide?{running:'Trcanje',swimming:'Plivanje'}:{running:'Trcanje'},rated:0,total:rows.length,note:'',expectedDays:wide?90:28,coveredDays:wide?90:28}});
 });
 await page.goto('/#training-trends');await page.locator('#training-trends [data-part=weekly]').click();
 const panel=page.locator('#training-response');await panel.locator('summary').click();
 const span=panel.getByRole('combobox',{name:'Razdoblje',exact:true});const sport=panel.getByRole('combobox',{name:'Sport',exact:true});
 await span.selectOption('90');await expect(sport.locator('option[value=swimming]')).toBeAttached();await sport.selectOption('swimming');await expect(panel.getByRole('row').filter({hasText:'R52 swimming February'})).toBeVisible();
 const waits=page.waitForResponse(r=>r.url().includes('/api/analytics/training-response?')&&r.url().includes('start=2026-03-21')&&r.url().includes('sport=swimming')&&r.status()===200);
 await span.selectOption('28');const reply=await(await waits).json();expect(reply.total).toBe(0);expect(Object.keys(reply.sports)).toContain('running');expect(Object.keys(reply.sports)).not.toContain('swimming');
 await expect(panel.getByText(/0\/0 aktivnosti u dostupnoj arhivi\./)).toBeVisible();
 const shown=await sport.evaluate((el:HTMLSelectElement)=>({value:el.value,index:el.selectedIndex,displayed:el.selectedOptions[0]?.textContent??null,options:[...el.options].map(x=>[x.value,x.text])}));
 expect(shown.value).toBe('swimming');expect(shown.displayed).toBe('Plivanje');
 await span.selectOption('90');await expect(panel.getByRole('row').filter({hasText:'R52 swimming February'})).toBeVisible();await expect(sport.locator('option[value=swimming]')).toHaveCount(1);await expect(sport).toHaveValue('swimming');
 await span.selectOption('28');await expect(panel.getByText(/0\/0 aktivnosti u dostupnoj arhivi\./)).toBeVisible();await expect(sport).toHaveValue('swimming');
 await sport.selectOption('running');await expect(panel.getByRole('row').filter({hasText:'Correction witness'})).toBeVisible();await expect(sport).toHaveValue('running');await expect(sport.locator('option[value=swimming]')).toHaveCount(0);
 await sport.selectOption('');await expect(panel.getByRole('row').filter({hasText:'Correction witness'})).toBeVisible();await expect(sport).toHaveValue('');
})

for (const width of [390,1366]) test('R53 verified zero is not missing prior mileage, weekly summary '+width,async({page})=>{
  const day='2026-09-10';
  await page.setViewportSize({width,height:900});await page.clock.setFixedTime(new Date(day+'T12:00Z'));await mockDashboardApi(page);
  await page.route('**/api/analytics/training-log?*',route=>{
    const current=new URL(route.request().url()).searchParams.get('day')!;
    const coverage=Object.fromEntries(Array.from({length:14},(_,i)=>[new Date(Date.parse(current)-86400000*i).toISOString().slice(0,10),true]));
    const row={id:'9901',date:current,type:'running',name:'R53 testna aktivnost',isRun:true,isSauna:false,distanceMeters:5010,durationSeconds:1700,trainingLoad:44};
    return route.fulfill({json:{ok:true,date:current,coverage,activities:[row],history:[]}});
  });
  await page.goto('/#training-load');const host=page.locator('#ps-summary');
  await expect(host.locator('.ps-latest')).toContainText('R53 testna aktivnost');
  await expect(host.locator('.load-summary-week-note')).toContainText(/0 km.+postot/i);
  await expect(host.locator('.load-summary-week-note')).not.toContainText(/Nema potpune usporedbe/i);
});
for (const width of [390,1366]) test('R53 two effort observations from one date count activities for both axes '+width,async({page})=>{
  const date='2026-09-10';await page.setViewportSize({width,height:900});await page.clock.setFixedTime(new Date(date+'T12:00Z'));await mockDashboardApi(page);
  const items=[
    {id:'9901',name:'Jutarnje trčanje',type:'running',sportGroup:'running',durationSeconds:1700,trainingLoad:44,rpe:0,rpeSource:'manual'},
    {id:'9902',name:'Večernja vožnja',type:'road_biking',sportGroup:'cycling',durationSeconds:900,trainingLoad:17,rpe:6,rpeSource:'Garmin'}];
  await page.route('**/api/analytics/training-response?**',r=>r.fulfill({json:{ok:true,rows:items.map(x=>({...x,date,nextDate:'2026-09-11',sameDayFatigue:null,nextDayFatigue:null,activitiesOnDay:2,dayCoverage:true})),groups:[],sports:{running:'Trčanje',cycling:'Biciklizam'},total:2,rated:2,note:'',expectedDays:28,coveredDays:28}}));
  await page.goto('/#training-trends');await page.locator('#training-trends [data-part=weekly]').click();const panel=page.locator('#training-response');await panel.locator('summary').click();
  const cap=panel.locator('[data-chart-context-for="training-response-chart"]'),chart=panel.locator('#training-response-chart');
  await expect(cap).toContainText(/Aktivnosti s oba mjerenja:\s*2/i);await expect(cap).not.toContainText(/lokalni RPE/i);
  await expect(chart).toHaveAttribute('aria-description',/jednu aktivnost/i);
  const table=panel.locator('[data-chart-inspector-for="training-response-chart"]');await table.locator('summary').click();
  await expect(table.locator('tbody tr')).toHaveCount(2);
  await panel.getByRole('combobox',{name:'Os usporedbe RPE'}).selectOption('durationSeconds');
  await expect(cap).toContainText(/Aktivnosti s oba mjerenja:\s*2/i);await expect(cap).toContainText('Trajanje');await expect(table.locator('tbody tr')).toHaveCount(2);
});

test('R53 confirmed zero weeks stay distinct from gaps and an ordinary percentage',async({page})=>{
  const date='2026-09-10', shift=(i:number)=>new Date(Date.parse(date)-86400000*i).toISOString().slice(0,10);
  let mode:'zero'|'missing'|'positive'='zero';
  await page.clock.setFixedTime(new Date(date+'T12:00Z'));await mockDashboardApi(page);
  await page.route('**/api/analytics/training-log?*',route=>{
    const row=(id:string,d:string,meters:number)=>({id,date:d,name:'R53 '+id,type:'running',isRun:true,isSauna:false,distanceMeters:meters,durationSeconds:1200,elevationGain:0,trainingLoad:18});
    const coverage=Object.fromEntries(Array.from({length:14},(_,i)=>[shift(i),mode!=='missing'||i!==8]));
    return route.fulfill({json:{ok:true,date,coverage,activities:mode==='positive'?[row('9911',date,6000),row('9912',shift(8),5000)]:[],history:[]}});
  });
  await page.goto('/#training-load');const note=page.locator('#ps-summary .load-summary-week-note');
  await expect(note).toContainText(/oba.{0,30}0 km/i);await expect(note).not.toContainText('%');
  mode='missing';await page.reload();await expect(note).toContainText('Usporedba kilometraže nije dostupna.');await expect(note).not.toContainText('%');
  mode='positive';await page.reload();await expect(note).toContainText(/\+20(?:,0)?\s*%/);
});

const R54MockRows=Array.from({length:52},(_,i)=>({id:String(541001+i),date:'2026-12-09',name:'R54Page '+String(i+1).padStart(2,'0'),type:'running',distanceMeters:5000,durationSeconds:1800,paceSecondsPerKm:360,avgHeartRate:140,elevationGain:0}));
function r54Page(url:string){const q=new URL(url).searchParams;const rows=R54MockRows.filter(x=>x.name.toLowerCase().includes((q.get('q')||'').toLowerCase()));const off=Number(q.get('offset')||0);return {ok:true,items:rows.slice(off,off+50),total:rows.length,suggestions:[]}}
for (const width of [390,1366]) test('R54 durable running picker keeps the confirmed page on a failed next request '+width,async({page})=>{
 await page.setViewportSize({width,height:900});await page.clock.setFixedTime(new Date('2026-12-10T12:00Z'));await mockDashboardApi(page);
 let refuse=true;await page.route('**/api/analytics/activities?**',r=>{
  const q=new URL(r.request().url()).searchParams;
  if(refuse && q.get('q')==='R54Page' && q.get('offset')==='50')return r.fulfill({status:503,json:{detail:'R54 temporary local response'}});
  return r.fulfill({json:r54Page(r.request().url())});
 });
 await page.goto('/#running-comparison');const host=page.locator('#running-comparison'),search=host.locator('form input'),submit=host.locator('form button');
 await search.fill('R54Page');await submit.click();
 const rows=host.locator('.analytics-row label'),next=host.getByRole('button',{name:/Sljede[cć]e/}),pager=next.locator('..');
 await expect(rows).toHaveCount(50);await expect(pager).toContainText('1–50 od 52');
 const ids=await rows.allTextContents();
 const fault=page.waitForResponse(r=>r.url().includes('/api/analytics/activities?')&&r.status()===503);
 await next.click();await fault;await expect(host.locator('.analytics-error')).toBeVisible();
 const label=await pager.innerText();console.log('PAGER ERROR',width,JSON.stringify({label,rows:await rows.count(),same:JSON.stringify(await rows.allTextContents())===JSON.stringify(ids)}));
 expect(label).toContain('1–50 od 52');await expect(next).toBeEnabled();await expect(pager.getByRole('button',{name:'Prethodno'})).toBeDisabled();
 refuse=false;await next.click();await expect(rows).toHaveCount(2);await expect(pager).toContainText('51–52 od 52');expect((await rows.allTextContents()).some(v=>ids.includes(v))).toBe(false);await expect(next).toBeDisabled();
 await pager.getByRole('button',{name:'Prethodno'}).click();await expect(rows).toHaveCount(50);await expect(pager).toContainText('1–50 od 52');expect(await rows.allTextContents()).toEqual(ids);
});
for (const width of [390,1366]) test('R54 durable failed changed running search does not show unrelated selectable runs '+width,async({page})=>{
 await page.setViewportSize({width,height:900});await page.clock.setFixedTime(new Date('2026-12-10T12:00Z'));await mockDashboardApi(page);
 let refuse=true;await page.route('**/api/analytics/activities?**',r=>refuse&&new URL(r.request().url()).searchParams.get('q')==='R54Else'?r.fulfill({status:503,json:{detail:'R54 local search failed'}}):r.fulfill({json:r54Page(r.request().url())}));
 await page.goto('/#running-comparison');const host=page.locator('#running-comparison'),search=host.locator('form input'),submit=host.locator('form button'),rows=host.locator('.analytics-row label');
 await search.fill('R54Page');await submit.click();await expect(rows).toHaveCount(50);await expect(host).toContainText('1–50 od 52');await search.fill('R54Else');const fault=page.waitForResponse(r=>r.url().includes('/api/analytics/activities?')&&r.status()===503);await submit.click();await fault;await expect(host.locator('.analytics-error')).toBeVisible();
 console.log('SEARCH ERROR',width,JSON.stringify({failure:await host.locator('.analytics-error').innerText(),query:await search.inputValue(),rows:await rows.count()}));expect(await rows.count()).toBe(0);
 await expect(host.getByText(/Nema dostupnih tr[cč]anja u odabranom/i)).toHaveCount(0);
 refuse=false;await submit.click();await expect(host.getByText(/Nema dostupnih tr[cč]anja u odabranom/i)).toBeVisible();await expect(host.locator('.analytics-error')).toHaveCount(0);
});

for(const width of [390,1366]) test('R54 source date/item scoped duplicate running names have independent overlay legend keys '+width,async({page})=>{
 await page.setViewportSize({width,height:900});await page.clock.setFixedTime(new Date('2026-12-10T12:00Z'));await mockDashboardApi(page);
 await page.addInitScript(()=>{
   const original=CanvasRenderingContext2D.prototype.fillText,log:{t:string,x:number,y:number}[]=[];
   (window as any).__r54Legend=log;
   CanvasRenderingContext2D.prototype.fillText=function(t:string,x:number,y:number,...rest:any[]){
    if(this.canvas.closest('#running-comparison-chart') && t.includes('R54 Luna run')){
     const pos=new DOMPoint(x,y).matrixTransform(this.getTransform());log.push({t,x:Math.round(pos.x),y:Math.round(pos.y)});
    }
    return (original as any).call(this,t,x,y,...rest);
   }
 });
 const runs=[0,1].map((v)=>({id:String(543201+v),date:'2026-12-0'+(8+v),name:'R54 Luna run',type:'running',distanceMeters:5000,durationSeconds:1800-v*60,paceSecondsPerKm:360-v*12,avgHeartRate:140-v,elevationGain:30,trace:[0,1,2].map(n=>({elapsedSeconds:n*60,heartRate:120+4*n+v*15,paceSecondsPerKm:360-n*5-v*20}))}));
 await page.route('**/api/analytics/activities?**',r=>r.fulfill({json:{ok:true,items:runs,total:2,suggestions:[]}}));
 await page.route('**/api/analytics/running-comparison',r=>r.fulfill({json:{ok:true,runs,routeStatus:'Ruta nije provjerena',warnings:[]}}));
 await page.goto('/#running-comparison');await page.locator('#compare-run-543201').check();await page.locator('#compare-run-543202').check();
 const host=page.locator('#running-comparison');await host.getByRole('button',{name:/^Usporedi tr[c\u010d]anja$/}).click();
 await expect(host.locator('.summary-table thead')).toContainText('2026-12-08');await expect(host.locator('.summary-table thead')).toContainText('2026-12-09');
 const chart=host.locator('#running-comparison-chart');await chart.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
 await expect.poll(()=>page.evaluate(()=>((window as any).__r54Legend??[]).length)).toBeGreaterThan(0);
 async function text(){return page.evaluate(()=>[...new Set<string>((window as any).__r54Legend.map((p:any)=>p.t))]);}
 const drawn=await text();console.log('OVERLAY LEGEND',width,JSON.stringify(drawn));
 expect(drawn.some(t=>/^A\b/.test(t)&&t.endsWith('R54 Luna run'))).toBe(true);
 expect(drawn.some(t=>/^B\b/.test(t)&&t.endsWith('R54 Luna run'))).toBe(true);
 const plotted=()=>chart.locator('canvas').first().evaluate((el:HTMLCanvasElement)=>{
   const ctx=el.getContext('2d')!,sx=el.width/el.getBoundingClientRect().width,sy=el.height/el.getBoundingClientRect().height;
   const scan=ctx.getImageData(Math.round(53*sx),Math.round(30*sy),Math.round(el.width-78*sx),Math.round(el.height-104*sy)).data;
   let a=0,b=0;for(let i=0;i<scan.length;i+=4){if(scan[i+3]<150)continue;
     if(Math.abs(scan[i]-105)<14&&Math.abs(scan[i+1]-215)<14&&Math.abs(scan[i+2]-239)<14)a++;
     if(Math.abs(scan[i]-185)<14&&Math.abs(scan[i+1]-162)<14&&Math.abs(scan[i+2]-250)<14)b++;
   }return [a,b];
 });
 await expect.poll(async()=>{const [a,b]=await plotted();return a>8&&b>8}).toBe(true);
 const clickFirst=async()=>{
   const details=host.locator('details').filter({has:page.getByText('Uzorci vremenskih nizova',{exact:true})}).last();
   if(!await details.getAttribute('open') && !(await details.evaluate(el=>(el as HTMLDetailsElement).open)))await details.locator('summary').first().click();
   await expect(details.locator('tbody tr')).toHaveCount(6);
   let pos={x:0,y:0};
   await expect.poll(async()=>{await chart.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
   pos=await chart.locator('canvas').first().evaluate((el:HTMLCanvasElement)=>{
   const log=(window as any).__r54Legend as {t:string,x:number,y:number}[];
   const point=log.filter(z=>/^A\b/.test(z.t)&&z.t.includes('R54 Luna run')).at(-1)!;
   const rect=el.getBoundingClientRect();return {x:rect.left+(point.x+4)*rect.width/el.width,y:rect.top+point.y*rect.height/el.height};
 });return page.evaluate(p=>!!document.elementFromPoint(p.x,p.y)?.closest('#running-comparison-chart'),pos)}).toBe(true);
   await page.mouse.click(pos.x,pos.y);await page.mouse.move(1,1)};
 await clickFirst();await expect.poll(async()=>{const [a,b]=await plotted();return a<3&&b>8}).toBe(true);
 await clickFirst();await expect.poll(async()=>{const [a,b]=await plotted();return a>8&&b>8}).toBe(true);
 await host.locator('[aria-label="Metrika usporedbe trčanja"]').selectOption('paceSecondsPerKm');await expect(chart.locator('canvas')).toBeVisible();
});

for(const width of [390,1366]) test('R55 ECG waveform does not promise date keyboard actions '+width,async({page})=>{
 await page.setViewportSize({width,height:900});await mockDashboardApi(page);await page.goto('/#ecg-exams');
 const panel=page.locator('#ecg-exams'),wave=panel.locator('#ecg-waveform-chart'),choices=panel.locator('.ecg-reading-row');
 await expect(wave.locator('canvas')).toBeVisible();await expect(choices).toHaveCount(2);
 const day=await page.locator('#date').inputValue(),reading=await panel.locator('#ecg-date').innerText(),info=await wave.getAttribute('aria-description'),keys=await wave.getAttribute('aria-keyshortcuts');
 await wave.focus();await wave.press('ArrowRight');await wave.press('Enter');expect(await page.locator('#date').inputValue()).toBe(day);expect(await panel.locator('#ecg-date').innerText()).toBe(reading);
 console.log('ECG SHORTCUTS',width,JSON.stringify({info,keys,dayUnchanged:true}));
 expect(keys??'').not.toContain('Enter');expect(info??'').not.toMatch(/otvara odabrani datum/i);
 await choices.last().press('Enter');await expect(choices.last()).toHaveAttribute('aria-pressed','true');await expect(panel.locator('#ecg-heart-rate')).toHaveText('60 bpm');
});
for(const duplicate of [true,false]) for(const width of [390,1366]) test('R55 overlay samples distinguish true duplicate titles by original pair and retain source measurements '+String(duplicate)+' '+width,async({page})=>{
 await page.setViewportSize({width,height:900});await page.clock.setFixedTime(new Date('2026-12-10T12:00Z'));await mockDashboardApi(page);
 const runs=[0,1].map((v)=>({id:String(553201+v),date:'2026-12-0'+(8+v),name:duplicate?'R55 Krug':'R55 Krug '+(v?'jug':'sjever'),type:'running',distanceMeters:5000,durationSeconds:1800-v*60,paceSecondsPerKm:360-v*12,avgHeartRate:140-v,elevationGain:30,trace:[0,1,2].map(n=>({elapsedSeconds:n*60,heartRate:120+4*n+v*15,paceSecondsPerKm:360-n*5-v*20}))}));
 await page.route('**/api/analytics/activities?**',r=>r.fulfill({json:{ok:true,items:runs,total:2,suggestions:[]}}));
 await page.route('**/api/analytics/running-comparison',r=>r.fulfill({json:{ok:true,runs,routeStatus:'Ruta nije provjerena',warnings:[]}}));
 await page.goto('/#running-comparison');await page.locator('#compare-run-553201').check();await page.locator('#compare-run-553202').check();
 const host=page.locator('#running-comparison');await host.getByRole('button',{name:/^Usporedi tr[c\u010d]anja$/}).click();const chart=host.locator('#running-comparison-chart');await expect(chart.locator('canvas')).toBeVisible();await chart.focus();await chart.press("ArrowRight");await chart.press("Enter");await expect(page.locator("#date")).toHaveValue("2026-12-10");const info=await chart.getAttribute('aria-description'),keys=await chart.getAttribute('aria-keyshortcuts');
 const list=host.locator('details').filter({has:page.getByText('Uzorci vremenskih nizova',{exact:true})}).last();await list.locator('summary').first().click();const rows=list.locator('tbody tr');await expect(rows).toHaveCount(6);
 const labels=await rows.locator('td:first-child').allTextContents();console.log('OVERLAY SAMPLE LABELS',width,JSON.stringify({labels,info,keys}));
 if(duplicate){expect(labels.slice(0,3).every(t=>/^A\b/.test(t)&&t.endsWith('R55 Krug'))).toBe(true);expect(labels.slice(3).every(t=>/^B\b/.test(t)&&t.endsWith('R55 Krug'))).toBe(true);}else{expect(labels).toEqual(['R55 Krug sjever','R55 Krug sjever','R55 Krug sjever','R55 Krug jug','R55 Krug jug','R55 Krug jug']);}
 await expect(host.locator('.summary-table thead')).toContainText('2026-12-08');await expect(host.locator('.summary-table thead')).toContainText('2026-12-09');
 expect(await rows.locator('td:nth-child(4)').allTextContents()).toEqual(['360','355','350','340','335','330']);
 expect(await rows.locator('td:nth-child(2)').allTextContents()).toEqual(['0','60','120','0','60','120']);expect(await rows.locator('td:nth-child(3)').allTextContents()).toEqual(['120','124','128','135','139','143']);
 expect(keys??'').not.toContain('Enter');expect(info??'').not.toMatch(/otvara odabrani datum/i);
});

for(const width of [390,1366])for(const what of ['points','ticks','long'])test('R56 run overlay '+what+' conveys recorded short-run measurements at '+width,async({page})=>{
 await page.setViewportSize({width,height:900});await page.clock.setFixedTime(new Date('2026-12-10T12:00Z'));await mockDashboardApi(page);
 await page.addInitScript(()=>{const logs:any[]=[];(window as any).__r56Ticks=logs;const old=CanvasRenderingContext2D.prototype.fillText;CanvasRenderingContext2D.prototype.fillText=function(t:string,x:number,y:number,...rest:any[]){if(this.canvas.closest('#running-comparison-chart')){const p=new DOMPoint(x,y).matrixTransform(this.getTransform());logs.push([t,p.x,p.y]);}return (old as any).call(this,t,x,y,...rest)};});
 const runs=[0,1].map((v)=>({id:String(563201+v),date:'2026-12-0'+(8+v),name:'R56 '+(v?'South':'North'),type:'running',distanceMeters:what==='long'?12000:400,durationSeconds:what==='long'?3600:120,paceSecondsPerKm:300,avgHeartRate:145,elevationGain:0,trace:[0,1,2,3,4].map(n=>({elapsedSeconds:n*(what==='long'?900:30),heartRate:n===2?140+v*5:null,paceSecondsPerKm:300+n*2+v*5}))}));
 await page.route('**/api/analytics/activities?**',r=>r.fulfill({json:{ok:true,items:runs,total:2,suggestions:[]}}));
 await page.route('**/api/analytics/running-comparison',r=>r.fulfill({json:{ok:true,runs,routeStatus:'Ruta nije provjerena',warnings:[]}}));
 await page.goto('/#running-comparison');await page.locator('#compare-run-563201').check();await page.locator('#compare-run-563202').check();
 const host=page.locator('#running-comparison');await host.getByRole('button',{name:/^Usporedi tr[c\u010d]anja$/}).click();const chart=host.locator('#running-comparison-chart');
 await expect(chart.locator('canvas')).toBeVisible(); await expect.poll(()=>page.evaluate(()=>(window as any).__r56Ticks.length)).toBeGreaterThan(6);
 const {readdirSync,readFileSync}=await import('node:fs');
const asset=readdirSync('dist/assets').find(x=>/^echarts-[A-Za-z0-9_-]+\.js$/.test(x))!
const vendor=readFileSync('dist/assets/'+asset,'utf8')
const lookup=/(\w+)=\x60_echarts_instance_\x60/.exec(vendor)![1]
const getter=new RegExp('function (\\w+)\\(\\w+\\)\\{return \\w+\\[\\w+\\(\\w+,'+lookup+'\\)\\]\\}').exec(vendor)![1]
const member=new RegExp('\\b'+getter+' as (\\w+)').exec(vendor.slice(vendor.lastIndexOf('export{')))![1]
 const measure=()=>chart.locator('canvas').first().evaluate(async(el:HTMLCanvasElement,{asset,member})=>{
  const api=await import('/assets/'+asset),instance=api[member](el.closest('#running-comparison-chart'));
  const rect=el.getBoundingClientRect(),sx=el.width/rect.width,sy=el.height/rect.height,ctx=el.getContext('2d')!,im=ctx.getImageData(0,0,el.width,el.height).data;
  function painted(x0:number,x1:number){const counts=[0,0];for(let y=Math.round(28*sy);y<el.height-68*sy;y++){for(let x=Math.round(x0*sx);x<x1*sx;x++){const k=(y*el.width+x)*4;if(im[k+3]<120)continue;for(const [i,c] of [[149,199,245],[196,181,252]].entries())if(c.every((v,n)=>Math.abs(im[k+n]-v)<15))counts[i]++}}return counts;}
  const labels=(window as any).__r56Ticks.map(([v,x,y]:[string,number,number])=>({v,x:x/sx,y:y/sy})).filter((p:any)=>p.x>=49 && p.x<=rect.width-18 && p.y>rect.height-70 && p.y<rect.height-42 && /^[0-9][0-9:,.]*$/.test(p.v));
  // Read the plotted x coordinates, not CSS grid estimates: ECharts adjusts the inner plot to its axis extents.
  const positions=[...new Map(labels.map((p:any)=>[Math.round(p.x),p.x])).values()] as number[];
  const xStart=Math.min(...positions),xEnd=Math.max(...positions),center=instance.convertToPixel({seriesIndex:0},[60,140])[0];
  const precise=[140,145].map((val,i)=>{const [cx,cy]=instance.convertToPixel({seriesIndex:i},[60,val]);const color=[ [149,199,245],[196,181,252] ][i];let count=0;for(let yy=Math.max(0,Math.floor((cy-5)*sy));yy<Math.min(el.height,(cy+5)*sy);yy++)for(let xx=Math.max(0,Math.floor((cx-5)*sx));xx<Math.min(el.width,(cx+5)*sx);xx++){const k=(yy*el.width+xx)*4;if(im[k+3]>120 && color.every((v,n)=>Math.abs(im[k+n]-v)<15))count++;}return {cx,cy,count}});

  return {center:precise.map(p=>p.count),precise,geometry:[xStart,center,xEnd],sides:[painted(center-33,center-21),painted(center+21,center+33)],labels:[...new Map(labels.map((p:any)=>[Math.round(p.x),p.v])).values()] as string[],size:[rect.width,rect.height]};
 },{asset,member});
 const results=await measure();console.log('R56 raw plotted short runs',what,width,results);
 if(what==='points'){
  const table=host.locator('details').filter({has:page.getByText('Uzorci vremenskih nizova',{exact:true})}).last();await table.locator('summary').first().click();const values=await table.locator('tbody tr td:nth-child(3)').allTextContents();expect(values).toEqual(['\u2014','\u2014','140','\u2014','\u2014','\u2014','\u2014','145','\u2014','\u2014']);
  expect(results.center[0]).toBeGreaterThan(3);expect(results.center[1]).toBeGreaterThan(3);expect(results.sides).toEqual([[0,0],[0,0]]);
  await host.getByRole('combobox',{name:/Metrika usporedbe tr[c\u010d]anja/i}).selectOption('paceSecondsPerKm');
  await expect.poll(async()=>{const p=await measure();return p.sides.every(band=>band.every(value=>value>3));}).toBe(true);
 }else{
  expect(results.labels.length).toBeGreaterThan(2);expect(new Set(results.labels).size).toBe(results.labels.length);
  expect(results.labels[0]).toBe('0:00');expect(results.labels.at(-1)).toBe(what==='long'?'66:40':'2:00');
  const times=results.labels.map(l=>{expect(l).toMatch(/^\d+:\d\d$/);const [m,q]=l.split(':').map(Number);expect(q).toBeLessThan(60);return m*60+q;});
  expect(times).toEqual(what==='long'?[0,1000,2000,3000,4000]:[0,20,40,60,80,100,120]);
 }
});
for(const width of [390,1366])test('R56 changed draft cannot render impossible previous offset for a new one-row query '+width,async({page})=>{
 await page.setViewportSize({width,height:900});await page.clock.setFixedTime(new Date('2026-12-10T12:00Z'));await mockDashboardApi(page);
 const fake=(i:number)=>({id:String(560000+i),date:'2026-12-08',name:'R56 Long '+String(i).padStart(3,'0'),type:'running',distanceMeters:5000,durationSeconds:1800,paceSecondsPerKm:360,avgHeartRate:140,elevationGain:0});
 await page.route('**/api/analytics/activities?**',r=>{const p=new URL(r.request().url()).searchParams,off=Number(p.get('offset'))||0,q=p.get('q')||'';const rows=Array.from({length:52},(_,i)=>fake(i)).filter(x=>x.name.includes(q));return r.fulfill({json:{ok:true,items:rows.slice(off,off+50),total:rows.length,suggestions:[]}})});
 await page.goto('/#running-comparison');const host=page.locator('#running-comparison'),search=host.locator('form input'),prev=host.getByRole('button',{name:'Prethodno'}),next=host.getByRole('button',{name:/Sljede[c\u0107]e/}),pager=next.locator('..'),rows=host.locator('.analytics-row');
 await expect(rows).toHaveCount(50);await search.fill('R56 Long 012');const request=page.waitForRequest(r=>r.url().includes('/api/analytics/activities?') && new URL(r.url()).searchParams.get('offset')==='50');await next.focus();await next.press('Enter');await request;await expect(host.getByRole('button',{name:/^Usporedi tr[c\u010d]anja$/})).toBeAttached();await expect(next).toBeDisabled();
 const label=await pager.innerText();console.log('R56 draft pagination',width,label,'visible rows',await rows.count());expect(label).not.toContain('51\u20131 od 1');expect(label).toContain('51\u201352 od 52');await expect(rows).toHaveCount(2);
 await host.locator('form button').focus();await host.locator('form button').press('Enter');await expect(rows).toHaveCount(1);await expect(rows.first()).toContainText('R56 Long 012');await expect(pager).toContainText('1\u20131 od 1');await expect(prev).toBeDisabled();
});
test('R56 run list gracefully recovers if the last page disappears after the first page was loaded',async({page})=>{
 await page.setViewportSize({width:390,height:900});await page.clock.setFixedTime(new Date('2026-12-10T12:00Z'));await mockDashboardApi(page);
 const fake=(i:number)=>({id:String(569000+i),date:'2026-12-08',name:'R56 Catalog '+i,type:'running',distanceMeters:5000,durationSeconds:1800,paceSecondsPerKm:360,avgHeartRate:140,elevationGain:0});
 let total=52;const seen:number[]=[];
 await page.route('**/api/analytics/activities?**',r=>{const off=Number(new URL(r.request().url()).searchParams.get('offset'))||0;seen.push(off);const records=Array.from({length:total},(_,i)=>fake(i));return r.fulfill({json:{ok:true,items:records.slice(off,off+50),total,suggestions:[]}})});
 await page.goto('/#running-comparison');const host=page.locator('#running-comparison'),next=host.getByRole('button',{name:/Sljede[c\u0107]e/}),pager=next.locator('..'),rows=host.locator('.analytics-row');
 await expect(rows).toHaveCount(50);total=49;const request=page.waitForRequest(r=>r.url().includes('/api/analytics/activities?') && new URL(r.url()).searchParams.get('offset')==='50');await next.focus();await next.press('Enter');await request;await expect(host.getByRole('button',{name:/^Usporedi tr[c\u010d]anja$/})).toBeAttached();await expect(next).toBeDisabled();
 console.log('R56 shrunken catalog',await pager.innerText(),await rows.count(),seen);
 await expect(pager).toContainText('1\u201349 od 49');await expect(rows).toHaveCount(49);await expect(pager.getByRole('button',{name:'Prethodno'})).toBeDisabled();
 expect(seen).toContain(50);expect(seen.filter(n=>n===0)).toHaveLength(2);
});
