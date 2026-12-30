import {compareRuns,runTab} from './run-navigation';
import {test, expect, type Page} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block',reducedMotion:'reduce'});

const day='2026-10-31';
const previous='2026-10-30';
function fixture(state:'ready'|'missing'|'empty'|'partial'|'zero'|'rest'='ready'){
  const metric=(value:string|null,unit='g')=>({value,knownSum:value,unit,total:2,covered:value===null?0:2,estimated:false});
  const empty=state==='empty';
  const recorded=state==='partial'?{...metric(null),knownSum:'37',covered:1}:
    metric(empty?null:state==='zero'?'0':'212');
  const metrics={carbs:{...metric(null),recorded},kcal:metric(empty?'0':'2180','kcal'),protein:metric('94')};
  const source={name:'Rižoto s graškom',meal:'lunch',carbs:null,recordedCarbs:'76',kcal:'510',estimated:false};
  const food={date:previous,entryCount:empty?0:2,complete:true,metrics,pending:{prepared:1},
    contributions:{carbs:[],kcal:[],recordedCarbs:state==='ready'||state==='missing'?[source]:[]}};
  const runDayFood={date:day,entryCount:2,complete:false,metrics:{
    carbs:{...metric(null),recorded:metric('121')},kcal:metric('1180','kcal'),protein:metric('52')}};
  const context={metrics:{sleepSeconds:{reference:{current:26280,median28d:25800,unit:'s'}}},
    previousTraining:{date:previous,load:107.1,activityCoverage:true,activityCount:1}};
  const run={id:'101',name:'Lagano trčanje uz rijeku',date:day,type:'running',isRun:true,
    paceSecondsPerKm:315,avgHeartRate:122,rpe:3,review:{rpe:3,feel:100,rpeSource:'Garmin',feelSource:'Garmin'},
    plan:{status:'matched',intent:'easy',title:'Easy Run'}};
  function comparisons(availableDays:number,referenceDays:number){
    const from=(current:typeof recorded,reference:number,value=current.value)=>({
      current,reference:availableDays?reference:null,availableDays,referenceDays,estimatedDays:0,
      delta:availableDays&&!empty&&value!=null?Number(value)-reference:null,
      reason:empty?'empty_current_diary':value==null?'incomplete_current_nutrient':availableDays?null:'no_usable_reference_diaries'});
    return {kcal:from(metrics.kcal,2410),carbs:{...from(metrics.carbs,255),availableDays:0,basis:'eu'},
      recordedCarbs:{...from(metrics.carbs,260,recorded.value),basis:'recorded',estimatedDays:availableDays>2?1:0}};
  }
  const eligible=state==='ready';
  const reference={run:{...run,date:'2026-10-26',id:'102'},food:{...food,date:'2026-10-25',complete:false},context};
  const second={run:{...run,date:'2026-10-20',id:'103'},food:{...food,date:'2026-10-19',complete:eligible,
    metrics:{carbs:{...metric(null),recorded:metric('260')},kcal:metric('2410','kcal')}},context};
  const pace={metric:'paceSecondsPerKm',count:1,distinctDates:1,reference:312.5,delta:2.5,unit:'s/km',
    status:'available',mad:0,notable:false,carbBasis:'recordedCarbs',nutrition:comparisons(0,1),references:[reference]};
  const pulse={...pace,metric:'avgHeartRate',count:2,distinctDates:2,reference:126,delta:-4,unit:'bpm',
    nutrition:comparisons(eligible?1:0,2),references:[reference,second]};
  return {ok:true,date:day,start:'2026-10-03',windowDays:28,food,context,
    coverage:{completeDays:28,expectedDays:28,selectedDayComplete:true},
    ...(state==='rest'?{latestRunDate:'2026-10-26',workouts:[]}:
      {usual:{start:'2026-10-02',end:'2026-10-29',nutrition:comparisons(state==='zero'?2:5,28)},runDayFood,
        workouts:[{run,groups:[pace,pulse],mixed:false,verdict:'inconclusive'}]})};
}

async function start(page:Page,state?:Parameters<typeof fixture>[0]){
  await page.clock.setFixedTime(new Date(day+'T11:00:00Z'));
  await mockDashboardApi(page);
  await page.route('**/api/analytics/training-nutrition?**',route=>{
    const params=new URL(route.request().url()).searchParams;
    const result=fixture(state);
    if(params.get('window')==='7')result.windowDays=7;
    return route.fulfill({json:result});
  });
  await page.goto('/#run-analysis');
  const panel=page.locator('#dashboard-view-performance section#run-analysis #run-analysis-panel');
  await expect(panel).toContainText(state==='rest'?'Nema evidentiranog trčanja':'Lagano trčanje uz rijeku');
  if(state!=='rest')await compareRuns(panel,'similar');
  return panel;
}

