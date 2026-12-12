import {test, expect, type Page} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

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
  return panel;
}

test('daily intake comes first and the other matched group still contributes',async({page},info)=>{
  const panel=await start(page);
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
  const interpretation=panel.getByRole('complementary',{name:'Zajedničko tumačenje'});
  await expect(interpretation).toContainText('Premalo sličnih trčanja za zaključak');
  await expect(interpretation).toContainText('Za tempo nedostaju još dva datuma. Za puls nedostaje još jedan datum.');
  await expect(interpretation).toContainText('sličan tempo');
  await expect(interpretation).toContainText('48 g manje ugljikohidrata prema zapisima i 230 kcal manje');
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

test('missing reference leads to its actual previous diary and manual windows can return to auto',async({page})=>{
  const panel=await start(page,'missing');
  const select=panel.getByLabel('Usporedno razdoblje');
  await select.selectOption('7');
  await panel.getByRole('button',{name:/Potraži slična/}).click();
  await expect(select).toHaveValue('auto');
  await expect(panel).toContainText('Nema potpunih potvrđenih zapisa');
  const link=panel.getByRole('link',{name:/Provjeri dnevnik za 25\.\s*10/});
  await expect(link).toHaveCount(1);
  await link.click();
  await expect(page).toHaveURL(/#nutrition-diary$/);
  await expect(page.locator('#date')).toHaveValue('2026-10-25');
});

for(const state of ['empty','partial','zero'] as const){
  test('diary distinguishes '+state+' intake from missing data',async({page})=>{
    const panel=await start(page,state);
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
  await expect(panel.getByRole('region',{name:'Unos oko trčanja'})).toBeVisible();
});

test('a single click opens the paired history and keeps it visible across a longer window',async({page})=>{
  const windows:string[]=[];
  page.on('request',request=>{
    const url=new URL(request.url());
    if(url.pathname==='/api/analytics/nutrition-patterns')windows.push(url.searchParams.get('days')!);
  });
  const panel=await start(page);
  expect(windows).toEqual([]);
  await panel.getByRole('button',{name:'Provjeri ponavlja li se razlika'}).click();
  const heading=panel.getByText('Povijest prehrane i oporavka',{exact:true}).locator('..');
  await expect(heading).toBeFocused();
  await panel.getByRole('button',{name:'Provjeri zadnjih 90 dana'}).click();
  await expect(panel.getByText(/U 90 dana nijedna/)).toBeVisible();
  expect(windows).toEqual(['28','90']);
});
