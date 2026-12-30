import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
import {runTab} from './run-navigation';

test.use({serviceWorkers:'block',reducedMotion:'reduce'});

test('Postavke otvaraju traženi alat i povratak čuva isto trčanje i prikaz',async({page,baseURL})=>{
  const day='2026-10-31',previous='2026-10-30';
  await page.clock.setFixedTime(new Date(day+'T15:00:00Z'));
  await page.setViewportSize({width:390,height:905});
  const errors:string[]=[];
  page.on('pageerror',err=>errors.push(err.name));
  // Keep the entire fixture offline, including unrelated panels loaded by navigation.
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!==new URL(baseURL!).origin)return route.abort();
    return url.pathname.startsWith('/api/')?route.fulfill({status:503,json:{ok:false}}):route.continue();
  });
  await mockDashboardApi(page);
  const runs=['601','602'].map((id,i)=>({
    id,day,date:day+(i?'T08:00:00':'T13:00:00'),type:i?'trail_running':'running',
    name:i?'Šumska staza':'Grad',meters:2000,distanceMeters:2000,durationSeconds:600,isRun:true,
    paceSecondsPerKm:300,avgHeartRate:140,km:2,laps:0,bins:0,hill:0,indoor:false
  }));
  const food={date:previous,entryCount:0,complete:false,targets:{},metrics:{}};
  const context={metrics:{},previousTraining:{date:previous,load:null,activityCoverage:false}};
  await page.route('**/api/analytics/run-catalog',r=>r.fulfill({json:{ok:true,items:runs}}));
  await page.route('**/api/analytics/training-nutrition?**',r=>r.fulfill({json:{
    ok:true,date:day,food,context,windowDays:7,start:'2026-10-24',
    workouts:runs.map(run=>({run:{...run,date:day},groups:[],mixed:false})),
    coverage:{completeDays:7,expectedDays:7,selectedDayComplete:true}
  }}));
  let details=0;
  await page.route('**/api/analytics/run-insights/*?**',r=>{
    details++;
    const id=new URL(r.request().url()).pathname.split('/').pop();
    return r.fulfill({json:{ok:true,profile:{date:day,max:194,rest:49,coefficients:'male',floors:[]},
      review:{watchRpe:null,watchFeel:null,manualRpe:null,manualFeel:null},run:{
        ...runs.find(item=>item.id===id),s:{distanceMeters:2000,durationSeconds:600,avgHeartRate:140},
        km:[1,2].map(km=>({km,pace:300,pulse:140,coverage:1})),period:15,laps:[],
        bins:Array.from({length:40},(_,i)=>[i*15,(i+1)*50,120+i,3.33,280+i,100,172]),
        path:[],gpsState:'no_gps',zones:[],hill:{},weather:{}
      }}});
  });
  let monitors=0,history=0,patterns=0,weather=0;
  page.on('request',req=>{if(req.url().endsWith('/conditions'))weather++});
  await page.route('**/api/analytics/run-monitor',r=>{
    monitors++;
    return r.fulfill({json:{ok:true,revision:1,items:runs.map((run,i)=>({
      watch:{day,activityId:run.id,key:i?'sleep':'load',days:90},
      result:{through:day,checked:day+'T15:00:00Z',count:2,delta:null,level:'insufficient',recent:[]},
      initial:1,stale:false,previous:null
    }))}});
  });
  await page.route('**/api/analytics/run-purpose?**',r=>{
    history++;
    expect(new URL(r.request().url()).searchParams.get('day')).toBe(day);
    return r.fulfill({json:{ok:true,day,runs:[{id:'599',day:previous,name:'Ravnica',distance:5000,intent:'undecided'}]}});
  });
  await page.route('**/api/analytics/nutrition-patterns?**',r=>{
    patterns++;
    const query=new URL(r.request().url()).searchParams;
    expect(query.get('end')).toBe(day);
    expect(query.get('subtype')).toBe('trail_running');
    expect(query.has('treadmill')).toBe(false);
    return r.fulfill({json:{ok:true,start:'2026-10-04',end:day,expected:28,
      coverage:{confirmed:0,confirmedAllHealthLoad:0,allRequired:0},pairs:{},patterns:[],
      rows:[{date:day,food,health:{},workouts:[],previousTraining:context.previousTraining}],
      performancePatterns:[{metric:'avgHeartRate',nutrient:'carbs',pairs:0,spanDays:0,
        counts:{lowerAfterHigher:0,higherAfterHigher:0,neutral:0},direction:null}]
    }});
  });
  await page.goto('/#run-analysis');
  const panel=page.locator('#run-analysis-panel'),chooser=panel.locator('#activity-chooser');
  const settings=panel.locator('.tool-settings');
  await expect(chooser).toHaveValue('601');
  await chooser.selectOption('602');
  await expect(panel.locator('.new-insights[data-activity]')).toHaveAttribute('data-activity','602');
  await expect(panel.locator('.opt-result')).toContainText('San prije trčanja');
  await expect(panel.locator('.opt-result')).not.toContainText('Opterećenje dan prije');
  await runTab(panel,'Dionice');
  const first=panel.locator('.lap-card .mobile-laps li').first();
  await first.locator('summary').click();
  await first.getByRole('button',{name:'Odaberi dionicu 1',exact:true}).click();
  await expect(panel.locator('.lead-chart .selected strong')).toHaveText('0,00 – 1,00 km');
  await runTab(panel,'Dionice');
  await expect(first).toHaveClass(/selected/);
  await settings.locator('summary').first().press('Enter');
  const start={monitors,weather,details};
  expect(history).toBe(0);
  expect(patterns).toBe(0);
  async function back(){
    await page.goBack();
    await expect(page).toHaveURL(/#run-analysis$/);
    await expect(chooser).toHaveValue('602');
    await expect(page.locator('#date')).toHaveValue(day);
    await expect(panel.getByRole('tab',{name:'Dionice'})).toHaveAttribute('aria-selected','true');
    await expect(panel.locator('.new-insights[data-activity]')).toHaveAttribute('data-activity','602');
    await expect(first).toHaveClass(/selected/);
    expect({monitors,weather,details}).toEqual(start);
  }
  await settings.getByRole('button',{name:'Povijest namjena'}).click();
  await expect(page).toHaveURL(/#my-performance$/);
  const prior=page.locator('#my-performance-panel .prior-purpose');
  await expect(prior.getByRole('combobox',{name:/Ravnica/})).toBeVisible();
  await expect(prior.locator('summary')).toBeFocused();
  await back();
  await settings.getByRole('button',{name:'Automatske provjere'}).click();
  await expect(page).toHaveURL(/#my-performance$/);
  const monitor=page.locator('#my-performance-panel .monitor');
  await expect(monitor.getByRole('button',{name:'Provjeri sva pitanja'})).toBeVisible();
  await expect(monitor.locator(':scope > summary')).toBeFocused();
  await expect(monitor.locator('.watch')).toHaveCount(2);
  await back();
  await settings.getByRole('button',{name:'Obrasci prehrane'}).click();
  await expect(page).toHaveURL(/#nutrition-trends$/);
  const nutrition=page.locator('#nutrition-root .nutrition-details');
  await expect(nutrition.getByRole('region',{name:'Osobni obrazac'})).toBeVisible();
  await expect(nutrition.locator(':scope > summary')).toBeFocused();
  await expect(nutrition.getByLabel('Datum oporavka i izvedbe')).toHaveValue(day);
  await back();
  expect({history,patterns,errors}).toEqual({history:1,patterns:1,errors:[]});
});
