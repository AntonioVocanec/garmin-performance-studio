import {compareRuns} from './run-navigation';
import {test, expect, type Locator, type Page} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block',reducedMotion:'reduce'});

const date='2026-10-31';
const previous=(offset:number)=>new Date(Date.parse(date+'T12:00Z')-offset*86400000).toISOString().slice(0,10);

function meal(carbs:number,kcal:number){
  return {carbs,kcal,estimated:false,entries:2};
}
function day(offset:number,carbs:number,kcal=2400){
  return {date:previous(offset),complete:true,entries:6,estimated:false,carbs,kcal,
    meals:{breakfast:meal(65,650),lunch:meal(85,850),dinner:meal(carbs-150,kcal-1500)}};
}
function run(offset:number,carbs=230,pulse=148){
  return {id:String(3001+offset),date:previous(offset),name:'Lagano trčanje '+offset,type:'running',intent:'easy',
    planStatus:'matched',distanceMeters:5000,elevationGain:9,paceSecondsPerKm:321,
    avgHeartRate:pulse,rpe:3,feel:100,sleepSeconds:26820,load:55,hrv:64,restingHeartRate:52,
    retained:[],reason:null,food:[day(offset+1,carbs),day(offset+2,285)]};
}
function evidence(days:number){
  const anchor=run(0);
  const candidates=Array.from({length:10},(_,i)=>run(2*(i+1),i%2?340:235,i%2?139:148));
  return {ok:true,day:date,start:previous(days),end:previous(1),days,anchor,
    candidates:[...candidates,{...run(22),distanceMeters:11000,reason:'distance'},
      {...run(24),intent:'tempo',reason:'purpose'}]};
}
async function openFilters(inquiry:Locator){
  const summary=inquiry.getByText(/Prilagodi uvjete usporedbe/);
  await expect(async()=>{
    await summary.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    await expect(summary).toBeInViewport({timeout:500});
  }).toPass({timeout:5000});
  await summary.click();
  await expect(inquiry.getByRole('checkbox',{name:'San',exact:true})).toBeVisible();
}

async function start(page:Page,weatherRequests?:string[]){
  await page.clock.setFixedTime(new Date(date+'T12:00:00Z'));
  await mockDashboardApi(page);
  if(weatherRequests)await page.route('**/api/activities/*/conditions',route=>{
    const activityId=new URL(route.request().url()).pathname.split('/')[3];
    weatherRequests.push(activityId);
    const insight={activityId,temp:activityId==='3003'?23:12,humidity:59,wind:6,head:3,cross:1,coverage:1,
      pulseDelta:3,paceDelta:0,similarPace:true,ascent:9,halfWind:activityId==='3007'?[8,1,-2,1]:[3,1,3,1],profile:activityId==='3005'?[3,0,0,0]:[0,0,0,0]};
    return route.fulfill({json:{ok:true,activityId,reason:null,segments:[],insight,
      weather:{status:'available',source:'Open-Meteo',temp:insight.temp,humidity:59,rain:0,wind:6,direction:32,gust:10},
      wind:{status:'available',coverage:1,headMeters:5000,tailMeters:0,crossMeters:0}}});
  });
  const runToday=run(0);
  const metric=(value:string,unit:string)=>({value,knownSum:value,estimated:false,unit,covered:6,total:6});
  const food={date:previous(1),complete:true,entryCount:6,
    metrics:{carbs:{...metric('230','g'),recorded:metric('230','g')},kcal:metric('2400','kcal')},targets:{}};
  const context={metrics:{sleepSeconds:{reference:{current:26820,median28d:25800,unit:'s'}}},
    previousTraining:{date:previous(1),load:55,activityCoverage:true,activityCount:1}};
  const unavailable={delta:null,availableDays:0,referenceDays:0,estimatedDays:0,reference:null,reason:'no_usable_reference_diaries'};
  const nutrition={kcal:{...unavailable,current:food.metrics.kcal},carbs:{...unavailable,current:food.metrics.carbs,basis:'eu'},
    recordedCarbs:{...unavailable,current:food.metrics.carbs,basis:'recorded'}};
  const groups=['avgHeartRate','paceSecondsPerKm'].map(key=>({
    metric:key,count:0,distinctDates:0,current:key==='avgHeartRate'?148:321,reference:null,delta:null,
    unit:key==='avgHeartRate'?'bpm':'s/km',status:'noReference',notable:false,carbBasis:'recordedCarbs',nutrition,references:[]}));
  await page.route('**/api/analytics/training-nutrition?**',route=>route.fulfill({json:{
    ok:true,date,start:previous(28),windowDays:28,food,context,
    coverage:{completeDays:28,expectedDays:28,selectedDayComplete:true},
    workouts:[{run:{...runToday,isRun:true,plan:{status:'matched',intent:'easy',title:'Easy Run'}},
      groups,mixed:false,verdict:'unavailable'}],
  }}));
  await page.goto('/#run-analysis');
  const panel=page.locator('#run-analysis-panel');
  await compareRuns(panel,'interval');
  const heading=panel.getByText('Istraži prehranu i izvedbu',{exact:true});
  await expect(heading).toBeVisible();
  return {heading,panel};
}

