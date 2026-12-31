import {compareRuns,runTab} from './run-navigation';
import {expect, test, type Page, type Route} from '@playwright/test';
import {mockOutdoorPair,refreshDuringSelection,selectOutdoorRun} from './run-conditions-fixture';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block'});

test('a late dashboard reply keeps the pressed activity in place until release',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.clock.setFixedTime(new Date('2026-11-02T09:00:00Z'));
  await mockDashboardApi(page);
  await mockOutdoorPair(page);
  await page.goto('/#activity-details');
  await expect(page.locator('#activity-name')).toHaveText('Sauna');
  await expect(page.locator('#startup-status')).toBeHidden();
  const target=page.locator('.activity-select[data-activity-id="1002"]');
  await page.evaluate(()=>document.fonts.ready.then(()=>true));
  async function pressDuringRefresh(control:typeof target){
    // The initial fragment and lazy content can still settle before the press.
    // Verify a real hover on the chosen button, then press and release only once.
    await expect.poll(async()=>{
      await control.hover();
      return control.evaluate(el=>new Promise<boolean>(resolve=>{
        requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(el.matches(':hover'))));
      }));
    }).toBe(true);
    await page.mouse.down();
    try{
      await refreshDuringSelection(page);
      await expect(control).toBeInViewport();
    }finally{await page.mouse.up()}
  }
  await pressDuringRefresh(target);
  await expect(page.locator('#activity-name')).toHaveText('Run');
  await page.setViewportSize({width:320,height:820});
  const link=page.locator('#activity-conditions-root a.analysis-link');
  await pressDuringRefresh(link);
  await expect(page).toHaveURL(/#run-analysis$/);
  await expect(page.getByRole('combobox',{name:'Odaberi trčanje'})).toHaveValue('1002');
});

