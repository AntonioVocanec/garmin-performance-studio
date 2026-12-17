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
 await expect(overview.locator('.v1-metrics [data-health]:visible')).toHaveCount(4);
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
 await expect(panel).toContainText('Nedostaje aktualno mjerenje');
 await expect(panel).toContainText('Nema prihvaćenih referenci');
 await panel.getByRole('link',{name:'Otvori detalje aktivnosti'}).click();
 await expect(page).toHaveURL(/#activity-details$/);
 await page.goBack();
 await expect(select).toHaveValue('103');
 await expect(page.locator('#date')).toHaveValue('2026-11-01');
 await page.setViewportSize({width:1440,height:950});
 await page.locator('#date').fill('2026-11-02');await page.locator('#date').press('Tab');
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
  await expect(panel).toContainText(cases[0].label);
 }finally{release();}
 await expect(panel.getByText(/^2026-11-10 · .*min\/km/)).toHaveCount(0);
 for(const [width,height] of [[390,844],[1366,960]]){
  await page.setViewportSize({width,height});
  for(const entry of cases){
   await change(entry.day);
   await expect(panel).toContainText(entry.label);
   if(entry.name==='sporije')await expect(panel).toContainText('Prethodni dnevnik još nije potvrđen.');
   if(screenshots&&info.project.name==='chromium'){
    await panel.evaluate(ref=>ref.scrollIntoView({block:'start',behavior:'instant'}));
    await page.screenshot({path:screenshots+'/'+entry.name+'-'+width+'.png'});
   }
  }
  await panel.getByRole('combobox',{name:'Odaberi trčanje',exact:true}).selectOption('103');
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
 await expect(panel.locator('.intake time').first()).toHaveAttribute('datetime','2026-11-13');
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
 await expect(panel).toContainText('prethodnih 28 dana');
 await expect(panel).toContainText('Vrlo snažno');
 await expect(panel).toContainText('3/10');
 await expect(panel).toContainText('Lagano trčanje');
 await expect(panel).not.toContainText('Mješovit rezultat');
 await expect(panel.getByRole('complementary',{name:'Zajedničko tumačenje'})).toHaveCount(1);
 await expect(panel).toContainText('Potpuni dnevnici prije sličnih trčanja · 1/1');
 await expect(panel).not.toContainText('0,8 g');
 await expect(panel).not.toContainText('% prema dnevniku');
 await expect(panel).not.toContainText('74 %');
 await expect(panel.getByText(/Medijan prema dnevnicima/)).toHaveCount(1);
 await expect(panel).toContainText('EU · 1/11');
 await period.selectOption('7');
 await expect(panel).toContainText('prethodnih 7 dana');
 try{
  await period.selectOption('56');
  await expect.poll(()=>calls.includes('56')).toBe(true);
  await period.selectOption('84');
  await expect(panel).toContainText('prethodnih 84 dana');
 }finally{release()}
 await expect(period).toHaveValue('84');
 await panel.getByText('Povijest prehrane i oporavka',{exact:true}).click();
 await panel.getByText(/Obrasci prehrane i usporedivih trčanja/).click();
 await expect(panel).toContainText('brži tempo u 4 od 5 parova');
 await panel.getByText('Upareni treninzi',{exact:true}).click();
 await expect(panel).toContainText('245 → 310 g');
 for(const width of [320,360,390,430,768,1366,1920]){
  await page.setViewportSize({width,height:900});
  expect(await panel.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
  if(width===390||width===1366){
   await panel.evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
   await page.screenshot({path:info.outputPath('fuel-'+width+'.png')});
  }
 }
 expect(calls).toEqual(['auto','7','56','84']);
 await page.unrouteAll({behavior:'wait'});
});