test('the run inquiry isolates earlier pairs, combines complete days, filters whole meals and gives exclusion reasons',async({page})=>{
  const requests:string[]=[];
  await page.route('**/api/analytics/run-evidence?**',route=>{
    const params=new URL(route.request().url()).searchParams;
    requests.push(params.get('activityId')!);
    return route.fulfill({json:evidence(Number(params.get('days')))});
  });
  const {panel,heading}=await start(page);
  expect(requests).toEqual([]);
  await heading.focus();
  await heading.press('Enter');
  const inquiry=panel.getByRole('region',{name:'Istraživanje izvedbe'});
  const pairs=inquiry.getByRole('region',{name:'Povijesni parovi'});
  const finding=inquiry.locator('.finding');
  await expect(finding).toContainText('10 / 12');
  await expect(finding).toContainText('230 g');
  await expect(pairs).toContainText('viši puls u 5 od 5 parova');
  await expect(pairs).toContainText('9 bpm viši puls');
  await pairs.evaluate(p=>p.scrollIntoView({block:'center',behavior:'instant'}));
  await expect(pairs.getByText(/Pregled parova/)).toBeInViewport();
  await pairs.getByText(/Pregled parova/).click();
  await expect(pairs.locator('ol li').first()).toBeVisible();
  await expect(pairs.locator('ol li')).toHaveCount(5);
  await expect(pairs.getByRole('link',{name:'Otvori trčanje '+date})).toHaveCount(0);
  await expect(pairs.locator('ol li').first()).toContainText('105 g manje');
  await pairs.getByText('Zašto su parovi izostavljeni?').click();
  await expect(pairs.getByLabel('Provjeri parove za datum')).toBeVisible();
  await expect(pairs.locator('.examples')).toContainText('Razmak veći od 7 dana');
  await inquiry.getByText('Koja su trčanja ušla u usporedbu?').click();
  await inquiry.getByRole('button',{name:/Druga namjena treninga/}).click();
  await expect(inquiry.getByRole('link',{name:'Otvori trčanje '+previous(24)})).toBeVisible();
  await inquiry.getByText(/UH po obrocima/).click();
  await inquiry.getByRole('button',{name:/Večera/}).click();
  await expect(inquiry.getByLabel('Obrok za usporedbu')).toHaveValue('dinner');
  await expect(finding).toContainText('80 g');
  await inquiry.getByLabel('Dani unosa UH').selectOption('2');
  await expect(finding).toContainText('215 g');
  await inquiry.getByLabel('Obrok za usporedbu').selectOption('all');
  await expect(finding).toContainText('515 g');
  await inquiry.getByLabel('Pokazatelj usporedbe').selectOption('paceSecondsPerKm');
  await expect(finding).toContainText('Tempo i UH');
  await expect(finding).toContainText('5:21 min/km');
  await expect(finding).toContainText('5 / 12');
  await openFilters(inquiry);
  await inquiry.getByRole('checkbox',{name:'Energija'}).check();
  await inquiry.getByText('Oporavak i uvjeti na istim datumima').click();
  await expect(inquiry).toContainText('Noćni HRV');
  for(const width of [320,390,862,1366]){
    await page.setViewportSize({width,height:900});
    expect(await inquiry.evaluate(n=>[n,...n.querySelectorAll('details,button,.checks,.facts')].every(e=>e.scrollWidth<=e.clientWidth+1))).toBe(true);
  }
  expect(requests).toEqual(['3001']);
  await inquiry.getByLabel('Razdoblje istraživanja').selectOption('90');
  await expect(finding).toContainText('515 g');
  for(const window of ['7','84','28']){
    const refreshed=page.waitForResponse(r=>r.url().includes('/training-nutrition?')&&new URL(r.url()).searchParams.get('window')===window);
    await compareRuns(panel,'similar');
    await panel.getByLabel('Usporedno razdoblje').selectOption(window);
    await refreshed;
    await compareRuns(panel,'interval');
    await expect(finding).toContainText('515 g');
    await expect(inquiry.getByLabel('Razdoblje istraživanja')).toHaveValue('90');
    await expect(inquiry.getByRole('checkbox',{name:'Energija'})).toBeChecked();
  }
  expect(requests).toEqual(['3001','3001']);
});