test('activity link opens the correct run on its own date even with two runs',async({page})=>{
  // Keep the link still during the pointer click. training-scroll.spec.ts covers animated scrolling.
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.clock.setFixedTime(new Date('2026-11-02T09:00:00Z'));
  await mockDashboardApi(page);
  const days:string[]=[];
  await mockOutdoorPair(page,days);
  await page.goto('/#activity-details');
  await page.locator('.activity-select[data-activity-id="1002"]').click();
  await expect(page.locator('#activity-name')).toHaveText('Run');
  const link=page.getByRole('link',{name:'Otvori analizu trčanja'});
  await link.click();
  await expect(page).toHaveURL(/#run-analysis$/);
  await expect(page.locator('#date')).toHaveValue('2026-10-31');
  await expect(page.getByRole('combobox',{name:'Odaberi trčanje'})).toHaveValue('1002');
  expect(days).toEqual(['2026-10-31']);
  await page.locator('#run-analysis').getByRole('link',{name:'Detalji aktivnosti'}).click();
  await expect(page).toHaveURL(/#activity-details$/);
  await page.locator('.activity-select[data-activity-id="1001"]').click();
  await expect(page.locator('#activity-name')).toHaveText('Easy run');
  await link.click();
  await expect(page).toHaveURL(/#run-analysis$/);
  await expect(page.getByRole('combobox',{name:'Odaberi trčanje'})).toHaveValue('1001');
  const panel=page.locator('#run-analysis-panel');
  const picker=panel.getByLabel('Datum pregleda');
  await expect(picker).toHaveAttribute('max','2026-11-02');
  await panel.getByRole('button',{name:'Vrati se na danas'}).click();
  await expect(picker).toHaveValue('2026-11-02');
  await expect(picker).toBeVisible();
  await picker.focus();
  await expect(picker).toHaveCSS('opacity','1');
  // A native date input may expose several keyboard stops (day, month, year, calendar).
  for(let i=0;i<5 && await picker.evaluate(el=>el===document.activeElement);i++)await page.keyboard.press('Tab');
  await expect(picker).not.toBeFocused();
  await expect(picker).toHaveValue('2026-11-02');
  await expect(picker).toBeInViewport();
  await page.locator('a[data-dashboard-view="performance"][href="#activity-details"]').click();
  await page.locator('.activity-select[data-activity-id="1002"]').click();
  await expect(page.locator('#activity-name')).toHaveText('Run');
  await page.locator('a[data-dashboard-view="performance"][href="#run-analysis"]').click();
  await expect(picker).toHaveValue('2026-10-31');
  await expect(page.getByRole('combobox',{name:'Odaberi trčanje'})).toHaveValue('1002');
});

test('activity links to the only conditions panel in analysis',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  await mockDashboardApi(page);
  await mockOutdoorPair(page);
  const calls:string[]=[];
  await page.route('**/api/activities/*/conditions',route=>{
    const id=new URL(route.request().url()).pathname.split('/')[3];
    calls.push(id);
    return route.fulfill({json:conditions(id)});
  });
  await page.goto('/#activity-details');
  const region=page.locator('#activity-conditions-root');
  await selectOutdoorRun(page);
  const link=region.getByRole('link',{name:'Otvori analizu trčanja'});
  await expect(link).toBeVisible();
  await expect(region.locator('section')).toHaveCount(0);
  await page.locator('.activity-select[data-activity-id="1000"]').press('Enter');
  await expect(page.locator('#activity-name')).toHaveText('Sauna');
  await expect(link).toHaveCount(0);
  await page.locator('.activity-select[data-activity-id="1001"]').press('Enter');
  await expect(page.locator('#activity-name')).toHaveText('Easy run');
  await expect(link).toBeVisible();
  expect(calls).toEqual([]);
  await link.click();
  const analysis=page.locator('#run-analysis-panel');
  await runTab(analysis,'Pokazatelji');
  const weather=analysis.getByRole('region',{name:'Vrijeme i vjetar na ruti'});
  await expect(weather.getByText('Dostupno',{exact:true})).toHaveCount(2);
  await weather.locator('summary').click();
  await expect(weather.getByText('U prsa 8,3 km/h')).toBeVisible();
  await analysis.getByLabel('Odaberi trčanje',{exact:true}).selectOption('1002');
  await runTab(analysis,'Pokazatelji');
  await expect(weather.getByText('Dostupno',{exact:true})).toHaveCount(2);
  expect(calls).toEqual(['1001','1002']);
});

function conditions(activityId:string){
  return {
    ok:true,activityId,reason:null,
    weather:{status:'available',source:'Open-Meteo · satni model',temp:8.5,humidity:77,rain:0.6,wind:12,direction:0,gust:24},
    wind:{status:'available',coverage:1,headMeters:900,tailMeters:1000,crossMeters:200,calmMeters:50},
    segments:[
      {km:1,meters:1000,coverage:1,head:8.3,cross:2.6,pace:319.6,hr:138,ascent:0},
      {km:2,meters:1000,coverage:1,head:-4.5,cross:0,pace:304,hr:140,ascent:9},
      {km:3,meters:150,coverage:1,head:0,cross:1,pace:null,hr:null,ascent:null},
    ]
  };
}

async function openRuns(page:Page,respond:(route:Route,id:string)=>Promise<void>,archived=false){
  const date='2026-10-31';
  await page.clock.setFixedTime(new Date(date+'T09:00:00Z'));
  await mockDashboardApi(page);
  const missing={value:null,knownSum:null,total:0,covered:0,estimated:false};
  const food={date:'2026-10-30',complete:false,entryCount:0,targets:{},
    metrics:{carbs:{...missing,unit:'g',recorded:missing},kcal:{...missing,unit:'kcal'}}};
  const context={metrics:{sleepSeconds:{reference:{current:null,median28d:null,unit:'s'}}},
    previousTraining:{date:food.date,load:null,activityCoverage:false,activityCount:0}};
  const runs=[['301','running'],['302','trail_running'],['303','treadmill_running'],
    ['304','indoor_running'],['bad-id','running'],['123456789012345678901','running']];
  const workouts=runs.map(([id,type])=>({
    run:{id,type,date,name:'Trčanje '+id,isRun:true,paceSecondsPerKm:312,avgHeartRate:139,rpe:null},
    ...(archived?{precedingLoad:[{hours:24,count:0,load:0},{hours:48,count:null,load:null}],run:{id,type,date,name:'Trčanje '+id,isRun:true,paceSecondsPerKm:312,avgHeartRate:139,rpe:null,plan:{intent:'intervals',status:'matched',blocks:[]}}}:{}),
    groups:[],mixed:false,verdict:'unavailable',
  }));
  await page.route('**/api/analytics/training-nutrition?**',route=>route.fulfill({json:{
    ok:true,date,start:'2026-10-24',windowDays:7,food,context,workouts,
    coverage:{completeDays:7,expectedDays:7,selectedDayComplete:true},
  }}));
  const calls:string[]=[];
  await page.route('**/api/activities/*/conditions**',route=>{
    const url=new URL(route.request().url());
    expect(['','?retry=true']).toContain(url.search);
    expect(route.request().method()).toBe('GET');
    const id=url.pathname.split('/')[3];
    calls.push(id);
    return respond(route,id);
  });
  await page.goto('/#run-analysis');
  const panel=page.locator('#dashboard-view-performance section#run-analysis #run-analysis-panel');
  const region=panel.getByRole('region',{name:'Vrijeme i vjetar na ruti'});
  const select=panel.getByRole('combobox',{name:'Odaberi trčanje'});
  await expect(select).toHaveValue('301');
  await expect(select).toBeInViewport();
  await runTab(panel,'Pokazatelji');
  return {calls,panel,select,region,summary:region.locator('summary'),retry:region.getByRole('button',{name:'Ponovno učitaj uvjete'})};
}

test('outdoor conditions load once before expansion and keep weather, route and kilometre measurements separate',async({page})=>{
  const {calls,region,summary,panel,retry}=await openRuns(page,(route,id)=>route.fulfill({json:conditions(id)}));
  await expect(summary.getByText('Dostupno',{exact:true})).toHaveCount(2);
  await expect(summary).toContainText('8,5 °C');
  await expect(summary).toContainText('12 km/h');
  await expect(summary).toContainText('100 % rute');
  await expect(summary).toContainText('Najjači vjetar u prsa na 1. km · prosječno 8,3 km/h');
  await expect(region.getByRole('list')).toHaveCount(0);
  await expect(retry).toHaveCount(0);
  await summary.press('Enter');
  const km=region.getByRole('list',{name:'Uvjeti po kilometrima'}).getByRole('listitem');
  await expect(km).toHaveCount(3);
  await expect(region).toContainText('0,6 mm');
  await expect(region.locator('dt').filter({hasText:'Vjetar na području'})).toHaveCount(0);
  await expect(region).toContainText('Na ruti ga računamo prema smjeru kretanja');
  await expect(region).toContainText('Vjetar na području · 12 km/h');
  await expect(region).toContainText('cijele sate');
  await expect(region).toContainText('0°');
  await expect(region.getByText('Zatišje').locator('..')).toContainText('50 m');
  await expect(region.getByRole('link',{name:/Open-Meteo/})).toHaveAttribute('href','https://open-meteo.com/');
  await expect(km.nth(0)).toContainText('U prsa 8,3 km/h');
  await expect(km.nth(0)).toContainText('Bočno 2,6 km/h');
  await expect(km.nth(0)).toContainText('5:20 min/km');
  await expect(km.nth(0)).toContainText('138 bpm');
  await expect(km.nth(0).getByText('0 m',{exact:true})).toBeVisible();
  await expect(km.nth(1)).toContainText('U leđa 4,5 km/h');
  await expect(km.nth(1)).toContainText('Bočno 0 km/h');
  await expect(km.nth(2)).toContainText('150 m');
  await expect(km.nth(2).getByText('—',{exact:true})).toHaveCount(3);
  for(const width of [320,390,768,1366]){
    await page.setViewportSize({width,height:844});
    expect(await panel.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
    expect(await region.evaluate(el=>[el,...el.querySelectorAll('li,summary,dl')].every(n=>n.scrollWidth<=n.clientWidth+1))).toBe(true);
    expect(await summary.evaluate(el=>el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
  }
  await summary.press('Space');
  await expect(km).toHaveCount(0);
  expect(calls).toEqual(['301']);
});

test('a short finish cannot win the wind headline and distance halves show pulse context',async({page})=>{
  const {region,summary}=await openRuns(page,(route,id)=>{
    const data=conditions(id);
    const detail={movingPace:311,stoppedSeconds:0,motionCoverage:1,pulseCoverage:1,expected:1000.5};
    const body={
      ...data,
      insight:{activityId:id,temp:8.5,humidity:77,wind:12,head:1.9,cross:1.3,coverage:1,
        pulseDelta:6,paceDelta:4,similarPace:true,ascent:9,profile:[0,0,1.8,0]},
      segments:[{...data.segments[0],movingPace:310,stoppedSeconds:10},
        {...data.segments[1],movingPace:304,stoppedSeconds:0},
        {...data.segments[2],meters:1,head:12,expected:1}],
      halves:[{...data.segments[0],...detail,stoppedSeconds:10,pace:321,hr:138},
        {...data.segments[1],...detail,movingPace:319,stoppedSeconds:6,pace:325,hr:144}],
    };
    return route.fulfill({json:body});
  });
  await expect(summary).toContainText('Vjetar na području · 12 km/h');
  await expect(summary).toContainText('Prosjek · U prsa 1,9 km/h');
  await expect(summary).toContainText('Najjači vjetar u prsa na 1. km');
  await expect(summary).not.toContainText('na 3. km');
  await summary.press('Enter');
  const halves=region.getByRole('region',{name:'Usporedba polovica trčanja'});
  await expect(halves).toContainText('6 bpm viši pri sličnom tempu.');
  await expect(halves).toContainText('Trag 100 % · puls 100 %');
  await expect(region.getByRole('listitem').last()).toContainText('Završnica');
  for(const width of [320,390,862]){
    await page.setViewportSize({width,height:844});
    expect(await halves.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
  }
  await region.getByRole('button',{name:'Usporedi 1. km'}).press('Enter');
  const table=region.getByRole('table',{name:'Mjerenja odabranih dionica'});
  await expect(table.getByRole('row',{name:/U kretanju/}).getByRole('cell')).toHaveText(['5:10','5:04','−6 s/km']);
  await expect(table.getByRole('row',{name:/Stajanje/}).getByRole('cell')).toHaveText(['10','0','−10']);
});

test('missing recovery and food name the missing data and link to the correct day',async({page})=>{
  const {panel}=await openRuns(page,(route,id)=>route.fulfill({json:conditions(id)}));
  await compareRuns(panel,'similar');
  await panel.getByText('San, opterećenje i promjena pulsa',{exact:true}).click();
  const context=panel.locator('aside .context');
  await expect(context).toContainText('San uoči trčanja · 31. 10. Nema mjerenja');
  await expect(context).toContainText('Opterećenje dan prije · 30. 10. Nema mjerenja');
  await expect(context).toContainText('Arhiva nije potpuna');
  const factors=panel.locator('.evaluation');
  await factors.getByText('Što je moglo utjecati?',{exact:true}).click();
  await expect(factors).toContainText('U Garmin Connectu provjeri mjerenja za 31.10.2026.');
  await expect(factors.locator('p.next')).toHaveCount(0);
  const diary=factors.locator('a.diary-check');
  await expect(diary).toHaveText('Otvori dnevnik za 30.10.2026. · dodaj unos UH i energije');
  await diary.click();
  await expect(page).toHaveURL(/#nutrition-diary$/);
  await expect(page.locator('#date')).toHaveValue('2026-10-30');
});

test('a retry can recover weather before route wind, without treating missing data as calm',async({page})=>{
  let attempts=0;
  const {region,retry,summary}=await openRuns(page,(route,id)=>{
    attempts++;
    expect(new URL(route.request().url()).search).toBe(attempts===1?'':'?retry=true');
    const data=conditions(id);
    if(attempts===1)return route.fulfill({status:503,json:{ok:false,error:'Ne prikazuj interni odgovor'}});
    if(attempts===2)return route.fulfill({json:{...data,reason:'Nema zapisa smjera kretanja.',
      weather:{...data.weather,temp:0,rain:0},
      wind:{status:'unavailable',coverage:0,headMeters:0,tailMeters:0,crossMeters:0,calmMeters:0},
      segments:[{...data.segments[0],coverage:0,head:null,cross:null}] }});
    if(attempts===3)return route.fulfill({json:{...data,weather:{...data.weather,status:'partial',rain:null},
      wind:{...data.wind,status:'partial',coverage:0.75,calmMeters:0},
      segments:[{...data.segments[0],coverage:0.75}] }});
    data.segments[0].head=0.02; // This displays as 0 km/h and must not be highlighted.
    return route.fulfill({json:data});
  });
  await expect(region.getByRole('alert')).toBeVisible();
  await expect(region).not.toContainText('Ne prikazuj interni odgovor');
  await retry.click();
  await expect(summary).toContainText('0 °C');
  await expect(summary.getByText('Dostupno',{exact:true})).toBeVisible();
  await expect(summary.getByText('Nedostupno',{exact:true})).toBeVisible();
  await summary.click();
  await expect(region).toContainText('0 mm');
  await expect(region).toContainText('Nema zapisa smjera kretanja.');
  await expect(region).toContainText('Regionalna procjena ne govori');
  await expect(region).toContainText('Vjetar nije poznat');
  await expect(region).not.toContainText('Zatišje');
  await expect(region).not.toContainText('U prsa');
  await retry.click();
  await expect(summary.getByText('Djelomično',{exact:true})).toHaveCount(2);
  await expect(summary).not.toContainText('Najjači vjetar');
  await expect(region).toContainText('Pokriveno 75 %');
  await expect(region.getByText('Kiša',{exact:true}).locator('..')).toContainText('—');
  await expect(region).not.toContainText('Zatišje');
  await retry.click();
  await expect(summary.getByText('Dostupno',{exact:true})).toHaveCount(2);
  await expect(retry).toHaveCount(0);
  await expect(summary).not.toContainText('Najjači vjetar');
  await expect(region).toContainText('U leđa 4,5 km/h');
  expect(attempts).toBe(4);
});

test('changing runs drops delayed results and skips indoor runs and invalid identifiers',async({page})=>{
  let release!:()=>void;
  const wait=new Promise<void>(resolve=>{release=resolve});
  const {calls,region,select,summary}=await openRuns(page,async(route,id)=>{
    const data=conditions(id);
    if(id==='301')await wait;
    else data.weather.temp=17;
    await route.fulfill({json:data});
  });
  await expect.poll(()=>calls.slice()).toEqual(['301']);
  await select.selectOption('302');
  await runTab(page.locator('#run-analysis-panel'),'Pokazatelji');
  await expect(summary).toContainText('17 °C');
  release();
  await summary.click();
  await expect(region.getByRole('list')).toBeVisible();
  await expect(summary).toContainText('17 °C');
  await expect(region).not.toContainText('8,5 °C');
  for(const id of ['303','304','bad-id','123456789012345678901']){
    await select.selectOption(id);
    await expect(region).toHaveCount(0);
  }
  await select.selectOption('302');
  await runTab(page.locator('#run-analysis-panel'),'Pokazatelji');
  await expect(summary).toContainText('17 °C');
  await expect(region.getByRole('list')).toHaveCount(0);
  expect(calls).toEqual(['301','302','302']);
});

test('dated fuel evidence follows the chosen outcome and opens the previous diary',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const day='2026-10-31';
  const current={day,diary:'2026-10-30',second:'2026-10-29',carbs:250,two:450,during:null};
  const contrasts=['carbs','two','during'].flatMap(key=>['pulse','finish','onset'].map(outcome=>({key,outcome,delta:null,pairs:[]})));
  await page.route('**/api/analytics/run-local?**',route=>route.fulfill({json:{
    ok:true,day,activityId:'301',km:[],events:[],revision:0,work:[],duration:1700,
    diagnostics:{current,history:[],parts:[],work:[],groups:[],contrasts},
  }}));
  const {panel}=await openRuns(page,(route,id)=>route.fulfill({json:conditions(id)}));
  await compareRuns(panel,'similar');
  const evidence=panel.locator('.diagnostics');
  const menu=evidence.locator('summary').first();
  await expect(evidence.locator('.carbs')).toContainText('Dostupno je 0 od 3');
  await expect(menu).toContainText('Je li unos dan prije povezan s pulsom?');
  await menu.click();
  await evidence.getByRole('combobox',{name:'Unos',exact:true}).selectOption('during');
  await evidence.getByRole('combobox',{name:'Usporedi',exact:true}).selectOption('finish');
  await expect(menu).toContainText('tijekom treninga · promjena tempa');
  await expect(evidence).toContainText('Za ovo trčanje još nema unosa.');
  await evidence.getByRole('button',{name:'Unos tijekom treninga'}).click();
  await expect(panel.getByLabel('Minuta od starta')).toBeVisible();
  await evidence.getByRole('combobox',{name:'Unos',exact:true}).selectOption('two');
  await evidence.getByRole('button',{name:/Dnevnik · 29/}).click();
  await expect(page).toHaveURL(/#nutrition-diary$/);
  await expect(page.locator('#date')).toHaveValue('2026-10-29');
});

for(const scenario of ['steady','intervals','mixed']){
 test('run summary distinguishes evidence, targets and personal history · '+scenario,async({page})=>{
  await page.setViewportSize({width:320,height:780});
  const day='2026-10-31';
  const current={day,diary:'2026-10-30',second:'2026-10-29',carbs:0,two:null,during:null};
  const pairs=[3,5,scenario==='mixed'?-1:4].slice(0,scenario==='steady'?2:3)
   .map((delta,i)=>({low:'2026-09-1'+i,high:'2026-09-2'+i,delta}));
  const contrasts=[{key:'carbs',outcome:'pulse',delta:pairs.length<3?null:scenario==='mixed'?3:4,pairs}];
  const work=scenario==='intervals'?[240,245,250,255].map((pace,i)=>({number:i+1,pace,target:240,meters:400,peers:[],recovery:95,drop30:9,drop60:-3,drop90:0})):[];
  const groups=work.length?[{first:3,numbers:[1,2,3,4],delta:{}}]:[];
  const explanation={comparisons:{load:{current:0,center:60,threshold:15,n:5},climb:{current:9,center:6,threshold:2,n:3}},
    main:{key:'pulse',delta:9,threshold:4,n:6,center:130,low:128,high:132,dates:[]},factors:[],intervals:!!work.length};
  await page.route('**/api/analytics/run-local?**',route=>route.fulfill({json:{
    ok:true,day,activityId:'301',km:[],events:[],revision:0,work:[],duration:1700,explanation,readiness:{pulse:6,pace:1,temp:{present:true,n:2},head:{present:false,n:0}},
    fatigue:{tested:4,event:null,changes:[]},diagnostics:{current,history:[],parts:[],work,groups,contrasts}
  }}));
  const {panel}=await openRuns(page,(route,id)=>route.fulfill({json:conditions(id)}));
  await compareRuns(panel,'similar');
  const summary=panel.locator('.diagnostics');
  await expect(summary.locator('.reference')).toContainText('Na današnjem trčanju puls je bio 9 otkucaja/min viši');
  await expect(summary.locator('.carbs')).toContainText('dan prije · 0 g');
  if(scenario==='steady'){
   await expect(summary.locator('.standout')).toContainText('Opterećenje dan prije bilo je manje');
   await summary.getByRole('button',{name:/Kako se razlikuju/}).press('Enter');
   await expect(summary.locator('.highlights')).toContainText('0 · obično 60');
   await expect(summary.locator('.highlights')).toContainText('9 m/km');
   await expect(summary.locator('.highlights')).toContainText('Što podaci ne podupiru?');
   await summary.getByRole('button',{name:/Koje su usporedbe/}).click();
   await expect(summary.locator('.readiness-panel')).toContainText('Temperatura · 2 od 3');
   await expect(summary.locator('.readiness-panel')).toContainText('Nedostaje još jedan par');
   await expect(summary.locator('.readiness-panel')).toContainText('Puls pri sličnom tempu · Dostupno · 6');
   await expect(summary.locator('.lead')).toContainText('Tijekom ovog trčanja');
   await expect(summary.locator('.carbs')).toContainText('Dostupno je 2 od 3');
  }else if(scenario==='mixed'){
   await expect(summary.locator('.carbs')).toContainText('ne pokazuju dosljednu promjenu');
  }else{
   await expect(summary.locator('.carbs')).toContainText('4 bpm viši');
   await expect(summary.locator('.lead')).toContainText('Od #3 do #4');
   await expect(summary.locator('.legend')).toContainText('U cilju 2/4');
   const lap=summary.getByRole('button',{name:/Ponavljanje 4, sporije/});
   await lap.press('Enter');
   await expect(lap).toHaveAttribute('aria-pressed','true');
   await expect(summary.getByRole('status')).toContainText('400 m · 6 s sporije');
   await expect(summary.getByLabel('Radna dionica')).toHaveValue('4');
   await expect(summary).toContainText('Puls je pao za 9 otkucaja/min');
   await expect(summary).toContainText('Puls je porastao za 3 otkucaja/min');
   await expect(summary).toContainText('Puls je ostao isti');
  }
  expect(await summary.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
 });
}

test('dated pair reasons, independent periods and local feedback without practice prompts',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.setViewportSize({width:320,height:820});
  const day='2026-10-31';
  const current={day,diary:'2026-10-30',second:'2026-10-29',carbs:250,two:450,during:null};
  const history=[{day:'2026-10-28',diary:'2026-10-27',second:'2026-10-26',carbs:null,diaryIssue:'open'},
   {day:'2026-10-26',diary:'2026-10-25',second:'2026-10-24',carbs:0,pulse:149},{day:'2026-10-20',diary:'2026-10-19',second:'2026-10-18',carbs:200,pulse:140}];
  const periods=[{n:3,delta:4,up:2,down:1},{n:3,delta:2,up:3,down:0}];
  const contrasts=[{key:'carbs',outcome:'pulse',pairs:[{low:history[1].day,high:history[2].day,delta:9}],
    omitted:{'2026-10-28':'carbs'},delta:null,periods:[{n:0,delta:null,up:0,down:0},{n:1,delta:null,up:1,down:0}]},
    {key:'two',outcome:'pulse',pairs:[],delta:null,periods},
    {key:'during',outcome:'pulse',pairs:[],delta:null,periods:[periods[0],{n:4,delta:-3,up:0,down:4}]}];
  await page.route('**/api/analytics/run-local?**',route=>route.fulfill({json:{
    ok:true,activityId:'301',day,events:[],km:[],revision:0,work:[],duration:1700,
    diagnostics:{current,history,parts:[],work:[],groups:[],contrasts,excluded:[{day:'2026-10-29',reason:'distance'}]}
  }}));
  const {panel}=await openRuns(page,(route,id)=>route.fulfill({json:conditions(id)}));
  await compareRuns(panel,'similar');
  const root=panel.locator('.diagnostics');
  const feedback=root.locator('.feedback');
  await feedback.locator('summary').click();
  await feedback.getByRole('button',{name:'Djelomično'}).click();
  await feedback.getByRole('combobox').selectOption('Prehrana');
  await expect(feedback).toContainText('Ostalo nejasno · Prehrana (1)');
  await feedback.getByRole('button',{name:'Povijest ocjena'}).click();
  await expect(feedback.locator('li')).toContainText('31.10.2026. · ovo trčanje · Djelomično · Prehrana');
  await page.reload();
  await compareRuns(panel,'similar');
  await expect(feedback.locator('summary')).toContainText('Djelomično');
  await feedback.locator('summary').click();
  await expect(feedback.getByRole('combobox')).toHaveValue('Prehrana');
  await feedback.getByRole('button',{name:'Da',exact:true}).click();
  await expect(feedback).toContainText('Ocijenjena trčanja · 1');
  await feedback.getByRole('button',{name:'Ukloni ocjenu'}).click();
  await expect(feedback).toContainText('Ocjena je uklonjena');
  await expect(panel.locator('.analysis-help')).toHaveCount(0);
  await root.locator('.evidence > summary').click();
  await expect(root.locator('.pair')).toContainText('Manji unos · 0 g');
  await expect(root.locator('.pair')).toContainText('Veći unos · 200 g');
  await expect(root.locator('.pair')).toContainText('puls +9 bpm');
  await root.locator('.excluded summary').click();
  await expect(root.locator('.excluded')).toContainText('Razlika u duljini');
  await root.getByLabel('Razlog izostavljanja').selectOption('open');
  await expect(root.locator('.excluded .entry')).toHaveCount(1);
  await expect(root.locator('.excluded .entry')).toContainText('Dnevnik još nije potvrđen');
  await root.locator('.periods summary').click();
  await expect(root.locator('.periods')).toContainText('Još nema dovoljno parova');
  expect(await root.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1);
  for(const [key,text] of [['two','U oba razdoblja'],['during','Smjer razlike promijenio']]){
   await root.getByRole('combobox',{name:'Unos',exact:true}).selectOption(key);
   await root.locator('.periods summary').click();
   await expect(root.locator('.periods')).toContainText(text);
  }
  await root.getByRole('combobox',{name:'Unos',exact:true}).selectOption('carbs');
  await root.getByRole('button',{name:/Provjeri dnevnik · 27/}).click();
  await expect(page.locator('#date')).toHaveValue('2026-10-27');
});

test('saved fuel and its new revision survive a failed comparison refresh',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  const data={ok:true,day:'2026-10-31',activityId:'301',revision:0,events:[] as {minute:number;carbs:number}[],
    duration:1700,work:[],km:[],easy:[],fatigue:null};
  const revisions:number[]=[];
  await page.route('**/api/analytics/run-local?**',route=>data.revision
    ?route.fulfill({status:503,json:{ok:false}})
    :route.fulfill({json:data}));
  await page.route('**/api/analytics/run-fuel',route=>{
    const body=route.request().postDataJSON();
    revisions.push(body.revision);
    data.revision++;
    data.events=body.events;
    return route.fulfill({json:data});
  });
  const {panel}=await openRuns(page,(route,id)=>route.fulfill({json:conditions(id)}));
  await compareRuns(panel,'similar');
  await panel.locator('#run-intake-control').click();
  const form=panel.getByRole('region',{name:'Mjerenja i unos tijekom treninga'});
  await form.getByLabel('Minuta od starta').fill('4');
  await form.getByLabel('UH (g)').fill('25');
  await form.getByRole('button',{name:'Dodaj unos'}).click();
  await expect(panel.getByText(/Osvježavanje usporedbe nije uspjelo/)).toBeVisible();
  await expect(form).toContainText('Lokalni unos spremljen.');
  await expect(form).toContainText('Gel · 25 g UH');
  await form.getByRole('button',{name:'Ukloni'}).click();
  await expect(form).toContainText('Nema zapisa o unosu');
  expect(revisions).toEqual([0,1]);
  expect(data.events).toEqual([]);
});

test('feedback sync needs consent and handles another device changing its rating',async({page})=>{
  const day='2026-10-31';
  const current={day,diary:'2026-10-30',second:'2026-10-29',carbs:null,diaryIssue:'open',two:null,during:null};
  const contrasts=[{key:'carbs',outcome:'pulse',pairs:[],delta:null}];
  await page.route('**/api/analytics/run-local?**',route=>route.fulfill({json:{
    ok:true,activityId:'301',day,events:[],km:[],revision:0,work:[],duration:1700,
    diagnostics:{current,history:[],parts:[],work:[],groups:[],contrasts}
  }}));
  let reads=0,writes=0,revision=0;
  let answers={};
  await page.route('**/api/analytics/run-feedback',route=>{
    if(route.request().method()==='PUT'){
      writes++;
      const body=route.request().postDataJSON();
      if(body.revision!==revision)return route.fulfill({status:409,json:{}});
      answers=body.answers;
      revision++;
    }else reads++;
    return route.fulfill({json:{ok:true,answers,revision}});
  });
  const {panel}=await openRuns(page,(route,id)=>route.fulfill({json:conditions(id)}));
  await compareRuns(panel,'similar');
  await expect(panel.locator('.diagnostics .carbs')).toContainText('Dnevnik još nije potvrđen');
  const box=panel.locator('.feedback');
  const button=(name:string)=>box.getByRole('button',{name,exact:true});
  await box.locator('summary').click();
  await button('Da').click();
  expect(reads+writes).toBe(0);
  await button('Uključi sinkronizaciju ocjena').click();
  await button('Prenesi lokalne ocjene (1)').click();
  await expect(box.locator('summary')).toContainText('Da');
  expect(writes).toBe(1);
  revision++;
  answers={'301':{rating:'Djelomično',day,reason:'Prehrana'}};
  await button('Ne').click();
  await expect(box).toContainText('Drugi uređaj je izmijenio ocjene');
  await expect(box.locator('summary')).toContainText('Djelomično');
  await button('Ukloni ocjenu').click();
  await expect(box.locator('summary')).not.toContainText('Djelomično');
  expect(answers).toEqual({});
  await button('Isključi sinkronizaciju').click();
  await expect(box.locator('summary')).toContainText('Da');
});

test('saved laps, load and personal order are available without the watch',async({page})=>{
  const day='2026-10-31';
  const current={day,diary:'2026-10-30',second:'2026-10-29',carbs:null,two:null,during:null};
  const contrasts=[{key:'carbs',outcome:'pulse',pairs:[],delta:null}];
  await page.setViewportSize({width:320,height:800});
  await page.addInitScript(()=>localStorage.setItem('gps.run.feedback.v1',JSON.stringify({
    11:{day:'2026-10-01',rating:'Da',reason:'Dionice'},
    12:{day:'2026-10-03',rating:'Da',reason:'Dionice'},
    13:{day:'2026-11-02',rating:'Da',reason:'Prehrana'},
    14:{day:'2026-11-03',rating:'Da',reason:'Prehrana'}
  })));
  await page.route('**/api/analytics/run-review?**',r=>r.abort());
  await page.route('**/api/analytics/run-local?**',r=>r.fulfill({json:{
    ok:true,activityId:'301',day,events:[],km:[],revision:0,work:[{number:1,pace:240,pulse:149,target:245}],easy:[],duration:1700,
    diagnostics:{current,history:[],parts:[],work:[],groups:[],contrasts}
  }}));
  const {panel}=await openRuns(page,(route,id)=>route.fulfill({json:conditions(id)}),true);
  await compareRuns(panel,'similar');
  const root=panel.locator('.diagnostics');
  const first=root.locator('.more button').first();
  await expect(first).toContainText('Spremljene dionice');
  await first.click();
  await expect(root.locator('.archive-preview')).toContainText('4:00 min/km · cilj 4:05 min/km');
  await expect(root.locator('.load')).toContainText('24 h 0 · 48 h —');
  await root.locator('.feedback summary').click();
  await root.getByLabel('Prilagodi redoslijed',{exact:false}).uncheck();
  await expect(first).toContainText('Kako se razlikuju');
  await page.reload();
  await compareRuns(panel,'similar');
  await expect(first).toContainText('Kako se razlikuju');
  await first.click();
  await expect(root.locator('.highlights')).toContainText('48 h · nepotpuno');
  expect(await root.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
});

test('direct comparison distinguishes calendar days, energy and baseline and returns from diary', async({page})=>{
  await page.setViewportSize({width:360,height:800});
  const day='2026-10-31';
  const days=['28','29','30'].map((n,i)=>({day:'2026-10-'+n,carbs:i*100,kcal:2000,load:i,count:i,issue:null}));
  const current={day,diary:days[2].day,second:days[1].day,carbs:200,km:8,pulse:139,pace:312,expected:8,measured:8,sleep:420};
  const overview={days,quality:'ok',weather:[],earlier:{n:1,delta:null},previous:{
    day:current.diary,pace:314,pulse:149,km:8.1,n:7,lower:6,higher:1,quality:'ok',sleep:800}};
  await page.route('**/api/analytics/run-local?**',route=>route.fulfill({json:{
    ok:true,day,activityId:'301',km:[],events:[],revision:0,work:[],duration:1700,
    diagnostics:{overview,current,history:[],parts:[],work:[],groups:[],contrasts:[{key:'carbs',outcome:'pulse',pairs:[],delta:null}]}
  }}));
  await page.route('**/api/nutrition/trends/expenditure?**',route=>route.fulfill({json:{ok:true,data:{status:'available',
    history:days.map((m,i)=>({date:m.day,totalCalories:2200,provisional:i===1}))}}}));
  const {panel}=await openRuns(page,(route,id)=>route.fulfill({json:conditions(id)}));
  await compareRuns(panel,'similar');
  const card=panel.locator('.diagnostics');
  await expect(card).toContainText('10 bpm niži nego jučer');
  await expect(card).toContainText('6 od 7');
  await expect(card).toContainText('Provjeri trajanje sna za 30.10.');
  await card.locator('.method summary').press('Enter');
  const compare=card.getByRole('button',{name:'Usporedi unos s potrošnjom'});
  await compare.press('Enter');
  await expect(card.locator('.meal').first()).toContainText('200 kcal');
  await expect(card.locator('.meal').nth(1)).toContainText('Potrošnja nije dostupna');
  await expect(card.getByRole('button',{name:'Ponovi usporedbu s Garminom'})).toBeFocused();
  await card.locator('.meal a').first().press('Enter');
  await expect(page).toHaveURL(/#nutrition-diary$/);
  await expect(page.locator('#date')).toHaveValue('2026-10-28');
  await page.goBack();
  await expect(page).toHaveURL(/#run-analysis$/);
  await expect(page.locator('#date')).toHaveValue(day);
});

test('dated story separates measured splits, reference, earlier food and provisional energy',async({page})=>{
  const day='2026-10-31';
  const days=['28','29','30'].map((n,i)=>({day:'2026-10-'+n,carbs:i===2?180:350,kcal:2000,load:0,count:0,issue:null}));
  const current={day,diary:days[2].day,second:days[1].day,carbs:180,km:8,pulse:139,pace:312,expected:8,measured:8,sleep:420};
  const overview={days,quality:'ok',weather:[],earlier:{n:0,delta:null,limited:true},previous:{
    day:current.diary,pace:312,pulse:149,km:8,n:7,lower:7,higher:0,quality:'ok',sleep:390}};
  const sensor={status:'ok',warnings:[],measured:8,expected:8};
  const facts={sensor,previousSensor:{...sensor},splits:{matched:7,lower:7,higher:0,continuous:false,firstKm:1,lastKm:8},
    economy:{matched:7,minimum:3,metrics:{
      pulse:{n:7,delta:-10},pace:{n:7,delta:0},power:{n:7,delta:0},
      cadence:{n:7,delta:1},strideLength:{n:7,delta:0},groundContactTime:{n:0,delta:null}
    },strict:{n:1,pulseDelta:null,headKmh:3,ascentM:3,powerPct:5},
    timing:{status:'later',firstKm:2,lastKm:5,direction:'lower',delta:-11,minimumBpm:4,minimumKm:3,trend:'similar',trendBpm:3},
    change:{earlyDelta:-10,lateDelta:-11,earlyN:4,lateN:3}},
    longRun:{activityId:'21',day:days[0].day,hours:70,bucket:72},previousLong:{activityId:'20',day:days[0].day,hours:46,bucket:48},
    reference:{n:8,center:200},windows:[],bins:[]};
  const contrasts=[{key:'carbs',outcome:'pulse',pairs:[],delta:null,limited:true}];
  await page.route('**/api/analytics/run-local?**',route=>route.fulfill({json:{
    ok:true,day,activityId:'301',km:[],events:[],revision:0,work:[],duration:1700,facts,
    diagnostics:{overview,current,history:[{...overview.previous,activityId:'280',diary:'2026-10-29',second:'2026-10-28',carbs:null,two:null,during:null,load:null,finish:null,onset:null}],parts:[],work:[],groups:[],contrasts}
  }}));
  let provisional=true;
  await page.route('**/api/nutrition/trends/expenditure?**',route=>route.fulfill({json:{ok:true,data:{status:'available',
    history:days.map(m=>({date:m.day,totalCalories:2200,provisional}))}}}));
  const {panel}=await openRuns(page,(route,id)=>route.fulfill({json:conditions(id)}));
  await compareRuns(panel,'similar');
  const card=panel.locator('.diagnostics'),story=card.locator('.story');
  await expect(story).toContainText('10 bpm niži nego jučer');
  await expect(story).toContainText('na svih 7 usporedivih');
  await expect(story.locator('.timing')).toContainText('Od 2. do 5. km puls je pri sličnom tempu bio niži za 11 bpm');
  await expect(story).toContainText('iznad uobičajenog');
  await expect(story).not.toContainText('Od početka dužine');
  const modes=panel.getByRole('group',{name:'Prikaz zaključka'});
  const brief=modes.getByRole('button',{name:'Sažeto'});
  const full=modes.getByRole('button',{name:'Detaljno'});
  await expect(brief).toHaveAttribute('aria-pressed','true');
  await expect(story.locator('h5')).toHaveCount(4);
  await expect(card.locator('.carbs')).toBeHidden();
  await compareRuns(panel,'direct');
  await expect(panel.getByRole('link',{name:'Usporedi ova dva trčanja · 30.10.2026.'})).toHaveAttribute('href','#running-comparison');
  await compareRuns(panel,'similar');
  await full.press('Enter');
  await expect(full).toHaveAttribute('aria-pressed','true');
  await expect(card.locator('.carbs')).toBeVisible();
  await expect(card.locator('.carbs')).toContainText('nije potvrđen');
  await card.locator('.method > summary').press('Enter');
  await page.setViewportSize({width:320,height:820});
  await expect(card.getByRole('table',{name:'Usporedba uvjeta i sna'})).toBeVisible();
  expect(await card.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
  await expect(card.locator('.meal').last()).toContainText('Potrošnja nije dostupna');
  await expect(story).not.toContainText('ispod');
  provisional=false;
  await card.getByRole('button',{name:'Ponovi usporedbu s Garminom'}).press('Enter');
  await expect(story).toContainText('200 kcal ispod');
  facts.previousSensor.status='check';
  await page.reload();
  await compareRuns(panel,'similar');
  await expect(story).toContainText('provjeri zapis pulsa');
  await expect(story).not.toContainText('niži');
  await expect(story.locator('.timing')).toHaveCount(0);
  await expect(full).toHaveAttribute('aria-pressed','true');
  expect(await modes.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
  await brief.press('Space');
  await expect(brief).toHaveAttribute('aria-pressed','true');
  await expect(card.locator('.carbs')).toBeHidden();
  await expect(story.locator('strong')).toContainText('provjeri zapis pulsa');
});


test('saved wind, offline notice and manual retry remain bound to one run at 320px',async({page})=>{
  await page.setViewportSize({width:320,height:820});
  const requests:string[]=[];
  const {region,retry,summary,select}=await openRuns(page,async(route,id)=>{
    const query=new URL(route.request().url()).search;
    requests.push(id+query);
    return route.fulfill({json:{...conditions(id),windCache:requests.length===1?'offline':'local'}});
  });
  await expect(summary).toContainText('bez veze s Garminom');
  await retry.click();
  await expect(summary).not.toContainText('bez veze s Garminom');
  await select.selectOption('302');
  await runTab(page.locator('#run-analysis-panel'),'Pokazatelji');
  await expect(summary).toContainText('Vjetar na ruti');
  await summary.press('Enter');
  const erase=region.getByRole('button',{name:'Obriši lokalnu kopiju vremena'});
  await page.route('**/api/activities/302/conditions/forget',route=>route.fulfill({json:{ok:true,activityId:'302'}}));
  await erase.click();
  await expect(erase).toHaveCount(0);
  expect(requests).toEqual(['301','301?retry=true','302']);
  expect(await region.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
});