test('a large heart rate difference with uncertain run purposes stays descriptive',async({page})=>{
  await page.clock.setFixedTime(new Date(day+'T11:00:00Z'));
  await mockDashboardApi(page);
  await page.route('**/api/analytics/training-nutrition?**',route=>{
    const data=fixture();
    const pulse=data.workouts[0].groups[1];
    const confirmed=new URL(route.request().url()).searchParams.get('window')==='7';
    const extra={...pulse.references[0],run:{...pulse.references[0].run,id:'104',date:'2026-10-24'}};
    Object.assign(pulse,{delta:8,reference:114,notable:true,count:3,distinctDates:3,
      samePurpose:confirmed?3:1,references:[...pulse.references,extra]});
    return route.fulfill({json:data});
  });
  await page.setViewportSize({width:320,height:820});
  await page.goto('/#run-analysis');
  const panel=page.locator('#run-analysis-panel');
  await compareRuns(panel,'similar');
  const pulse=panel.getByRole('button',{name:/Puls pri sličnom tempu/});
  await expect(pulse).toContainText('viši · 8 bpm');
  await expect(pulse).toContainText('ista namjena potvrđena za 1 od 3 trčanja');
  await expect(pulse).not.toContainText('Osjetno');
  expect(await pulse.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThan(2);
  await panel.getByLabel('Usporedno razdoblje').selectOption('7');
  await expect(pulse).toContainText('Osjetno viši');
  await expect(pulse).not.toContainText('Opisno');
});

test('one selected measure controls references, interpretation and the named diary',async({page},info)=>{
  const panel=await start(page);
  const interpretation=panel.getByRole('complementary',{name:'Zajedničko tumačenje'});
  const pulse=panel.getByRole('button',{name:/Puls pri sličnom tempu/});
  await expect(pulse).toHaveAttribute('aria-pressed','true');
  await expect(interpretation).toContainText('Puls pri sličnom tempu');
  await expect(interpretation).toContainText('48 g manje od medijana');
  await expect(interpretation).toContainText('Potpuni dnevnici prije sličnih trčanja · 1/2');
  await expect(interpretation).toContainText('uključujući dane odmora');
  await panel.getByRole('button',{name:/Tempo pri sličnom pulsu/}).click();
  await expect(interpretation).toContainText('Tempo pri sličnom pulsu');
  await expect(interpretation).toContainText('Nema potpunih potvrđenih zapisa o UH prije sličnih trčanja (0/1)');
  await pulse.click();
  await runTab(panel,'Pokazatelji');
  await panel.getByText(/Dnevnik i izvori UH/).click();
  const fuel=panel.getByRole('region',{name:'Unos oko trčanja'});
  await expect(fuel).toContainText('212 g');
  await expect(fuel).toContainText('48 g manje');
  await expect(fuel).toContainText('230 kcal manje');
  await expect(fuel).toContainText('Medijan 260 g · 5/28 dana');
  await expect(fuel).toContainText('Uključuje procjene');
  await expect(fuel).toContainText('Rižoto s graškom');
  await expect(fuel).toContainText('121 g');
  await expect(fuel).toContainText('Dnevnik još nije potvrđen');
  await expect(fuel).toContainText('nisu uračunate');
  for(const [width,height] of [[320,820],[390,844],[862,1261],[1366,925]]){
    await page.setViewportSize({width,height});
    await panel.evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
    expect(await panel.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
    expect(await fuel.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
    await page.screenshot({path:info.outputPath('fuel-'+width+'.png'),animations:'disabled'});
  }
  await panel.getByRole('link',{name:'Otvori dnevnik za taj dan'}).click();
  await expect(page).toHaveURL(/#nutrition-diary$/);
  await expect(page.locator('#date')).toHaveValue(day);
});

test('missing reference leads to its actual previous diary and manual windows can expand to 84 days',async({page})=>{
  const panel=await start(page,'missing');
  const select=panel.getByLabel('Usporedno razdoblje');
  await select.selectOption('7');
  await expect(panel).toContainText('Usporedba s prethodnih 7 dana');
  await panel.getByRole('button',{name:/Potraži slična/}).click();
  await expect(select).toHaveValue('84');
  await panel.locator('.food-history > summary').click();
  await expect(panel.locator('.food-history')).toContainText('Nema potpunih potvrđenih zapisa');
  const link=panel.getByRole('link',{name:/Provjeri dnevnik za 25\.\s*10/});
  await expect(link).toHaveCount(1);
  await link.click();
  await expect(page).toHaveURL(/#nutrition-diary$/);
  await expect(page.locator('#date')).toHaveValue('2026-10-25');
});

for(const state of ['empty','partial','zero'] as const){
  test('diary distinguishes '+state+' intake from missing data',async({page})=>{
    const panel=await start(page,state);
    await runTab(panel,'Pokazatelji');
    await panel.getByText(/Dnevnik i izvori UH/).click();
    const fuel=panel.getByRole('region',{name:'Unos oko trčanja'});
    await expect(fuel).toContainText(state==='empty'?'Nema evidentiranih unosa':state==='partial'?'Najmanje 37 g':'0 g');
    if(state==='empty')await expect(fuel).not.toContainText(/\b0 kcal/);
    if(state==='zero'){
      await expect(fuel).toContainText('Za medijan trebaju 3 dana');
      await expect(fuel).not.toContainText('260 g manje');
    }
    await expect(fuel).not.toContainText('48 g manje');
    if(state!=='zero')await expect(panel.getByRole('link',{name:/Provjeri dnevnik za/})).toHaveCount(0);
  });
}

test('rest day offers the most recent archived run without switching tabs',async({page})=>{
  const panel=await start(page,'rest');
  const date='2026-10-26';
  await page.route('**/api/analytics/training-nutrition?**',route=>{
    const report=fixture();
    report.date=date;
    report.food.date='2026-10-25';
    if(report.runDayFood)report.runDayFood.date=date;
    report.workouts[0].run.date=date;
    return route.fulfill({json:report});
  });
  await panel.getByRole('button',{name:/Prikaži zadnje trčanje/}).click();
  await expect(page.locator('#date')).toHaveValue(date);
  await expect(page).toHaveURL(/#run-analysis$/);
  await runTab(panel,'Pokazatelji');
  await panel.getByText(/Dnevnik i izvori UH/).click();
  await expect(panel.getByRole('region',{name:'Unos oko trčanja'})).toBeVisible();
});

test('pulse linked to carbs uses only confirmed diary dates even when the overall difference reverses',async({page})=>{
  await page.clock.setFixedTime(new Date(day+'T11:00:00Z'));
  await mockDashboardApi(page);
  const result=fixture();
  const {run,groups}=result.workouts[0];
  run.avgHeartRate=145;
  const pulse=groups[1];
  Object.assign(pulse,{current:145,reference:132.43,delta:12.57,count:7,distinctDates:7,threshold:3,notable:true});
  Object.assign(pulse.nutrition.recordedCarbs,{availableDays:3,referenceDays:7,estimatedDays:0});
  pulse.references=Array.from({length:7},(_,i)=>{
    const ref=structuredClone(pulse.references[i<3?1:0]);
    Object.assign(ref.run,{id:String(210+i),date:'2026-10-'+(21+i),avgHeartRate:i<3?149:120});
    ref.food.date='2026-10-'+(20+i);
    return ref;
  });
  await page.route('**/api/analytics/training-nutrition?**',route=>route.fulfill({json:result}));
  await page.goto('/#run-analysis');
  const panel=page.locator('#run-analysis-panel');
  await compareRuns(panel,'similar');
  const interpretation=panel.getByRole('complementary',{name:'Zajedničko tumačenje'});
  await expect(panel.getByRole('button',{name:/Puls pri sličnom tempu/})).toContainText('viši · 12,6 bpm');
  await expect(interpretation).toContainText('Manje UH i niži puls');
  await expect(interpretation).toContainText('4 bpm niži');
  await expect(interpretation).toContainText('48 g manje od medijana');
  await expect(interpretation).not.toContainText('12,6 bpm');
  await panel.getByRole('button',{name:/Tempo pri sličnom pulsu/}).click();
  await expect(interpretation).not.toContainText('4 bpm niži');
});

test('a single click opens the paired history and keeps it visible across a longer window',async({page})=>{
  const windows:string[]=[];
  await page.route('**/api/analytics/run-evidence?**',route=>{
    const url=new URL(route.request().url());
    const days=Number(url.searchParams.get('days'));
    windows.push(String(days));
    const noMeal={entries:0,carbs:null,kcal:null,meals:{},complete:false};
    return route.fulfill({json:{ok:true,days,day,start:'2026-10-03',end:previous,candidates:[],
      anchor:{...fixture().workouts[0].run,reason:null,retained:[],food:[
        {...noMeal,date:previous},{...noMeal,date:'2026-10-29'}]}}});
  });
  const panel=await start(page);
  expect(windows).toEqual([]);
  await panel.getByRole('button',{name:'Provjeri ponavlja li se razlika'}).click();
  const heading=panel.getByText('Istraži prehranu i izvedbu',{exact:true});
  await expect(heading).toBeFocused();
  await panel.getByRole('button',{name:'Provjeri zadnjih 90 dana'}).click();
  await expect(panel.getByLabel('Razdoblje istraživanja')).toHaveValue('90');
  await expect(panel.getByRole('region',{name:'Povijesni parovi'})).toContainText('Nema parova');
  expect(windows).toEqual(['28','90']);
});