test('missing second diary stays unknown, recorded zero stays zero and incomplete dates lead to the correct diary',async({page})=>{
  await page.route('**/api/analytics/run-evidence?**',route=>{
    const data=evidence(28);
    data.anchor.food[0].meals.dinner.carbs=0;
    data.anchor.food[0].carbs=150;
    data.anchor.food[1].complete=false;
    data.candidates[0].sleepSeconds=14000;
    data.candidates[1].load=120;
    data.candidates[2].food[0].kcal=3700;
    return route.fulfill({json:data});
  });
  const {heading,panel}=await start(page);
  await heading.click();
  const inquiry=panel.getByRole('region',{name:'Istraživanje izvedbe'});
  const finding=inquiry.locator('.finding');
  await expect(finding).toContainText('8 / 12');
  await openFilters(inquiry);
  await inquiry.getByRole('checkbox',{name:'San',exact:true}).uncheck();
  await expect(finding).toContainText('9 / 12');
  await inquiry.getByRole('checkbox',{name:'Opterećenje',exact:true}).uncheck();
  await expect(finding).toContainText('10 / 12');
  await inquiry.getByRole('checkbox',{name:'Energija',exact:true}).check();
  await expect(finding).toContainText('9 / 12');
  await inquiry.getByLabel('Obrok za usporedbu').selectOption('dinner');
  await expect(finding.locator('dd').first()).toHaveText('0 g');
  await inquiry.getByLabel('Dani unosa UH').selectOption('2');
  await expect(finding).toContainText('nepotvrđen dnevnik');
  await expect(finding.locator('dd').first()).toHaveText('—');
  const otherFactors=inquiry.getByText('Provjeri druge čimbenike i bez dnevnika');
  await otherFactors.click();
  const separate=otherFactors.locator('..').locator('[aria-live="polite"]');
  await expect(separate).toContainText('San · 7 h 27 min · medijan 7 h 27 min · 10 ranijih datuma');
  await inquiry.getByLabel('Čimbenik izvedbe').selectOption('hrv');
  await expect(separate).toContainText('Noćni HRV · 64 ms · medijan 64 ms · 10 ranijih datuma');
  await finding.getByRole('link',{name:/Provjeri unos za 29\.\s*10\./}).click();
  await expect(page).toHaveURL(/#nutrition-diary$/);
  await expect(page.locator('#date')).toHaveValue(previous(2));
});

test('historical weather is opt-in and batches at most eight comparable runs before applying weather and profile filters',async({page})=>{
  const weatherRequests:string[]=[];
  await page.route('**/api/analytics/run-evidence?**',route=>route.fulfill({json:evidence(28)}));
  const {heading,panel}=await start(page,weatherRequests);
  await heading.click();
  const inquiry=panel.getByRole('region',{name:'Istraživanje izvedbe'});
  const finding=inquiry.locator('.finding');
  await openFilters(inquiry);
  const weather=inquiry.getByRole('checkbox',{name:'Temperatura i vjetar'});
  const profile=inquiry.getByRole('checkbox',{name:'Profil rute'});
  await expect(weather).toBeDisabled();
  await expect(profile).toBeDisabled();
  expect(weatherRequests).toEqual(['3001']);
  const action=inquiry.getByRole('button',{name:'Učitaj uvjete sličnih trčanja'});
  await action.click();
  await expect(inquiry).toContainText('8/10');
  expect(weatherRequests).toHaveLength(9);
  await action.click();
  await expect(inquiry).toContainText('10/10');
  expect(new Set(weatherRequests).size).toBe(11);
  await weather.check();
  await expect(finding).toContainText('8 / 12');
  await profile.check();
  await expect(finding).toContainText('7 / 12');
  await inquiry.getByText('Koja su trčanja ušla u usporedbu?').click();
  await expect(inquiry).toContainText('Razlika temperature veća od 3 °C');
  await expect(inquiry).toContainText('Različit profil staze');
  await expect(inquiry).toContainText('Razlika vjetra po polovicama veća od 3 km/h');
  await inquiry.getByText('Oporavak i uvjeti na istim datumima').click();
  await expect(inquiry).toContainText('Promjena pulsa pri sličnom tempu');
  await inquiry.getByRole('button',{name:'Vrati zadane uvjete'}).click();
  await expect(finding).toContainText('10 / 12');
  expect(weatherRequests).toHaveLength(11);
});

test('missing weather does not starve older dates and partial responses can be retried',async({page})=>{
  const requests:string[]=[];
  await page.route('**/api/analytics/run-evidence?**',route=>route.fulfill({json:evidence(28)}));
  const {heading,panel}=await start(page,requests);
  let first=true;
  await page.route('**/api/activities/3003/conditions',route=>{
    if(!first)return route.fallback();
    first=false;
    return route.fulfill({json:{ok:true,activityId:'3003',insight:{activityId:'3003',temp:null,profile:null}}});
  });
  await heading.click();
  const inquiry=panel.getByRole('region',{name:'Istraživanje izvedbe'});
  await openFilters(inquiry);
  const load=inquiry.getByRole('button',{name:'Učitaj uvjete sličnih trčanja'});
  await load.click();
  await expect(inquiry).toContainText('8/10');
  await load.click();
  await expect(inquiry).toContainText('10/10');
  await expect(inquiry).toContainText('Nepotpuni podaci o vremenu');
  await inquiry.getByRole('button',{name:'Ponovi dohvat nepotpunih uvjeta'}).click();
  await expect(inquiry).not.toContainText('Nepotpuni podaci o vremenu');
  expect(new Set(requests).size).toBe(11);
});

test('retry does not display mismatched data and no small difference can generate a carb pattern',async({page})=>{
  let attempt=0;
  await page.route('**/api/analytics/run-evidence?**',route=>{
    const data=evidence(28);
    if(!attempt++)data.anchor.id='9999';
    for(const run of data.candidates)run.food[0].carbs=run.avgHeartRate===139?230:230.1;
    return route.fulfill({json:data});
  });
  const {heading,panel}=await start(page);
  await heading.click();
  const inquiry=panel.getByRole('region',{name:'Istraživanje izvedbe'});
  await expect(inquiry.getByRole('alert')).toContainText('Usporedbe nisu dostupne');
  await expect(inquiry.locator('.finding')).toHaveCount(0);
  const retry=inquiry.getByRole('button',{name:'Pokušaj ponovno'});
  await retry.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
  await expect(retry).toBeInViewport();
  await retry.click();
  await expect(inquiry.locator('.finding')).toContainText('sličan unos UH');
  const pairs=inquiry.getByRole('region',{name:'Povijesni parovi'});
  await expect(pairs).toContainText('Nema parova');
  await expect(pairs).not.toContainText('viši puls u 5 od 5 parova');
  await pairs.getByText('Zašto su parovi izostavljeni?').click();
  await expect(pairs).toContainText('Premala razlika UH');
});

for(const previousPulse of [142,154]){
  test('saved dinner hypothesis uses actual prior run and '+(previousPulse===142?'shows supporting evidence':'reports contrary evidence'),async({page})=>{
    const prior=run(2,340,previousPulse);
    await page.route('**/api/analytics/run-evidence?**',route=>{
      const selected=new URL(route.request().url()).searchParams.get('day');
      const report=evidence(28);
      return route.fulfill({json:selected===prior.date?
        {...report,anchor:prior,day:prior.date,start:previous(30),end:previous(3),candidates:[]}:
        {...report,anchor:{...report.anchor,distanceMeters:4500},candidates:[{...prior,reason:'distance'}]}});
    });
    const {heading,panel}=await start(page);
    await page.route('**/api/analytics/training-nutrition?**',route=>{
      if(new URL(route.request().url()).searchParams.get('day')!==prior.date)return route.fallback();
      const metric=(value:string,unit:string)=>({value,knownSum:value,estimated:false,unit,covered:6,total:6});
      return route.fulfill({json:{ok:true,date:prior.date,start:previous(30),windowDays:28,
        food:{date:previous(3),complete:true,entryCount:6,
          metrics:{carbs:{...metric('340','g'),recorded:metric('340','g')},kcal:metric('2400','kcal')},targets:{}},
        context:{metrics:{sleepSeconds:{reference:{current:26820,median28d:25800,unit:'s'}}},
          previousTraining:{date:previous(3),load:55,activityCoverage:true,activityCount:1}},
        coverage:{completeDays:28,expectedDays:28,selectedDayComplete:true},
        workouts:[{run:{...prior,isRun:true,plan:{status:'matched',intent:'easy',title:'Easy Run'}},
          groups:[],mixed:false,verdict:'unavailable'}]}});
    });
    const dateInput=page.locator('#date');
    await dateInput.fill(prior.date);
    await dateInput.press('Tab');
    await expect(panel.locator('#activity-chooser option:checked')).toContainText('Lagano trčanje 2');
    await compareRuns(panel,'interval');
    await heading.click();
    const inquiry=panel.getByRole('region',{name:'Istraživanje izvedbe'});
    await inquiry.getByLabel('Obrok za usporedbu').selectOption('dinner');
    await expect(inquiry.locator('.finding')).toContainText('190 g');
    const showTracking=inquiry.getByRole('button',{name:'Otvori praćenje sljedećeg trčanja'});
    await showTracking.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
    await expect(showTracking).toBeInViewport();
    await showTracking.click();
    const tracking=panel.locator('#run-followup');
    await expect(tracking.locator('summary')).toBeFocused();
    await tracking.getByRole('button',{name:'Prati sljedeće slično trčanje'}).click();
    await expect(tracking).toContainText('Dan prije · Večera');
    await dateInput.fill(date);
    await dateInput.press('Tab');
    await expect(panel.locator('#activity-chooser option:checked')).toContainText('Lagano trčanje 0');
    await compareRuns(panel,'interval');
    await expect(tracking.locator('summary')).toContainText('usporedi');
    await tracking.locator('summary').click();
    await expect(tracking).toContainText('190 → 80 g');
    await expect(tracking).toContainText(previousPulse===142?'Razlike su u skladu s pretpostavkom':'Razlike idu protiv pretpostavke');
    await expect(tracking).toContainText('Jedan par ne utvrđuje uzrok');
    await tracking.getByRole('button',{name:'Otvori spremljene filtre'}).click();
    await expect(inquiry.getByLabel('Obrok za usporedbu')).toHaveValue('dinner');
    await tracking.getByRole('button',{name:'Ukloni praćenje'}).click();
    await expect(tracking).not.toContainText('spremljeno za');
  });
}

test('stops alone cannot establish a pace pattern in section medians or paired diaries',async({page})=>{
  const sectionRun=(n:number,stopped:boolean)=>({
    ...run(2*n,stopped?200:340),paceSecondsPerKm:stopped?327:321,
    section:{totalMeters:5100,coverage:1,pulseCoverage:1,profile:[0,0,0,0],sameRoute:true,
      routeCoverage:1,similarProfile:true,roleConfirmed:true,stoppedSeconds:stopped?30:0,movingPace:321}
  });
  const candidates=Array.from({length:11},(_,i)=>sectionRun(i+1,i%2===1));
  await page.route('**/api/analytics/run-evidence?**',route=>route.fulfill({json:evidence(28)}));
  await page.route('**/api/analytics/run-sections?**',route=>route.fulfill({json:{
    ...evidence(28),anchor:sectionRun(0,true),candidates,
    section:{offsetMeters:0,lengthMeters:5000,endMeters:5000,measuredRuns:11,sameRouteRuns:11,
      similarProfileRuns:11,eligibleRuns:11,loadedRuns:11,partial:false,pendingRuns:0,failedRuns:0,
      batch:0,batchSize:5,nextBatch:null,retryBatch:null,allowUnknown:false}
  }}));
  const {heading,panel}=await start(page);
  await heading.click();
  const inquiry=panel.getByRole('region',{name:'Istraživanje izvedbe'});
  await inquiry.getByRole('button',{name:'Od starta'}).click();
  await expect(inquiry.locator('.finding')).toContainText('11 / 11');
  await inquiry.getByLabel('Pokazatelj usporedbe').selectOption('paceSecondsPerKm');
  await expect(inquiry.locator('.finding')).toContainText('Tempo u kretanju ne potvrđuje');
  const pairs=inquiry.getByRole('region',{name:'Povijesni parovi'});
  await expect(pairs).toContainText('Smjer nije dovoljno dosljedan');
  await expect(pairs).toContainText('Upareno · 5');
});

test('equal distance and warm-up choices keep course, gradient and entire workouts separate',async({page},info)=>{
  let calls=0;
  await page.route('**/api/analytics/run-evidence?**',route=>route.fulfill({json:evidence(28)}));
  await page.route('**/api/analytics/run-sections?**',route=>{
    calls++;
    const params=new URL(route.request().url()).searchParams;
    const offsetMeters=Number(params.get('offsetMeters'));
    const lengthMeters=Number(params.get('lengthMeters'))||5000-offsetMeters;
    const batch=Number(params.get('batch'));
    const report=evidence(Number(params.get('days')));
    const chunk=(r:ReturnType<typeof run>,n:number)=>({...r,distanceMeters:lengthMeters,avgHeartRate:n?138:151,
      section:{totalMeters:n?10100:5000,coverage:1,pulseCoverage:.99,profile:n===1?[2,0,0,0]:[0,0,0,0],
        sameRoute:n===2?false:true,routeCoverage:n===2?0.4:1,similarProfile:n!==1,stoppedSeconds:0,movingPace:r.paceSecondsPerKm}});
    const measuredRuns=batch?10:5;
    const candidates=report.candidates.slice(0,10).map((r,i)=>{
      const item=chunk(r,i+1);
      return i<measuredRuns?item:{...item,reason:'sectionPending',avgHeartRate:null};
    });
    return route.fulfill({json:{...report,anchor:chunk(report.anchor,0),candidates,
      section:{offsetMeters,lengthMeters,endMeters:offsetMeters+lengthMeters,measuredRuns,
       sameRouteRuns:measuredRuns-1,similarProfileRuns:measuredRuns-1,eligibleRuns:10,loadedRuns:measuredRuns,
       partial:!batch,pendingRuns:10-measuredRuns,failedRuns:0,batch,batchSize:5,nextBatch:batch?null:1,
       retryBatch:null,allowUnknown:false}}});
  });
  const {heading,panel}=await start(page);
  await heading.click();
  const inquiry=panel.getByRole('region',{name:'Istraživanje izvedbe'});
  const finding=inquiry.locator('.finding');
  await expect(finding).toContainText('148 bpm');
  expect(calls).toBe(0);
  await inquiry.getByRole('button',{name:'Od starta'}).click();
  await expect(finding).toContainText('5 / 10');
  await expect(finding).toContainText('151 bpm');
  await expect(finding).toContainText('Rezultat je privremen');
  await expect(inquiry.getByText('Prva dionica')).toHaveCount(0);
  const tracking=panel.locator('#run-followup');
  await expect(tracking).toHaveCount(1);
  await inquiry.getByRole('button',{name:'Učitaj sljedeće dionice'}).click();
  await expect(finding).toContainText('10 / 10');
  await inquiry.getByText('Izmjerene vrijednosti za usporedbu izvedbe').click();
  await expect(inquiry.locator('.record')).toHaveCount(11);
  await openFilters(inquiry);
  await inquiry.getByLabel('Podudarna trasa').check();
  await expect(finding).toContainText('9 / 10');
  await inquiry.getByLabel('Sličan profil dionice').check();
  await expect(finding).toContainText('8 / 10');
  await expect(finding).toContainText('Potpuni zapisi UH: 8/8. Usporedivih: 8.');
  await expect(inquiry.getByLabel('Temperatura i vjetar')).toHaveCount(0);
  expect(calls).toBe(2);
  await inquiry.getByRole('button',{name:'Nakon 1. km'}).click();
  await expect(finding).toContainText('3 / 10');
  await inquiry.getByText('Odaberi vlastitu dionicu').click();
  await inquiry.getByLabel('Početak (m)').fill('500');
  const length=inquiry.getByLabel('Duljina (m)');
  await length.fill('999');
  await expect(inquiry.getByRole('button',{name:'Usporedi dionicu',exact:true})).toBeDisabled();
  await length.fill('2000');
  await inquiry.getByRole('button',{name:'Usporedi dionicu',exact:true}).click();
  await expect(finding).toContainText('3 / 10');
  await expect(inquiry).toContainText('500 – 2.500 m');
  await inquiry.getByRole('button',{name:'Prati odabranu dionicu'}).click();
  const question=tracking.getByLabel('Što želiš provjeriti?');
  await expect(question.locator('option')).toHaveCount(8);
  await question.selectOption('wind');
  await tracking.getByLabel('Dopusti automatsku provjeru dionice').check();
  await expect(tracking.getByLabel('Dopusti procjenu vremena na dionici')).toHaveCount(0);
  await expect(tracking).toContainText('automatski provjerava uvjete');
  await expect(tracking.getByRole('button',{name:'Spremi praćenje dionice'})).toBeEnabled();
  await expect(tracking).toContainText('Dionica 0,5 – 2,5 km');
  await question.selectOption('effort');
  await expect(tracking).toContainText('Osjećaj napora opisuje cijelo trčanje');
  await question.selectOption('carbs');
  const save=tracking.getByRole('button',{name:'Spremi praćenje dionice'});
  await expect(save).toBeDisabled();
  await tracking.getByRole('checkbox',{name:'Dopusti automatsku provjeru dionice'}).check();
  await save.click();
  await expect(tracking).toContainText('već se prati');
  const [stored]=await page.evaluate(()=>JSON.parse(localStorage.getItem('gps.run.followup.v2')!).questions);
  expect(stored.section).toEqual({offsetMeters:500,lengthMeters:2000,sameRoute:true});
  expect(stored.filters).toMatchObject({profile:true,weather:false,allowUnknown:false});
  expect(stored.filters).not.toHaveProperty('sectionRoute');
  for(const width of [320,390,862,1366]){
    await page.setViewportSize({width,height:890});
    expect(await tracking.evaluate(n=>n.scrollWidth<=n.clientWidth+1)).toBe(true);
    expect(await inquiry.evaluate(n=>[n,...n.querySelectorAll('details,button,.pick,.answer')].every(e=>e.scrollWidth<=e.clientWidth+1))).toBe(true);
    const stats=inquiry.locator('.section-stats');
    expect(await stats.getByRole('button').first().evaluate(el=>el.clientWidth)).toBeGreaterThan(120);
    expect(await stats.locator('b').first().evaluate(el=>el.clientHeight)).toBeLessThan(80);
    if(width===390){
      await inquiry.evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
      await page.screenshot({path:info.outputPath('sections.png'),animations:'disabled'});
    }
  }
  await inquiry.getByRole('button',{name:'Cijela trčanja',exact:true}).click();
  await expect(finding).toContainText('148 bpm');
  await expect(panel.locator('#run-followup')).toHaveCount(1);
  expect(calls).toBe(4);
  await tracking.locator('summary').click();
  await expect(tracking.getByRole('button',{name:'Prati sljedeće slično trčanje'})).toBeEnabled();
  await tracking.getByRole('button',{name:'Otvori spremljene filtre'}).click();
  await expect(inquiry).toContainText('500 – 2.500 m');
  await expect(inquiry.getByLabel('Podudarna trasa')).toBeChecked();
  await expect(inquiry.getByLabel('Sličan profil dionice')).toBeChecked();
  expect(calls).toBe(5);
});

test('missing anchor, wrong windows and unavailable sections never display whole averages as segments',async({page})=>{
  const data=evidence(28);
  await page.route('**/api/analytics/run-evidence?**',route=>route.fulfill({json:data}));
  await page.route('**/api/analytics/run-sections?**',route=>route.fulfill({json:data}));
  const {heading,panel}=await start(page);
  await heading.click();
  const inquiry=panel.getByRole('region',{name:'Istraživanje izvedbe'});
  await inquiry.getByRole('button',{name:'Nakon 1. km'}).click();
  await expect(inquiry.getByRole('alert')).toContainText('Usporedbe nisu dostupne');
  await expect(inquiry.locator('.finding')).toHaveCount(0);
  await inquiry.getByRole('button',{name:'Cijela trčanja',exact:true}).click();
  await expect(inquiry.locator('.finding')).toContainText('148 bpm');
});

test.describe('section picker input',()=>{
 test.use({hasTouch:true});
 test('a displaced press selects once, dragging cancels, keyboard and touch still work',async({page})=>{
  const offsets:number[]=[];
  await page.route('**/api/analytics/run-evidence?**',async r=>{
    await new Promise(resolve=>setTimeout(resolve,160));
    await r.fulfill({json:evidence(28)});
  });
  await page.route('**/api/analytics/run-sections?**',async r=>{
    const params=new URL(r.request().url()).searchParams;
    const offsetMeters=Number(params.get('offsetMeters'));
    offsets.push(offsetMeters);
    const lengthMeters=5000-offsetMeters;
    const report=evidence(28);
    await r.fulfill({json:{...report,anchor:{...report.anchor,section:{totalMeters:5000},distanceMeters:lengthMeters},candidates:[],
      section:{offsetMeters,lengthMeters,endMeters:5000,eligibleRuns:0,loadedRuns:0,measuredRuns:0,pendingRuns:0,failedRuns:0,batch:0,partial:false}}});
  });
  const {heading,panel}=await start(page);
  await heading.click();
  const pick=panel.getByRole('button',{name:'Od starta',exact:true});
  await expect(panel.locator('.finding')).toContainText('148 bpm');
  async function press(){
    await pick.evaluate(b=>b.scrollIntoView({block:'center',behavior:'instant'}));
    await pick.hover();
    await page.mouse.down();
  }
  await press();
  await page.mouse.move(10,12);
  await page.mouse.up();
  await expect(pick).toHaveAttribute('aria-pressed','false');
  await press();
  await page.locator('#app-content').evaluate(el=>el.scrollBy({top:-160,behavior:'instant'}));
  await page.mouse.up();
  await expect.poll(()=>offsets).toEqual([0]);
  await expect(pick).toHaveAttribute('aria-pressed','true');
  await panel.getByRole('button',{name:'Cijela trčanja',exact:true}).press('Enter');
  await expect(pick).toHaveAttribute('aria-pressed','false');
  await page.setViewportSize({width:390,height:844});
  const after=panel.getByRole('button',{name:'Nakon 1. km',exact:true});
  await after.evaluate(b=>b.scrollIntoView({block:'center',behavior:'instant'}));
  await after.tap();
  await expect.poll(()=>offsets).toEqual([0,1000]);
  await expect(after).toHaveAttribute('aria-pressed','true');
 });
});
